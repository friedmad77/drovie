/**
 * PLX-221: following Sonarr downloads of requested episodes. Sonarr is a fake
 * fetch behind a real ArrClient; the database is a small in-memory table that
 * understands the monitor's UPDATEs, so status transitions are checked end to
 * end.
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

jest.mock('../../requests/services/availabilityCheckService', () => ({
  createAvailabilityCheckService: () => ({ updateRequestToAvailable: jest.fn() }),
}));

const mockReconcile = jest.fn();
jest.mock('../../webhooks/services/tvRequestReconciler', () => ({
  reconcileEpisodeRequestsForShow: (...args: unknown[]) => mockReconcile(...args),
}));

import type { Pool } from 'pg';
import { ArrClient } from '../arr/arrClient';
import { WANTED_FILE_CHECK_MS } from '../radarrQueueMonitor';
import { SonarrQueueMonitor } from '../sonarrQueueMonitor';

interface Row {
  id: number;
  title: string;
  status: string;
  show_tmdb_id: number;
  provider_item_id: string | null;
  acquisition_provider: string | null;
  provider_progress: number | null;
  provider_status: string | null;
  plex_available: boolean | null;
}

const makeRow = (overrides: Partial<Row>): Row => ({
  id: 1, title: 'Breaking Bad - S01E02', status: 'wanted', show_tmdb_id: 1396, provider_item_id: '102',
  acquisition_provider: 'sonarr', provider_progress: null, provider_status: null, plex_available: null, ...overrides,
});

/** Just enough of Postgres for the monitor's queries. */
function fakeDb(rows: Row[]): Pool {
  const query = jest.fn(async (sql: string, params: unknown[] = []) => {
    const find = () => rows.find(r => r.id === params[0]);
    if (sql.includes('SELECT r.id')) {
      return { rows: rows.filter(r => r.acquisition_provider === 'sonarr' && r.provider_item_id && ['wanted', 'acquiring'].includes(r.status)) };
    }
    if (sql.includes('provider_progress = $2')) {
      const row = find();
      if (!row || !['wanted', 'acquiring'].includes(row.status)) return { rowCount: 0, rows: [] };
      const previous = row.status;
      row.status = 'acquiring';
      row.provider_progress = params[1] as number;
      row.provider_status = params[2] as string;
      return { rowCount: 1, rows: [{ status: row.status, previous_status: previous }] };
    }
    if (sql.includes("SET status = 'available'")) {
      const row = find();
      if (!row || !['wanted', 'acquiring'].includes(row.status)) return { rowCount: 0, rows: [] };
      row.status = 'available';
      row.provider_status = 'imported';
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

/** A tiny Sonarr with a mutable queue and episode list. */
function fakeSonarr() {
  const state = {
    queue: [] as Array<Record<string, unknown>>,
    episodes: new Map<number, Record<string, unknown>>(),
    calls: [] as string[],
  };
  const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
    const { pathname, search, searchParams } = new URL(url);
    const path = pathname.replace('/api/v3', '');
    state.calls.push(`${init?.method ?? 'GET'} ${path}${search}`);
    if (path === '/queue') return new Response(JSON.stringify({ records: state.queue }), { status: 200 });
    if (path === '/episode') {
      // Like Sonarr 4: any unknown or repeated id fails the whole call.
      const ids = searchParams.getAll('episodeIds').map(Number);
      const rows = ids.map(id => state.episodes.get(id)).filter(Boolean);
      if (rows.length !== ids.length || new Set(ids).size !== ids.length) {
        return new Response(JSON.stringify({ message: `Expected query to return ${ids.length} rows but returned ${rows.length}` }), { status: 500 });
      }
      return new Response(JSON.stringify(rows), { status: 200 });
    }
    const one = /^\/episode\/(\d+)$/.exec(path);
    if (one) {
      const found = state.episodes.get(Number(one[1]));
      return found ? new Response(JSON.stringify(found), { status: 200 }) : new Response('nope', { status: 404 });
    }
    return new Response('nope', { status: 404 });
  });
  const factory = (url: string, apiKey: string) => new ArrClient('sonarr', { url, apiKey }, 1000, fetchImpl as unknown as typeof fetch);
  return { state, factory };
}

const config = { url: 'http://sonarr:8989', apiKey: 'key', qualityProfileId: 6, rootFolder: '/tv', tags: [], seriesType: 'standard', seasonFolder: true, anime: { enabled: false, qualityProfileId: null, rootFolder: null } };

let now = 1_000_000;
const clock = () => now;

beforeEach(() => {
  now = 1_000_000;
  mockBroadcast.mockReset();
  mockReconcile.mockReset().mockResolvedValue(0);
  mockGetArrConfig.mockReset().mockResolvedValue(config);
});

const progressEvents = () => mockBroadcast.mock.calls.filter(c => c[0] === 'transfer:progress').map(c => c[1]);
const statusEvents = () => mockBroadcast.mock.calls.filter(c => c[0] === 'request:changed').map(c => c[1].status);

describe('SonarrQueueMonitor', () => {
  it('makes no Sonarr call when no request is handled by Sonarr', async () => {
    const sonarr = fakeSonarr();
    const monitor = new SonarrQueueMonitor(fakeDb([makeRow({ acquisition_provider: 'putio' })]), sonarr.factory, clock);
    await expect(monitor.sync()).resolves.toEqual({ checked: 0, downloading: 0, imported: 0 });
    expect(sonarr.state.calls).toEqual([]);
  });

  it('follows each episode of a season pack: acquiring, progress, speed', async () => {
    const rows = [makeRow({ id: 1, provider_item_id: '102' }), makeRow({ id: 2, title: 'Breaking Bad - S01E03', provider_item_id: '103' })];
    const sonarr = fakeSonarr();
    const pack = { size: 1000, status: 'downloading', trackedDownloadState: 'downloading', trackedDownloadStatus: 'ok' };
    sonarr.state.queue = [{ id: 50, episodeId: 102, sizeleft: 750, ...pack }, { id: 51, episodeId: 103, sizeleft: 750, ...pack }];
    const monitor = new SonarrQueueMonitor(fakeDb(rows), sonarr.factory, clock);

    await expect(monitor.sync()).resolves.toMatchObject({ checked: 2, downloading: 2 });
    expect(rows.map(r => r.status)).toEqual(['acquiring', 'acquiring']);
    expect(statusEvents()).toEqual(['acquiring', 'acquiring']);
    expect(progressEvents()[0]).toMatchObject({ requestId: '1', provider: 'sonarr', transferId: null, status: 'downloading', progress: 25, speed: 0 });

    now += 10_000;
    sonarr.state.queue = sonarr.state.queue.map(q => ({ ...q, sizeleft: 250 }));
    await monitor.sync();
    expect(progressEvents().at(-1)).toMatchObject({ requestId: '2', progress: 75, speed: 50 });
    expect(monitor.getActiveSnapshots().map(p => p.requestId).sort()).toEqual(['1', '2']);
  });

  it('marks an imported episode available (plex_available left false) and checks Plex for its show', async () => {
    const rows = [makeRow({ status: 'acquiring' })];
    const sonarr = fakeSonarr();
    sonarr.state.episodes.set(102, { id: 102, seriesId: 9, seasonNumber: 1, episodeNumber: 2, hasFile: true });
    const monitor = new SonarrQueueMonitor(fakeDb(rows), sonarr.factory, clock);

    await expect(monitor.sync()).resolves.toMatchObject({ imported: 1 });
    expect(rows[0]).toMatchObject({ status: 'available', plex_available: false, provider_status: 'imported' });
    expect(statusEvents()).toEqual(['available']);
    expect(mockReconcile).toHaveBeenCalledWith(expect.anything(), expect.anything(), 1396, ['acquiring', 'wanted'], 'Sonarr import');
    expect(sonarr.state.calls).toContain('GET /episode?episodeIds=102');
  });

  it('sends a download that left the queue without a file back to wanted', async () => {
    const rows = [makeRow({ status: 'acquiring' })];
    const sonarr = fakeSonarr();
    sonarr.state.episodes.set(102, { id: 102, seriesId: 9, seasonNumber: 1, episodeNumber: 2, hasFile: false });
    const monitor = new SonarrQueueMonitor(fakeDb(rows), sonarr.factory, clock);
    await monitor.sync();
    expect(rows[0].status).toBe('wanted');
    expect(statusEvents()).toEqual(['wanted']);
  });

  it('looks at waiting episodes\' files only every few minutes, in one call', async () => {
    const rows = [makeRow({ id: 1, provider_item_id: '102' }), makeRow({ id: 2, provider_item_id: '103' })];
    const sonarr = fakeSonarr();
    sonarr.state.episodes.set(102, { id: 102, seriesId: 9, seasonNumber: 1, episodeNumber: 2, hasFile: false });
    sonarr.state.episodes.set(103, { id: 103, seriesId: 9, seasonNumber: 1, episodeNumber: 3, hasFile: false });
    const monitor = new SonarrQueueMonitor(fakeDb(rows), sonarr.factory, clock);

    await monitor.sync();
    await monitor.sync();
    expect(sonarr.state.calls.filter(c => c.startsWith('GET /episode'))).toEqual(['GET /episode?episodeIds=102&episodeIds=103']);

    now += WANTED_FILE_CHECK_MS;
    sonarr.state.episodes.set(103, { id: 103, seriesId: 9, seasonNumber: 1, episodeNumber: 3, hasFile: true });
    await expect(monitor.sync()).resolves.toMatchObject({ imported: 1 });
    expect(rows.map(r => r.status)).toEqual(['wanted', 'available']);
  });

  it('copes with an episode Sonarr no longer has, which fails Sonarr\'s batch call', async () => {
    const rows = [makeRow({ id: 1, status: 'acquiring', provider_item_id: '999' }), makeRow({ id: 2, status: 'acquiring', provider_item_id: '103' })];
    const sonarr = fakeSonarr();
    sonarr.state.episodes.set(103, { id: 103, seriesId: 9, seasonNumber: 1, episodeNumber: 3, hasFile: true });
    const monitor = new SonarrQueueMonitor(fakeDb(rows), sonarr.factory, clock);

    await expect(monitor.sync()).resolves.toMatchObject({ imported: 1 });
    expect(rows.map(r => r.status)).toEqual(['wanted', 'available']);
    expect(sonarr.state.calls.filter(c => c.startsWith('GET /episode'))).toEqual([
      'GET /episode?episodeIds=999&episodeIds=103',
      'GET /episode/999',
      'GET /episode/103',
    ]);
  });

  it('keeps going when one request fails', async () => {
    const rows = [makeRow({ id: 1, provider_item_id: 'not-a-number' }), makeRow({ id: 2, status: 'acquiring', provider_item_id: '103' })];
    const sonarr = fakeSonarr();
    sonarr.state.episodes.set(103, { id: 103, seriesId: 9, seasonNumber: 1, episodeNumber: 3, hasFile: true });
    const monitor = new SonarrQueueMonitor(fakeDb(rows), sonarr.factory, clock);
    await expect(monitor.sync()).resolves.toMatchObject({ checked: 2, imported: 1 });
  });
});
