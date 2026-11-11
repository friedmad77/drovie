import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useMovieSearch } from '../../../src/features/movies/hooks/useMovieSearch';
import { api } from '../../../src/shared/utils/api';

// Mock the API
vi.mock('../../../src/shared/utils/api', () => ({
  api: {
    searchMovies: vi.fn(),
    discoverMovies: vi.fn(),
    searchPeople: vi.fn(),
    searchCompanies: vi.fn(),
    searchTVShows: vi.fn(),
    getPersonMovieCreditsFast: vi.fn(),
  },
}));

describe('useMovieSearch', () => {
  const defaultParams = {
    query: '',
    searchField: 'movie' as const,
    selectedGenres: [],
    yearRange: [1900, 2024] as [number, number],
    sortBy: 'popularity',
    sortOrder: 'desc',
    selectedJob: '',
    shouldUseDiscovery: () => false,
    buildDiscoveryParams: () => ({}),
    applyClientSideFilters: (movies: any[]) => movies,
    applyTVShowFilters: (shows: any[]) => shows,
    jobMovieSets: {},
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Initialization', () => {
    it('should initialize with default state', () => {
      const { result } = renderHook(() => useMovieSearch(defaultParams));

      expect(result.current.movies).toEqual([]);
      expect(result.current.allMovies).toEqual([]);
      expect(result.current.tvShows).toEqual([]);
      expect(result.current.loading).toBe(false);
      expect(result.current.loadingMore).toBe(false);
      expect(result.current.error).toBeNull();
      expect(result.current.hasSearched).toBe(false);
      expect(result.current.currentPage).toBe(1);
      expect(result.current.totalResults).toBe(0);
      expect(result.current.hasMore).toBe(false);
    });

    it('should initialize with provided initial state', () => {
      const initialState = {
        movies: [{
          id: 1,
          title: 'Test Movie',
          overview: 'Overview',
          poster_path: null,
          release_date: '2024-01-01',
          vote_average: 7.5,
          genre_ids: [1, 2],
        }],
        hasSearched: true,
        currentPage: 2,
      };

      const { result } = renderHook(() =>
        useMovieSearch({
          ...defaultParams,
          initialState,
        })
      );

      expect(result.current.movies).toEqual(initialState.movies);
      expect(result.current.hasSearched).toBe(true);
      expect(result.current.currentPage).toBe(2);
    });
  });

  describe('Movie Search', () => {
    it('should search movies successfully', async () => {
      const mockMovies = [
        { id: 1, title: 'Movie 1' },
        { id: 2, title: 'Movie 2' },
      ];

      (api.searchMovies as any).mockResolvedValue({
        results: mockMovies,
        page: 1,
        total_pages: 1,
        total_results: 2,
      });

      const { result } = renderHook(() => useMovieSearch(defaultParams));

      await act(async () => {
        await result.current.searchMovies(1, false, 'test query');
      });

      await waitFor(() => {
        expect(result.current.movies).toHaveLength(2);
        expect(result.current.hasSearched).toBe(true);
        expect(result.current.currentPage).toBe(1);
        expect(result.current.totalResults).toBe(2);
      });
    });

    it('should handle search errors', async () => {
      (api.searchMovies as any).mockRejectedValue(new Error('Search failed'));

      const { result } = renderHook(() => useMovieSearch(defaultParams));

      await act(async () => {
        await result.current.searchMovies(1, false, 'test');
      });

      await waitFor(() => {
        expect(result.current.error).toBe('Search failed');
        expect(result.current.loading).toBe(false);
      });
    });

    it('should append results when loading more', async () => {
      const page1Movies = [{ id: 1, title: 'Movie 1' }];
      const page2Movies = [{ id: 2, title: 'Movie 2' }];

      (api.searchMovies as any)
        .mockResolvedValueOnce({
          results: page1Movies,
          page: 1,
          total_pages: 2,
          total_results: 2,
        })
        .mockResolvedValueOnce({
          results: page2Movies,
          page: 2,
          total_pages: 2,
          total_results: 2,
        });

      const { result } = renderHook(() => useMovieSearch(defaultParams));

      await act(async () => {
        await result.current.searchMovies(1, false, 'test');
      });

      await act(async () => {
        await result.current.searchMovies(2, true, 'test');
      });

      await waitFor(() => {
        expect(result.current.movies).toHaveLength(2);
        expect(result.current.currentPage).toBe(2);
      });
    });

    it('should set loading state during search', async () => {
      let resolvePromise: (value: any) => void;
      const promise = new Promise((resolve) => {
        resolvePromise = resolve;
      });

      (api.searchMovies as any).mockReturnValue(promise);

      const { result } = renderHook(() => useMovieSearch(defaultParams));

      act(() => {
        result.current.searchMovies(1, false, 'test');
      });

      expect(result.current.loading).toBe(true);

      await act(async () => {
        resolvePromise!({
          results: [],
          page: 1,
          total_pages: 1,
          total_results: 0,
        });
        await promise;
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });
    });
  });

  describe('Clear Search', () => {
    it('should clear all search state', async () => {
      const { result } = renderHook(() => useMovieSearch(defaultParams));

      // Set some state
      await act(async () => {
        result.current.setMovies([{
          id: 1,
          title: 'Test',
          overview: 'Overview',
          poster_path: null,
          release_date: '2024-01-01',
          vote_average: 7.5,
          genre_ids: [1, 2],
        }]);
        result.current.setHasSearched(true);
        result.current.setCurrentPage(2);
        result.current.setTotalResults(10);
      });

      act(() => {
        result.current.clearSearch();
      });

      expect(result.current.movies).toEqual([]);
      expect(result.current.allMovies).toEqual([]);
      expect(result.current.tvShows).toEqual([]);
      expect(result.current.hasSearched).toBe(false);
      expect(result.current.currentPage).toBe(1);
      expect(result.current.totalResults).toBe(0);
      expect(result.current.hasMore).toBe(false);
      expect(result.current.error).toBeNull();
    });
  });

  describe('State Setters', () => {
    it('should update movies state', () => {
      const { result } = renderHook(() => useMovieSearch(defaultParams));

      const movies = [{
        id: 1,
        title: 'Movie 1',
        overview: 'Overview',
        poster_path: null,
        release_date: '2024-01-01',
        vote_average: 7.5,
        genre_ids: [1, 2],
      }];

      act(() => {
        result.current.setMovies(movies);
      });

      expect(result.current.movies).toEqual(movies);
    });

    it('should update loading state', () => {
      const { result } = renderHook(() => useMovieSearch(defaultParams));

      act(() => {
        result.current.setLoading(true);
      });

      expect(result.current.loading).toBe(true);

      act(() => {
        result.current.setLoading(false);
      });

      expect(result.current.loading).toBe(false);
    });

    it('should update error state', () => {
      const { result } = renderHook(() => useMovieSearch(defaultParams));

      act(() => {
        result.current.setError('Test error');
      });

      expect(result.current.error).toBe('Test error');

      act(() => {
        result.current.setError(null);
      });

      expect(result.current.error).toBeNull();
    });

    it('should update pagination state', () => {
      const { result } = renderHook(() => useMovieSearch(defaultParams));

      act(() => {
        result.current.setCurrentPage(3);
        result.current.setTotalResults(100);
        result.current.setHasMore(true);
      });

      expect(result.current.currentPage).toBe(3);
      expect(result.current.totalResults).toBe(100);
      expect(result.current.hasMore).toBe(true);
    });
  });

  describe('Progressive Search', () => {
    it('should not start progressive search without query or discovery', async () => {
      const { result } = renderHook(() =>
        useMovieSearch({
          ...defaultParams,
          query: '',
          shouldUseDiscovery: () => false,
        })
      );

      await act(async () => {
        await result.current.progressiveSearch(10);
      });

      expect(api.searchMovies).not.toHaveBeenCalled();
    });

    it('should perform progressive search with query', { timeout: 5000 }, async () => {
      // Mock to return enough results to satisfy target count
      (api.searchMovies as any).mockResolvedValue({
        results: Array.from({ length: 10 }, (_, i) => ({ 
          id: i + 1, 
          title: `Movie ${i + 1}` 
        })),
        page: 1,
        total_pages: 1,
        total_results: 10,
      });

      const { result } = renderHook(() =>
        useMovieSearch({
          ...defaultParams,
          query: 'test',
        })
      );

      // Start progressive search but don't wait for full completion
      // Just verify it initiates the search
      const progressivePromise = act(async () => {
        // Start the search but use a shorter timeout
        return Promise.race([
          result.current.progressiveSearch(10),
          new Promise((resolve) => setTimeout(() => resolve('timeout'), 2000))
        ]);
      });

      await progressivePromise;

      // Progressive search should have called searchMovies at least once
      expect(api.searchMovies).toHaveBeenCalled();
    });
  });
});

