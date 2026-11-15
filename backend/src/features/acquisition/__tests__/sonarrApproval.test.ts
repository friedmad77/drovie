/**
 * Sonarr mode (PLX-221): how an episode request starts, what approval sends
 * to Sonarr, and what deleting a request does there. Sonarr is a fake fetch
 * behind a real ArrClient, so the request shapes are the ones Sonarr sees.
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
import { fallbackSeason, isAnimeOnTmdb, matchSonarrEpisode, sendEpisodesToSonarr, unmonitorDeletedSonarrRequests } from '../sonarrProvider';
import { approveEpisodeRequests, episodeRequestAdmission, EpisodeApprovalError } from '../tvApproval';

type Call = { method: string; path: string; body?: Record<string, unknown> };
type Handler = (body?: Record<string, unknown>) => { status?: number; body?: unknown };

/** A tiny Sonarr: answers by method + path, records every call. */
function fakeSonarr(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
    const { pathname, search } = new URL(url);
    const path = pathname.replace('/api/v3', '') + decodeURIComponent(search);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    const handler = routes[`${method} ${path}`];
    if (!handler) return new Response('not found', { status: 404 });
    const { status = 200, body: out } = handler(body);
    return new Response(out === undefined ? '' : JSON.stringify(out), { status });
  });
  const factory = (url: string, apiKey: string) => new ArrClient('sonarr', { url, apiKey }, 1000, fetchImpl as unknown as typeof fetch);
  return { calls, factory };
}

const config = {
  url: 'http://sonarr:8989', apiKey: 'key', qualityProfileId: 6, rootFolder: '/tv',
  tags: [3], minimumAvailability: 'released', seriesType: 'standard', seasonFolder: true,
  anime: { enabled: true, qualityProfileId: null as number | null, rootFolder: null as string | null },
};

const resolveShow = async () => ({ tvdbId: 81189, anime: false });
const sleep = async () => {};

const episode = (id: number, seasonNumber: number, episodeNumber: number, hasFile = false) =>
  ({ id, seriesId: 9, seasonNumber, episodeNumber, hasFile, monitored: false });

/** Breaking Bad, two seasons of three, already in Sonarr. */
const existingSeries = (overrides: Record<string, unknown> = {}): Record<string, Handler> => ({
  'GET /series?tvdbId=81189': () => ({ body: [{ id: 9, tvdbId: 81189, title: 'Breaking Bad', monitored: true, seriesType: 'standard', ...overrides }] }),
  'GET /episode?seriesId=9': () => ({
    body: [episode(101, 1, 1, true), episode(102, 1, 2), episode(103, 1, 3), episode(201, 2, 1), episode(202, 2, 2), episode(203, 2, 3)],
  }),
  'PUT /episode/monitor': () => ({ status: 202, body: [] }),
  'POST /command': () => ({ status: 201, body: { id: 1 } }),
});

const monitored = (calls: Call[]) => calls.find(c => c.path === '/episode/monitor')?.body;
const searched = (calls: Call[]) => calls.find(c => c.path === '/command')?.body;

beforeEach(() => {
  mockQuery.mockReset();
  mockBroadcast.mockReset();
  mockGetDownloadProvider.mockReset().mockResolvedValue('sonarr');
  mockGetArrConfig.mockReset().mockResolvedValue(config);
});

