/// <reference types="jest" />

jest.mock('../../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../../../../movies/services/personCacheService', () => ({
  __esModule: true,
  default: { getOrFetchPerson: jest.fn() },
}));

jest.mock('../../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { isFeatureEnabled: jest.fn() },
}));

// Only internalGet needs mocking — use the real normalizeItems + dedupe so
// the test tracks any behavior drift in those helpers.
jest.mock('../../../../../shared/utils/internalApi', () => ({
  ...jest.requireActual('../../../../../shared/utils/internalApi'),
  internalGet: jest.fn(),
}));

jest.mock('../../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(),
    debug: jest.fn(), status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

import { pool } from '../../../../../shared/database/db';
import personCacheService from '../../../../movies/services/personCacheService';
import settingsService from '../../../../admin/services/settingsService';
import { internalGet } from '../../../../../shared/utils/internalApi';
import { becauseYouLikeActor } from '../becauseYouLikeActor';
import { TasteVector, TasteSignalKind } from '../../../types';

const mockedQuery = pool.query as jest.Mock;
const mockedGetPerson = personCacheService.getOrFetchPerson as jest.Mock;
const mockedIsEnabled = settingsService.isFeatureEnabled as jest.Mock;
const mockedInternalGet = internalGet as jest.Mock;

function makeVector(): TasteVector {
  return {
    genreScores: new Map(),
    positiveTitles: [],
    negativeTitles: [],
    totalSignals: 10,
    mutedGenreIds: new Set(),
    boostedGenreIds: new Set(),
    personalizationEnabled: true,
  };
}

function makeSignalRow(tmdb_id: number, weight: string, ageDays = 0, kind: TasteSignalKind = 'like') {
  const occurred_at = new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000);
  return { tmdb_id, kind, weight, occurred_at };
}

function seedOneFreshLike(personTmdbId: number) {
  mockedQuery.mockResolvedValueOnce({ rows: [makeSignalRow(personTmdbId, '1.0', 0)] });
}

function makeCredit(id: number, popularity = 10, vote_average = 7, genre_ids: number[] = []) {
  return { id, popularity, vote_average, genre_ids, title: `Movie ${id}` };
}

describe('becauseYouLikeActor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedIsEnabled.mockResolvedValue(true);
    mockedGetPerson.mockResolvedValue({ id: 500, name: 'Jane Doe' });
    mockedQuery.mockResolvedValue({ rows: [] });
    mockedInternalGet.mockResolvedValue({ results: [] });
  });

  it('returns null when the kill-switch setting is off', async () => {
    mockedIsEnabled.mockResolvedValueOnce(false);
    const result = await becauseYouLikeActor(1, makeVector(), new Set(), undefined);
    expect(result).toBeNull();
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('returns null when the user has no explicit person signals', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const result = await becauseYouLikeActor(1, makeVector(), new Set(), undefined);
    expect(result).toBeNull();
    expect(mockedGetPerson).not.toHaveBeenCalled();
  });

  it('returns null when no actor clears TOP_ACTOR_MIN_SCORE', async () => {
    // Single like with a tiny decayed weight — 2 years old like cuts below 0.25.
    mockedQuery.mockResolvedValueOnce({
      rows: [makeSignalRow(500, '0.1', 30)],
    });
    const result = await becauseYouLikeActor(1, makeVector(), new Set(), undefined);
    expect(result).toBeNull();
  });

  it('fetches the actor name and credits in parallel', async () => {
    seedOneFreshLike(500);
    mockedInternalGet.mockResolvedValueOnce({
      results: Array.from({ length: 10 }, (_, i) => makeCredit(i + 1, 50 - i, 7)),
    });

    await becauseYouLikeActor(1, makeVector(), new Set(), 'Bearer t');

    expect(mockedGetPerson).toHaveBeenCalledWith(500, { include: ['bio'] });
    expect(mockedInternalGet).toHaveBeenCalledWith(
      '/api/movies/person/500/credits/fast',
      { job: 'Actor' },
      'Bearer t',
    );
  });

  it('builds a shelf keyed on the top actor with ranked items', async () => {
    seedOneFreshLike(500);
    mockedInternalGet.mockResolvedValueOnce({
      results: [
        makeCredit(1, 100, 8),
        makeCredit(2, 90, 7),
        makeCredit(3, 50, 6),
      ],
    });

    const result = await becauseYouLikeActor(1, makeVector(), new Set(), undefined);

    expect(result).not.toBeNull();
    expect(result!.id).toBe('for-you:because-you-like:500');
    expect(result!.title).toBe('Because you like Jane Doe');
    expect(result!.mediaType).toBe('movie');
    // Sorted by popularity desc before rerank.
    expect(result!.items.map(i => (i as { id: number }).id)).toEqual([1, 2, 3]);
  });

  it('picks the highest-scoring actor when the user liked multiple', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [
        makeSignalRow(100, '1.0', 0),   // fresh
        makeSignalRow(200, '0.9', 180), // older, still non-trivial but lower
      ],
    });
    mockedGetPerson.mockResolvedValueOnce({ id: 100, name: 'Top Pick' });
    mockedInternalGet.mockResolvedValueOnce({
      results: [makeCredit(1, 100, 7)],
    });

    const result = await becauseYouLikeActor(1, makeVector(), new Set(), undefined);

    expect(result?.id).toBe('for-you:because-you-like:100');
    expect(mockedGetPerson).toHaveBeenCalledWith(100, { include: ['bio'] });
  });

  it('drops titles already in the caller-supplied exclude set', async () => {
    seedOneFreshLike(500);
    mockedInternalGet.mockResolvedValueOnce({
      results: [makeCredit(1, 100, 7), makeCredit(2, 90, 7), makeCredit(3, 80, 7)],
    });

    const result = await becauseYouLikeActor(1, makeVector(), new Set([2]), undefined);
    expect(result!.items.map(i => (i as { id: number }).id)).toEqual([1, 3]);
  });

  it('filters out items below the popularity + vote_average quality gate', async () => {
    seedOneFreshLike(500);
    mockedInternalGet.mockResolvedValueOnce({
      results: [
        makeCredit(1, 100, 7),   // pass
        makeCredit(2, 100, 4.9), // below vote_average gate
        makeCredit(3, 0.5, 8),   // below popularity gate
      ],
    });

    const result = await becauseYouLikeActor(1, makeVector(), new Set(), undefined);
    expect(result!.items.map(i => (i as { id: number }).id)).toEqual([1]);
  });

  it('returns null when credits are empty after filtering', async () => {
    seedOneFreshLike(500);
    mockedInternalGet.mockResolvedValueOnce({ results: [] });

    const result = await becauseYouLikeActor(1, makeVector(), new Set(), undefined);
    expect(result).toBeNull();
  });

  it('returns null when the actor name cannot be resolved', async () => {
    seedOneFreshLike(500);
    mockedGetPerson.mockResolvedValueOnce(null);
    mockedInternalGet.mockResolvedValueOnce({ results: [makeCredit(1, 100, 7)] });

    const result = await becauseYouLikeActor(1, makeVector(), new Set(), undefined);
    expect(result).toBeNull();
  });
});
