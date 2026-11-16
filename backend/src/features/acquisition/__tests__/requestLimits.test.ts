/**
 * Weekly request limits (PLX-291): who is limited, what counts, and what a
 * failed read does. The database is a fake that answers by query shape.
 */
jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));

const mockQuery = jest.fn();
jest.mock('../../../shared/database/db', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));

const mockGetSetting = jest.fn();
jest.mock('../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: (...args: unknown[]) => mockGetSetting(...args) },
}));

import {
  assertWithinRequestLimit,
  getRequestLimitStatus,
  parseLimit,
  RequestLimitError,
  seasonsInEpisodeRequest,
} from '../requestLimits';

interface World {
  user?: { is_admin?: boolean; override?: number | null };
  defaults?: { request_limit_movies_weekly?: string; request_limit_tv_weekly?: string };
  movies?: { used: number; oldest: string | null };
  seasons?: Array<{ tmdb_id: number; season_number: number; newest: string }>;
}

function setWorld(world: World) {
  mockQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM users')) {
      return { rows: world.user ? [{ is_admin: false, override: null, ...world.user }] : [] };
    }
    if (sql.includes("COALESCE(content_type, 'movie')")) {
      return { rows: [world.movies ?? { used: 0, oldest: null }] };
    }
    if (sql.includes("content_type = 'episode'")) {
      return { rows: world.seasons ?? [] };
    }
    throw new Error(`unexpected query: ${sql}`);
  });
  mockGetSetting.mockImplementation(async (key: string) => {
    const value = world.defaults?.[key as keyof NonNullable<World['defaults']>];
    return value === undefined ? null : { key, value };
  });
}

beforeEach(() => {
  mockQuery.mockReset();
  mockGetSetting.mockReset();
});

describe('parseLimit', () => {
  it('reads whole numbers above 0 and treats everything else as no limit', () => {
    expect(parseLimit('3')).toBe(3);
    expect(parseLimit(5)).toBe(5);
    expect(parseLimit('0')).toBeNull();
    expect(parseLimit('')).toBeNull();
    expect(parseLimit('abc')).toBeNull();
    expect(parseLimit('2.5')).toBeNull();
    expect(parseLimit(-1)).toBeNull();
    expect(parseLimit(null)).toBeNull();
  });
});

describe('movie limit', () => {
  it('allows a request under the default limit', async () => {
    setWorld({ user: {}, defaults: { request_limit_movies_weekly: '3' }, movies: { used: 2, oldest: '2026-11-12T10:00:00Z' } });
    await expect(assertWithinRequestLimit(7, 'movie')).resolves.toBeUndefined();
  });

  it('refuses the request that would go over, and says when the oldest frees up', async () => {
    setWorld({ user: {}, defaults: { request_limit_movies_weekly: '3' }, movies: { used: 3, oldest: '2026-11-12T10:00:00Z' } });
    const error = await assertWithinRequestLimit(7, 'movie').catch(e => e);
    expect(error).toBeInstanceOf(RequestLimitError);
    expect(error.httpStatus).toBe(409);
    expect(error.toBody()).toMatchObject({
      code: 'request_limit_reached',
      requestLimit: { kind: 'movie', limit: 3, used: 3, remaining: 0, resetsAt: '2026-11-19T10:00:00.000Z' },
    });
    expect(error.message).toMatch(/all 3 of your movie requests/);
  });

  it('never limits admins and does not count their requests', async () => {
    setWorld({ user: { is_admin: true }, defaults: { request_limit_movies_weekly: '1' }, movies: { used: 50, oldest: null } });
    await expect(assertWithinRequestLimit(1, 'movie')).resolves.toBeUndefined();
    const status = await getRequestLimitStatus(1, 'movie');
    expect(status).toMatchObject({ limit: null, exempt: true, used: 0 });
    expect(mockQuery).not.toHaveBeenCalledWith(expect.stringContaining('FROM requests'), expect.anything());
  });

  it('a per-person override beats the default, and 0 there means no limit', async () => {
    setWorld({ user: { override: 1 }, defaults: { request_limit_movies_weekly: '10' }, movies: { used: 1, oldest: '2026-11-15T00:00:00Z' } });
    await expect(assertWithinRequestLimit(7, 'movie')).rejects.toBeInstanceOf(RequestLimitError);

    setWorld({ user: { override: 0 }, defaults: { request_limit_movies_weekly: '1' }, movies: { used: 9, oldest: null } });
    await expect(assertWithinRequestLimit(7, 'movie')).resolves.toBeUndefined();
  });

  it('a default of 0 means no limit', async () => {
    setWorld({ user: {}, defaults: { request_limit_movies_weekly: '0' }, movies: { used: 99, oldest: null } });
    await expect(assertWithinRequestLimit(7, 'movie')).resolves.toBeUndefined();
  });

  it('counts only non-declined movie requests from the last 7 days', async () => {
    setWorld({ user: {}, defaults: { request_limit_movies_weekly: '3' }, movies: { used: 0, oldest: null } });
    await getRequestLimitStatus(7, 'movie');
    const sql = mockQuery.mock.calls.map(c => c[0] as string).find(q => q.includes('FROM requests'))!;
    expect(sql).toContain("status IS DISTINCT FROM 'rejected'");
    expect(sql).toContain("INTERVAL '7 days'");
  });

  it('fails open when the limit cannot be read', async () => {
    mockQuery.mockRejectedValue(new Error('db down'));
    await expect(assertWithinRequestLimit(7, 'movie')).resolves.toBeUndefined();
    await expect(getRequestLimitStatus(7, 'movie')).resolves.toMatchObject({ limit: null, remaining: null });
  });
});

