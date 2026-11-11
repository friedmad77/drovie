/// <reference types="jest" />

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(),
    debug: jest.fn(), status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  })),
}));

import { pool } from '../../../../shared/database/db';
import tasteVectorService from '../tasteVectorService';
import { TASTE_HALF_LIFE_DAYS } from '../../types';

const mockedQuery = pool.query as jest.Mock;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(Date.now() - n * MS_PER_DAY);

describe('tasteVectorService.computeUserTasteVector', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns an empty-ish vector for a user with no signals', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [] })  // signals
      .mockResolvedValueOnce({ rows: [] }); // prefs

    const v = await tasteVectorService.computeUserTasteVector(1);
    expect(v.totalSignals).toBe(0);
    expect(v.positiveTitles).toEqual([]);
    expect(v.genreScores.size).toBe(0);
    expect(v.personalizationEnabled).toBe(true); // default when no row
  });

  it('aggregates positive title weights with recency decay', async () => {
    mockedQuery
      .mockResolvedValueOnce({
        rows: [
          { tmdb_id: 100, media_type: 'movie', kind: 'like',     weight: '1.000', occurred_at: daysAgo(0) },
          { tmdb_id: 200, media_type: 'movie', kind: 'watched',  weight: '0.400', occurred_at: daysAgo(TASTE_HALF_LIFE_DAYS) },
          { tmdb_id: 300, media_type: 'movie', kind: 'dislike',  weight: '-1.000', occurred_at: daysAgo(0) },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })   // prefs
      .mockResolvedValueOnce({ rows: [] });  // tmdb cache

    const v = await tasteVectorService.computeUserTasteVector(1);

    expect(v.totalSignals).toBe(3);
    // Title 100: fresh +1.0, title 200: half-life-old → 0.4 × 0.5 = 0.2
    // Title 300 is negative — not in positiveTitles.
    expect(v.positiveTitles).toHaveLength(2);
    expect(v.positiveTitles[0]).toMatchObject({ tmdbId: 100, kinds: ['like'] });
    expect(v.positiveTitles[0].weight).toBeCloseTo(1.0, 2);
    expect(v.positiveTitles[1]).toMatchObject({ tmdbId: 200, kinds: ['watched'] });
    expect(v.positiveTitles[1].weight).toBeCloseTo(0.2, 2);
    // Title 300 (dislike) lands in negativeTitles.
    expect(v.negativeTitles).toHaveLength(1);
    expect(v.negativeTitles[0]).toMatchObject({ tmdbId: 300, kinds: ['dislike'] });
    expect(v.negativeTitles[0].weight).toBeCloseTo(-1.0, 2);
  });

  it('sums multiple signals on the same title before decay', async () => {
    mockedQuery
      .mockResolvedValueOnce({
        rows: [
          { tmdb_id: 100, media_type: 'movie', kind: 'requested', weight: '0.600', occurred_at: daysAgo(0) },
          { tmdb_id: 100, media_type: 'movie', kind: 'watched',   weight: '0.400', occurred_at: daysAgo(0) },
          { tmdb_id: 100, media_type: 'movie', kind: 'like',      weight: '1.000', occurred_at: daysAgo(0) },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const v = await tasteVectorService.computeUserTasteVector(1);
    expect(v.positiveTitles).toHaveLength(1);
    expect(v.positiveTitles[0].weight).toBeCloseTo(2.0, 2);
    // All three signal kinds contributed — recorded on the seed so shelf
    // generators can pick it for either "watched" or "requested" framing.
    expect(new Set(v.positiveTitles[0].kinds)).toEqual(new Set(['requested', 'watched', 'like']));
  });

  it('reads muted/boosted/enabled from preferences', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ muted_genre_ids: [27, 53], boosted_genre_ids: [878], personalization_enabled: false }],
      });

    const v = await tasteVectorService.computeUserTasteVector(1);
    expect(v.mutedGenreIds.has(27)).toBe(true);
    expect(v.mutedGenreIds.has(53)).toBe(true);
    expect(v.boostedGenreIds.has(878)).toBe(true);
    expect(v.personalizationEnabled).toBe(false);
  });

  it('builds genre scores from cached TMDB metadata', async () => {
    mockedQuery
      .mockResolvedValueOnce({
        rows: [
          { tmdb_id: 100, media_type: 'movie', kind: 'like', weight: '1.000', occurred_at: daysAgo(0) },
          { tmdb_id: 200, media_type: 'movie', kind: 'like', weight: '1.000', occurred_at: daysAgo(0) },
        ],
      })
      .mockResolvedValueOnce({ rows: [] }) // prefs
      .mockResolvedValueOnce({
        rows: [
          { cache_key: 'tmdb_movie_details_100', response_data: { genres: [{ id: 28 }, { id: 878 }] } },
          { cache_key: 'tmdb_movie_details_200', response_data: { genres: [{ id: 28 }] } },
        ],
      });

    const v = await tasteVectorService.computeUserTasteVector(1);
    expect(v.genreScores.get(28)).toBeCloseTo(2.0, 2); // both titles
    expect(v.genreScores.get(878)).toBeCloseTo(1.0, 2); // just title 100
  });

  it('builds genre scores from cached TV show metadata', async () => {
    mockedQuery
      .mockResolvedValueOnce({
        rows: [
          { tmdb_id: 500, media_type: 'tv', kind: 'watched', weight: '0.400', occurred_at: daysAgo(0) },
          { tmdb_id: 600, media_type: 'tv', kind: 'like',    weight: '1.000', occurred_at: daysAgo(0) },
        ],
      })
      .mockResolvedValueOnce({ rows: [] }) // prefs
      // No movie signals → addMovieGenreScores returns before querying.
      .mockResolvedValueOnce({
        // TV cache: enriched_data blob carries the full TMDB show payload
        // spread at the top level, including `genres`.
        rows: [
          { tmdb_id: 500, enriched_data: { genres: [{ id: 10759 }, { id: 18 }] } },
          { tmdb_id: 600, enriched_data: { genres: [{ id: 10759 }] } },
        ],
      });

    const v = await tasteVectorService.computeUserTasteVector(1);
    // 10759 (Action & Adventure) appears on both → 0.4 + 1.0 = 1.4
    expect(v.genreScores.get(10759)).toBeCloseTo(1.4, 2);
    // 18 (Drama) only on the 0.4-weighted show
    expect(v.genreScores.get(18)).toBeCloseTo(0.4, 2);
  });

  it('mixes movie and TV signals into the same genre score map', async () => {
    mockedQuery
      .mockResolvedValueOnce({
        rows: [
          { tmdb_id: 100, media_type: 'movie', kind: 'like',    weight: '1.000', occurred_at: daysAgo(0) },
          { tmdb_id: 500, media_type: 'tv',    kind: 'watched', weight: '0.400', occurred_at: daysAgo(0) },
        ],
      })
      .mockResolvedValueOnce({ rows: [] }) // prefs
      .mockResolvedValueOnce({
        rows: [{ cache_key: 'tmdb_movie_details_100', response_data: { genres: [{ id: 28 }] } }],
      })
      .mockResolvedValueOnce({
        rows: [{ tmdb_id: 500, enriched_data: { genres: [{ id: 10759 }] } }],
      });

    const v = await tasteVectorService.computeUserTasteVector(1);
    // Movie genre 28 from the like (+1.0) and TV genre 10759 from the
    // watched (+0.4) coexist in the same Map, different keys.
    expect(v.genreScores.get(28)).toBeCloseTo(1.0, 2);
    expect(v.genreScores.get(10759)).toBeCloseTo(0.4, 2);
  });

  it('zeroes out muted genres and boosts boosted ones', async () => {
    mockedQuery
      .mockResolvedValueOnce({
        rows: [{ tmdb_id: 100, media_type: 'movie', kind: 'like', weight: '1.000', occurred_at: daysAgo(0) }],
      })
      .mockResolvedValueOnce({
        rows: [{ muted_genre_ids: [27], boosted_genre_ids: [28], personalization_enabled: true }],
      })
      .mockResolvedValueOnce({
        rows: [{ cache_key: 'tmdb_movie_details_100', response_data: { genres: [{ id: 28 }, { id: 27 }] } }],
      });

    const v = await tasteVectorService.computeUserTasteVector(1);
    expect(v.genreScores.has(27)).toBe(false);   // muted
    expect(v.genreScores.get(28)).toBeCloseTo(1.5, 2); // boosted ×1.5
  });

  it('caps positiveTitles at the default (10) when no override is passed', async () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({
      tmdb_id: 1000 + i,
      media_type: 'movie' as const,
      kind: 'like' as const,
      // Strictly-decreasing weight so the sort order is deterministic and we
      // can confirm WHICH 10 survive (the top-weighted), not just the count.
      weight: (25 - i).toFixed(3),
      occurred_at: daysAgo(0),
    }));
    mockedQuery
      .mockResolvedValueOnce({ rows })
      .mockResolvedValueOnce({ rows: [] })  // prefs
      .mockResolvedValueOnce({ rows: [] }); // tmdb cache

    const v = await tasteVectorService.computeUserTasteVector(1);
    expect(v.positiveTitles).toHaveLength(10);
    // Heaviest seed first; index 0 has weight 25, index 9 has weight 16.
    expect(v.positiveTitles[0].tmdbId).toBe(1000);
    expect(v.positiveTitles[9].tmdbId).toBe(1009);
  });

  it('widens positiveTitles when maxSeedTitles override is passed', async () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({
      tmdb_id: 1000 + i,
      media_type: 'movie' as const,
      kind: 'like' as const,
      weight: (25 - i).toFixed(3),
      occurred_at: daysAgo(0),
    }));
    mockedQuery
      .mockResolvedValueOnce({ rows })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const v = await tasteVectorService.computeUserTasteVector(1, { maxSeedTitles: 30 });
    // 25 signals, all distinct titles, all positive → all surface under a
    // 30-cap. Confirms the override actually widens past the default 10.
    expect(v.positiveTitles).toHaveLength(25);
  });

  it('does NOT widen negativeTitles even when maxSeedTitles override is passed', async () => {
    // 15 distinct dislikes — would exceed the default 10 negativeTitles cap.
    const rows = Array.from({ length: 15 }, (_, i) => ({
      tmdb_id: 2000 + i,
      media_type: 'movie' as const,
      kind: 'dislike' as const,
      weight: '-1.000',
      occurred_at: daysAgo(i),
    }));
    mockedQuery
      .mockResolvedValueOnce({ rows })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const v = await tasteVectorService.computeUserTasteVector(1, { maxSeedTitles: 30 });
    // Override only widens positives — negatives stay at the default cap.
    expect(v.negativeTitles).toHaveLength(10);
  });
});

describe('tasteVectorService.topGenreIds', () => {
  it('returns top-N positive-scoring genre ids in score order', () => {
    const v = {
      genreScores: new Map([
        [28, 5], [878, 3], [27, -1], [10749, 0], [18, 8],
      ]),
      positiveTitles: [],
      negativeTitles: [],
      totalSignals: 0,
      mutedGenreIds: new Set<number>(),
      boostedGenreIds: new Set<number>(),
      personalizationEnabled: true,
    };
    expect(tasteVectorService.topGenreIds(v, 2)).toEqual([18, 28]);
  });
});
