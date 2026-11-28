/**
 * Franchise entries on the Related Shows shelf (tvFranchiseService).
 *
 * Trakt /related and TMDB /similar don't reliably return a show's spinoffs,
 * and TMDB has no TV collections, so a hand-picked list of families leads the
 * shelf. These tests pin the list's integrity, the ordering and dedup, the
 * per-family cache, and that a TMDB failure is never cached and never throws.
 */

const mockGetCached = jest.fn();
const mockSetCached = jest.fn();

jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../../shared/database/db', () => ({ pool: {} }));
jest.mock('../../../admin/services/apiResponseCacheService', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    getCachedResponse: (...a: unknown[]) => mockGetCached(...a),
    setCachedResponse: (...a: unknown[]) => mockSetCached(...a),
  })),
}));
jest.mock('../../../../utils/logger', () => {
  const fake = {
    warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  };
  return { __esModule: true, createServiceLogger: () => fake };
});

import {
  TV_FRANCHISES,
  FRANCHISE_CACHE_TYPE,
  MAX_FRANCHISE_SHOWS,
  findFranchise,
  orderFranchiseShows,
  mergeFranchiseFirst,
  getFranchiseShows,
} from '../tvFranchiseService';
import { tmdbGet } from '../../../../shared/tmdb/tmdbClient';

const mockTmdbGet = tmdbGet as jest.MockedFunction<typeof tmdbGet>;

const BREAKING_BAD = 1396;
const BETTER_CALL_SAUL = 60059;
const GAME_OF_THRONES = 1399;
const HOUSE_OF_THE_DRAGON = 94997;
const KNIGHT_OF_THE_SEVEN_KINGDOMS = 224372;

/** TMDB /tv/:id answers, with content ratings appended. */
const tmdbShows: Record<number, object> = {
  [GAME_OF_THRONES]: { id: GAME_OF_THRONES, name: 'Game of Thrones', first_air_date: '2011-04-17' },
  [HOUSE_OF_THE_DRAGON]: { id: HOUSE_OF_THE_DRAGON, name: 'House of the Dragon', first_air_date: '2022-08-21' },
  [KNIGHT_OF_THE_SEVEN_KINGDOMS]: { id: KNIGHT_OF_THE_SEVEN_KINGDOMS, name: 'A Knight of the Seven Kingdoms', first_air_date: '2026-01-18' },
};

function stubTmdb(failIds: number[] = []) {
  mockTmdbGet.mockImplementation((async (path: string) => {
    const id = Number(path.replace('/tv/', ''));
    if (failIds.includes(id)) throw new Error('TMDB down');
    const show = tmdbShows[id];
    if (!show) throw new Error(`unexpected path ${path}`);
    return {
      data: {
        ...show,
        content_ratings: { results: [{ iso_3166_1: 'GB', rating: '18' }, { iso_3166_1: 'US', rating: 'TV-MA' }] },
      },
    };
  }) as never);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetCached.mockResolvedValue(null);
  mockSetCached.mockResolvedValue(undefined);
});

describe('TV_FRANCHISES', () => {
  it('puts every show in at most one family', () => {
    const seen = new Map<number, string>();
    for (const f of TV_FRANCHISES) {
      for (const id of f.showIds) {
        expect([id, seen.get(id)]).toEqual([id, undefined]);
        seen.set(id, f.key);
      }
    }
  });

  it('has unique keys and at least two shows per family', () => {
    const keys = TV_FRANCHISES.map(f => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const f of TV_FRANCHISES) expect(f.showIds.length).toBeGreaterThanOrEqual(2);
  });

  it('links Breaking Bad and Better Call Saul both ways', () => {
    expect(findFranchise(BREAKING_BAD)?.key).toBe('breaking-bad');
    expect(findFranchise(BETTER_CALL_SAUL)?.key).toBe('breaking-bad');
    expect(findFranchise(123456789)).toBeNull();
  });
});

