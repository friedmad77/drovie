import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useMovieDetails } from '../../../src/features/movies/hooks/useMovieDetails';
import { useCachedEnrichment } from '../../../src/features/movies/hooks/useCachedEnrichment';

// Mock the GraphQL SDK
const mockGetMovieDetails = vi.fn();
vi.mock('../../../src/shared/graphql', () => ({
  sdk: {
    GetMovieDetails: (...args: unknown[]) => mockGetMovieDetails(...args),
  },
}));

// Mock the REST API client
const mockEnrichMovie = vi.fn();
vi.mock('../../../src/shared/utils/apiClient', () => ({
  apiClient: {
    enrichMovie: (...args: unknown[]) => mockEnrichMovie(...args),
  },
}));

// Mock Sentry
vi.mock('@sentry/react', () => ({
  captureException: vi.fn(),
}));

// Mock useCachedEnrichment
vi.mock('../../../src/features/movies/hooks/useCachedEnrichment', () => ({
  useCachedEnrichment: vi.fn((movie) => ({
    enrichedMovie: movie,
    elementRef: { current: null },
  })),
}));

describe('useMovieDetails', () => {
  const mockMovie = {
    id: 1,
    title: 'Test Movie',
    overview: 'Test overview',
    poster_path: '/poster.jpg',
    release_date: '2024-01-01',
    vote_average: 7.5,
    genre_ids: [1, 2],
  };

  const mockGraphQLResponse = {
    movie: {
      id: 1,
      title: 'Test Movie',
      overview: 'Test overview',
      posterPath: '/poster.jpg',
      backdropPath: '/backdrop.jpg',
      releaseDate: '2024-01-01',
      voteAverage: 7.5,
      runtime: 120,
      tagline: 'Test tagline',
      imdbId: 'tt1234567',
      contentRating: 'PG-13',
      popularity: 100,
      isBlocked: false,
      genres: [
        { id: 1, name: 'Action' },
        { id: 2, name: 'Drama' },
      ],
      director: {
        id: 1,
        name: 'Test Director',
        profilePath: '/director.jpg',
      },
      credits: {
        cast: [
          { id: 1, name: 'Actor 1', character: 'Character 1', profilePath: '/actor1.jpg', order: 0 },
          { id: 2, name: 'Actor 2', character: 'Character 2', profilePath: '/actor2.jpg', order: 1 },
        ],
      },
      plex: {
        isAvailable: false,
        isManualOverride: false,
        backgroundSquare: null,
        clearLogo: null,
      },
      rottenTomatoes: null,
      productionCompanies: [],
      watchProviders: [],
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Initialization', () => {
    it('should initialize with null movie details when no movieId provided', () => {
      const { result } = renderHook(() => useMovieDetails({}));

      expect(result.current.movieDetails).toBeNull();
      expect(result.current.cast).toEqual([]);
      expect(result.current.loading).toBe(false);
      expect(result.current.error).toBeNull();
      expect(result.current.movie).toBeNull();
    });

    it('should initialize with initialMovie when provided', () => {
      const { result } = renderHook(() =>
        useMovieDetails({ initialMovie: mockMovie })
      );

      expect(result.current.movie).toEqual(mockMovie);
      expect(result.current.movieDetails).toBeNull();
    });

    it('should fetch movie details when movieId is provided', async () => {
      mockGetMovieDetails.mockResolvedValue(mockGraphQLResponse);

      renderHook(() => useMovieDetails({ movieId: 1 }));

      await waitFor(() => {
        expect(mockGetMovieDetails).toHaveBeenCalledWith({ movieId: 1 });
      });
    });
  });

  describe('Data Fetching', () => {
    it('should fetch and set movie details successfully', async () => {
      mockGetMovieDetails.mockResolvedValue(mockGraphQLResponse);

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.movieDetails).toMatchObject({
        id: 1,
        title: 'Test Movie',
        director: 'Test Director',
        runtime: 120,
        tagline: 'Test tagline',
      });
      expect(result.current.movieDetails?.directorInfo).toEqual({
        id: 1,
        name: 'Test Director',
        profile_path: '/director.jpg',
      });
      expect(result.current.cast).toHaveLength(2);
      expect(result.current.error).toBeNull();
    });

    it('should set loading state during fetch', async () => {
      let resolveMovie: (value: unknown) => void;
      const moviePromise = new Promise((resolve) => {
        resolveMovie = resolve;
      });
      mockGetMovieDetails.mockReturnValue(moviePromise);

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      // Should be loading initially
      expect(result.current.loading).toBe(true);

      // Resolve the promise
      await act(async () => {
        resolveMovie!(mockGraphQLResponse);
        await moviePromise;
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });
    });

    it('should extract director from GraphQL response', async () => {
      mockGetMovieDetails.mockResolvedValue(mockGraphQLResponse);

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      await waitFor(() => {
        expect(result.current.movieDetails).toBeTruthy();
      });

      expect(result.current.movieDetails?.director).toBe('Test Director');
    });

    it('should use "Unknown" as director when no director in response', async () => {
      const responseWithoutDirector = {
        movie: {
          ...mockGraphQLResponse.movie,
          director: null,
        },
      };

      mockGetMovieDetails.mockResolvedValue(responseWithoutDirector);

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      await waitFor(() => {
        expect(result.current.movieDetails).toBeTruthy();
      });

      expect(result.current.movieDetails?.director).toBe('Unknown');
    });
  });

  describe('Error Handling', () => {
    it('should handle fetch errors when both GraphQL and REST fail', async () => {
      // Both GraphQL and REST must fail for error to be shown
      mockGetMovieDetails.mockRejectedValue(new Error('GraphQL failed'));
      mockEnrichMovie.mockRejectedValue(new Error('REST failed'));

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.error).toBe('Failed to load movie details');
      expect(result.current.movieDetails).toBeNull();
    });

    it('should fallback to REST when GraphQL fails', async () => {
      mockGetMovieDetails.mockRejectedValue(new Error('GraphQL failed'));
      mockEnrichMovie.mockResolvedValue({
        id: 1,
        title: 'Test Movie',
        overview: 'Test overview',
        poster_path: '/poster.jpg',
        backdrop_path: '/backdrop.jpg',
        release_date: '2024-01-01',
        vote_average: 7.5,
        genre_ids: [1, 2],
        genres: [{ id: 1, name: 'Action' }],
        runtime: 120,
        tagline: 'Test tagline',
        director: 'Test Director',
        cast: [{ id: 1, name: 'Actor 1', character: 'Character 1', profile_path: '/actor1.jpg', order: 0 }],
      });

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Should have loaded via REST fallback
      expect(result.current.error).toBeNull();
      expect(result.current.movieDetails).toBeTruthy();
      expect(result.current.movieDetails?.title).toBe('Test Movie');
    });

    it('should fallback to initialMovie when both GraphQL and REST fail', async () => {
      mockGetMovieDetails.mockRejectedValue(new Error('GraphQL failed'));
      mockEnrichMovie.mockRejectedValue(new Error('REST failed'));

      const { result } = renderHook(() =>
        useMovieDetails({ movieId: 1, initialMovie: mockMovie })
      );

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Should fallback to initial movie with default values
      expect(result.current.movieDetails).toEqual({
        ...mockMovie,
        runtime: 0,
        genres: [],
        director: 'Unknown',
        cast: [],
        tagline: '',
        backdrop_path: null,
      });
      expect(result.current.error).toBeNull();
    });

    it('should handle movie not found in GraphQL and REST', async () => {
      mockGetMovieDetails.mockResolvedValue({ movie: null });
      mockEnrichMovie.mockRejectedValue(new Error('Not found'));

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.error).toBe('Failed to load movie details');
    });

    it('should handle timeout errors with REST fallback', async () => {
      const abortError = new DOMException('Aborted', 'AbortError');
      mockGetMovieDetails.mockRejectedValue(abortError);
      mockEnrichMovie.mockResolvedValue({
        id: 1,
        title: 'Test Movie',
        overview: 'Test overview',
        poster_path: '/poster.jpg',
        release_date: '2024-01-01',
        vote_average: 7.5,
        genre_ids: [1, 2],
      });

      const { result } = renderHook(() =>
        useMovieDetails({ movieId: 1, initialMovie: mockMovie })
      );

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Should fallback to REST or initial movie
      expect(result.current.movieDetails).toBeTruthy();
    });
  });

  describe('Manual Fetch', () => {
    it('should allow manual fetch via fetchMovieDetails', async () => {
      mockGetMovieDetails.mockResolvedValue(mockGraphQLResponse);

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      // Wait for initial fetch
      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Clear mocks and manually fetch again
      vi.clearAllMocks();
      mockGetMovieDetails.mockResolvedValue(mockGraphQLResponse);

      await act(async () => {
        await result.current.fetchMovieDetails();
      });

      expect(mockGetMovieDetails).toHaveBeenCalledWith({ movieId: 1 });
    });

    it('should not fetch when movieId is not provided', async () => {
      const { result } = renderHook(() => useMovieDetails({}));

      await act(async () => {
        await result.current.fetchMovieDetails();
      });

      expect(mockGetMovieDetails).not.toHaveBeenCalled();
    });
  });

  describe('Movie and Enriched Movie', () => {
    it('should return movie from initialMovie or movieDetails', () => {
      const { result } = renderHook(() =>
        useMovieDetails({ initialMovie: mockMovie })
      );

      expect(result.current.movie).toEqual(mockMovie);
    });

    it('should return enriched movie from useCachedEnrichment', () => {
      const enrichedMovie = { ...mockMovie, enriched: true };
      vi.mocked(useCachedEnrichment).mockReturnValueOnce({
        enrichedMovie,
        elementRef: { current: null },
      });

      const { result } = renderHook(() =>
        useMovieDetails({ initialMovie: mockMovie })
      );

      // Should return the enriched movie from the hook
      expect(result.current.enrichedMovie).toEqual(enrichedMovie);
    });

    it('should return elementRef from useCachedEnrichment', () => {
      const mockRef = { current: document.createElement('div') };
      vi.mocked(useCachedEnrichment).mockReturnValueOnce({
        enrichedMovie: mockMovie,
        elementRef: mockRef,
      });

      const { result } = renderHook(() =>
        useMovieDetails({ initialMovie: mockMovie })
      );

      expect(result.current.elementRef).toBe(mockRef);
    });
  });

  describe('Edge Cases', () => {
    it('should handle movie with missing optional fields', async () => {
      const minimalResponse = {
        movie: {
          id: 1,
          title: 'Test Movie',
          overview: 'Test overview',
          posterPath: '/poster.jpg',
          backdropPath: null,
          releaseDate: '2024-01-01',
          voteAverage: 7.5,
          runtime: null,
          tagline: null,
          imdbId: null,
          contentRating: null,
          popularity: null,
          isBlocked: false,
          genres: null,
          director: null,
          credits: { cast: [] },
          plex: null,
          rottenTomatoes: null,
          productionCompanies: null,
          watchProviders: null,
        },
      };

      mockGetMovieDetails.mockResolvedValue(minimalResponse);

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      await waitFor(() => {
        expect(result.current.movieDetails).toBeTruthy();
      });

      expect(result.current.movieDetails?.tagline).toBe('');
      expect(result.current.movieDetails?.runtime).toBe(0);
      expect(result.current.movieDetails?.genres).toEqual([]);
    });

    it('should handle empty cast', async () => {
      const responseWithEmptyCast = {
        movie: {
          ...mockGraphQLResponse.movie,
          credits: { cast: [] },
        },
      };

      mockGetMovieDetails.mockResolvedValue(responseWithEmptyCast);

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.cast).toEqual([]);
    });

    it('should include isBlocked in movie details', async () => {
      const responseWithBlocked = {
        movie: {
          ...mockGraphQLResponse.movie,
          isBlocked: true,
        },
      };

      mockGetMovieDetails.mockResolvedValue(responseWithBlocked);

      const { result } = renderHook(() => useMovieDetails({ movieId: 1 }));

      await waitFor(() => {
        expect(result.current.movieDetails).toBeTruthy();
      });

      expect(result.current.movieDetails?.isBlocked).toBe(true);
    });
  });
});
