/// <reference types="jest" />

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  })),
}));
jest.mock('../../../movies/services/movieCacheService', () => ({
  __esModule: true,
  default: {
    apiCacheService: {
      getCachedResponsesBatch: jest.fn(),
    },
    getCachedTMDBMovieCreditsBatch: jest.fn(),
    cacheTMDBMovieCredits: jest.fn(),
    getCachedTMDBTVCreditsBatch: jest.fn(),
    cacheTMDBTVCredits: jest.fn(),
  },
}));
jest.mock('../../../tv-shows/services/tvShowCacheService', () => ({
  __esModule: true,
  default: {
    getCachedTVShowsBatch: jest.fn(),
  },
}));
jest.mock('../../../movies/services/personCacheService', () => ({
  __esModule: true,
  default: {
    getOrFetchPerson: jest.fn(),
  },
}));
jest.mock('axios');
// Explicit factory rather than an automock: automocking would load the real
// tmdbClient to introspect its exports, and its module-level axios.create /
// interceptor registration would blow up against the axios automock above.
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({
  __esModule: true,
  tmdbGet: jest.fn(),
  isRateLimitError: jest.fn(() => false),
}));
jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: {
    getTmdbApiKey: jest.fn(),
  },
}));

import { pool } from '../../../../shared/database/db';
import movieCacheService from '../../../movies/services/movieCacheService';
import tvShowCacheService from '../../../tv-shows/services/tvShowCacheService';
import personCacheService from '../../../movies/services/personCacheService';
import axios from 'axios';
import { tmdbGet } from '../../../../shared/tmdb/tmdbClient';
import configHelper from '../../../../shared/utils/configHelper';
import tasteProfileBuilder, { STRUCTURED_PROFILE_SCHEMA_VERSION } from '../tasteProfileBuilder';
import type { StructuredTasteProfile } from '../tasteProfileBuilder';

const mockedQuery = pool.query as jest.Mock;
const mockedMovieCache = movieCacheService.apiCacheService.getCachedResponsesBatch as jest.Mock;
const mockedMovieCreditsBatch = movieCacheService.getCachedTMDBMovieCreditsBatch as jest.Mock;
const mockedCacheMovieCredits = movieCacheService.cacheTMDBMovieCredits as jest.Mock;
const mockedTVCreditsBatch = movieCacheService.getCachedTMDBTVCreditsBatch as jest.Mock;
const mockedCacheTVCredits = movieCacheService.cacheTMDBTVCredits as jest.Mock;
const mockedTvCache = tvShowCacheService.getCachedTVShowsBatch as jest.Mock;
const mockedPerson = personCacheService.getOrFetchPerson as jest.Mock;
const mockedAxiosGet = tmdbGet as unknown as jest.Mock;
const mockedAxiosIsAxiosError = axios.isAxiosError as unknown as jest.Mock;
const mockedConfigHelper = configHelper.getTmdbApiKey as jest.Mock;

const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

/**
 * Wire mockedMovieCache to return different Maps depending on the cacheType argument.
 * Also wires the new batch helpers so credit-intersection tests work with the
 * eager-fetch path (the batch helpers are now called directly instead of going
 * through apiCacheService.getCachedResponsesBatch for credits).
 * Falls back to an empty Map for any cacheType not specified.
 */
const setupMovieCacheByType = (overrides: {
  tmdb_movie_details?: Map<string, unknown>;
  tmdb_movie_credits?: Map<string, unknown>;
}): void => {
  // Legacy apiCacheService path (used for tmdb_movie_details).
  mockedMovieCache.mockImplementation((cacheType: string) => {
    if (cacheType === 'tmdb_movie_details') {
      return Promise.resolve(overrides.tmdb_movie_details ?? new Map());
    }
    // tmdb_movie_credits is now fetched via getCachedTMDBMovieCreditsBatch, not here.
    return Promise.resolve(new Map());
  });

  // New direct batch helpers.
  const movieCreditsMap = overrides.tmdb_movie_credits ?? new Map();
  mockedMovieCreditsBatch.mockResolvedValue(movieCreditsMap);
  mockedTVCreditsBatch.mockResolvedValue(new Map());
};

/**
 * Helper that wires both DB queries used by buildStructuredProfile:
 * the signals SELECT (returned in order they appear in `signals`) and
 * the COUNT(*) total (defaults to signals.length, override via param).
 */
const setupQueries = (signals: unknown[], totalCount?: number): void => {
  mockedQuery.mockImplementation((sql: string) => {
    if (sql.includes('SELECT COUNT(*)')) {
      return Promise.resolve({ rows: [{ n: totalCount ?? signals.length }] });
    }
    return Promise.resolve({ rows: signals });
  });
};

