/**
 * Radarr mode (PLX-220): how a movie request starts, what approval sends to
 * Radarr, and what deleting a request does there. Radarr is a fake fetch
 * behind a real ArrClient, so the request shapes are the ones Radarr sees.
 */
jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));

const mockQuery = jest.fn();
jest.mock('../../../shared/database/db', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));

const mockBroadcast = jest.fn();
jest.mock('../../../shared/services/sseManager', () => ({ sseManager: { broadcast: (...args: unknown[]) => mockBroadcast(...args) } }));

const mockGetDownloadProvider = jest.fn();
const mockGetArrConfig = jest.fn();
jest.mock('../../admin/services/settingsService', () => ({
  __esModule: true,
  default: {
    getDownloadProvider: (...args: unknown[]) => mockGetDownloadProvider(...args),
    getArrConfig: (...args: unknown[]) => mockGetArrConfig(...args),
  },
}));

import { ArrClient } from '../arr/arrClient';
import { approveMovieRequest, movieRequestAdmission, MovieApprovalError } from '../movieApproval';
import { sendMovieToRadarr, unmonitorDeletedRadarrRequests } from '../radarrProvider';

type Call = { method: string; path: string; body?: Record<string, unknown> };

/** A tiny Radarr: answers by method + path, records every call. */
function fakeRadarr(routes: Record<string, (body?: Record<string, unknown>) => { status?: number; body?: unknown }>) {
  const calls: Call[] = [];
  const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
    const { pathname, search } = new URL(url);
    const path = pathname.replace('/api/v3', '') + search;
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    const handler = routes[`${method} ${path}`];
    if (!handler) return new Response('not found', { status: 404 });
    const { status = 200, body: out } = handler(body);
    return new Response(out === undefined ? '' : JSON.stringify(out), { status });
  });
  const factory = (url: string, apiKey: string) => new ArrClient('radarr', { url, apiKey }, 1000, fetchImpl as unknown as typeof fetch);
  return { calls, factory };
}

const config = {
  url: 'http://radarr:7878', apiKey: 'key', qualityProfileId: 4, rootFolder: '/movies',
  tags: [2], minimumAvailability: 'released', seriesType: 'standard', seasonFolder: true, anime: { enabled: false, qualityProfileId: null, rootFolder: null },
};

beforeEach(() => {
  mockQuery.mockReset();
  mockBroadcast.mockReset();
  mockGetDownloadProvider.mockReset().mockResolvedValue('radarr');
  mockGetArrConfig.mockReset().mockResolvedValue(config);
});