describe('TV limit (seasons)', () => {
  const counted = [
    { tmdb_id: 1399, season_number: 1, newest: '2026-11-14T12:00:00Z' },
    { tmdb_id: 1399, season_number: 2, newest: '2026-11-10T12:00:00Z' },
  ];

  it('more episodes of a season already counted cost nothing', async () => {
    setWorld({ user: {}, defaults: { request_limit_tv_weekly: '2' }, seasons: counted });
    await expect(assertWithinRequestLimit(7, 'tv', [{ tmdbId: 1399, season: 1 }])).resolves.toBeUndefined();
  });

  it('a new season over the limit is refused', async () => {
    setWorld({ user: {}, defaults: { request_limit_tv_weekly: '2' }, seasons: counted });
    const error = await assertWithinRequestLimit(7, 'tv', [{ tmdbId: 1399, season: 3 }]).catch(e => e);
    expect(error).toBeInstanceOf(RequestLimitError);
    // The season whose newest request is oldest leaves the window first.
    expect(error.status).toMatchObject({ kind: 'tv', used: 2, remaining: 0, resetsAt: '2026-11-17T12:00:00.000Z' });
  });

  it('a request for several new seasons needs room for all of them', async () => {
    setWorld({ user: {}, defaults: { request_limit_tv_weekly: '3' }, seasons: [counted[0]] });
    await expect(assertWithinRequestLimit(7, 'tv', [{ tmdbId: 1399, season: 2 }, { tmdbId: 1399, season: 3 }])).resolves.toBeUndefined();
    const error = await assertWithinRequestLimit(7, 'tv', [
      { tmdbId: 1399, season: 2 }, { tmdbId: 1399, season: 3 }, { tmdbId: 1399, season: 4 },
    ]).catch(e => e);
    expect(error).toBeInstanceOf(RequestLimitError);
    expect(error.message).toMatch(/more seasons than you have left this week \(2 of 3\)/);
  });
});

describe('seasonsInEpisodeRequest', () => {
  it('keeps seasons that ask for at least one episode', () => {
    expect(seasonsInEpisodeRequest(1399, { '1': [1, 2], '2': [], x: [1], '3': 'all' })).toEqual([{ tmdbId: 1399, season: 1 }]);
    expect(seasonsInEpisodeRequest(1399, undefined)).toEqual([]);
  });
});
