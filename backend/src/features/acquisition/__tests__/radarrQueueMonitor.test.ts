/**
 * PLX-222: following Radarr downloads. Radarr is a fake fetch behind a real
 * ArrClient; the database is a small in-memory table that understands the
 * monitor's three UPDATEs, so status transitions are checked end to end.
 */
jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));

jest.mock('../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));

const mockBroadcast = jest.fn();
jest.mock('../../../shared/services/sseManager', () => ({ sseManager: { broadcast: (...args: unknown[]) => mockBroadcast(...args) } }));

const mockGetArrConfig = jest.fn();
jest.mock('../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getArrConfig: (...args: unknown[]) => mockGetArrConfig(...args) },
}));

const mockIsMovieAvailable = jest.fn();
jest.mock('../../plex/services/plexSearchService', () => ({
  __esModule: true,
  default: { isMovieAvailable: (...args: unknown[]) => mockIsMovieAvailable(...args) },
}));

const mockUpdateRequestToAvailable = jest.fn();
jest.mock('../../requests/services/availabilityCheckService', () => ({
  createAvailabilityCheckService: () => ({ updateRequestToAvailable: (...args: unknown[]) => mockUpdateRequestToAvailable(...args) }),
}));

import type { Pool } from 'pg';
import { ArrClient } from '../arr/arrClient';
import { RadarrQueueMonitor, WANTED_FILE_CHECK_MS, queueState } from '../radarrQueueMonitor';

interface Row {
  id: number;
  tmdb_id: number;
  title: string;
  status: string;
  provider_item_id: string | null;
  acquisition_provider: string | null;
  provider_progress: number | null;
  provider_status: string | null;
  provider_size_bytes: number | null;
  provider_size_left_bytes: number | null;
  provider_eta_seconds: number | null;
  plex_available: boolean | null;
  available_at: Date | null;
}

function makeRow(overrides: Partial<Row>): Row {
  return {
    id: 1, tmdb_id: 603, title: 'The Matrix', status: 'wanted', provider_item_id: '7', acquisition_provider: 'radarr',
    provider_progress: null, provider_status: null, provider_size_bytes: null, provider_size_left_bytes: null,
    provider_eta_seconds: null, plex_available: null, available_at: null, ...overrides,
  };
}

