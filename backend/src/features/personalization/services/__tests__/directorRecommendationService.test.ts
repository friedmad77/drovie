/// <reference types="jest" />

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../../../../shared/utils/internalApi', () => ({
  ...jest.requireActual('../../../../shared/utils/internalApi'),
  internalGet: jest.fn(),
}));

jest.mock('../../../movies/services/movieCacheService', () => ({
  __esModule: true,
  default: {
    getCachedTMDBMovieCreditsBatch: jest.fn(),
    getCachedTMDBTVCreditsBatch: jest.fn(),
  },
}));

jest.mock('../../../movies/services/personCacheService', () => ({
  __esModule: true,
  default: { getOrFetchPerson: jest.fn() },
}));

jest.mock('../../../movies/services/tmdbCacheService', () => ({
  __esModule: true,
  default: { getOrFetchItems: jest.fn() },
}));

jest.mock('../tasteVectorService', () => ({
  __esModule: true,
  default: { computeUserTasteVector: jest.fn() },
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(),
    debug: jest.fn(), status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

import { pool } from '../../../../shared/database/db';
import movieCacheService from '../../../movies/services/movieCacheService';
import personCacheService from '../../../movies/services/personCacheService';
import tmdbCacheService from '../../../movies/services/tmdbCacheService';
import tasteVectorService from '../tasteVectorService';
import directorRecommendationService from '../directorRecommendationService';
import { TasteVector, SeedTitle } from '../../types';

const mockedQuery = pool.query as jest.Mock;
const mockedMovieCredits = movieCacheService.getCachedTMDBMovieCreditsBatch as jest.Mock;
const mockedTvCredits = movieCacheService.getCachedTMDBTVCreditsBatch as jest.Mock;
const mockedGetPerson = personCacheService.getOrFetchPerson as jest.Mock;
const mockedGetItems = tmdbCacheService.getOrFetchItems as jest.Mock;
const mockedVector = tasteVectorService.computeUserTasteVector as jest.Mock;

function makeVector(positiveTitles: SeedTitle[]): TasteVector {
  return {
    genreScores: new Map(),
    positiveTitles,
    negativeTitles: [],
    totalSignals: positiveTitles.length,
    mutedGenreIds: new Set(),
    boostedGenreIds: new Set(),
    personalizationEnabled: true,
  };
}

function movieSeed(tmdbId: number, weight: number): SeedTitle {
  return { tmdbId, mediaType: 'movie', weight, kinds: ['watched'] };
}

// A credits map keyed `String(tmdbId)` whose crew lists the given director ids.
function creditsWithDirector(map: Record<number, number[]>): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const [titleId, directorIds] of Object.entries(map)) {
    out.set(titleId, {
      crew: directorIds.map(id => ({ id, name: `Director ${id}`, job: 'Director', profile_path: `/p${id}.jpg` })),
    });
  }
  return out;
}

// getOrFetchItems returns { cached: Map<`${media_type}_${tmdb_id}`, item>, notFound: Set }.
function getItemsResult(tmdbIds: number[]): { cached: Map<string, unknown>; notFound: Set<string> } {
  const cached = new Map<string, unknown>();
  for (const id of tmdbIds) {
    cached.set(`movie_${id}`, {
      tmdb_id: id, media_type: 'movie', title: `Movie ${id}`, poster_path: `/m${id}.jpg`,
    });
  }
  return { cached, notFound: new Set() };
}

describe('directorRecommendationService.getRecommendedDirectors', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedQuery.mockResolvedValue({ rows: [] });
    mockedTvCredits.mockResolvedValue(new Map());
    mockedGetPerson.mockResolvedValue(null);
    mockedGetItems.mockResolvedValue([]);
  });

  it('returns [] when personalization is disabled', async () => {
    const vector = makeVector([movieSeed(1, 1)]);
    vector.personalizationEnabled = false;
    mockedVector.mockResolvedValue(vector);

    const result = await directorRecommendationService.getRecommendedDirectors(1, undefined);
    expect(result).toEqual([]);
    expect(mockedMovieCredits).not.toHaveBeenCalled();
  });

  it('returns [] when the user has no positive titles', async () => {
    mockedVector.mockResolvedValue(makeVector([]));
    const result = await directorRecommendationService.getRecommendedDirectors(1, undefined);
    expect(result).toEqual([]);
  });

  it('ranks a director who recurs across positive titles above a one-off', async () => {
    // Director 100 directed titles 1 & 2; director 200 only title 3.
    mockedVector.mockResolvedValue(makeVector([
      movieSeed(1, 0.7), movieSeed(2, 0.7), movieSeed(3, 0.7),
    ]));
    mockedMovieCredits.mockResolvedValue(creditsWithDirector({ 1: [100], 2: [100], 3: [200] }));
    mockedGetItems.mockResolvedValue(getItemsResult([1, 2, 3]));

    const result = await directorRecommendationService.getRecommendedDirectors(1, undefined);

    expect(result.map(d => d.tmdbId)).toEqual([100, 200]);
    expect(result[0].name).toBe('Director 100');
    expect(result[0].titleCount).toBe(2);
    expect(result[0].score).toBeCloseTo(1.4);
    expect(result[0].thumb).toBeNull();
    expect(result[0].titles.map(t => t.tmdbId).sort()).toEqual([1, 2]);
  });

  it('excludes a director the user has thumbed down', async () => {
    mockedVector.mockResolvedValue(makeVector([movieSeed(1, 0.7), movieSeed(2, 0.7)]));
    mockedMovieCredits.mockResolvedValue(creditsWithDirector({ 1: [100], 2: [200] }));
    mockedGetItems.mockResolvedValue(getItemsResult([1, 2]));
    // Explicit dislike on director 100.
    mockedQuery.mockResolvedValue({
      rows: [{ tmdb_id: 100, kind: 'dislike', weight: '-1.0', occurred_at: new Date() }],
    });

    const result = await directorRecommendationService.getRecommendedDirectors(1, undefined);
    expect(result.map(d => d.tmdbId)).toEqual([200]);
  });

  it('boosts and marks a director the user has thumbed up', async () => {
    mockedVector.mockResolvedValue(makeVector([movieSeed(1, 0.7), movieSeed(2, 0.7)]));
    // Director 200 inferred twice (score 1.4); director 100 once (0.7) but
    // thumbed up (+0.5 = 1.2) — still below 200, but its thumb is surfaced.
    mockedMovieCredits.mockResolvedValue(creditsWithDirector({ 1: [100, 200], 2: [200] }));
    mockedGetItems.mockResolvedValue(getItemsResult([1, 2]));
    mockedQuery.mockResolvedValue({
      rows: [{ tmdb_id: 100, kind: 'like', weight: '1.0', occurred_at: new Date() }],
    });

    const result = await directorRecommendationService.getRecommendedDirectors(1, undefined);

    const d100 = result.find(d => d.tmdbId === 100)!;
    expect(d100.thumb).toBe('up');
    expect(d100.score).toBeCloseTo(1.2); // 0.7 + 0.5 boost
    const d200 = result.find(d => d.tmdbId === 200)!;
    expect(d200.score).toBeCloseTo(1.4);
    expect(result[0].tmdbId).toBe(200); // higher score sorts first
  });

  it('respects the limit option', async () => {
    mockedVector.mockResolvedValue(makeVector([movieSeed(1, 0.7), movieSeed(2, 0.7)]));
    mockedMovieCredits.mockResolvedValue(creditsWithDirector({ 1: [100], 2: [200] }));
    mockedGetItems.mockResolvedValue(getItemsResult([1, 2]));

    const result = await directorRecommendationService.getRecommendedDirectors(1, undefined, { limit: 1 });
    expect(result).toHaveLength(1);
  });

  it('drops directors whose name cannot be resolved', async () => {
    mockedVector.mockResolvedValue(makeVector([movieSeed(1, 0.7)]));
    // Crew entry with no name; person cache lookup also fails.
    mockedMovieCredits.mockResolvedValue(
      new Map([['1', { crew: [{ id: 100, job: 'Director', profile_path: '/p.jpg' }] }]]),
    );
    mockedGetItems.mockResolvedValue(getItemsResult([1]));
    mockedGetPerson.mockResolvedValue(null);

    const result = await directorRecommendationService.getRecommendedDirectors(1, undefined);
    expect(result).toEqual([]);
  });
});
