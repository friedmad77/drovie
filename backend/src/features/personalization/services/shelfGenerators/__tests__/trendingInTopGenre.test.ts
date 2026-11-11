/// <reference types="jest" />

jest.mock('../../tasteVectorService', () => ({
  __esModule: true,
  default: {
    topGenreIds: jest.fn(),
  },
}));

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

import tasteVectorService from '../../tasteVectorService';
import { internalGet } from '../../../../../shared/utils/internalApi';
import { trendingInTopGenreShelf } from '../trendingInTopGenre';
import { TasteVector, SHELF_ID } from '../../../types';

const mockedTopGenreIds = tasteVectorService.topGenreIds as jest.Mock;
const mockedInternalGet = internalGet as jest.Mock;

function makeVector(): TasteVector {
  return {
    genreScores: new Map([[28, 1.5]]),
    positiveTitles: [],
    negativeTitles: [],
    totalSignals: 3,
    mutedGenreIds: new Set<number>(),
    boostedGenreIds: new Set<number>(),
    personalizationEnabled: true,
  };
}

describe('trendingInTopGenreShelf', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns null when the vector has no top genre', async () => {
    mockedTopGenreIds.mockReturnValueOnce([]);
    const shelf = await trendingInTopGenreShelf(makeVector(), new Set(), undefined);
    expect(shelf).toBeNull();
    expect(mockedInternalGet).not.toHaveBeenCalled();
  });

  it('queries /api/movies/discover with the top genre and popularity sort', async () => {
    mockedTopGenreIds.mockReturnValueOnce([28]);
    mockedInternalGet.mockResolvedValueOnce({
      results: Array.from({ length: 10 }, (_, i) => ({ id: i + 1 })),
    });

    const shelf = await trendingInTopGenreShelf(makeVector(), new Set(), 'Bearer x');
    expect(shelf).not.toBeNull();
    expect(mockedInternalGet).toHaveBeenCalledWith(
      '/api/movies/discover',
      { with_genres: '28', sort_by: 'popularity.desc' },
      'Bearer x',
    );
    expect(shelf!.id).toBe(`${SHELF_ID.trendingInTopGenre}:28`);
    expect(shelf!.title).toBe('Trending in Action');
    expect(shelf!.mediaType).toBe('movie');
    expect(shelf!.confidence).toBe('low');
    expect(shelf!.items).toHaveLength(10);
  });

  it('falls back to a generic label for unmapped genre ids', async () => {
    mockedTopGenreIds.mockReturnValueOnce([99999]);
    mockedInternalGet.mockResolvedValueOnce({
      results: Array.from({ length: 6 }, (_, i) => ({ id: i + 1 })),
    });

    const shelf = await trendingInTopGenreShelf(makeVector(), new Set(), undefined);
    expect(shelf!.title).toContain('Trending in');
  });

  it('excludes items in the exclude set', async () => {
    mockedTopGenreIds.mockReturnValueOnce([28]);
    mockedInternalGet.mockResolvedValueOnce({
      results: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }, { id: 6 }],
    });

    const shelf = await trendingInTopGenreShelf(makeVector(), new Set([2, 4]), undefined);
    const ids = shelf!.items.map(i => (i as { id: number }).id);
    expect(ids).not.toContain(2);
    expect(ids).not.toContain(4);
  });

  it('returns null when /discover returns null', async () => {
    mockedTopGenreIds.mockReturnValueOnce([28]);
    mockedInternalGet.mockResolvedValueOnce(null);
    const shelf = await trendingInTopGenreShelf(makeVector(), new Set(), undefined);
    expect(shelf).toBeNull();
  });

  it('returns null when /discover returns an empty list', async () => {
    mockedTopGenreIds.mockReturnValueOnce([28]);
    mockedInternalGet.mockResolvedValueOnce({ results: [] });
    const shelf = await trendingInTopGenreShelf(makeVector(), new Set(), undefined);
    expect(shelf).toBeNull();
  });
});