/** Just enough of Postgres for the monitor's queries. */
function fakeDb(rows: Row[]): Pool {
  const query = jest.fn(async (sql: string, params: unknown[] = []) => {
    const find = () => rows.find(r => r.id === params[0]);
    if (sql.includes('SELECT r.id')) {
      return {
        rows: rows
          .filter(r => r.acquisition_provider === 'radarr' && r.provider_item_id && ['wanted', 'acquiring'].includes(r.status))
          .map(r => ({ ...r, year: 1999, release_date: null, imdb_id: null, poster_path: null, requested_by: 'neo' })),
      };
    }
    if (sql.includes('provider_progress = $2')) {
      const row = find();
      if (!row || !['wanted', 'acquiring'].includes(row.status)) return { rowCount: 0, rows: [] };
      const previous = row.status;
      row.status = 'acquiring';
      [row.provider_progress, row.provider_status, row.provider_size_bytes, row.provider_size_left_bytes, row.provider_eta_seconds] =
        params.slice(1) as [number, string, number, number, number];
      return { rowCount: 1, rows: [{ status: row.status, previous_status: previous }] };
    }
    if (sql.includes("SET status = 'available'")) {
      const row = find();
      if (!row || !['wanted', 'acquiring'].includes(row.status)) return { rowCount: 0, rows: [] };
      row.status = 'available';
      row.provider_progress = 100;
      row.provider_status = 'imported';
      row.available_at ??= new Date();
      row.plex_available ??= false;
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes("SET status = 'wanted'")) {
      const row = find();
      if (!row || row.status !== 'acquiring') return { rowCount: 0, rows: [] };
      row.status = 'wanted';
      row.provider_progress = null;
      row.provider_status = null;
      return { rowCount: 1, rows: [] };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  return { query } as unknown as Pool;
}

/** A tiny Radarr with a mutable queue and movie list. */
function fakeRadarr() {
  const state = {
    queue: [] as Array<Record<string, unknown>>,
    movies: new Map<number, Record<string, unknown>>(),
    calls: [] as string[],
  };
  const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
    const { pathname, search } = new URL(url);
    const path = pathname.replace('/api/v3', '');
    state.calls.push(`${init?.method ?? 'GET'} ${path}${search}`);
    if (path === '/queue') return new Response(JSON.stringify({ records: state.queue }), { status: 200 });
    const movie = /^\/movie\/(\d+)$/.exec(path);
    if (movie) {
      const found = state.movies.get(Number(movie[1]));
      return found ? new Response(JSON.stringify(found), { status: 200 }) : new Response('nope', { status: 404 });
    }
    return new Response('nope', { status: 404 });
  });
  const factory = (url: string, apiKey: string) => new ArrClient('radarr', { url, apiKey }, 1000, fetchImpl as unknown as typeof fetch);
  return { state, factory };
}

const config = { url: 'http://radarr:7878', apiKey: 'key', qualityProfileId: 4, rootFolder: '/movies', tags: [], minimumAvailability: 'released' };

let now = 1_000_000;
const clock = () => now;

beforeEach(() => {
  now = 1_000_000;
  mockBroadcast.mockReset();
  mockGetArrConfig.mockReset().mockResolvedValue(config);
  mockIsMovieAvailable.mockReset().mockResolvedValue(false);
  mockUpdateRequestToAvailable.mockReset().mockResolvedValue(undefined);
});

const progressEvents = () => mockBroadcast.mock.calls.filter(c => c[0] === 'transfer:progress').map(c => c[1]);
const statusEvents = () => mockBroadcast.mock.calls.filter(c => c[0] === 'request:changed').map(c => c[1].status);

describe('RadarrQueueMonitor', () => {
  it('does not call Radarr when no request is handled by Radarr', async () => {
    const radarr = fakeRadarr();
    const monitor = new RadarrQueueMonitor(fakeDb([makeRow({ acquisition_provider: 'putio' })]), radarr.factory, clock);
    await expect(monitor.sync()).resolves.toEqual({ checked: 0, downloading: 0, imported: 0 });
    expect(radarr.state.calls).toEqual([]);
    expect(mockGetArrConfig).not.toHaveBeenCalled();
  });

  it('marks a wanted request acquiring when its movie is in the queue, and sends progress', async () => {
    const rows = [makeRow({})];
    const radarr = fakeRadarr();
    radarr.state.queue = [{
      id: 50, movieId: 7, title: 'The.Matrix.1999.1080p', size: 1000, sizeleft: 750, status: 'downloading',
      trackedDownloadStatus: 'ok', trackedDownloadState: 'downloading',
      estimatedCompletionTime: new Date(now + 90_000).toISOString(),
    }];
    const monitor = new RadarrQueueMonitor(fakeDb(rows), radarr.factory, clock);

    await expect(monitor.sync()).resolves.toMatchObject({ downloading: 1 });
    expect(rows[0]).toMatchObject({ status: 'acquiring', provider_progress: 25, provider_status: 'downloading', provider_size_bytes: 1000, provider_size_left_bytes: 750, provider_eta_seconds: 90 });
    expect(statusEvents()).toEqual(['acquiring']);
    expect(progressEvents()).toEqual([expect.objectContaining({
      requestId: '1', provider: 'radarr', transferId: null, status: 'downloading', progress: 25, eta: 90, speed: 0, sizeBytes: 1000, sizeLeftBytes: 750,
    })]);

    // Second poll 10 s later: speed from the size-left drop, no second status change.
    now += 10_000;
    radarr.state.queue[0].sizeleft = 250;
    await monitor.sync();
    expect(statusEvents()).toEqual(['acquiring']);
    expect(progressEvents()[1]).toMatchObject({ progress: 75, speed: 50 });
    expect(monitor.getActiveSnapshots()).toEqual([expect.objectContaining({ requestId: '1', progress: 75 })]);
  });

  it('does not re-send an unchanged reading', async () => {
    const rows = [makeRow({})];
    const radarr = fakeRadarr();
    radarr.state.queue = [{ id: 50, movieId: 7, size: 1000, sizeleft: 1000, status: 'queued' }];
    const monitor = new RadarrQueueMonitor(fakeDb(rows), radarr.factory, clock);
    await monitor.sync();
    await monitor.sync();
    expect(progressEvents()).toHaveLength(1);
  });

  it('marks the request acquired when Radarr has the file, then checks Plex', async () => {
    const rows = [makeRow({ status: 'acquiring', provider_progress: 99 })];
    const radarr = fakeRadarr();
    radarr.state.movies.set(7, { id: 7, tmdbId: 603, title: 'The Matrix', hasFile: true });
    mockIsMovieAvailable.mockResolvedValue(true);
    const monitor = new RadarrQueueMonitor(fakeDb(rows), radarr.factory, clock);

    await expect(monitor.sync()).resolves.toMatchObject({ imported: 1 });
    expect(rows[0]).toMatchObject({ status: 'available', provider_progress: 100, plex_available: false });
    expect(statusEvents()).toEqual(['available']);
    expect(mockIsMovieAvailable).toHaveBeenCalledWith('The Matrix', 1999, 603);
    expect(mockUpdateRequestToAvailable).toHaveBeenCalledWith(expect.objectContaining({ id: '1', content_type: 'movie' }), 'Radarr import');
    expect(monitor.getActiveSnapshots()).toEqual([]);
  });

  it('leaves the on-Plex flip to the scheduler when Plex has not indexed it yet', async () => {
    const rows = [makeRow({ status: 'acquiring' })];
    const radarr = fakeRadarr();
    radarr.state.movies.set(7, { id: 7, tmdbId: 603, title: 'The Matrix', hasFile: true });
    const monitor = new RadarrQueueMonitor(fakeDb(rows), radarr.factory, clock);
    await monitor.sync();
    expect(rows[0]).toMatchObject({ status: 'available', plex_available: false });
    expect(mockUpdateRequestToAvailable).not.toHaveBeenCalled();
  });

  it('keeps plex_available true if it was already true', async () => {
    const rows = [makeRow({ status: 'acquiring', plex_available: true })];
    const radarr = fakeRadarr();
    radarr.state.movies.set(7, { id: 7, tmdbId: 603, title: 'The Matrix', hasFile: true });
    await new RadarrQueueMonitor(fakeDb(rows), radarr.factory, clock).sync();
    expect(rows[0].plex_available).toBe(true);
  });

  it('puts an acquiring request back to wanted when its download left the queue without a file', async () => {
    const rows = [makeRow({ status: 'acquiring', provider_progress: 40 })];
    const radarr = fakeRadarr();
    radarr.state.movies.set(7, { id: 7, tmdbId: 603, title: 'The Matrix', hasFile: false });
    await new RadarrQueueMonitor(fakeDb(rows), radarr.factory, clock).sync();
    expect(rows[0]).toMatchObject({ status: 'wanted', provider_progress: null });
    expect(statusEvents()).toEqual(['wanted']);
  });

  it('looks at a waiting request\'s file only every few minutes', async () => {
    const rows = [makeRow({ status: 'wanted' })];
    const radarr = fakeRadarr();
    radarr.state.movies.set(7, { id: 7, tmdbId: 603, title: 'The Matrix', hasFile: false });
    const monitor = new RadarrQueueMonitor(fakeDb(rows), radarr.factory, clock);
    const movieCalls = () => radarr.state.calls.filter(c => c.startsWith('GET /movie/')).length;

    await monitor.sync();
    expect(movieCalls()).toBe(1);
    now += 60_000;
    await monitor.sync();
    expect(movieCalls()).toBe(1);

    // Imported from disk without ever being queued.
    radarr.state.movies.set(7, { id: 7, tmdbId: 603, title: 'The Matrix', hasFile: true });
    now += WANTED_FILE_CHECK_MS;
    await monitor.sync();
    expect(movieCalls()).toBe(2);
    expect(rows[0].status).toBe('available');
    expect(rows[0].status).not.toBe('wanted');
  });

  it('fetches one movie once for two requests of it', async () => {
    const rows = [makeRow({ id: 1, status: 'acquiring' }), makeRow({ id: 2, status: 'acquiring' })];
    const radarr = fakeRadarr();
    radarr.state.movies.set(7, { id: 7, tmdbId: 603, title: 'The Matrix', hasFile: true });
    await new RadarrQueueMonitor(fakeDb(rows), radarr.factory, clock).sync();
    expect(radarr.state.calls.filter(c => c === 'GET /movie/7')).toHaveLength(1);
    expect(rows.map(r => r.status)).toEqual(['available', 'available']);
  });

  it('carries on with other requests when one fails', async () => {
    const rows = [makeRow({ id: 1, status: 'acquiring', provider_item_id: '8' }), makeRow({ id: 2, status: 'acquiring' })];
    const radarr = fakeRadarr();
    radarr.state.movies.set(7, { id: 7, tmdbId: 603, title: 'The Matrix', hasFile: true });
    // Movie 8 is gone from Radarr: request 1 waits again, request 2 still imports.
    await new RadarrQueueMonitor(fakeDb(rows), radarr.factory, clock).sync();
    expect(rows.map(r => r.status)).toEqual(['wanted', 'available']);
  });
});

describe('queueState', () => {
  it('prefers the tracked state once a download is past downloading', () => {
    expect(queueState({ id: 1, status: 'completed', trackedDownloadState: 'importPending' })).toBe('importPending');
    expect(queueState({ id: 1, status: 'downloading', trackedDownloadState: 'downloading', trackedDownloadStatus: 'warning' })).toBe('warning');
    expect(queueState({ id: 1, status: 'paused', trackedDownloadState: 'downloading' })).toBe('paused');
    expect(queueState({ id: 1, status: 'queued' })).toBe('queued');
  });
});