describe('movieRequestAdmission', () => {
  it('keeps put.io mode unchanged: wanted, nothing sent', async () => {
    mockGetDownloadProvider.mockResolvedValue('putio');
    await expect(movieRequestAdmission(5)).resolves.toEqual({ status: 'wanted', autoApprove: false });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('holds a normal user\'s request for approval', async () => {
    mockQuery.mockResolvedValue({ rows: [{ is_admin: false, auto_approve_movies: false }] });
    await expect(movieRequestAdmission(5)).resolves.toEqual({ status: 'pending', autoApprove: false });
  });

  it.each([
    ['an admin', { is_admin: true, auto_approve_movies: false }],
    ['an auto-approved user', { is_admin: false, auto_approve_movies: true }],
  ])('auto-approves %s', async (_label, row) => {
    mockQuery.mockResolvedValue({ rows: [row] });
    await expect(movieRequestAdmission(5)).resolves.toEqual({ status: 'pending', autoApprove: true });
  });
});

describe('sendMovieToRadarr', () => {
  it('adds a new movie monitored and searching, with the saved defaults', async () => {
    const radarr = fakeRadarr({
      'GET /movie?tmdbId=603': () => ({ body: [] }),
      'GET /movie/lookup/tmdb?tmdbId=603': () => ({ body: { tmdbId: 603, title: 'The Matrix', year: 1999, images: [] } }),
      'POST /movie': () => ({ status: 201, body: { id: 17, tmdbId: 603, title: 'The Matrix' } }),
    });

    await expect(sendMovieToRadarr(603, radarr.factory)).resolves.toEqual({ radarrMovieId: 17, alreadyInRadarr: false });
    const post = radarr.calls.find(c => c.method === 'POST')!;
    expect(post.body).toMatchObject({
      tmdbId: 603, title: 'The Matrix', year: 1999,
      qualityProfileId: 4, rootFolderPath: '/movies', minimumAvailability: 'released', tags: [2],
      monitored: true, addOptions: { searchForMovie: true },
    });
  });

  it('re-monitors and searches a movie Radarr already has without its file', async () => {
    const radarr = fakeRadarr({
      'GET /movie?tmdbId=603': () => ({ body: [{ id: 17, tmdbId: 603, title: 'The Matrix', monitored: false, hasFile: false }] }),
      'PUT /movie/17': body => ({ body }),
      'POST /command': () => ({ status: 201, body: { id: 1 } }),
    });

    await expect(sendMovieToRadarr(603, radarr.factory)).resolves.toEqual({ radarrMovieId: 17, alreadyInRadarr: true });
    expect(radarr.calls.find(c => c.method === 'PUT')?.body).toMatchObject({ id: 17, monitored: true });
    expect(radarr.calls.find(c => c.path === '/command')?.body).toEqual({ name: 'MoviesSearch', movieIds: [17] });
  });

  it('does not search again when Radarr already has the file', async () => {
    const radarr = fakeRadarr({
      'GET /movie?tmdbId=603': () => ({ body: [{ id: 17, tmdbId: 603, title: 'The Matrix', monitored: true, hasFile: true }] }),
    });
    await sendMovieToRadarr(603, radarr.factory);
    expect(radarr.calls.map(c => c.method)).toEqual(['GET']);
  });

  it('asks for a quality profile and root folder before adding anything', async () => {
    mockGetArrConfig.mockResolvedValue({ ...config, rootFolder: null });
    const radarr = fakeRadarr({});
    await expect(sendMovieToRadarr(603, radarr.factory)).rejects.toThrow(/quality profile and root folder/);
    expect(radarr.calls).toHaveLength(0);
  });

  it('passes on the reason Radarr gives for a 400', async () => {
    const radarr = fakeRadarr({
      'GET /movie?tmdbId=603': () => ({ body: [] }),
      'GET /movie/lookup/tmdb?tmdbId=603': () => ({ body: { tmdbId: 603, title: 'The Matrix' } }),
      'POST /movie': () => ({ status: 400, body: [{ propertyName: 'RootFolderPath', errorMessage: "Folder '/movies/' is not writable by user 'abc'" }] }),
    });
    await expect(sendMovieToRadarr(603, radarr.factory)).rejects.toThrow(/HTTP 400: Folder '\/movies\/' is not writable/);
  });
});

describe('approveMovieRequest', () => {
  const pendingRow = { id: 9, tmdb_id: 603, title: 'The Matrix', status: 'pending', content_type: 'movie' };
  const newMovieRadarr = () => fakeRadarr({
    'GET /movie?tmdbId=603': () => ({ body: [] }),
    'GET /movie/lookup/tmdb?tmdbId=603': () => ({ body: { tmdbId: 603, title: 'The Matrix' } }),
    'POST /movie': () => ({ status: 201, body: { id: 17, tmdbId: 603, title: 'The Matrix' } }),
  });

  it('sends the movie to Radarr, then marks the request wanted and Radarr-owned', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [pendingRow] })
      .mockResolvedValueOnce({ rows: [{ id: 9 }] });

    const result = await approveMovieRequest('9', { factory: newMovieRadarr().factory });

    expect(result).toEqual({ requestId: '9', title: 'The Matrix', status: 'wanted', radarrMovieId: 17, alreadyInRadarr: false });
    const [updateSql, updateParams] = mockQuery.mock.calls[1];
    expect(updateSql).toMatch(/status = 'wanted'/);
    expect(updateSql).toMatch(/acquisition_provider = 'radarr'/);
    expect(updateSql).toMatch(/WHERE id = \$1 AND status = 'pending'/);
    expect(updateParams).toEqual([9, '17']);
    expect(mockBroadcast).toHaveBeenCalledWith('request:changed', expect.objectContaining({ requestId: '9', status: 'wanted', contentType: 'movie' }));
  });

  it('leaves the request pending when Radarr refuses, with Radarr\'s reason', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [pendingRow] });
    const radarr = fakeRadarr({ 'GET /movie?tmdbId=603': () => ({ status: 401 }) });

    const error = await approveMovieRequest('9', { factory: radarr.factory }).catch(e => e);
    expect(error).toBeInstanceOf(MovieApprovalError);
    expect(error.code).toBe('radarr_failed');
    expect(error.arrKind).toBe('unauthorized');
    expect(error.httpStatus).toBe(502);
    expect(mockQuery).toHaveBeenCalledTimes(1); // no UPDATE
    expect(mockBroadcast).not.toHaveBeenCalled();
  });

  it('refuses a request that is not waiting for approval', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ ...pendingRow, status: 'wanted' }] });
    await expect(approveMovieRequest('9')).rejects.toMatchObject({ code: 'not_pending', httpStatus: 409 });
  });

  it('refuses when movies no longer download with Radarr', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [pendingRow] });
    mockGetDownloadProvider.mockResolvedValue('putio');
    await expect(approveMovieRequest('9')).rejects.toMatchObject({ code: 'not_radarr' });
  });

  it('404s for an unknown or episode request', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(approveMovieRequest('9')).rejects.toMatchObject({ code: 'not_found', httpStatus: 404 });
    mockQuery.mockResolvedValueOnce({ rows: [{ ...pendingRow, content_type: 'episode' }] });
    await expect(approveMovieRequest('9')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('reports a lost race when the request changed meanwhile', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [pendingRow] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(approveMovieRequest('9', { factory: newMovieRadarr().factory })).rejects.toMatchObject({ code: 'not_pending' });
    expect(mockBroadcast).not.toHaveBeenCalled();
  });
});

