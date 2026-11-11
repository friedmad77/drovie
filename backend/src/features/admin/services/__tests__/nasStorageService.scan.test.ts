/// <reference types="jest" />

import { EventEmitter } from 'events';

import nasStorageService from '../nasStorageService';
import settingsService from '../settingsService';
import { sseManager } from '../../../../shared/services/sseManager';
import { pool } from '../../../../shared/database/db';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';

jest.mock('../settingsService');
jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../../../shared/services/sseManager', () => ({
  sseManager: {
    broadcast: jest.fn(),
    broadcastToUser: jest.fn(),
  },
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  })),
}));
jest.mock('child_process', () => ({ spawn: jest.fn() }));
jest.mock('fs', () => ({
  promises: { statfs: jest.fn() },
}));

const mockSettings = settingsService as jest.Mocked<typeof settingsService>;
const mockPool = pool as unknown as { query: jest.Mock };
const mockSse = sseManager as unknown as {
  broadcast: jest.Mock;
  broadcastToUser: jest.Mock;
};
const mockSpawn = spawn as unknown as jest.Mock;
const mockStatfs = fs.statfs as unknown as jest.Mock;

const SETTINGS: Record<string, string> = {
  nas_movies_path: '/media/Movies',
  nas_tv_path: '/media/TV',
  nas_other_path: '/media',
  nas_total_capacity_gb: '100',
};

/** A stand-in for the `find` child process each directory walk spawns. */
class FakeFindProcess extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill = jest.fn();
}