describe('episodeRequestAdmission', () => {
  it('keeps put.io mode unchanged: wanted, nothing sent', async () => {
    mockGetDownloadProvider.mockResolvedValue('putio');
    await expect(episodeRequestAdmission(5)).resolves.toEqual({ status: 'wanted', autoApprove: false });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('holds a normal user\'s request for approval', async () => {
    mockQuery.mockResolvedValue({ rows: [{ is_admin: false, auto_approve_tv: false }] });
    await expect(episodeRequestAdmission(5)).resolves.toEqual({ status: 'pending', autoApprove: false });
  });

  it.each([
    ['an admin', { is_admin: true, auto_approve_tv: false }],
    ['a user auto-approved for TV', { is_admin: false, auto_approve_tv: true }],
  ])('auto-approves %s', async (_label, row) => {
    mockQuery.mockResolvedValue({ rows: [row] });
    await expect(episodeRequestAdmission(5)).resolves.toEqual({ status: 'pending', autoApprove: true });
  });
});

describe('matchSonarrEpisode', () => {
  const sonarrEp = (id: number, seasonNumber: number, episodeNumber: number, airDate?: string, title?: string) =>
    ({ id, seriesId: 9, seasonNumber, episodeNumber, airDate, title });

  // TMDB has one long season; TVDB splits it into seasons of 3.
  const split = [
    sonarrEp(1, 1, 1, '2020-01-01'), sonarrEp(2, 1, 2, '2020-01-08'), sonarrEp(3, 1, 3, '2020-01-15'),
    sonarrEp(4, 2, 1, '2020-01-22'), sonarrEp(5, 2, 2, '2020-01-29'), sonarrEp(6, 2, 3, '2020-02-05'),
  ];

  it('matches renumbered anime by air date', () => {
    expect(matchSonarrEpisode({ seasonNumber: 1, episodeNumber: 5, airDate: '2020-01-29' }, split, true)?.id).toBe(5);
  });

  it('prefers the air date over a number that points at a different episode', () => {
    expect(matchSonarrEpisode({ seasonNumber: 1, episodeNumber: 2, airDate: '2020-01-22' }, split, false)?.id).toBe(4);
  });

  it('allows a day either side when there is no exact date', () => {
    expect(matchSonarrEpisode({ seasonNumber: 1, episodeNumber: 3, airDate: '2020-01-16' }, split, true)?.id).toBe(3);
  });

  it('matches a special by air date', () => {
    const withSpecial = [...split, sonarrEp(7, 0, 1, '2020-03-01')];
    expect(matchSonarrEpisode({ seasonNumber: 0, episodeNumber: 4, airDate: '2020-03-01' }, withSpecial, false)?.id).toBe(7);
  });

  describe('several episodes on the same day', () => {
    const dropped = [sonarrEp(1, 1, 1, '2021-06-01', 'Arrival'), sonarrEp(2, 1, 2, '2021-06-01', 'Departure (1)'), sonarrEp(3, 1, 3, '2021-06-01', 'Return')];

    it('takes the one with the same number', () => {
      expect(matchSonarrEpisode({ seasonNumber: 1, episodeNumber: 3, airDate: '2021-06-01' }, dropped, false)?.id).toBe(3);
    });

    it('then the one with the same title', () => {
      expect(matchSonarrEpisode({ seasonNumber: 4, episodeNumber: 9, airDate: '2021-06-01', title: 'Departure' }, dropped, true)?.id).toBe(2);
    });

    it('gives up rather than guess', () => {
      expect(matchSonarrEpisode({ seasonNumber: 4, episodeNumber: 9, airDate: '2021-06-01', title: 'Unknown' }, dropped, true)).toBeNull();
    });
  });

  it('falls back to the number without a date, except for anime and specials', () => {
    expect(matchSonarrEpisode({ seasonNumber: 2, episodeNumber: 1 }, split, false)?.id).toBe(4);
    expect(matchSonarrEpisode({ seasonNumber: 2, episodeNumber: 1 }, split, true)).toBeNull();
    expect(matchSonarrEpisode({ seasonNumber: 0, episodeNumber: 1 }, [sonarrEp(7, 0, 1)], false)).toBeNull();
  });

  it('falls back to the number when the date matches nothing', () => {
    expect(matchSonarrEpisode({ seasonNumber: 1, episodeNumber: 2, airDate: '1999-01-01' }, split, false)?.id).toBe(2);
  });
});

describe('fallbackSeason', () => {
  const sonarrEp = (id: number, seasonNumber: number, airDate?: string) => ({ id, seriesId: 9, seasonNumber, episodeNumber: id, airDate });
  const seasons = [sonarrEp(1, 1, '2020-01-01'), sonarrEp(2, 1, '2020-02-01'), sonarrEp(3, 2, '2020-04-01'), sonarrEp(4, 2, '2020-05-01')];

  it("uses Sonarr's season whose air dates span the request, for anime", () => {
    expect(fallbackSeason({ seasonNumber: 1, episodeNumber: 7, airDate: '2020-04-15' }, seasons, true)).toBe(2);
  });

  it('keeps the requested season otherwise', () => {
    expect(fallbackSeason({ seasonNumber: 1, episodeNumber: 7, airDate: '2020-04-15' }, seasons, false)).toBe(1);
    expect(fallbackSeason({ seasonNumber: 1, episodeNumber: 7 }, seasons, true)).toBe(1);
    expect(fallbackSeason({ seasonNumber: 1, episodeNumber: 7, airDate: '2020-03-01' }, seasons, true)).toBe(1);
  });
});

describe('sendEpisodesToSonarr', () => {
  it('adds a new series with nothing monitored, then monitors and searches just the requested episodes', async () => {
    let episodeReads = 0;
    const sonarr = fakeSonarr({
      'GET /series?tvdbId=81189': () => ({ body: [] }),
      'GET /series/lookup?term=tvdb:81189': () => ({ body: [{ tvdbId: 81189, title: 'Breaking Bad', seasons: [{ seasonNumber: 1, monitored: true }] }] }),
      'POST /series': () => ({ status: 201, body: { id: 9, tvdbId: 81189, title: 'Breaking Bad', seriesType: 'standard' } }),
      // Sonarr fills in a new series' episodes a moment after the add.
      'GET /episode?seriesId=9': () => ({ body: episodeReads++ === 0 ? [] : [episode(101, 1, 1), episode(102, 1, 2), episode(103, 1, 3)] }),
      'PUT /episode/monitor': () => ({ status: 202, body: [] }),
      'POST /command': () => ({ status: 201, body: { id: 1 } }),
    });

    const sent = await sendEpisodesToSonarr(1396, [{ seasonNumber: 1, episodeNumber: 2 }], { factory: sonarr.factory, resolveShow, sleep });

    expect(sent).toEqual({ seriesId: 9, alreadyInSonarr: false, episodeIds: new Map([['1:2', 102]]), wholeSeasons: [] });
    expect(sonarr.calls.find(c => c.method === 'POST' && c.path === '/series')?.body).toMatchObject({
      tvdbId: 81189, qualityProfileId: 6, rootFolderPath: '/tv', seriesType: 'standard', seasonFolder: true, tags: [3],
      seasons: [{ seasonNumber: 1, monitored: false }],
      monitored: true,
      addOptions: { monitor: 'skip', searchForMissingEpisodes: false },
    });
    expect(monitored(sonarr.calls)).toEqual({ episodeIds: [102], monitored: true });
    expect(searched(sonarr.calls)).toEqual({ name: 'EpisodeSearch', episodeIds: [102] });
  });

  describe('anime', () => {
    const newShow = (lookup: Record<string, unknown> = {}) => fakeSonarr({
      'GET /series?tvdbId=81189': () => ({ body: [] }),
      'GET /series/lookup?term=tvdb:81189': () => ({ body: [{ tvdbId: 81189, title: 'Frieren', seasons: [], ...lookup }] }),
      'POST /series': body => ({ status: 201, body: { ...body, id: 9 } }),
      'GET /episode?seriesId=9': () => ({ body: [episode(101, 1, 1)] }),
      'PUT /episode/monitor': () => ({ status: 202, body: [] }),
      'POST /command': () => ({ status: 201, body: { id: 1 } }),
    });
    const added = (calls: Call[]) => calls.find(c => c.method === 'POST' && c.path === '/series')?.body;
    const send = (sonarr: ReturnType<typeof fakeSonarr>, anime: boolean) =>
      sendEpisodesToSonarr(209867, [{ seasonNumber: 1, episodeNumber: 1 }], { factory: sonarr.factory, resolveShow: async () => ({ tvdbId: 81189, anime }), sleep });

    it('adds a show TMDB calls anime as an anime series, with the anime profile and folder', async () => {
      mockGetArrConfig.mockResolvedValue({ ...config, anime: { enabled: true, qualityProfileId: 8, rootFolder: '/anime' } });
      const sonarr = newShow();
      await send(sonarr, true);
      expect(added(sonarr.calls)).toMatchObject({ seriesType: 'anime', qualityProfileId: 8, rootFolderPath: '/anime' });
    });

    it('trusts TVDB\'s Anime genre from Sonarr\'s lookup, and falls back to the regular profile and folder', async () => {
      const sonarr = newShow({ genres: ['Animation', 'Anime', 'Fantasy'] });
      await send(sonarr, false);
      expect(added(sonarr.calls)).toMatchObject({ seriesType: 'anime', qualityProfileId: 6, rootFolderPath: '/tv' });
    });

    it('adds anime as a regular show when the setting is off', async () => {
      mockGetArrConfig.mockResolvedValue({ ...config, anime: { enabled: false, qualityProfileId: 8, rootFolder: '/anime' } });
      const sonarr = newShow({ genres: ['Anime'] });
      await send(sonarr, true);
      expect(added(sonarr.calls)).toMatchObject({ seriesType: 'standard', qualityProfileId: 6, rootFolderPath: '/tv' });
    });

    it('leaves a show that isn\'t anime alone', async () => {
      mockGetArrConfig.mockResolvedValue({ ...config, anime: { enabled: true, qualityProfileId: 8, rootFolder: '/anime' } });
      const sonarr = newShow({ genres: ['Animation'] });
      await send(sonarr, false);
      expect(added(sonarr.calls)).toMatchObject({ seriesType: 'standard', qualityProfileId: 6, rootFolderPath: '/tv' });
    });
  });

  it('detects anime on TMDB from Animation plus Japanese', () => {
    expect(isAnimeOnTmdb({ genres: [{ id: 16 }, { id: 10765 }], original_language: 'ja' })).toBe(true);
    expect(isAnimeOnTmdb({ genre_ids: [16], original_language: 'en' })).toBe(false);
    expect(isAnimeOnTmdb({ genres: [{ id: 18 }], original_language: 'ja' })).toBe(false);
  });

  it('reuses a series Sonarr has, and only searches for episodes without a file', async () => {
    const sonarr = fakeSonarr(existingSeries());
    const sent = await sendEpisodesToSonarr(
      1396,
      [{ seasonNumber: 1, episodeNumber: 1 }, { seasonNumber: 1, episodeNumber: 3 }],
      { factory: sonarr.factory, resolveShow, sleep },
    );

    expect(sent.alreadyInSonarr).toBe(true);
    expect(sonarr.calls.some(c => c.method === 'POST' && c.path === '/series')).toBe(false);
    expect(monitored(sonarr.calls)).toEqual({ episodeIds: [101, 103], monitored: true });
    expect(searched(sonarr.calls)).toEqual({ name: 'EpisodeSearch', episodeIds: [103] });
  });

  it('turns monitoring on for a series Sonarr has unmonitored', async () => {
    const sonarr = fakeSonarr({ ...existingSeries({ monitored: false }), 'PUT /series/9': body => ({ body }) });
    await sendEpisodesToSonarr(1396, [{ seasonNumber: 2, episodeNumber: 1 }], { factory: sonarr.factory, resolveShow, sleep });
    expect(sonarr.calls.find(c => c.path === '/series/9' && c.method === 'PUT')?.body).toMatchObject({ id: 9, monitored: true });
  });

  it('monitors the whole season for anime, since TMDB and TVDB number it differently', async () => {
    const sonarr = fakeSonarr(existingSeries({ seriesType: 'anime' }));
    const sent = await sendEpisodesToSonarr(1396, [{ seasonNumber: 2, episodeNumber: 2 }], { factory: sonarr.factory, resolveShow, sleep });
    expect(sent.wholeSeasons).toEqual([2]);
    expect(monitored(sonarr.calls)).toEqual({ episodeIds: [201, 202, 203], monitored: true });
  });

  it('monitors the whole season when Sonarr has no episode under the requested number', async () => {
    const sonarr = fakeSonarr(existingSeries());
    const sent = await sendEpisodesToSonarr(
      1396,
      [{ seasonNumber: 1, episodeNumber: 2 }, { seasonNumber: 2, episodeNumber: 9 }],
      { factory: sonarr.factory, resolveShow, sleep },
    );
    expect(sent.wholeSeasons).toEqual([2]);
    expect(sent.episodeIds).toEqual(new Map([['1:2', 102]]));
    expect(monitored(sonarr.calls)).toEqual({ episodeIds: [102, 201, 202, 203], monitored: true });
  });

  it('asks for a quality profile and root folder before touching Sonarr', async () => {
    mockGetArrConfig.mockResolvedValue({ ...config, rootFolder: null });
    const sonarr = fakeSonarr({});
    await expect(sendEpisodesToSonarr(1396, [{ seasonNumber: 1, episodeNumber: 1 }], { factory: sonarr.factory, resolveShow, sleep }))
      .rejects.toMatchObject({ kind: 'not_configured' });
    expect(sonarr.calls).toEqual([]);
  });

  it('explains a show TMDB has no TVDB id for', async () => {
    const sonarr = fakeSonarr({});
    await expect(sendEpisodesToSonarr(1396, [{ seasonNumber: 1, episodeNumber: 1 }], { factory: sonarr.factory, resolveShow: async () => ({ tvdbId: null, anime: false }), sleep }))
      .rejects.toThrow(/no TVDB id/);
  });
});

describe('approveEpisodeRequests', () => {
  const row = (id: number, season: number, ep: number, status = 'pending') => ({
    id, tmdb_id: 1396, title: `Breaking Bad - S${season}E${ep}`, status, content_type: 'episode',
    season_number: season, episode_number: ep, show_title: 'Breaking Bad',
  });

  it('matches by the air date stored on the request', async () => {
    const sonarr = fakeSonarr({
      ...existingSeries({ seriesType: 'anime' }),
      'GET /episode?seriesId=9': () => ({ body: [{ ...episode(201, 2, 1), airDate: '2009-03-08' }, { ...episode(202, 2, 2), airDate: '2009-03-15' }] }),
    });
    mockQuery.mockImplementation(async (sql: string, params: unknown[]) => {
      if (sql.includes('FROM requests r')) return { rows: [{ ...row(11, 1, 9), episode_air_date: '2009-03-15', episode_title: null }] };
      if (sql.includes('UPDATE requests')) return { rows: [{ id: params[0] }] };
      return { rows: [] };
    });

    const results = await approveEpisodeRequests([11], { factory: sonarr.factory, resolveShow, sleep });

    expect(results[0]).toEqual({ showTitle: 'Breaking Bad', tmdbId: 1396, requestIds: ['11'] });
    expect(monitored(sonarr.calls)).toEqual({ episodeIds: [202], monitored: true });
    expect(String(mockQuery.mock.calls[0][0])).toContain("to_char(r.episode_air_date, 'YYYY-MM-DD')");
  });

  it('sends the show to Sonarr and marks its requests wanted, owned by Sonarr', async () => {
    const sonarr = fakeSonarr(existingSeries());
    mockQuery.mockImplementation(async (sql: string, params: unknown[]) => {
      if (sql.includes('FROM requests r')) return { rows: [row(11, 1, 2), row(12, 1, 3)] };
      if (sql.includes('UPDATE requests')) return { rows: [{ id: params[0] }] };
      return { rows: [] };
    });

    const results = await approveEpisodeRequests(['11', '12'], { factory: sonarr.factory, resolveShow, sleep });

    expect(results).toEqual([{ showTitle: 'Breaking Bad', tmdbId: 1396, requestIds: ['11', '12'] }]);
    const updates = mockQuery.mock.calls.filter(([sql]) => String(sql).includes('UPDATE requests'));
    expect(updates.map(([, params]) => params)).toEqual([[11, '102'], [12, '103']]);
    expect(String(updates[0][0])).toContain("acquisition_provider = 'sonarr'");
    expect(String(updates[0][0])).toContain("status = 'pending'");
    expect(mockBroadcast).toHaveBeenCalledTimes(2);
    expect(mockBroadcast).toHaveBeenCalledWith('request:changed', expect.objectContaining({ requestId: '11', status: 'wanted' }));
  });

  it('keeps a refused show pending and says why', async () => {
    mockGetArrConfig.mockResolvedValue({ ...config, qualityProfileId: null });
    mockQuery.mockResolvedValue({ rows: [row(11, 1, 2)] });

    const results = await approveEpisodeRequests([11], { factory: fakeSonarr({}).factory, resolveShow, sleep });

    expect(results[0]).toMatchObject({ requestIds: [], errorKind: 'not_configured', error: expect.stringMatching(/quality profile/) });
    expect(mockQuery.mock.calls.some(([sql]) => String(sql).includes('UPDATE'))).toBe(false);
    expect(mockBroadcast).not.toHaveBeenCalled();
  });

  it('refuses requests that are not waiting for approval', async () => {
    mockQuery.mockResolvedValue({ rows: [row(11, 1, 2, 'wanted')] });
    await expect(approveEpisodeRequests([11])).rejects.toMatchObject({ code: 'not_pending', httpStatus: 409 });
  });

  it('refuses when TV does not download with Sonarr', async () => {
    mockGetDownloadProvider.mockResolvedValue('putio');
    mockQuery.mockResolvedValue({ rows: [row(11, 1, 2)] });
    await expect(approveEpisodeRequests([11])).rejects.toBeInstanceOf(EpisodeApprovalError);
  });

  it('reports unknown ids as not found', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await expect(approveEpisodeRequests([99])).rejects.toMatchObject({ code: 'not_found', httpStatus: 404 });
  });
});

describe('unmonitorDeletedSonarrRequests', () => {
  const deleted = (provider_item_id: string | null, overrides: Record<string, unknown> = {}) =>
    ({ id: 1, content_type: 'episode', acquisition_provider: 'sonarr', status: 'wanted', provider_item_id, ...overrides });

  it('unmonitors the episodes and cancels their downloads, leaving others alone', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const sonarr = fakeSonarr({
      'PUT /episode/monitor': () => ({ status: 202, body: [] }),
      'GET /queue?page=1&pageSize=1000&includeUnknownSeriesItems=false': () => ({
        body: { records: [{ id: 70, episodeId: 102, title: 'BB S01E02' }, { id: 71, episodeId: 555 }] },
      }),
      'DELETE /queue/70?removeFromClient=true&blocklist=false': () => ({ status: 200 }),
    });

    await unmonitorDeletedSonarrRequests([deleted('102')] as never, sonarr.factory);

    expect(monitored(sonarr.calls)).toEqual({ episodeIds: [102], monitored: false });
    expect(sonarr.calls.filter(c => c.method === 'DELETE').map(c => c.path)).toEqual(['/queue/70?removeFromClient=true&blocklist=false']);
  });

  it('keeps an episode monitored while another request still wants it', async () => {
    mockQuery.mockResolvedValue({ rows: [{ provider_item_id: '102' }] });
    const sonarr = fakeSonarr({});
    await unmonitorDeletedSonarrRequests([deleted('102')] as never, sonarr.factory);
    expect(sonarr.calls).toEqual([]);
  });

  it('ignores put.io, finished and whole-season rows, and never throws', async () => {
    const sonarr = fakeSonarr({});
    await expect(unmonitorDeletedSonarrRequests([
      deleted('102', { acquisition_provider: 'putio' }),
      deleted('103', { status: 'available' }),
      deleted(null),
    ] as never, sonarr.factory)).resolves.toBeUndefined();
    expect(sonarr.calls).toEqual([]);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