describe('unmonitorDeletedRadarrRequests', () => {
  it('unmonitors Radarr movies of deleted requests and never deletes files', async () => {
    mockQuery.mockResolvedValue({ rows: [] }); // no other request wants it
    const radarr = fakeRadarr({
      'GET /movie/17': () => ({ body: { id: 17, tmdbId: 603, title: 'The Matrix', monitored: true } }),
      'PUT /movie/17': body => ({ body }),
    });

    await unmonitorDeletedRadarrRequests([{ status: 'wanted', acquisition_provider: 'radarr', provider_item_id: '17' }], radarr.factory);

    expect(radarr.calls.find(c => c.method === 'PUT')?.body).toMatchObject({ id: 17, monitored: false });
    expect(radarr.calls.some(c => c.method === 'DELETE')).toBe(false);
  });

  it('cancels a download already in Radarr\'s queue, without blocklisting or touching other movies', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const radarr = fakeRadarr({
      'GET /movie/17': () => ({ body: { id: 17, tmdbId: 603, title: 'The Matrix', monitored: true } }),
      'PUT /movie/17': body => ({ body }),
      'GET /queue?page=1&pageSize=1000&includeUnknownMovieItems=false': () => ({
        body: { records: [{ id: 50, movieId: 17, title: 'The.Matrix.1999' }, { id: 51, movieId: 99, title: 'Other' }] },
      }),
      'DELETE /queue/50?removeFromClient=true&blocklist=false': () => ({ status: 200 }),
    });

    await unmonitorDeletedRadarrRequests([{ status: 'acquiring', acquisition_provider: 'radarr', provider_item_id: '17' }], radarr.factory);

    expect(radarr.calls.filter(c => c.method === 'DELETE').map(c => c.path)).toEqual(['/queue/50?removeFromClient=true&blocklist=false']);
  });

  it('leaves put.io rows, available rows and movies another request still wants alone', async () => {
    const radarr = fakeRadarr({});
    mockQuery.mockResolvedValue({ rows: [{ '?column?': 1 }] });

    await unmonitorDeletedRadarrRequests([
      { status: 'acquiring', acquisition_provider: 'putio', putio_transfer_id: 5 },
      { status: 'available', acquisition_provider: 'radarr', provider_item_id: '18' },
      { status: 'wanted', acquisition_provider: 'radarr', provider_item_id: '19' },
    ], radarr.factory);

    expect(radarr.calls).toHaveLength(0);
  });

  it('never throws when Radarr is unreachable or misconfigured', async () => {
    mockGetArrConfig.mockResolvedValue({ ...config, url: null });
    await expect(unmonitorDeletedRadarrRequests([{ status: 'wanted', acquisition_provider: 'radarr', provider_item_id: '17' }])).resolves.toBeUndefined();
  });
});
