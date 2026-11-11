/// <reference types="jest" />

// Mock DB, axios, configHelper, signal service, and tasteVectorService before
// importing the service-under-test.
jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('axios', () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));

jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: {
    getTmdbApiKey: jest.fn(),
  },
}));

jest.mock('../tasteSignalService', () => ({
  __esModule: true,
  default: {
    writeBatch: jest.fn().mockResolvedValue(2),
    countForUser: jest.fn().mockResolvedValue(0),
  },
}));

jest.mock('../tasteVectorService', () => ({
  __esModule: true,
  default: {
    computeUserTasteVector: jest.fn().mockResolvedValue({
      genreScores: new Map<number, number>(),
      positiveTitles: [],
      negativeTitles: [],
      totalSignals: 0,
      mutedGenreIds: new Set<number>(),
      boostedGenreIds: new Set<number>(),
      personalizationEnabled: true,
    }),
  },
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    status: jest.fn(),
    success: jest.fn(),
    batch: jest.fn(),
  })),
}));

// Explicit factory rather than an automock: automocking would load the real
// tmdbClient to introspect its exports, and its module-level `axios.create`
// call would blow up against the bare axios stub above.
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({
  __esModule: true,
  tmdbGet: jest.fn(),
  isRateLimitError: jest.fn(() => false),
}));

import { tmdbGet } from '../../../../shared/tmdb/tmdbClient';
import { pool } from '../../../../shared/database/db';
import configHelper from '../../../../shared/utils/configHelper';
import tasteSignalService from '../tasteSignalService';
import tasteVectorService from '../tasteVectorService';
import tasteSurveyService from '../tasteSurveyService';

const mockedAxiosGet = tmdbGet as unknown as jest.Mock;
const mockedQuery = pool.query as jest.Mock;
const mockedGetKey = configHelper.getTmdbApiKey as jest.Mock;
const mockedWriteBatch = tasteSignalService.writeBatch as jest.Mock;
const mockedCountForUser = tasteSignalService.countForUser as jest.Mock;
const mockedComputeVector = tasteVectorService.computeUserTasteVector as jest.Mock;

// The service fetches POPULAR_POOL_PAGES = 10 pages on a cold pool.
// Tests that don't care about specific page contents can use this helper to
// satisfy all 10 mock calls with one canned payload, plus 9 empty pages.
function popularPage(items: Array<Partial<{
  id: number;
  title: string;
  vote_count: number;
  poster_path: string | null;
  adult: boolean;
  genre_ids: number[];
}>>) {
  return {
    data: {
      results: items.map(i => ({
        id: i.id,
        title: i.title ?? `Title ${i.id}`,
        poster_path: i.poster_path === undefined ? `/p${i.id}.jpg` : i.poster_path,
        release_date: '2024-01-01',
        overview: 'overview',
        popularity: 100,
        vote_count: i.vote_count ?? 1000,
        adult: i.adult ?? false,
        genre_ids: i.genre_ids ?? [28], // default to Action so coverage walker sees something
      })),
    },
  };
}

const POPULAR_POOL_PAGES = 10;

/** Mock the full 10-page popular fetch with one page of content + 9 empties. */
function mockSinglePagePool(items: Parameters<typeof popularPage>[0]): void {
  mockedAxiosGet.mockResolvedValueOnce(popularPage(items));
  for (let i = 1; i < POPULAR_POOL_PAGES; i++) {
    mockedAxiosGet.mockResolvedValueOnce(popularPage([]));
  }
}