describe('orderFranchiseShows', () => {
  it('orders by first air date, undated last, and drops the current show', () => {
    const shows = [
      { id: 3, first_air_date: '' },
      { id: 2, first_air_date: '2022-01-01' },
      { id: 1, first_air_date: '2011-01-01' },
      { id: 9, first_air_date: '2015-01-01' },
    ];
    expect(orderFranchiseShows(shows, 9).map(s => s.id)).toEqual([1, 2, 3]);
  });

  it(`caps at ${MAX_FRANCHISE_SHOWS}`, () => {
    const shows = Array.from({ length: 15 }, (_, i) => ({ id: i + 1, first_air_date: `20${10 + i}-01-01` }));
    const ordered = orderFranchiseShows(shows, 999);
    expect(ordered).toHaveLength(MAX_FRANCHISE_SHOWS);
    expect(ordered[0].id).toBe(1);
  });
});

describe('mergeFranchiseFirst', () => {
  it('leads with franchise shows and drops duplicates and the current show', () => {
    const merged = mergeFranchiseFirst(
      [{ id: 2 }, { id: 3 }],
      [{ id: 3 }, { id: 1 }, { id: 4 }],
      1,
    );
    expect(merged.map(s => s.id)).toEqual([2, 3, 4]);
  });
});

describe('getFranchiseShows', () => {
  it('returns [] for a show in no family without touching the cache or TMDB', async () => {
    expect(await getFranchiseShows(123456789, 'key')).toEqual([]);
    expect(mockGetCached).not.toHaveBeenCalled();
    expect(mockTmdbGet).not.toHaveBeenCalled();
  });

  it('returns [] without an API key', async () => {
    expect(await getFranchiseShows(HOUSE_OF_THE_DRAGON, null)).toEqual([]);
    expect(mockTmdbGet).not.toHaveBeenCalled();
  });

  it('fetches every member, caches the family once, and returns the others in air order', async () => {
    stubTmdb();
    const shows = await getFranchiseShows(HOUSE_OF_THE_DRAGON, 'key');

    expect(shows.map(s => s.id)).toEqual([GAME_OF_THRONES, KNIGHT_OF_THE_SEVEN_KINGDOMS]);
    expect(shows[0].content_rating).toBe('TV-MA');
    expect(shows[0]).not.toHaveProperty('content_ratings');

    expect(mockSetCached).toHaveBeenCalledTimes(1);
    const [type, cached, key] = mockSetCached.mock.calls[0];
    expect(type).toBe(FRANCHISE_CACHE_TYPE);
    expect(key).toBe('game-of-thrones');
    // The whole family is cached, current show included, so siblings share it.
    expect((cached as Array<{ id: number }>).map(s => s.id).sort()).toEqual(
      [GAME_OF_THRONES, HOUSE_OF_THE_DRAGON, KNIGHT_OF_THE_SEVEN_KINGDOMS].sort(),
    );
  });

  it('serves a sibling from the shared family cache', async () => {
    mockGetCached.mockResolvedValue(Object.values(tmdbShows));
    const shows = await getFranchiseShows(GAME_OF_THRONES, 'key');

    expect(mockGetCached).toHaveBeenCalledWith(FRANCHISE_CACHE_TYPE, 'game-of-thrones');
    expect(shows.map(s => s.id)).toEqual([HOUSE_OF_THE_DRAGON, KNIGHT_OF_THE_SEVEN_KINGDOMS]);
    expect(mockTmdbGet).not.toHaveBeenCalled();
  });

  it('serves a partial family when a member fails, but does not cache it', async () => {
    stubTmdb([KNIGHT_OF_THE_SEVEN_KINGDOMS]);
    const shows = await getFranchiseShows(HOUSE_OF_THE_DRAGON, 'key');

    expect(shows.map(s => s.id)).toEqual([GAME_OF_THRONES]);
    expect(mockSetCached).not.toHaveBeenCalled();
  });

  it('returns [] when the cache read throws', async () => {
    mockGetCached.mockRejectedValue(new Error('db down'));
    expect(await getFranchiseShows(HOUSE_OF_THE_DRAGON, 'key')).toEqual([]);
  });
});