/** Wait until the service's scan slot is free again. */
const waitForIdle = async (): Promise<void> => {
  for (let i = 0; i < 200; i++) {
    if (!nasStorageService.getScanStatus().running) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  throw new Error('Scan did not finish');
};

/** Every `nas:*` event broadcast to a user, in wire order. */
const sseEventNames = (): string[] =>
  mockSse.broadcastToUser.mock.calls.map(call => call[1] as string);

describe('nasStorageService scan lifecycle', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    mockSettings.getSetting.mockImplementation(async (key: string) =>
      SETTINGS[key] !== undefined ? ({ value: SETTINGS[key] } as never) : null
    );
    mockPool.query.mockResolvedValue({ rows: [], rowCount: 0 });
    mockStatfs.mockResolvedValue({ bfree: 1024, bsize: 4096 });

    // Each spawned walk reports one file and exits cleanly on the next tick.
    mockSpawn.mockImplementation(() => {
      const proc = new FakeFindProcess();
      setImmediate(() => {
        proc.stdout.emit('data', Buffer.from('1073741824 /media/Movies/a.mkv\n'));
        proc.emit('close', 0);
      });
      return proc;
    });
  });

  afterEach(async () => {
    await waitForIdle();
  });

  describe('re-entrancy guard (POST /snapshot)', () => {
    it('reports a conflict instead of starting a second concurrent walk', async () => {
      const first = nasStorageService.startSnapshot(1);
      const second = nasStorageService.startSnapshot(2);

      expect(first).toBeNull();
      expect(second).toMatchObject({
        running: true,
        trigger: 'manual',
      });
      expect(second?.startedAt).toEqual(expect.any(String));

      await waitForIdle();

      // Only the first admin's scan ran; the second was never broadcast to.
      expect(mockSse.broadcastToUser.mock.calls.every(call => call[0] === 1)).toBe(true);
    });

    it('frees the slot once the scan completes', async () => {
      expect(nasStorageService.startSnapshot(1)).toBeNull();
      expect(nasStorageService.getScanStatus().running).toBe(true);

      await waitForIdle();

      expect(nasStorageService.getScanStatus()).toEqual({
        running: false,
        startedAt: null,
        libraryType: null,
        trigger: null,
      });
      expect(nasStorageService.startSnapshot(1)).toBeNull();
    });

    it('makes the scheduler skip its snapshot while a manual scan is running', async () => {
      expect(nasStorageService.startSnapshot(1)).toBeNull();

      const insertsBefore = mockPool.query.mock.calls.length;
      await nasStorageService.takeSnapshot(undefined, 'scheduler');

      // The scheduler's call returned without walking or writing anything.
      expect(mockPool.query.mock.calls.length).toBe(insertsBefore);
      expect(nasStorageService.getScanStatus().trigger).toBe('manual');
    });
  });

  describe('SSE event ordering', () => {
    it('broadcasts nas:scan-start before any progress or completion event', async () => {
      nasStorageService.startSnapshot(1);
      await waitForIdle();

      const events = sseEventNames();

      expect(events[0]).toBe('nas:scan-start');
      expect(events).toContain('nas:scan-complete');
      expect(events[events.length - 1]).toBe('nas:scan-finished');
      expect(events.indexOf('nas:scan-start')).toBeLessThan(events.indexOf('nas:scan-complete'));
    });

    it('names the libraries it is about to scan in the start event', async () => {
      nasStorageService.startSnapshot(1);
      await waitForIdle();

      const startCall = mockSse.broadcastToUser.mock.calls.find(c => c[1] === 'nas:scan-start');
      expect(startCall?.[2]).toMatchObject({ libraries: ['movies', 'tv', 'other'] });
    });

    it('emits nas:scan-complete per library with final totals and no currentPath', async () => {
      nasStorageService.startSnapshot(1);
      await waitForIdle();

      const completions = mockSse.broadcastToUser.mock.calls
        .filter(c => c[1] === 'nas:scan-complete')
        .map(c => c[2] as Record<string, unknown>);

      expect(completions.map(c => c.libraryType)).toEqual(['movies', 'tv', 'other']);
      for (const completion of completions) {
        // The web client's per-library "Done" marker requires an absent currentPath.
        expect(completion.currentPath).toBeUndefined();
        expect(completion.filesScanned).toBe(1);
        expect(completion.bytesScanned).toBe('1073741824');
      }
    });
  });

  describe('cancellation', () => {
    it('notifies the scan owner and the canceller, never every connected admin', async () => {
      nasStorageService.startSnapshot(7);
      mockSse.broadcastToUser.mockClear();

      nasStorageService.cancelScan(9);

      const cancelled = mockSse.broadcastToUser.mock.calls.filter(
        c => c[1] === 'nas:scan-cancelled'
      );
      expect(cancelled.map(c => c[0]).sort()).toEqual([7, 9]);
      expect(mockSse.broadcast).not.toHaveBeenCalled();
    });

    it('notifies only the canceller when the running scan has no owner', async () => {
      nasStorageService.cancelScan(9);

      const cancelled = mockSse.broadcastToUser.mock.calls.filter(
        c => c[1] === 'nas:scan-cancelled'
      );
      expect(cancelled.map(c => c[0])).toEqual([9]);
      expect(mockSse.broadcast).not.toHaveBeenCalled();
    });
  });
});