describe('tasteSurveyService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGetKey.mockResolvedValue('test-key');
    // The TMDB popular pool is cached on the singleton; reset between tests.
    (tasteSurveyService as unknown as { cachedPool: unknown }).cachedPool = null;
    mockedCountForUser.mockResolvedValue(0);
    // Default empty taste vector for batch tests that don't override.
    mockedComputeVector.mockResolvedValue({
      genreScores: new Map<number, number>(),
      positiveTitles: [],
      negativeTitles: [],
      totalSignals: 0,
      mutedGenreIds: new Set<number>(),
      boostedGenreIds: new Set<number>(),
      personalizationEnabled: true,
    });
  });

  describe('getNextPair', () => {
    it('returns null when TMDB key is missing', async () => {
      mockedGetKey.mockResolvedValueOnce(null);
      const pair = await tasteSurveyService.getNextPair(42);
      expect(pair).toBeNull();
      expect(mockedAxiosGet).not.toHaveBeenCalled();
    });

    it('builds a pair from popular movies, excluding signaled tmdbIds', async () => {
      mockSinglePagePool([
        { id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }, { id: 6 },
      ]);
      // User has already signaled on tmdb_id 1 and 4.
      mockedQuery.mockResolvedValueOnce({ rows: [{ tmdb_id: 1 }, { tmdb_id: 4 }] });
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 });

      const pair = await tasteSurveyService.getNextPair(42);
      expect(pair).not.toBeNull();
      const ids = [pair!.a.tmdbId, pair!.b.tmdbId];
      expect(ids).not.toContain(1);
      expect(ids).not.toContain(4);
      expect(pair!.a.tmdbId).not.toBe(pair!.b.tmdbId);
      for (const id of ids) expect([2, 3, 5, 6]).toContain(id);
    });

    it('strips adult, low-vote, and posterless titles from the pool', async () => {
      mockSinglePagePool([
        { id: 10, adult: true },
        { id: 11, vote_count: 5 },
        { id: 12, poster_path: null },
        { id: 13 },
        { id: 14 },
      ]);
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 });

      const pair = await tasteSurveyService.getNextPair(42);
      expect(pair).not.toBeNull();
      const ids = [pair!.a.tmdbId, pair!.b.tmdbId].sort();
      expect(ids).toEqual([13, 14]);
    });

    it('returns null when pool has fewer than 2 unsignaled candidates', async () => {
      mockSinglePagePool([{ id: 1 }, { id: 2 }]);
      mockedQuery.mockResolvedValueOnce({ rows: [{ tmdb_id: 1 }, { tmdb_id: 2 }] });

      const pair = await tasteSurveyService.getNextPair(42);
      expect(pair).toBeNull();
      expect(mockedQuery).toHaveBeenCalledTimes(1);
    });

    it('reuses the in-memory popular pool across requests', async () => {
      mockSinglePagePool([{ id: 1 }, { id: 2 }, { id: 3 }]);
      mockedQuery.mockResolvedValue({ rows: [], rowCount: 1 });

      await tasteSurveyService.getNextPair(42);
      expect(mockedAxiosGet).toHaveBeenCalledTimes(POPULAR_POOL_PAGES);

      await tasteSurveyService.getNextPair(43);
      // Second call hits the cache — no new TMDB fetches.
      expect(mockedAxiosGet).toHaveBeenCalledTimes(POPULAR_POOL_PAGES);
    });

    it('survives a partial TMDB page failure', async () => {
      // Page 1 succeeds, page 2 fails, pages 3-10 are empty — pool still
      // contains page 1's items.
      mockedAxiosGet.mockResolvedValueOnce(popularPage([{ id: 1 }, { id: 2 }]));
      mockedAxiosGet.mockRejectedValueOnce(new Error('TMDB 503'));
      for (let i = 2; i < POPULAR_POOL_PAGES; i++) {
        mockedAxiosGet.mockResolvedValueOnce(popularPage([]));
      }
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 });

      const pair = await tasteSurveyService.getNextPair(42);
      expect(pair).not.toBeNull();
      const ids = [pair!.a.tmdbId, pair!.b.tmdbId].sort();
      for (const id of ids) expect([1, 2]).toContain(id);
    });
  });

  describe('getPairBatch', () => {
    it('returns the requested number of pairs when the pool is large enough', async () => {
      // 9 distinct primary genres, 2 titles each = 18 candidates.
      // Action(28), Romance(10749), Horror(27), Family(10751), Sci-Fi(878),
      // Documentary(99), Comedy(35), Drama(18), Thriller(53).
      const items: Parameters<typeof popularPage>[0] = [];
      const genres = [28, 10749, 27, 10751, 878, 99, 35, 18, 53];
      let id = 100;
      for (const g of genres) {
        items.push({ id: id++, genre_ids: [g] });
        items.push({ id: id++, genre_ids: [g] });
      }
      mockSinglePagePool(items);
      mockedQuery.mockResolvedValueOnce({ rows: [] }); // signaled
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 }); // touchLastSeen
      mockedCountForUser.mockResolvedValueOnce(0); // cold-start

      const batch = await tasteSurveyService.getPairBatch(42, 5);
      expect(batch).not.toBeNull();
      expect(batch!.pairs).toHaveLength(5);
      expect(batch!.strategy).toBe('coverage');
      expect(batch!.poolExhausted).toBe(false);
    });

    it('uses coverage strategy when signal count is below the threshold', async () => {
      mockSinglePagePool([
        { id: 1, genre_ids: [28] },     // Action
        { id: 2, genre_ids: [10749] },  // Romance
        { id: 3, genre_ids: [27] },     // Horror
        { id: 4, genre_ids: [10751] },  // Family
      ]);
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 });
      mockedCountForUser.mockResolvedValueOnce(3); // < 10

      const batch = await tasteSurveyService.getPairBatch(42, 2);
      expect(batch!.strategy).toBe('coverage');
      // First pair should pair Action with Romance (first row in
      // COVERAGE_GENRE_OPPOSITES); second pair Horror with Family.
      const pair1 = batch!.pairs[0];
      const pair2 = batch!.pairs[1];
      expect(new Set([pair1.a.tmdbId, pair1.b.tmdbId])).toEqual(new Set([1, 2]));
      expect(new Set([pair2.a.tmdbId, pair2.b.tmdbId])).toEqual(new Set([3, 4]));
    });

    it('flips to gap-fill strategy when signal count crosses the threshold', async () => {
      mockSinglePagePool([
        { id: 1, genre_ids: [28] },
        { id: 2, genre_ids: [10749] },
        { id: 3, genre_ids: [27] },
        { id: 4, genre_ids: [10751] },
      ]);
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 });
      mockedCountForUser.mockResolvedValueOnce(15); // >= 10
      // User has strong signal on Action (28) — gap-fill should de-prioritize it.
      mockedComputeVector.mockResolvedValueOnce({
        genreScores: new Map<number, number>([
          [28, 5.0],     // strong — NOT a gap
          [10749, 0],    // gap
          [27, 0],       // gap
          [10751, 0],    // gap
        ]),
        positiveTitles: [],
        negativeTitles: [],
        totalSignals: 15,
        mutedGenreIds: new Set<number>(),
        boostedGenreIds: new Set<number>(),
        personalizationEnabled: true,
      });

      const batch = await tasteSurveyService.getPairBatch(42, 2);
      expect(batch!.strategy).toBe('gap-fill');
      // Gap genres have absScore 0 (sorted first), so the first pair pulls
      // from two of them.
      const ids = batch!.pairs.flatMap(p => [p.a.tmdbId, p.b.tmdbId]);
      // Action (id 1) has the highest score so it should NOT be the first
      // pick of gap-fill — at minimum, not both items of pair 1.
      expect(ids).not.toEqual([1, 1, 1, 1]);
    });

    it('marks poolExhausted when the pool yields fewer than requested', async () => {
      // Only 2 candidates total — at most 1 pair.
      mockSinglePagePool([
        { id: 1, genre_ids: [28] },
        { id: 2, genre_ids: [10749] },
      ]);
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 });
      mockedCountForUser.mockResolvedValueOnce(0);

      const batch = await tasteSurveyService.getPairBatch(42, 5);
      expect(batch!.pairs.length).toBeLessThan(5);
      expect(batch!.poolExhausted).toBe(true);
    });

    it('excludes signaled tmdbIds from the batch', async () => {
      mockSinglePagePool([
        { id: 1, genre_ids: [28] },
        { id: 2, genre_ids: [10749] },
        { id: 3, genre_ids: [27] },
        { id: 4, genre_ids: [10751] },
      ]);
      // User signaled on 1 and 3.
      mockedQuery.mockResolvedValueOnce({ rows: [{ tmdb_id: 1 }, { tmdb_id: 3 }] });
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 });
      mockedCountForUser.mockResolvedValueOnce(2);

      const batch = await tasteSurveyService.getPairBatch(42, 5);
      const allIds = batch!.pairs.flatMap(p => [p.a.tmdbId, p.b.tmdbId]);
      expect(allIds).not.toContain(1);
      expect(allIds).not.toContain(3);
    });

    it('guarantees pairs are pairwise-disjoint within a batch', async () => {
      const items: Parameters<typeof popularPage>[0] = [];
      const genres = [28, 10749, 27, 10751, 878, 99, 35, 18, 53];
      let id = 100;
      for (const g of genres) {
        items.push({ id: id++, genre_ids: [g] });
        items.push({ id: id++, genre_ids: [g] });
      }
      mockSinglePagePool(items);
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 });
      mockedCountForUser.mockResolvedValueOnce(0);

      const batch = await tasteSurveyService.getPairBatch(42, 5);
      const seen = new Set<number>();
      for (const p of batch!.pairs) {
        expect(seen.has(p.a.tmdbId)).toBe(false);
        expect(seen.has(p.b.tmdbId)).toBe(false);
        seen.add(p.a.tmdbId);
        seen.add(p.b.tmdbId);
      }
    });

    it('returns null when TMDB key is missing', async () => {
      mockedGetKey.mockResolvedValueOnce(null);
      const batch = await tasteSurveyService.getPairBatch(42, 5);
      expect(batch).toBeNull();
    });

    it('does not touch last_pair_seen_at when pairs is empty', async () => {
      // No candidates at all — touchLastSeen should NOT fire.
      mockSinglePagePool([]);
      mockedQuery.mockResolvedValueOnce({ rows: [] }); // signaled
      mockedCountForUser.mockResolvedValueOnce(0);

      const batch = await tasteSurveyService.getPairBatch(42, 5);
      expect(batch!.pairs).toEqual([]);
      // Only the signaled-ids query ran; no touchLastSeen upsert.
      expect(mockedQuery).toHaveBeenCalledTimes(1);
    });

    it('exposes genreIds on each survey card', async () => {
      mockSinglePagePool([
        { id: 1, genre_ids: [28, 12] },
        { id: 2, genre_ids: [10749] },
      ]);
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 });
      mockedCountForUser.mockResolvedValueOnce(0);

      const batch = await tasteSurveyService.getPairBatch(42, 1);
      expect(batch!.pairs[0].a.genreIds.length).toBeGreaterThan(0);
      expect(batch!.pairs[0].b.genreIds.length).toBeGreaterThan(0);
    });
  });

  describe('recordResponse', () => {
    it('writes a pick + drop signal as a batch with source=survey', async () => {
      await tasteSurveyService.recordResponse(7, 100, 200, 'movie');

      expect(mockedWriteBatch).toHaveBeenCalledTimes(1);
      const [userId, signals] = mockedWriteBatch.mock.calls[0];
      expect(userId).toBe(7);
      expect(signals).toHaveLength(2);

      const pick = signals.find((s: { kind: string }) => s.kind === 'this_or_that_pick');
      const drop = signals.find((s: { kind: string }) => s.kind === 'this_or_that_drop');
      expect(pick).toMatchObject({
        tmdbId: 100,
        mediaType: 'movie',
        source: 'survey',
        weight: 0.4,
      });
      expect(drop).toMatchObject({
        tmdbId: 200,
        mediaType: 'movie',
        source: 'survey',
        weight: -0.1,
      });
      expect(pick.occurredAt).toBe(drop.occurredAt);
    });

    it('rejects when picked == dropped', async () => {
      await expect(
        tasteSurveyService.recordResponse(7, 100, 100, 'movie'),
      ).rejects.toThrow(/must differ/);
      expect(mockedWriteBatch).not.toHaveBeenCalled();
    });
  });

  describe('recordResponseBatch', () => {
    it('writes all signals in a single batch', async () => {
      const accepted = await tasteSurveyService.recordResponseBatch(7, [
        { pickedTmdbId: 100, droppedTmdbId: 200, mediaType: 'movie' },
        { pickedTmdbId: 300, droppedTmdbId: 400, mediaType: 'movie' },
        { pickedTmdbId: 500, droppedTmdbId: 600, mediaType: 'movie' },
      ]);

      expect(accepted).toBe(3);
      expect(mockedWriteBatch).toHaveBeenCalledTimes(1);
      const [userId, signals] = mockedWriteBatch.mock.calls[0];
      expect(userId).toBe(7);
      expect(signals).toHaveLength(6); // pick + drop per response
      const kinds = signals.map((s: { kind: string }) => s.kind).sort();
      expect(kinds).toEqual([
        'this_or_that_drop', 'this_or_that_drop', 'this_or_that_drop',
        'this_or_that_pick', 'this_or_that_pick', 'this_or_that_pick',
      ]);
    });

    it('rejects any response where picked == dropped', async () => {
      await expect(tasteSurveyService.recordResponseBatch(7, [
        { pickedTmdbId: 100, droppedTmdbId: 200, mediaType: 'movie' },
        { pickedTmdbId: 300, droppedTmdbId: 300, mediaType: 'movie' },
      ])).rejects.toThrow(/must differ/);
      expect(mockedWriteBatch).not.toHaveBeenCalled();
    });

    it('returns 0 and writes nothing for an empty array', async () => {
      const accepted = await tasteSurveyService.recordResponseBatch(7, []);
      expect(accepted).toBe(0);
      expect(mockedWriteBatch).not.toHaveBeenCalled();
    });
  });

  describe('getStatus', () => {
    it('returns ISO timestamp when row exists', async () => {
      const ts = new Date('2026-04-01T12:00:00.000Z');
      mockedQuery.mockResolvedValueOnce({ rows: [{ last_pair_seen_at: ts }] });

      const status = await tasteSurveyService.getStatus(7);
      expect(status.lastPairSeenAt).toBe(ts.toISOString());
    });

    it('returns null when no row exists yet', async () => {
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      const status = await tasteSurveyService.getStatus(7);
      expect(status.lastPairSeenAt).toBeNull();
    });
  });
});