describe('tasteProfileBuilder.buildStructuredProfile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedMovieCache.mockResolvedValue(new Map());
    mockedMovieCreditsBatch.mockResolvedValue(new Map());
    mockedCacheMovieCredits.mockResolvedValue(undefined);
    mockedTVCreditsBatch.mockResolvedValue(new Map());
    mockedCacheTVCredits.mockResolvedValue(undefined);
    mockedTvCache.mockResolvedValue(new Map());
    mockedPerson.mockResolvedValue(null);
    // Default: no TMDB API key so eager fetches are skipped in existing tests.
    mockedConfigHelper.mockResolvedValue(null);
    mockedAxiosGet.mockResolvedValue({ data: { cast: [], crew: [] } });
    mockedAxiosIsAxiosError.mockReturnValue(false);
  });

  it('returns an empty profile when the user has no signals', async () => {
    setupQueries([]);

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.signalCount).toBe(0);
    expect(profile.topGenres).toEqual([]);
    expect(profile.recentLoves).toEqual([]);
    expect(profile.skips).toEqual([]);
    expect(profile.topPeople).toEqual([]);
  });

  it('aggregates positive titles into recent loves and resolves metadata', async () => {
    setupQueries([
      { tmdb_id: 550, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
      { tmdb_id: 27205, media_type: 'movie', kind: 'watched', source: 'implicit', weight: '0.400', occurred_at: daysAgo(2) },
    ]);
    mockedMovieCache.mockResolvedValue(new Map([
      ['550', {
        movieDetails: {
          title: 'Fight Club',
          release_date: '1999-10-15',
          poster_path: '/fight.jpg',
          genres: [{ id: 18, name: 'Drama' }],
        },
      }],
      ['27205', {
        title: 'Inception',
        release_date: '2010-07-15',
        poster_path: '/inception.jpg',
        genres: [{ id: 28, name: 'Action' }, { id: 878, name: 'Science Fiction' }],
      }],
    ]));

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.signalCount).toBe(2);
    expect(profile.positiveSignalCount).toBe(2);
    expect(profile.recentLoves).toHaveLength(2);
    expect(profile.recentLoves[0]).toMatchObject({ tmdbId: 550, title: 'Fight Club', year: 1999 });
    expect(profile.recentLoves[1]).toMatchObject({ tmdbId: 27205, title: 'Inception', year: 2010 });
    expect(profile.topGenres.map(g => g.genreId).sort()).toEqual([18, 28, 878].sort());
    // Decade buckets aggregate by 10-year boundary.
    const decades = profile.decadeHistogram.map(d => d.decade);
    expect(decades).toContain(1990);
    expect(decades).toContain(2010);
  });

  // ── Prerequisite: broad title resolution pool ─────────────────────────────

  it('titleRefMap covers positiveTitles beyond the recent-loves window', async () => {
    // 25 old positive signals (outside the recent-loves overfetch window of 20)
    // plus 1 strong, older signal that should appear in topLikes but not
    // recentLoves (because recentLoves sorts by recency, not weight).
    const oldSignals = Array.from({ length: 20 }, (_, i) => ({
      tmdb_id: 1000 + i,
      media_type: 'movie',
      kind: 'like',
      source: 'explicit',
      weight: '0.500',
      occurred_at: daysAgo(300 + i), // very old — outside recentLoves window
    }));
    const strongOldSignal = {
      tmdb_id: 9999,
      media_type: 'movie',
      kind: 'like',
      source: 'explicit',
      weight: '1.000', // highest weight but oldest date
      occurred_at: daysAgo(350),
    };

    setupQueries([strongOldSignal, ...oldSignals]);

    // Provide cached metadata for all 21 titles.
    const cacheEntries: [string, unknown][] = [
      [String(9999), { title: 'Classic Masterpiece', release_date: '1975-01-01', genres: [{ id: 18 }] }],
      ...oldSignals.map(s => [
        String(s.tmdb_id),
        { title: `Old Movie ${s.tmdb_id}`, release_date: '1980-01-01', genres: [{ id: 18 }] },
      ] as [string, unknown]),
    ];
    mockedMovieCache.mockResolvedValue(new Map(cacheEntries));

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    // The strongest-weight title (9999) must appear in topLikes even though
    // it's too old to reach recentLoves (sorted by recency).
    const topLikeIds = profile.topLikes.map(t => t.tmdbId);
    expect(topLikeIds).toContain(9999);
    // And it should be first (highest weight).
    expect(profile.topLikes[0].tmdbId).toBe(9999);
    // recentLoves should NOT contain 9999 (it's the oldest title).
    const recentLoveIds = profile.recentLoves.map(t => t.tmdbId);
    expect(recentLoveIds).not.toContain(9999);
  });

  // ── Phase 2: topLikes ─────────────────────────────────────────────────────

  it('topLikes returns titles sorted by weight desc, distinct from recentLoves ordering', async () => {
    // Signal A: high weight, old date  → first in topLikes, absent in recentLoves
    // Signal B: low weight, recent date → first in recentLoves, later in topLikes
    setupQueries([
      { tmdb_id: 111, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(200) },
      { tmdb_id: 222, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.100', occurred_at: daysAgo(1) },
    ]);
    mockedMovieCache.mockResolvedValue(new Map([
      ['111', { title: 'Heavy Hitter', release_date: '2000-01-01', genres: [{ id: 18 }] }],
      ['222', { title: 'Recent Lightweight', release_date: '2023-01-01', genres: [{ id: 18 }] }],
    ]));

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    // topLikes: weight desc — Heavy Hitter first
    expect(profile.topLikes[0]).toMatchObject({ tmdbId: 111 });
    expect(profile.topLikes[1]).toMatchObject({ tmdbId: 222 });

    // recentLoves: recency desc — Recent Lightweight first
    expect(profile.recentLoves[0]).toMatchObject({ tmdbId: 222 });
    expect(profile.recentLoves[1]).toMatchObject({ tmdbId: 111 });
  });

  it('topLikes is capped at 50 entries', async () => {
    // Create 60 positive signals to verify the cap.
    const signals = Array.from({ length: 60 }, (_, i) => ({
      tmdb_id: 5000 + i,
      media_type: 'movie',
      kind: 'like',
      source: 'explicit',
      weight: String((1 - i * 0.01).toFixed(3)),
      occurred_at: daysAgo(i + 1),
    }));
    setupQueries(signals);

    const cacheMap = new Map(
      signals.map(s => [String(s.tmdb_id), {
        title: `Movie ${s.tmdb_id}`,
        release_date: '2020-01-01',
        genres: [{ id: 18 }],
      }]),
    );
    mockedMovieCache.mockResolvedValue(cacheMap);

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);
    expect(profile.topLikes.length).toBeLessThanOrEqual(50);
  });

  // ── Phase 3: per-decade titles ─────────────────────────────────────────────

  it('each decade bucket carries up to 5 representative titles matching that decade', async () => {
    // 7 titles from the 1990s — bucket should only carry 5.
    const nineties = Array.from({ length: 7 }, (_, i) => ({
      tmdb_id: 3000 + i,
      media_type: 'movie',
      kind: 'like',
      source: 'explicit',
      weight: String((1 - i * 0.1).toFixed(3)),
      occurred_at: daysAgo(i + 1),
    }));
    setupQueries(nineties);

    mockedMovieCache.mockResolvedValue(new Map(
      nineties.map(s => [String(s.tmdb_id), {
        title: `Nineties Movie ${s.tmdb_id}`,
        release_date: '1995-06-15',
        genres: [{ id: 18 }],
      }]),
    ));

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.decadeHistogram).toHaveLength(1);
    const bucket = profile.decadeHistogram[0];
    expect(bucket.decade).toBe(1990);
    expect(bucket.count).toBe(7);
    // Representative titles capped at 5.
    expect(bucket.titles.length).toBeLessThanOrEqual(5);
    // All titles must belong to this decade.
    for (const t of bucket.titles) {
      expect(t.year).toBeGreaterThanOrEqual(1990);
      expect(t.year).toBeLessThan(2000);
    }
  });

  it('decade bucket titles are sorted by weight desc', async () => {
    const signals = [
      { tmdb_id: 4001, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.100', occurred_at: daysAgo(1) },
      { tmdb_id: 4002, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.900', occurred_at: daysAgo(2) },
      { tmdb_id: 4003, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.500', occurred_at: daysAgo(3) },
    ];
    setupQueries(signals);
    mockedMovieCache.mockResolvedValue(new Map(
      signals.map(s => [String(s.tmdb_id), {
        title: `Movie ${s.tmdb_id}`,
        release_date: '2000-01-01',
        genres: [],
      }]),
    ));

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);
    const bucket = profile.decadeHistogram.find(b => b.decade === 2000);
    expect(bucket).toBeDefined();
    // After recency decay the weights will still be proportional (all recent).
    // 4002 has highest raw weight and should come first.
    expect(bucket!.titles[0].tmdbId).toBe(4002);
  });

  // ── Phase 4: per-genre signalCount + titles ────────────────────────────────

  it('genre signalCount equals the count of distinct positive titles in that genre', async () => {
    // 3 movies all tagged Drama (id 18).
    const signals = [
      { tmdb_id: 6001, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
      { tmdb_id: 6002, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.800', occurred_at: daysAgo(2) },
      { tmdb_id: 6003, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.600', occurred_at: daysAgo(3) },
    ];
    setupQueries(signals);
    mockedMovieCache.mockResolvedValue(new Map(
      signals.map(s => [String(s.tmdb_id), {
        title: `Drama Movie ${s.tmdb_id}`,
        release_date: '2010-01-01',
        genres: [{ id: 18, name: 'Drama' }],
      }]),
    ));

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);
    const drama = profile.topGenres.find(g => g.genreId === 18);
    expect(drama).toBeDefined();
    expect(drama!.signalCount).toBe(3);
  });

  it('genre titles[] contains representative titles sorted by weight desc, capped at 5', async () => {
    // 7 movies all tagged Sci-Fi (id 878) — genres.titles should cap at 5.
    const signals = Array.from({ length: 7 }, (_, i) => ({
      tmdb_id: 7000 + i,
      media_type: 'movie',
      kind: 'like',
      source: 'explicit',
      weight: String((1 - i * 0.1).toFixed(3)),
      occurred_at: daysAgo(i + 1),
    }));
    setupQueries(signals);
    mockedMovieCache.mockResolvedValue(new Map(
      signals.map(s => [String(s.tmdb_id), {
        title: `Sci-Fi Movie ${s.tmdb_id}`,
        release_date: '2015-01-01',
        genres: [{ id: 878, name: 'Science Fiction' }],
      }]),
    ));

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);
    const sciFi = profile.topGenres.find(g => g.genreId === 878);
    expect(sciFi).toBeDefined();
    // Capped at 5.
    expect(sciFi!.titles.length).toBeLessThanOrEqual(5);
    // First title should be the highest-weight one (tmdbId 7000).
    expect(sciFi!.titles[0].tmdbId).toBe(7000);
    expect(sciFi!.signalCount).toBe(7);
  });

  it('passes allowExpired:true to the metadata cache lookups', async () => {
    // Regression: title metadata in api_response_cache expires after 7 days,
    // but a user's positive signals can span 360+ days. Without allowExpired,
    // the builder silently drops every title whose cache row has aged out —
    // observed in production as recentLoves.length=2 for a user with 459
    // explicit likes. The builder must opt into stale enrichment.
    setupQueries([
      { tmdb_id: 550, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
      { tmdb_id: 1399, media_type: 'tv', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);

    await tasteProfileBuilder.buildStructuredProfile(1);

    expect(mockedMovieCache).toHaveBeenCalledWith(
      'tmdb_movie_details',
      [550],
      { allowExpired: true }
    );
    expect(mockedTvCache).toHaveBeenCalledWith(
      [1399],
      { allowExpired: true }
    );
  });

  it('separates skips into the negative-titles bucket', async () => {
    setupQueries([
      { tmdb_id: 100, media_type: 'movie', kind: 'dislike', source: 'explicit', weight: '-1.000', occurred_at: daysAgo(1) },
      { tmdb_id: 200, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);
    mockedMovieCache.mockResolvedValue(new Map([
      ['100', { movieDetails: { title: 'Skip Me', release_date: '2020-01-01', genres: [] } }],
      ['200', { movieDetails: { title: 'Love Me', release_date: '2020-01-01', genres: [] } }],
    ]));

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);
    expect(profile.skips).toHaveLength(1);
    expect(profile.skips[0]).toMatchObject({ tmdbId: 100, title: 'Skip Me' });
    expect(profile.recentLoves).toHaveLength(1);
    expect(profile.recentLoves[0]).toMatchObject({ tmdbId: 200, title: 'Love Me' });
    expect(profile.positiveSignalCount).toBe(1);
    expect(profile.negativeSignalCount).toBe(1);
  });

  it('topPeople is empty when the user has no positive title signals (no credits to walk)', async () => {
    // A bare person tap with no liked titles yields no credits to walk → empty topPeople.
    setupQueries([
      { tmdb_id: 287, media_type: 'person', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);
    expect(profile.topPeople).toEqual([]);
  });

  // ── Phase 5: per-person signalCount + titles (credit-intersection ranking) ───

  it('person signalCount equals the count of positive titles whose credits include them', async () => {
    // 3 movies liked; movie credits show Brad Pitt in 2 of them.
    setupQueries([
      { tmdb_id: 550, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(2) },
      { tmdb_id: 807, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.800', occurred_at: daysAgo(3) },
      { tmdb_id: 999, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.600', occurred_at: daysAgo(4) },
    ]);
    setupMovieCacheByType({
      tmdb_movie_details: new Map([
        ['550', { title: 'Fight Club', release_date: '1999-10-15', genres: [{ id: 18 }] }],
        ['807', { title: 'Se7en', release_date: '1995-09-22', genres: [{ id: 80 }] }],
        ['999', { title: 'Some Other Movie', release_date: '2010-01-01', genres: [{ id: 28 }] }],
      ]),
      // Brad Pitt (287) is in credits of 550 and 807 but not 999.
      tmdb_movie_credits: new Map([
        ['550', { cast: [{ id: 287, name: 'Brad Pitt', profile_path: '/brad.jpg', known_for_department: 'Acting' }], crew: [] }],
        ['807', { cast: [{ id: 287, name: 'Brad Pitt', profile_path: '/brad.jpg', known_for_department: 'Acting' }], crew: [] }],
        ['999', { cast: [{ id: 1001, name: 'Other Actor' }], crew: [] }],
      ]),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.topPeople.length).toBeGreaterThanOrEqual(1);
    const brad = profile.topPeople.find(p => p.tmdbId === 287);
    expect(brad).toBeDefined();
    expect(brad!.signalCount).toBe(2);
  });

  it('person titles[] contains overlap titles sorted by weight desc, capped at 5', async () => {
    // 8 movies liked; credits show person 500 in all 8, but titles[] should cap at 5.
    const movieSignals = Array.from({ length: 8 }, (_, i) => ({
      tmdb_id: 8000 + i,
      media_type: 'movie',
      kind: 'like',
      source: 'explicit',
      weight: String((1 - i * 0.1).toFixed(3)),
      occurred_at: daysAgo(i + 2),
    }));
    setupQueries(movieSignals);
    setupMovieCacheByType({
      tmdb_movie_details: new Map(
        movieSignals.map(s => [String(s.tmdb_id), {
          title: `Movie ${s.tmdb_id}`,
          release_date: '2020-01-01',
          genres: [{ id: 18 }],
        }]),
      ),
      tmdb_movie_credits: new Map(
        movieSignals.map(s => [String(s.tmdb_id), {
          cast: [{ id: 500, name: 'Prolific Actor', profile_path: '/actor.jpg', known_for_department: 'Acting' }],
          crew: [],
        }]),
      ),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.topPeople).toHaveLength(1);
    const person = profile.topPeople[0];
    expect(person.tmdbId).toBe(500);
    // signalCount covers all 8 overlap titles.
    expect(person.signalCount).toBe(8);
    // titles[] is capped at 5.
    expect(person.titles.length).toBeLessThanOrEqual(5);
    // First title should be the highest-weight one (8000).
    expect(person.titles[0].tmdbId).toBe(8000);
  });

  it('person with no cached movie credits yields empty topPeople (silent skip)', async () => {
    // The movie credits cache is empty — person scores should be 0, topPeople empty.
    setupQueries([
      { tmdb_id: 550, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);
    setupMovieCacheByType({
      tmdb_movie_details: new Map([
        ['550', { title: 'Fight Club', release_date: '1999-10-15', genres: [{ id: 18 }] }],
      ]),
      // tmdb_movie_credits intentionally absent — simulates cold cache
      tmdb_movie_credits: new Map(),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.topPeople).toEqual([]);
    // No person lookups should have been triggered.
    expect(mockedPerson).not.toHaveBeenCalled();
  });

  it('person in crew credits (director) is surfaced via movie credits walk', async () => {
    // David Fincher directed Fight Club — he appears in crew, not cast, of the movie credits.
    setupQueries([
      { tmdb_id: 550, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);
    setupMovieCacheByType({
      tmdb_movie_details: new Map([
        ['550', { title: 'Fight Club', release_date: '1999-10-15', genres: [{ id: 18 }] }],
      ]),
      tmdb_movie_credits: new Map([
        ['550', {
          cast: [],
          crew: [{ id: 138, name: 'David Fincher', profile_path: '/fincher.jpg', known_for_department: 'Directing' }],
        }],
      ]),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.topPeople).toHaveLength(1);
    expect(profile.topPeople[0].tmdbId).toBe(138);
    expect(profile.topPeople[0].signalCount).toBe(1);
    expect(profile.topPeople[0].titles).toHaveLength(1);
    expect(profile.topPeople[0].titles[0].tmdbId).toBe(550);
  });

  it('person hydration falls back to personCacheService with include:[bio] only when name is missing', async () => {
    // Credit row has no name — should trigger getOrFetchPerson(['bio']).
    setupQueries([
      { tmdb_id: 550, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);
    setupMovieCacheByType({
      tmdb_movie_details: new Map([
        ['550', { title: 'Fight Club', release_date: '1999-10-15', genres: [{ id: 18 }] }],
      ]),
      tmdb_movie_credits: new Map([
        // Person 287 has no name in the credit row but is in an allowed department.
        ['550', { cast: [{ id: 287, known_for_department: 'Acting' }], crew: [] }],
      ]),
    });
    mockedPerson.mockResolvedValue({
      id: 287, name: 'Brad Pitt', profile_path: '/brad.jpg', known_for_department: 'Acting',
    });

    await tasteProfileBuilder.buildStructuredProfile(1);

    expect(mockedPerson).toHaveBeenCalledWith(287, { include: ['bio'] });
  });

  it('ignores non-explicit person signals — they do not affect credit ranking', async () => {
    // Implicit person signal + a liked movie whose credits don't include person 287.
    // Result: 287 not in topPeople; other people from movie credits may appear.
    setupQueries([
      { tmdb_id: 287, media_type: 'person', kind: 'like', source: 'implicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);
    // No positive title signals → no credits to walk → empty topPeople.
    expect(profile.topPeople).toEqual([]);
  });

  // ── New credit-intersection ranking tests ────────────────────────────────────

  it('credit-driven ranking: person appearing in most liked titles ranks first with no person taps', async () => {
    // Person A appears in all 5 positive titles; no explicit person signals at all.
    const movieSignals = Array.from({ length: 5 }, (_, i) => ({
      tmdb_id: 9100 + i,
      media_type: 'movie',
      kind: 'like',
      source: 'explicit',
      weight: '0.800',
      occurred_at: daysAgo(i + 1),
    }));
    setupQueries(movieSignals);
    setupMovieCacheByType({
      tmdb_movie_details: new Map(
        movieSignals.map(s => [String(s.tmdb_id), {
          title: `Movie ${s.tmdb_id}`,
          release_date: '2020-01-01',
          genres: [{ id: 18 }],
        }]),
      ),
      tmdb_movie_credits: new Map(
        movieSignals.map(s => [String(s.tmdb_id), {
          cast: [{ id: 9001, name: 'Person A', profile_path: '/a.jpg', known_for_department: 'Acting' }],
          crew: [],
        }]),
      ),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.topPeople.length).toBeGreaterThanOrEqual(1);
    expect(profile.topPeople[0].tmdbId).toBe(9001);
    expect(profile.topPeople[0].signalCount).toBe(5);
    // No person taps → personCacheService should not have been called for ranking.
    expect(mockedPerson).not.toHaveBeenCalled();
  });

  it('explicit dislike fully excludes a person from topPeople', async () => {
    // Person B appears in all 5 liked movies but has an explicit dislike signal.
    const movieSignals = Array.from({ length: 5 }, (_, i) => ({
      tmdb_id: 9200 + i,
      media_type: 'movie',
      kind: 'like',
      source: 'explicit',
      weight: '0.800',
      occurred_at: daysAgo(i + 1),
    }));
    setupQueries([
      ...movieSignals,
      { tmdb_id: 9002, media_type: 'person', kind: 'dislike', source: 'explicit', weight: '-1.000', occurred_at: daysAgo(1) },
    ]);
    setupMovieCacheByType({
      tmdb_movie_details: new Map(
        movieSignals.map(s => [String(s.tmdb_id), {
          title: `Movie ${s.tmdb_id}`,
          release_date: '2020-01-01',
          genres: [{ id: 18 }],
        }]),
      ),
      tmdb_movie_credits: new Map(
        movieSignals.map(s => [String(s.tmdb_id), {
          cast: [{ id: 9002, name: 'Person B', profile_path: '/b.jpg', known_for_department: 'Acting' }],
          crew: [],
        }]),
      ),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    const personB = profile.topPeople.find(p => p.tmdbId === 9002);
    expect(personB).toBeUndefined();
  });

  it('explicit like boost tips ranking when two people have equal credit counts', async () => {
    // Person C and Person D each appear in 3 liked movies; Person C has an explicit like.
    const signals = [
      { tmdb_id: 9301, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
      { tmdb_id: 9302, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(2) },
      { tmdb_id: 9303, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(3) },
      // Explicit like for Person C (tmdbId 9003) — should boost them above Person D (9004).
      { tmdb_id: 9003, media_type: 'person', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(4) },
    ];
    setupQueries(signals);
    setupMovieCacheByType({
      tmdb_movie_details: new Map([
        ['9301', { title: 'Movie 9301', release_date: '2020-01-01', genres: [{ id: 18 }] }],
        ['9302', { title: 'Movie 9302', release_date: '2020-01-01', genres: [{ id: 18 }] }],
        ['9303', { title: 'Movie 9303', release_date: '2020-01-01', genres: [{ id: 18 }] }],
      ]),
      tmdb_movie_credits: new Map([
        ['9301', { cast: [{ id: 9003, name: 'Person C', profile_path: '/c.jpg', known_for_department: 'Acting' }, { id: 9004, name: 'Person D', profile_path: '/d.jpg', known_for_department: 'Acting' }], crew: [] }],
        ['9302', { cast: [{ id: 9003, name: 'Person C', profile_path: '/c.jpg', known_for_department: 'Acting' }, { id: 9004, name: 'Person D', profile_path: '/d.jpg', known_for_department: 'Acting' }], crew: [] }],
        ['9303', { cast: [{ id: 9003, name: 'Person C', profile_path: '/c.jpg', known_for_department: 'Acting' }, { id: 9004, name: 'Person D', profile_path: '/d.jpg', known_for_department: 'Acting' }], crew: [] }],
      ]),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    const personCIdx = profile.topPeople.findIndex(p => p.tmdbId === 9003);
    const personDIdx = profile.topPeople.findIndex(p => p.tmdbId === 9004);
    expect(personCIdx).toBeGreaterThanOrEqual(0);
    expect(personDIdx).toBeGreaterThanOrEqual(0);
    // Person C (explicitly liked) must rank above Person D (no tap).
    expect(personCIdx).toBeLessThan(personDIdx);
  });

  it('no person taps at all still produces topPeople from credit intersection', async () => {
    // User has 3 movie likes and zero person signals — topPeople still populated.
    const movieSignals = [
      { tmdb_id: 9401, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
      { tmdb_id: 9402, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.800', occurred_at: daysAgo(2) },
      { tmdb_id: 9403, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.600', occurred_at: daysAgo(3) },
    ];
    setupQueries(movieSignals);
    setupMovieCacheByType({
      tmdb_movie_details: new Map(
        movieSignals.map(s => [String(s.tmdb_id), {
          title: `Movie ${s.tmdb_id}`,
          release_date: '2021-01-01',
          genres: [{ id: 18 }],
        }]),
      ),
      tmdb_movie_credits: new Map([
        ['9401', { cast: [{ id: 9005, name: 'Person E', profile_path: '/e.jpg', known_for_department: 'Acting' }], crew: [] }],
        ['9402', { cast: [{ id: 9005, name: 'Person E', profile_path: '/e.jpg', known_for_department: 'Acting' }], crew: [] }],
        ['9403', { cast: [{ id: 9005, name: 'Person E', profile_path: '/e.jpg', known_for_department: 'Acting' }], crew: [] }],
      ]),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.topPeople.length).toBeGreaterThanOrEqual(1);
    expect(profile.topPeople[0].tmdbId).toBe(9005);
  });

  it('credit cache miss for a title is silent — other titles still produce topPeople', async () => {
    // Two liked movies; credits cache only has the second one.
    // topPeople should still be populated from the one with credits.
    setupQueries([
      { tmdb_id: 9501, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
      { tmdb_id: 9502, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.800', occurred_at: daysAgo(2) },
    ]);
    setupMovieCacheByType({
      tmdb_movie_details: new Map([
        ['9501', { title: 'Movie 9501', release_date: '2020-01-01', genres: [{ id: 18 }] }],
        ['9502', { title: 'Movie 9502', release_date: '2020-01-01', genres: [{ id: 18 }] }],
      ]),
      tmdb_movie_credits: new Map([
        // 9501 intentionally absent (cache miss) — should not throw.
        ['9502', { cast: [{ id: 9006, name: 'Person F', profile_path: '/f.jpg', known_for_department: 'Acting' }], crew: [] }],
      ]),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.topPeople.length).toBeGreaterThanOrEqual(1);
    expect(profile.topPeople[0].tmdbId).toBe(9006);
    // signalCount is 1 (only 9502 had credits; 9501 was silent miss).
    expect(profile.topPeople[0].signalCount).toBe(1);
  });

  it('stamps the current STRUCTURED_PROFILE_SCHEMA_VERSION on every built profile', async () => {
    setupQueries([]);

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.schemaVersion).toBe(STRUCTURED_PROFILE_SCHEMA_VERSION);
  });

  // ── Eager credit fetch tests ─────────────────────────────────────────────────

  it('eager fetch: fills missing movie credits from TMDB and uses them for topPeople', async () => {
    // One liked movie; movie credits cache starts empty; TMDB returns credits
    // with one actor. After the build, the actor should appear in topPeople.
    setupQueries([
      { tmdb_id: 550, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);
    mockedMovieCache.mockImplementation((cacheType: string) => {
      if (cacheType === 'tmdb_movie_details') {
        return Promise.resolve(new Map([
          ['550', { title: 'Fight Club', release_date: '1999-10-15', genres: [{ id: 18 }] }],
        ]));
      }
      return Promise.resolve(new Map());
    });
    // Movie credits cache is empty — triggers eager fetch.
    mockedMovieCreditsBatch.mockResolvedValue(new Map());
    mockedTVCreditsBatch.mockResolvedValue(new Map());
    // TMDB API key configured.
    mockedConfigHelper.mockResolvedValue('test-api-key');
    // TMDB returns credits for movie 550.
    mockedAxiosGet.mockResolvedValue({
      data: {
        cast: [{ id: 287, name: 'Brad Pitt', profile_path: '/brad.jpg', known_for_department: 'Acting' }],
        crew: [],
      },
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    // TMDB should have been called for movie 550.
    expect(mockedAxiosGet).toHaveBeenCalledWith(
      expect.stringContaining('/movie/550/credits'),
      expect.anything(),
    );
    // The fetched credits should have been written to cache (with 7-day TTL).
    expect(mockedCacheMovieCredits).toHaveBeenCalledWith(550, expect.objectContaining({
      cast: expect.arrayContaining([expect.objectContaining({ id: 287 })]),
    }), 7 * 24 * 60 * 60);
    // Brad Pitt should now appear in topPeople.
    expect(profile.topPeople).toHaveLength(1);
    expect(profile.topPeople[0].tmdbId).toBe(287);
  });

  it('eager fetch: TV credits fetched and TV-only people appear in topPeople', async () => {
    // One liked TV show; tv credits cache starts empty; TMDB returns an actor.
    setupQueries([
      { tmdb_id: 1399, media_type: 'tv', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);
    mockedMovieCache.mockResolvedValue(new Map()); // no movie details
    mockedTvCache.mockResolvedValue(new Map([
      [1399, { name: 'Game of Thrones', first_air_date: '2011-04-17', enriched_data: { name: 'Game of Thrones', first_air_date: '2011-04-17', poster_path: '/got.jpg', genres: [{ id: 10765 }] } }],
    ]));
    mockedMovieCreditsBatch.mockResolvedValue(new Map());
    // TV credits cache starts empty — triggers eager fetch.
    mockedTVCreditsBatch.mockResolvedValue(new Map());
    mockedConfigHelper.mockResolvedValue('test-api-key');
    mockedAxiosGet.mockResolvedValue({
      data: {
        cast: [{ id: 1223786, name: 'Kit Harington', profile_path: '/kit.jpg', known_for_department: 'Acting' }],
        crew: [],
      },
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    // TMDB should have been called for TV show 1399.
    expect(mockedAxiosGet).toHaveBeenCalledWith(
      expect.stringContaining('/tv/1399/credits'),
      expect.anything(),
    );
    // The fetched credits should have been written to TV credits cache (with 7-day TTL).
    expect(mockedCacheTVCredits).toHaveBeenCalledWith(1399, expect.objectContaining({
      cast: expect.arrayContaining([expect.objectContaining({ id: 1223786 })]),
    }), 7 * 24 * 60 * 60);
    // Kit Harington should appear in topPeople.
    expect(profile.topPeople).toHaveLength(1);
    expect(profile.topPeople[0].tmdbId).toBe(1223786);
  });

  // 429 retry lives in the shared TMDB client (tmdbGet), not here. A 429 that
  // reaches this layer means the client already backed off and retried and
  // TMDB is still throttling, so the correct behavior is to skip the title
  // rather than retry again — stacking both layers would multiply attempts
  // against an API that is explicitly asking us to slow down.
  it('eager fetch: a 429 surfacing from the client is skipped without a second attempt', async () => {
    setupQueries([
      { tmdb_id: 550, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);
    mockedMovieCache.mockImplementation((cacheType: string) => {
      if (cacheType === 'tmdb_movie_details') {
        return Promise.resolve(new Map([
          ['550', { title: 'Fight Club', release_date: '1999-10-15', genres: [{ id: 18 }] }],
        ]));
      }
      return Promise.resolve(new Map());
    });
    mockedMovieCreditsBatch.mockResolvedValue(new Map());
    mockedTVCreditsBatch.mockResolvedValue(new Map());
    mockedConfigHelper.mockResolvedValue('test-api-key');

    // The client has exhausted its own backoff and is surfacing the 429.
    const rateLimitError = Object.assign(new Error('Rate limited'), {
      response: { status: 429 },
    });
    mockedAxiosIsAxiosError.mockReturnValue(true);
    mockedAxiosGet.mockRejectedValue(rateLimitError);

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    // Exactly one attempt — no local retry stacked on top of the client's.
    expect(mockedAxiosGet).toHaveBeenCalledTimes(1);
    // The build still completes; the throttled title just contributes no people.
    expect(profile.topPeople).toHaveLength(0);
  });

  it('eager fetch: 404 is skipped silently and build completes without error', async () => {
    // Two liked movies; movie 111 returns 404 from TMDB; movie 222 returns valid credits.
    // Build should complete without throwing; only person from 222 appears in topPeople.
    setupQueries([
      { tmdb_id: 111, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
      { tmdb_id: 222, media_type: 'movie', kind: 'like', source: 'explicit', weight: '0.800', occurred_at: daysAgo(2) },
    ]);
    mockedMovieCache.mockImplementation((cacheType: string) => {
      if (cacheType === 'tmdb_movie_details') {
        return Promise.resolve(new Map([
          ['111', { title: 'Unknown Movie', release_date: '2020-01-01', genres: [{ id: 18 }] }],
          ['222', { title: 'Known Movie', release_date: '2020-01-01', genres: [{ id: 18 }] }],
        ]));
      }
      return Promise.resolve(new Map());
    });
    mockedMovieCreditsBatch.mockResolvedValue(new Map());
    mockedTVCreditsBatch.mockResolvedValue(new Map());
    mockedConfigHelper.mockResolvedValue('test-api-key');

    const notFoundError = Object.assign(new Error('Not found'), {
      response: { status: 404 },
    });
    mockedAxiosIsAxiosError.mockReturnValue(true);
    mockedAxiosGet.mockImplementation((url: string) => {
      if (url.includes('/111/')) return Promise.reject(notFoundError);
      return Promise.resolve({
        data: {
          cast: [{ id: 9999, name: 'Known Actor', profile_path: '/known.jpg', known_for_department: 'Acting' }],
          crew: [],
        },
      });
    });

    // Should not throw.
    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    // Only the actor from movie 222 appears; 111 contributed 0.
    expect(profile.topPeople).toHaveLength(1);
    expect(profile.topPeople[0].tmdbId).toBe(9999);
    expect(profile.topPeople[0].signalCount).toBe(1);
  });

  it('populates kindCounts from the windowed signal loop', async () => {
    setupQueries([
      { tmdb_id: 550, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
      { tmdb_id: 551, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(2) },
      { tmdb_id: 552, media_type: 'movie', kind: 'dislike', source: 'explicit', weight: '-1.000', occurred_at: daysAgo(3) },
      { tmdb_id: 553, media_type: 'movie', kind: 'watched', source: 'implicit', weight: '0.700', occurred_at: daysAgo(4) },
      { tmdb_id: 554, media_type: 'movie', kind: 'watchlist_add', source: 'implicit', weight: '0.300', occurred_at: daysAgo(5) },
      // A zero-weight row should be excluded from kindCounts.
      { tmdb_id: 555, media_type: 'movie', kind: 'watchlist_remove', source: 'implicit', weight: '0.000', occurred_at: daysAgo(6) },
    ]);

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    expect(profile.kindCounts.like).toBe(2);
    expect(profile.kindCounts.dislike).toBe(1);
    expect(profile.kindCounts.watched).toBe(1);
    expect(profile.kindCounts.watchlist_add).toBe(1);
    // Zero-weight signal must NOT appear.
    expect(profile.kindCounts.watchlist_remove).toBeUndefined();
    // Kinds with no signals are absent (Partial).
    expect(profile.kindCounts.requested).toBeUndefined();
    expect(profile.kindCounts.abandoned).toBeUndefined();
  });

  it('includes person-kind signals in kindCounts even though they skip the title accumulator', async () => {
    setupQueries([
      { tmdb_id: 287, media_type: 'person', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ]);

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    // Person signals count toward kindCounts even though they don't populate title buckets.
    expect(profile.kindCounts.like).toBe(1);
  });

  // ── Department filter tests ────────────────────────────────────────────────

  it('department filter: Acting and Directing pass through; Production is excluded', async () => {
    const signals = [
      { tmdb_id: 11001, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ];
    setupQueries(signals);
    setupMovieCacheByType({
      tmdb_movie_details: new Map([
        ['11001', { title: 'Test Movie', release_date: '2020-01-01', genres: [{ id: 18 }] }],
      ]),
      tmdb_movie_credits: new Map([
        ['11001', {
          cast: [
            { id: 20001, name: 'The Actor', profile_path: '/a.jpg', known_for_department: 'Acting' },
          ],
          crew: [
            { id: 20002, name: 'The Director', profile_path: '/d.jpg', known_for_department: 'Directing' },
            { id: 20003, name: 'The Producer', profile_path: '/p.jpg', known_for_department: 'Production' },
          ],
        }],
      ]),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    const ids = profile.topPeople.map(p => p.tmdbId);
    expect(ids).toContain(20001); // Acting
    expect(ids).toContain(20002); // Directing
    expect(ids).not.toContain(20003); // Production now excluded
  });

  it('department filter: Sound, Editing, Visual Effects, and Costume & Make-Up are excluded', async () => {
    const signals = [
      { tmdb_id: 11002, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ];
    setupQueries(signals);
    setupMovieCacheByType({
      tmdb_movie_details: new Map([
        ['11002', { title: 'Test Movie 2', release_date: '2020-01-01', genres: [{ id: 18 }] }],
      ]),
      tmdb_movie_credits: new Map([
        ['11002', {
          cast: [],
          crew: [
            { id: 20010, name: 'Sound Designer', profile_path: '/s.jpg', known_for_department: 'Sound' },
            { id: 20011, name: 'Film Editor', profile_path: '/e.jpg', known_for_department: 'Editing' },
            { id: 20012, name: 'VFX Supervisor', profile_path: '/v.jpg', known_for_department: 'Visual Effects' },
            { id: 20013, name: 'Costume Designer', profile_path: '/c.jpg', known_for_department: 'Costume & Make-Up' },
          ],
        }],
      ]),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    const ids = profile.topPeople.map(p => p.tmdbId);
    expect(ids).not.toContain(20010); // Sound
    expect(ids).not.toContain(20011); // Editing
    expect(ids).not.toContain(20012); // Visual Effects
    expect(ids).not.toContain(20013); // Costume & Make-Up
  });

  it('department filter: person with missing knownForDepartment is excluded conservatively', async () => {
    const signals = [
      { tmdb_id: 11003, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ];
    setupQueries(signals);
    setupMovieCacheByType({
      tmdb_movie_details: new Map([
        ['11003', { title: 'Test Movie 3', release_date: '2020-01-01', genres: [{ id: 18 }] }],
      ]),
      tmdb_movie_credits: new Map([
        ['11003', {
          // No known_for_department on this credit row.
          cast: [{ id: 20020, name: 'Unknown Department Person', profile_path: '/u.jpg' }],
          crew: [],
        }],
      ]),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    const ids = profile.topPeople.map(p => p.tmdbId);
    expect(ids).not.toContain(20020);
  });

  it('department filter: mixed departments — only allowed ones surface', async () => {
    const signals = [
      { tmdb_id: 11004, media_type: 'movie', kind: 'like', source: 'explicit', weight: '1.000', occurred_at: daysAgo(1) },
    ];
    setupQueries(signals);
    setupMovieCacheByType({
      tmdb_movie_details: new Map([
        ['11004', { title: 'Test Movie 4', release_date: '2020-01-01', genres: [{ id: 18 }] }],
      ]),
      tmdb_movie_credits: new Map([
        ['11004', {
          cast: [
            { id: 20030, name: 'Allowed Actor', profile_path: '/aa.jpg', known_for_department: 'Acting' },
            { id: 20031, name: 'Allowed Director', profile_path: '/ad.jpg', known_for_department: 'Directing' },
          ],
          crew: [
            { id: 20032, name: 'Sound Person', profile_path: '/sp.jpg', known_for_department: 'Sound' },
            { id: 20033, name: 'Lighting Person', profile_path: '/lp.jpg', known_for_department: 'Lighting' },
            { id: 20034, name: 'Camera Person', profile_path: '/cp.jpg', known_for_department: 'Camera' },
          ],
        }],
      ]),
    });

    const profile = await tasteProfileBuilder.buildStructuredProfile(1);

    const ids = profile.topPeople.map(p => p.tmdbId);
    // Allowed departments appear.
    expect(ids).toContain(20030); // Acting
    expect(ids).toContain(20031); // Directing
    // Disallowed departments are absent.
    expect(ids).not.toContain(20032); // Sound
    expect(ids).not.toContain(20033); // Lighting
    expect(ids).not.toContain(20034); // Camera
    expect(ids).toHaveLength(2);
  });
});

describe('tasteProfileBuilder.getDailyStructuredProfile', () => {
  const cachedProfile: StructuredTasteProfile = {
    schemaVersion: STRUCTURED_PROFILE_SCHEMA_VERSION,
    signalCount: 3,
    firstSignalAt: daysAgo(3).toISOString(),
    lastSignalAt: daysAgo(1).toISOString(),
    topGenres: [],
    topPeople: [],
    recentLoves: [],
    topLikes: [],
    skips: [],
    decadeHistogram: [],
    positiveSignalCount: 3,
    negativeSignalCount: 0,
    kindCounts: { like: 3 },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockedMovieCache.mockResolvedValue(new Map());
    mockedMovieCreditsBatch.mockResolvedValue(new Map());
    mockedCacheMovieCredits.mockResolvedValue(undefined);
    mockedTVCreditsBatch.mockResolvedValue(new Map());
    mockedCacheTVCredits.mockResolvedValue(undefined);
    mockedTvCache.mockResolvedValue(new Map());
    mockedPerson.mockResolvedValue(null);
    mockedConfigHelper.mockResolvedValue(null);
    mockedAxiosGet.mockResolvedValue({ data: { cast: [], crew: [] } });
    mockedAxiosIsAxiosError.mockReturnValue(false);
  });

  it('returns a cached structured profile when the daily cache is fresh', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ profile_json: cachedProfile }] });

    const profile = await tasteProfileBuilder.getDailyStructuredProfile(1);

    expect(profile).toEqual(cachedProfile);
    expect(mockedQuery).toHaveBeenCalledTimes(1);
    expect(mockedQuery.mock.calls[0][0]).toContain('FROM user_taste_profiles');
  });

  it('builds and persists the structured profile when the daily cache misses', async () => {
    mockedQuery.mockImplementation((sql: string) => {
      if (sql.includes('FROM user_taste_profiles')) {
        return Promise.resolve({ rows: [] });
      }
      if (sql.includes('SELECT COUNT(*)')) {
        return Promise.resolve({ rows: [{ n: 0 }] });
      }
      if (sql.includes('FROM taste_signals')) {
        return Promise.resolve({ rows: [] });
      }
      if (sql.includes('INSERT INTO user_taste_profiles')) {
        return Promise.resolve({ rows: [] });
      }
      throw new Error(`Unexpected query in getDailyStructuredProfile test: ${sql}`);
    });

    const profile = await tasteProfileBuilder.getDailyStructuredProfile(1);

    expect(profile.signalCount).toBe(0);
    expect(mockedQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO user_taste_profiles'),
      [1, JSON.stringify(profile)],
    );
  });

  it('treats a cached profile with a matching schemaVersion as a cache hit', async () => {
    // The cached row has the current schema version — should be returned as-is
    // without triggering a rebuild.
    const freshProfile: StructuredTasteProfile = {
      ...cachedProfile,
      schemaVersion: STRUCTURED_PROFILE_SCHEMA_VERSION,
    };
    mockedQuery.mockResolvedValueOnce({ rows: [{ profile_json: freshProfile }] });

    const profile = await tasteProfileBuilder.getDailyStructuredProfile(1);

    expect(profile).toEqual(freshProfile);
    // Only the SELECT on user_taste_profiles should have fired — no INSERT.
    expect(mockedQuery).toHaveBeenCalledTimes(1);
    expect(mockedQuery.mock.calls[0][0]).toContain('FROM user_taste_profiles');
  });

  it('rebuilds when the cached profile has a stale schemaVersion', async () => {
    // Simulates a cache row written by an older builder (schemaVersion 1).
    const staleProfile = { ...cachedProfile, schemaVersion: STRUCTURED_PROFILE_SCHEMA_VERSION - 1 };
    mockedQuery.mockImplementation((sql: string) => {
      if (sql.includes('FROM user_taste_profiles')) {
        // Return a row with a stale schema version.
        return Promise.resolve({ rows: [{ profile_json: staleProfile }] });
      }
      if (sql.includes('SELECT COUNT(*)')) {
        return Promise.resolve({ rows: [{ n: 0 }] });
      }
      if (sql.includes('FROM taste_signals')) {
        return Promise.resolve({ rows: [] });
      }
      if (sql.includes('INSERT INTO user_taste_profiles')) {
        return Promise.resolve({ rows: [] });
      }
      throw new Error(`Unexpected query in stale-schema test: ${sql}`);
    });

    const profile = await tasteProfileBuilder.getDailyStructuredProfile(1);

    // The returned profile must carry the current schema version (fresh build).
    expect(profile.schemaVersion).toBe(STRUCTURED_PROFILE_SCHEMA_VERSION);
    // An INSERT must have occurred (fresh profile persisted).
    const insertCall = mockedQuery.mock.calls.find(
      ([sql]: [string]) => sql.includes('INSERT INTO user_taste_profiles'),
    );
    expect(insertCall).toBeDefined();
  });

  it('rebuilds when the cached profile has no schemaVersion (pre-versioning row)', async () => {
    // Simulates a cache row written before schemaVersion was introduced.
    const legacyProfile = { ...cachedProfile } as Record<string, unknown>;
    delete legacyProfile.schemaVersion;
    mockedQuery.mockImplementation((sql: string) => {
      if (sql.includes('FROM user_taste_profiles')) {
        return Promise.resolve({ rows: [{ profile_json: legacyProfile }] });
      }
      if (sql.includes('SELECT COUNT(*)')) {
        return Promise.resolve({ rows: [{ n: 0 }] });
      }
      if (sql.includes('FROM taste_signals')) {
        return Promise.resolve({ rows: [] });
      }
      if (sql.includes('INSERT INTO user_taste_profiles')) {
        return Promise.resolve({ rows: [] });
      }
      throw new Error(`Unexpected query in legacy-schema test: ${sql}`);
    });

    const profile = await tasteProfileBuilder.getDailyStructuredProfile(1);

    expect(profile.schemaVersion).toBe(STRUCTURED_PROFILE_SCHEMA_VERSION);
    const insertCall = mockedQuery.mock.calls.find(
      ([sql]: [string]) => sql.includes('INSERT INTO user_taste_profiles'),
    );
    expect(insertCall).toBeDefined();
  });
});