describe('nasStorageService.getLatestSnapshot', () => {
  const GIB = BigInt(1024 ** 3);

  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings.getSetting.mockImplementation(async (key: string) =>
      SETTINGS[key] !== undefined ? ({ value: SETTINGS[key] } as never) : null
    );
  });

  const snapshotRows = [
    {
      library_path: '/media/Movies',
      library_type: 'movies',
      total_bytes: (BigInt(100) * GIB).toString(),
      used_bytes: (BigInt(10) * GIB).toString(),
      free_bytes: (BigInt(90) * GIB).toString(),
      directory_bytes: (BigInt(10) * GIB).toString(),
      file_count: 11,
      snapshot_date: new Date('2026-08-20T10:00:00Z'),
    },
    {
      library_path: '/media/TV',
      library_type: 'tv',
      total_bytes: (BigInt(100) * GIB).toString(),
      used_bytes: (BigInt(20) * GIB).toString(),
      free_bytes: (BigInt(80) * GIB).toString(),
      directory_bytes: (BigInt(20) * GIB).toString(),
      file_count: 22,
      snapshot_date: new Date('2026-08-20T10:00:00Z'),
    },
    {
      library_path: '/media',
      library_type: 'other',
      total_bytes: (BigInt(100) * GIB).toString(),
      used_bytes: (BigInt(30) * GIB).toString(),
      free_bytes: (BigInt(70) * GIB).toString(),
      directory_bytes: (BigInt(30) * GIB).toString(),
      file_count: 33,
      snapshot_date: new Date('2026-08-20T10:00:00Z'),
    },
  ];

  it('includes the "Other" bucket, so cached totals match a live scan', async () => {
    mockPool.query.mockResolvedValue({ rows: snapshotRows, rowCount: 3 });

    const result = await nasStorageService.getLatestSnapshot();

    expect(result?.libraries.map(l => l.libraryType).sort()).toEqual(['movies', 'other', 'tv']);

    // The query must ask for every configured path, not just movies and TV.
    const params = mockPool.query.mock.calls[0][1] as string[][];
    expect(params[0].sort()).toEqual(['/media', '/media/Movies', '/media/TV']);
  });

  it('reports whole-filesystem usage, not one library\'s directory size', async () => {
    mockPool.query.mockResolvedValue({ rows: snapshotRows, rowCount: 3 });

    const result = await nasStorageService.getLatestSnapshot();

    // 10 + 20 + 30 GiB of libraries against the configured 100 GB capacity — not the
    // alphabetically-first row's 10 GiB standing in for the whole filesystem.
    expect(result?.filesystem.usedBytes).toBe(BigInt(60) * GIB);
    expect(result?.filesystem.totalBytes).toBe(BigInt(100) * GIB);
    expect(result?.filesystem.freeBytes).toBe(BigInt(40) * GIB);
  });

  it('never reports negative free space when libraries exceed configured capacity', async () => {
    mockPool.query.mockResolvedValue({
      rows: snapshotRows.map(row => ({
        ...row,
        directory_bytes: (BigInt(80) * GIB).toString(),
      })),
      rowCount: 3,
    });

    const result = await nasStorageService.getLatestSnapshot();

    expect(result?.filesystem.freeBytes).toBe(BigInt(0));
  });
});

describe('"Other" walk exclusions', () => {
  const findArgsFor = (root: string): string[] | undefined =>
    mockSpawn.mock.calls
      .map(call => call[1] as string[])
      .find(args => args[0] === root);

  /** The paths pruned by `find <root> ( -path a -o -path b ) -prune …`. */
  const prunedPaths = (args: string[]): string[] =>
    args.slice(0, args.indexOf('-prune'))
      .flatMap((arg, i, all) => (all[i - 1] === '-path' ? [arg] : []));

  const runWith = async (extra: Record<string, string>): Promise<string[]> => {
    const settings = { ...SETTINGS, ...extra };
    mockSettings.getSetting.mockImplementation(async (key: string) =>
      settings[key] !== undefined ? ({ value: settings[key] } as never) : null
    );
    expect(nasStorageService.startSnapshot(1)).toBeNull();
    await waitForIdle();
    const args = findArgsFor('/media');
    expect(args).toBeDefined();
    return prunedPaths(args!);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPool.query.mockResolvedValue({ rows: [], rowCount: 0 });
    mockStatfs.mockResolvedValue({ bfree: 1024, bsize: 4096 });
    mockSpawn.mockImplementation(() => {
      const proc = new FakeFindProcess();
      setImmediate(() => proc.emit('close', 0));
      return proc;
    });
  });

  it('prunes only Movies and TV when nothing else is configured', async () => {
    expect(await runWith({})).toEqual(['/media/Movies', '/media/TV']);
  });

  // A walk that stats the downloader's staging folder leaves Docker Desktop
  // holding a handle on every file in it, and the downloader's deletes then
  // stick on the SMB share as .smbdelete tombstones.
  it('prunes configured paths too, tolerating spaces, newlines and trailing slashes', async () => {
    expect(
      await runWith({ nas_other_exclude_paths: ' /media/Put.io Downloads/ ,\n/media/Preroll\n,' })
    ).toEqual(['/media/Movies', '/media/TV', '/media/Put.io Downloads', '/media/Preroll']);
  });
});
