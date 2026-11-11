/// <reference types="jest" />

jest.mock('../../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { isFeatureEnabled: jest.fn() },
}));

jest.mock('../../directorRecommendationService', () => ({
  __esModule: true,
  default: { getRecommendedDirectors: jest.fn() },
}));

// Use the real normalizeItems + dedupe so the test tracks helper drift.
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

import settingsService from '../../../../admin/services/settingsService';
import directorRecommendationService from '../../directorRecommendationService';
import { internalGet } from '../../../../../shared/utils/internalApi';
import { becauseYouLikeDirector } from '../becauseYouLikeDirector';
import { TasteVector, RecommendedDirector } from '../../../types';

const mockedIsEnabled = settingsService.isFeatureEnabled as jest.Mock;
const mockedGetDirectors = directorRecommendationService.getRecommendedDirectors as jest.Mock;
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

function makeDirector(overrides: Partial<RecommendedDirector> = {}): RecommendedDirector {
  return {
    tmdbId: 525,
    name: 'Christopher Nolan',
    profilePath: null,
    score: 1.4,
    titleCount: 2,
    titles: [],
    thumb: null,
    ...overrides,
  };
}

function makeCredit(id: number, popularity = 10, vote_average = 7, genre_ids: number[] = []) {
  return { id, popularity, vote_average, genre_ids, title: `Movie ${id}` };
}

describe('becauseYouLikeDirector', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedIsEnabled.mockResolvedValue(true);
    mockedGetDirectors.mockResolvedValue([]);
    mockedInternalGet.mockResolvedValue({ results: [] });
  });

  it('returns null when the kill-switch setting is off', async () => {
    mockedIsEnabled.mockResolvedValueOnce(false);
    const result = await becauseYouLikeDirector(1, makeVector(), new Set(), undefined);
    expect(result).toBeNull();
    expect(mockedGetDirectors).not.toHaveBeenCalled();
  });

  it('returns null when no director is recommended', async () => {
    mockedGetDirectors.mockResolvedValueOnce([]);
    const result = await becauseYouLikeDirector(1, makeVector(), new Set(), undefined);
    expect(result).toBeNull();
  });

  it('returns null when the top director is below the score gate', async () => {
    mockedGetDirectors.mockResolvedValueOnce([makeDirector({ score: 0.3 })]);
    const result = await becauseYouLikeDirector(1, makeVector(), new Set(), undefined);
    expect(result).toBeNull();
  });

  it('fetches the director filmography with job=Director and the precomputed vector', async () => {
    const vector = makeVector();
    mockedGetDirectors.mockResolvedValueOnce([makeDirector()]);
    mockedInternalGet.mockResolvedValueOnce({ results: [makeCredit(1, 50, 7)] });

    await becauseYouLikeDirector(7, vector, new Set(), 'Bearer t');

    expect(mockedGetDirectors).toHaveBeenCalledWith(7, 'Bearer t', { limit: 1, vector });
    expect(mockedInternalGet).toHaveBeenCalledWith(
      '/api/movies/person/525/credits/fast',
      { job: 'Director' },
      'Bearer t',
    );
  });

  it('builds a shelf keyed on the top director with ranked items', async () => {
    mockedGetDirectors.mockResolvedValueOnce([makeDirector()]);
    mockedInternalGet.mockResolvedValueOnce({
      results: [makeCredit(1, 100, 8), makeCredit(2, 90, 7), makeCredit(3, 50, 6)],
    });

    const result = await becauseYouLikeDirector(1, makeVector(), new Set(), undefined);

    expect(result).not.toBeNull();
    expect(result!.id).toBe('for-you:because-you-like-director:525');
    expect(result!.title).toBe('Because you like Christopher Nolan');
    expect(result!.source).toBe('for-you:because-you-like-director');
    expect(result!.confidence).toBe('high'); // score 1.4 >= 1
    expect(result!.items.map(i => (i as { id: number }).id)).toEqual([1, 2, 3]);
  });

  it('drops titles already in the caller-supplied exclude set', async () => {
    mockedGetDirectors.mockResolvedValueOnce([makeDirector()]);
    mockedInternalGet.mockResolvedValueOnce({
      results: [makeCredit(1, 100, 7), makeCredit(2, 90, 7), makeCredit(3, 80, 7)],
    });

    const result = await becauseYouLikeDirector(1, makeVector(), new Set([2]), undefined);
    expect(result!.items.map(i => (i as { id: number }).id)).toEqual([1, 3]);
  });

  it('returns null when credits are empty after filtering', async () => {
    mockedGetDirectors.mockResolvedValueOnce([makeDirector()]);
    mockedInternalGet.mockResolvedValueOnce({ results: [] });

    const result = await becauseYouLikeDirector(1, makeVector(), new Set(), undefined);
    expect(result).toBeNull();
  });

  it('marks medium confidence when the director score is below 1', async () => {
    mockedGetDirectors.mockResolvedValueOnce([makeDirector({ score: 0.7 })]);
    mockedInternalGet.mockResolvedValueOnce({ results: [makeCredit(1, 100, 7)] });

    const result = await becauseYouLikeDirector(1, makeVector(), new Set(), undefined);
    expect(result!.confidence).toBe('medium');
  });
});
