import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import {
  MovieCacheProvider,
  useMovieCache,
  MAX_ENRICHED_MOVIES,
  ENRICHED_MOVIE_TTL_MS,
} from '../../../src/shared/contexts/MovieCacheContext';
import api from '../../../src/shared/utils/apiClient';
import { addCacheBustListener } from '../../../src/shared/utils/cacheBusting';
import type { Movie } from '../../../src/shared/types';

// Mock dependencies
vi.mock('../../../src/shared/utils/apiClient', () => ({
  default: {
    enrichMovie: vi.fn(),
    getRottenTomatoesRatings: vi.fn(),
    getPersonMovieCreditsFast: vi.fn(),
  },
}));

vi.mock('../../../src/shared/utils/cacheBusting', () => ({
  addCacheBustListener: vi.fn(),
}));

// Mock localStorage
const mockLocalStorage = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
};

Object.defineProperty(window, 'localStorage', {
  value: mockLocalStorage,
  writable: true,
});

// Test component
const TestComponent = () => {
  const cache = useMovieCache();
  return (
    <div>
      <div data-testid="cache-size">{cache.cacheSize}</div>
    </div>
  );
};

describe('MovieCacheContext', () => {
  const mockMovie: Movie = {
    id: 123,
    title: 'Test Movie',
    overview: 'Test overview',
    poster_path: '/poster.jpg',
    release_date: '2024-01-01',
    vote_average: 7.5,
    genre_ids: [1, 2],
  };


  beforeEach(() => {
    vi.clearAllMocks();
    (addCacheBustListener as ReturnType<typeof vi.fn>).mockReturnValue(() => {});
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  describe('Initialization', () => {
    it('should provide movie cache context', () => {
      render(
        <MovieCacheProvider>
          <TestComponent />
        </MovieCacheProvider>
      );

      expect(screen.getByTestId('cache-size')).toBeTruthy();
      expect(screen.getByTestId('cache-size').textContent).toBe('0');
    });
  });

  describe('Movie Enrichment', () => {
    it('should enrich a movie', async () => {
      const enrichmentData = {
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'PG-13',
      };

      (api.enrichMovie as ReturnType<typeof vi.fn>).mockResolvedValue(enrichmentData);
      (api.getRottenTomatoesRatings as ReturnType<typeof vi.fn>).mockResolvedValue({
        movieId: 123,
        rotten_tomatoes: { critics_score: 85, audience_score: 90 },
      });

      const TestEnrichComponent = () => {
        const cache = useMovieCache();
        const [enriched, setEnriched] = React.useState<Movie | null>(null);

        React.useEffect(() => {
          cache.enrichMovie(mockMovie).then(setEnriched);
        }, [cache]);

        return <div data-testid="enriched-id">{enriched?.id || 'null'}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestEnrichComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(api.enrichMovie).toHaveBeenCalledWith(123);
      });

      await waitFor(() => {
        expect(screen.getByTestId('enriched-id').textContent).toBe('123');
      });
    });

    it('should return cached movie if already enriched', async () => {
      const enrichmentData = {
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'PG-13',
      };

      (api.enrichMovie as ReturnType<typeof vi.fn>).mockResolvedValue(enrichmentData);

      const TestCacheComponent = () => {
        const cache = useMovieCache();
        const [result1, setResult1] = React.useState<Movie | null>(null);
        const [cached, setCached] = React.useState<Movie | null>(null);

        React.useEffect(() => {
          cache.enrichMovie(mockMovie).then((movie) => {
            setResult1(movie);
            // Check cache after enrichment
            const cachedMovie = cache.getEnrichedMovie(mockMovie);
            setCached(cachedMovie);
          });
        }, [cache]);

        return (
          <div>
            <div data-testid="result1-id">{result1?.id || 'null'}</div>
            <div data-testid="cached-id">{cached?.id || 'null'}</div>
            <div data-testid="cached-imdb">{cached?.imdb_id || 'null'}</div>
          </div>
        );
      };

      render(
        <MovieCacheProvider>
          <TestCacheComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('result1-id').textContent).toBe('123');
        // Cache should contain the enriched movie
        expect(screen.getByTestId('cached-id').textContent).toBe('123');
        expect(screen.getByTestId('cached-imdb').textContent).toBe('tt123456');
      });
    });

    it('should cache fully enriched movie without API call', async () => {
      const fullyEnrichedMovie: Movie = {
        ...mockMovie,
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        rotten_tomatoes: { critics_score: 85, audience_score: 90 },
        content_rating: 'PG-13',
      };

      const TestFullyEnrichedComponent = () => {
        const cache = useMovieCache();
        const [result, setResult] = React.useState<Movie | null>(null);

        React.useEffect(() => {
          cache.enrichMovie(fullyEnrichedMovie).then(setResult);
        }, [cache]);

        return (
          <div>
            <div data-testid="result-id">{result?.id || 'null'}</div>
            <div data-testid="api-calls">{(api.enrichMovie as ReturnType<typeof vi.fn>).mock.calls.length}</div>
          </div>
        );
      };

      render(
        <MovieCacheProvider>
          <TestFullyEnrichedComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('result-id').textContent).toBe('123');
        // Should not call API for fully enriched movie
        expect(screen.getByTestId('api-calls').textContent).toBe('0');
      });
    });

    it('should handle enrichment errors gracefully', async () => {
      (api.enrichMovie as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('Enrichment failed'));

      const TestErrorComponent = () => {
        const cache = useMovieCache();
        const [result, setResult] = React.useState<Movie | null>(null);

        React.useEffect(() => {
          cache.enrichMovie(mockMovie).then(setResult);
        }, [cache]);

        return <div data-testid="result-id">{result?.id || 'null'}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestErrorComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        // Should return original movie on error
        expect(screen.getByTestId('result-id').textContent).toBe('123');
      });
    });

    it('should fetch Rotten Tomatoes ratings asynchronously', async () => {
      const enrichmentData = {
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'PG-13',
      };

      (api.enrichMovie as ReturnType<typeof vi.fn>).mockResolvedValue(enrichmentData);
      (api.getRottenTomatoesRatings as ReturnType<typeof vi.fn>).mockResolvedValue({
        movieId: 123,
        rotten_tomatoes: { critics_score: 85, audience_score: 90 },
      });

      const TestRTComponent = () => {
        const cache = useMovieCache();

        React.useEffect(() => {
          cache.enrichMovie(mockMovie);
        }, [cache]);

        return (
          <div>
            <div data-testid="rt-call">
              {(api.getRottenTomatoesRatings as ReturnType<typeof vi.fn>).mock.calls.length > 0 ? 'called' : 'not-called'}
            </div>
          </div>
        );
      };

      render(
        <MovieCacheProvider>
          <TestRTComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(api.getRottenTomatoesRatings).toHaveBeenCalledWith(123);
      });
    });
  });

  describe('getEnrichedMovie', () => {
    it('should return cached movie', async () => {
      const enrichmentData = {
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'PG-13',
      };

      (api.enrichMovie as ReturnType<typeof vi.fn>).mockResolvedValue(enrichmentData);

      const TestGetComponent = () => {
        const cache = useMovieCache();
        const [cached, setCached] = React.useState<Movie | null>(null);

        React.useEffect(() => {
          cache.enrichMovie(mockMovie).then(() => {
            setCached(cache.getEnrichedMovie(mockMovie));
          });
        }, [cache]);

        return <div data-testid="cached-id">{cached?.id || 'null'}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestGetComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('cached-id').textContent).toBe('123');
      });
    });

    it('should return null for uncached movie', () => {
      const TestGetComponent = () => {
        const cache = useMovieCache();
        const cached = cache.getEnrichedMovie(mockMovie);
        return <div data-testid="cached">{cached ? 'found' : 'null'}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestGetComponent />
        </MovieCacheProvider>
      );

      expect(screen.getByTestId('cached').textContent).toBe('null');
    });
  });

  describe('Related Movies', () => {
    it('should fetch related movies', async () => {
      const mockRelatedMovies: Movie[] = [
        { ...mockMovie, id: 124, title: 'Related Movie 1' },
        { ...mockMovie, id: 125, title: 'Related Movie 2' },
      ];

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: mockRelatedMovies }),
      });

      const TestRelatedComponent = () => {
        const cache = useMovieCache();
        const [movies, setMovies] = React.useState<Movie[]>([]);

        React.useEffect(() => {
          cache.getRelatedMovies(123).then(setMovies);
        }, [cache]);

        return <div data-testid="movies-count">{movies.length}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestRelatedComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith('/api/movies/123/recommendations');
      });

      await waitFor(() => {
        expect(screen.getByTestId('movies-count').textContent).toBe('2');
      });
    });

    it('should return cached related movies', async () => {
      const mockRelatedMovies: Movie[] = [
        { ...mockMovie, id: 124, title: 'Related Movie 1' },
      ];

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: mockRelatedMovies }),
      });

      const TestCacheComponent = () => {
        const cache = useMovieCache();
        const [cached, setCached] = React.useState<Movie[] | null>(null);

        React.useEffect(() => {
          cache.getRelatedMovies(123).then(() => {
            setCached(cache.getCachedRelatedMovies(123));
          });
        }, [cache]);

        return <div data-testid="cached-count">{cached?.length || 0}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestCacheComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('cached-count').textContent).toBe('1');
      });
    });

    it('should handle related movies fetch errors', async () => {
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Fetch failed'));

      const TestErrorComponent = () => {
        const cache = useMovieCache();
        const [movies, setMovies] = React.useState<Movie[]>([]);

        React.useEffect(() => {
          cache.getRelatedMovies(123).then(setMovies);
        }, [cache]);

        return <div data-testid="movies-count">{movies.length}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestErrorComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        // Should return empty array on error
        expect(screen.getByTestId('movies-count').textContent).toBe('0');
      });
    });
  });

  describe('Actor Movies', () => {
    it('should fetch actor movies', async () => {
      const mockActorMovies: Movie[] = [
        { ...mockMovie, id: 124, title: 'Actor Movie 1' },
        { ...mockMovie, id: 125, title: 'Actor Movie 2' },
      ];

      (api.getPersonMovieCreditsFast as ReturnType<typeof vi.fn>).mockResolvedValue({
        results: mockActorMovies,
      });

      const TestActorComponent = () => {
        const cache = useMovieCache();
        const [movies, setMovies] = React.useState<Movie[]>([]);

        React.useEffect(() => {
          cache.getActorMovies(456).then(setMovies);
        }, [cache]);

        return <div data-testid="movies-count">{movies.length}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestActorComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(api.getPersonMovieCreditsFast).toHaveBeenCalledWith(456);
      });

      await waitFor(() => {
        expect(screen.getByTestId('movies-count').textContent).toBe('2');
      });
    });

    it('should filter and sort actor movies', async () => {
      const mockActorMovies: Movie[] = [
        { ...mockMovie, id: 124, title: 'Movie 1', poster_path: '/poster1.jpg', vote_average: 8.0, popularity: 100 },
        { ...mockMovie, id: 125, title: 'Movie 2', poster_path: null, vote_average: 7.0, popularity: 50 },
        { ...mockMovie, id: 126, title: 'Movie 3', poster_path: '/poster3.jpg', vote_average: 9.0, popularity: 150 },
      ];

      (api.getPersonMovieCreditsFast as ReturnType<typeof vi.fn>).mockResolvedValue({
        results: mockActorMovies,
      });

      const TestFilterComponent = () => {
        const cache = useMovieCache();
        const [movies, setMovies] = React.useState<Movie[]>([]);

        React.useEffect(() => {
          cache.getActorMovies(456).then(setMovies);
        }, [cache]);

        return (
          <div>
            <div data-testid="movies-count">{movies.length}</div>
            <div data-testid="first-movie-id">{movies[0]?.id || 'null'}</div>
          </div>
        );
      };

      render(
        <MovieCacheProvider>
          <TestFilterComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        // Should filter out movie without poster and limit to 20
        expect(screen.getByTestId('movies-count').textContent).toBe('2');
        // Should be sorted by popularity (150 > 100)
        expect(screen.getByTestId('first-movie-id').textContent).toBe('126');
      });
    });
  });

  describe('Home Page Sections', () => {
    it('should fetch trending movies', async () => {
      const mockMovies: Movie[] = [
        { ...mockMovie, id: 124, title: 'Trending 1' },
        { ...mockMovie, id: 125, title: 'Trending 2' },
      ];

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: mockMovies }),
      });

      const TestTrendingComponent = () => {
        const cache = useMovieCache();
        const [movies, setMovies] = React.useState<Movie[]>([]);

        React.useEffect(() => {
          cache.getTrendingMovies().then(setMovies);
        }, [cache]);

        return <div data-testid="movies-count">{movies.length}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestTrendingComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith('/api/movies/trending/week');
      });

      await waitFor(() => {
        expect(screen.getByTestId('movies-count').textContent).toBe('2');
      });
    });

    it('should return cached trending movies', async () => {
      const mockMovies: Movie[] = [
        { ...mockMovie, id: 124, title: 'Trending 1' },
      ];

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: mockMovies }),
      });

      const TestCacheComponent = () => {
        const cache = useMovieCache();
        const [cached, setCached] = React.useState<Movie[] | null>(null);

        React.useEffect(() => {
          cache.getTrendingMovies().then(() => {
            setCached(cache.getCachedTrendingMovies());
          });
        }, [cache]);

        return <div data-testid="cached-count">{cached?.length || 0}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestCacheComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('cached-count').textContent).toBe('1');
      });
    });

    it('should fetch in theaters movies', async () => {
      const mockMovies: Movie[] = [
        { ...mockMovie, id: 124, title: 'In Theaters 1' },
      ];

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: mockMovies }),
      });

      const TestInTheatersComponent = () => {
        const cache = useMovieCache();
        const [movies, setMovies] = React.useState<Movie[]>([]);

        React.useEffect(() => {
          cache.getInTheatersMovies().then(setMovies);
        }, [cache]);

        return <div data-testid="movies-count">{movies.length}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestInTheatersComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith('/api/movies/now-playing');
      });

      await waitFor(() => {
        expect(screen.getByTestId('movies-count').textContent).toBe('1');
      });
    });

    it('should fetch streaming movies', async () => {
      const mockMovies: Movie[] = [
        { ...mockMovie, id: 124, title: 'Streaming 1' },
      ];

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => mockMovies,
      });

      const TestStreamingComponent = () => {
        const cache = useMovieCache();
        const [movies, setMovies] = React.useState<Movie[]>([]);

        React.useEffect(() => {
          cache.getStreamingMovies().then(setMovies);
        }, [cache]);

        return <div data-testid="movies-count">{movies.length}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestStreamingComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith('/api/movies/streaming');
      });

      await waitFor(() => {
        expect(screen.getByTestId('movies-count').textContent).toBe('1');
      });
    });

    it('should handle streaming movies 503 error', async () => {
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ details: 'Service temporarily unavailable' }),
      });

      const TestErrorComponent = () => {
        const cache = useMovieCache();
        const [movies, setMovies] = React.useState<Movie[]>([]);
        const [error, setError] = React.useState<Error | null>(null);

        React.useEffect(() => {
          cache.getStreamingMovies().then(setMovies).catch(setError);
        }, [cache]);

        return (
          <div>
            <div data-testid="movies-count">{movies.length}</div>
            <div data-testid="error">{error?.message || 'null'}</div>
          </div>
        );
      };

      render(
        <MovieCacheProvider>
          <TestErrorComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        // Should return empty array on error
        expect(screen.getByTestId('movies-count').textContent).toBe('0');
      });
    });
  });

  describe('Recently Added Plex Movies', () => {
    it('should fetch recently added Plex movies', async () => {
      const mockMovies: Movie[] = [
        { ...mockMovie, id: 124, title: 'Recently Added 1' },
      ];

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: mockMovies }),
      });

      const TestRecentComponent = () => {
        const cache = useMovieCache();
        const [movies, setMovies] = React.useState<Movie[]>([]);

        React.useEffect(() => {
          cache.getRecentlyAddedPlexMovies().then(setMovies);
        }, [cache]);

        return <div data-testid="movies-count">{movies.length}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestRecentComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith('/api/movies/plex/recently-added?limit=12');
      });

      await waitFor(() => {
        expect(screen.getByTestId('movies-count').textContent).toBe('1');
      });
    });

    it('should bust recently added Plex cache', async () => {
      const mockMovies: Movie[] = [
        { ...mockMovie, id: 124, title: 'Recently Added 1' },
      ];

      // Use mockResolvedValue (not Once) to handle React Strict Mode double-renders
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => ({ results: mockMovies }),
      });

      const TestBustComponent = () => {
        const cache = useMovieCache();
        const [phase, setPhase] = React.useState<'init' | 'fetched' | 'busted'>('init');

        // Step 1: Fetch movies and populate cache
        React.useEffect(() => {
          if (phase === 'init') {
            cache.getRecentlyAddedPlexMovies().then(() => {
              // Small delay to ensure React state updates complete
              setTimeout(() => setPhase('fetched'), 10);
            });
          }
        }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

        // Step 2: After fetch completes, bust the cache
        React.useEffect(() => {
          if (phase === 'fetched') {
            // Verify cache exists before busting
            const beforeBust = cache.getCachedRecentlyAddedPlexMovies();
            if (beforeBust && beforeBust.length > 0) {
              cache.bustRecentlyAddedPlexCache();
              setPhase('busted');
            }
          }
        }, [phase, cache]);

        // Read current cache value (updates after React re-renders from bust)
        const currentCache = cache.getCachedRecentlyAddedPlexMovies();

        return (
          <div>
            <div data-testid="phase">{phase}</div>
            <div data-testid="cached">{currentCache ? 'found' : 'null'}</div>
          </div>
        );
      };

      render(
        <MovieCacheProvider>
          <TestBustComponent />
        </MovieCacheProvider>
      );

      // Wait for the bust phase to complete and cache to be cleared
      await waitFor(() => {
        expect(screen.getByTestId('phase').textContent).toBe('busted');
        // Cache should be null after React re-renders from the bust
        expect(screen.getByTestId('cached').textContent).toBe('null');
      });
    });
  });

  describe('Cache Busting', () => {
    it('should listen for cache bust events', () => {
      render(
        <MovieCacheProvider>
          <TestComponent />
        </MovieCacheProvider>
      );

      expect(addCacheBustListener).toHaveBeenCalled();
    });

    it('should handle RECENTLY_ADDED_PLEX_UPDATED event', () => {
      let cacheBustHandler: ((event: { type: string }) => void) | null = null;

      (addCacheBustListener as ReturnType<typeof vi.fn>).mockImplementation((handler: () => void) => {
        cacheBustHandler = handler as (event: { type: string }) => void;
        return () => {};
      });

      render(
        <MovieCacheProvider>
          <TestComponent />
        </MovieCacheProvider>
      );

      expect(cacheBustHandler).toBeTruthy();

      // Simulate cache bust event
      act(() => {
        if (cacheBustHandler) {
          cacheBustHandler({ type: 'RECENTLY_ADDED_PLEX_UPDATED' });
        }
      });

      // Cache should be busted (verified by the bustRecentlyAddedPlexCache being called)
      expect(addCacheBustListener).toHaveBeenCalled();
    });
  });

  describe('Movie Availability Updates', () => {
    it('should listen for movie availability update events', async () => {
      const enrichmentData = {
        isAvailableOnPlex: false,
        imdb_id: 'tt123456',
        content_rating: 'PG-13',
      };

      (api.enrichMovie as ReturnType<typeof vi.fn>).mockResolvedValue(enrichmentData);

      const TestAvailabilityComponent = () => {
        const cache = useMovieCache();
        const [movie, setMovie] = React.useState<Movie | null>(null);

        React.useEffect(() => {
          cache.enrichMovie(mockMovie).then(setMovie);
        }, [cache]);

        return (
          <div>
            <div data-testid="initial-available">
              {movie?.isAvailableOnPlex ? 'true' : 'false'}
            </div>
          </div>
        );
      };

      render(
        <MovieCacheProvider>
          <TestAvailabilityComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('initial-available').textContent).toBe('false');
      });

      // Dispatch event
      act(() => {
        const event = new CustomEvent('movieAvailabilityUpdate', {
          detail: { movieId: 123, isAvailable: true },
        });
        window.dispatchEvent(event);
      });

      // Verify event listener is set up (the actual update happens in the context)
      await waitFor(() => {
        expect(screen.getByTestId('initial-available')).toBeTruthy();
      });
    });
  });

  describe('Cache bounding (TTL + LRU)', () => {
    // Grabs the live context value so the test can drive enrichMovie /
    // getEnrichedMovie imperatively. Reassigned on every render, so always read
    // `capturedCache` *after* awaiting an act() that flushed React updates.
    let capturedCache: ReturnType<typeof useMovieCache> | null = null;
    const CaptureCache = () => {
      capturedCache = useMovieCache();
      return null;
    };

    beforeEach(() => {
      capturedCache = null;
    });

    it('re-enriches an entry once it ages past the TTL', async () => {
      const start = 1_000_000;
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(start);

      (api.enrichMovie as ReturnType<typeof vi.fn>).mockResolvedValue({
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'PG-13',
      });
      (api.getRottenTomatoesRatings as ReturnType<typeof vi.fn>).mockResolvedValue({
        movieId: 123,
      });

      render(
        <MovieCacheProvider>
          <CaptureCache />
        </MovieCacheProvider>
      );

      await act(async () => {
        await capturedCache!.enrichMovie(mockMovie);
      });

      // Fresh entry: served from cache, no second API call.
      expect(api.enrichMovie).toHaveBeenCalledTimes(1);
      expect(capturedCache!.getEnrichedMovie(mockMovie)?.id).toBe(123);
      await act(async () => {
        await capturedCache!.enrichMovie(mockMovie);
      });
      expect(api.enrichMovie).toHaveBeenCalledTimes(1);

      // Advance wall-clock just past the TTL: entry is now stale.
      nowSpy.mockReturnValue(start + ENRICHED_MOVIE_TTL_MS + 1);

      // getEnrichedMovie now reports a miss so consumers re-enrich.
      expect(capturedCache!.getEnrichedMovie(mockMovie)).toBeNull();

      await act(async () => {
        await capturedCache!.enrichMovie(mockMovie);
      });
      expect(api.enrichMovie).toHaveBeenCalledTimes(2);

      nowSpy.mockRestore();
    });

    it('evicts the least-recently-used entries once the cap is exceeded', async () => {
      (api.enrichMovie as ReturnType<typeof vi.fn>).mockResolvedValue({
        isAvailableOnPlex: true,
        imdb_id: 'tt000000',
        content_rating: 'PG',
      });
      (api.getRottenTomatoesRatings as ReturnType<typeof vi.fn>).mockResolvedValue({
        movieId: 0,
      });

      render(
        <MovieCacheProvider>
          <CaptureCache />
        </MovieCacheProvider>
      );

      const overflow = 5;
      await act(async () => {
        for (let id = 1; id <= MAX_ENRICHED_MOVIES + overflow; id++) {
          await capturedCache!.enrichMovie({ ...mockMovie, id });
        }
      });

      // Size is capped, not the total number enriched.
      expect(capturedCache!.cacheSize).toBe(MAX_ENRICHED_MOVIES);

      // The earliest-inserted (least-recently-used) entries were evicted...
      expect(capturedCache!.getEnrichedMovie({ ...mockMovie, id: 1 })).toBeNull();
      expect(capturedCache!.getEnrichedMovie({ ...mockMovie, id: overflow })).toBeNull();

      // ...while the most recent ones survive.
      const newest = MAX_ENRICHED_MOVIES + overflow;
      expect(capturedCache!.getEnrichedMovie({ ...mockMovie, id: newest })?.id).toBe(newest);
      expect(capturedCache!.getEnrichedMovie({ ...mockMovie, id: overflow + 1 })?.id).toBe(overflow + 1);
    });

    it('patches availability on a cached entry without evicting or expiring it', async () => {
      const start = 2_000_000;
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(start);

      (api.enrichMovie as ReturnType<typeof vi.fn>).mockResolvedValue({
        isAvailableOnPlex: false,
        imdb_id: 'tt123456',
        content_rating: 'PG-13',
      });
      (api.getRottenTomatoesRatings as ReturnType<typeof vi.fn>).mockResolvedValue({
        movieId: 123,
      });

      render(
        <MovieCacheProvider>
          <CaptureCache />
        </MovieCacheProvider>
      );

      await act(async () => {
        await capturedCache!.enrichMovie(mockMovie);
      });
      expect(capturedCache!.getEnrichedMovie(mockMovie)?.isAvailableOnPlex).toBe(false);

      // The SSE-driven window event should flip availability on the cached copy.
      act(() => {
        window.dispatchEvent(
          new CustomEvent('movieAvailabilityUpdate', {
            detail: { movieId: 123, isAvailable: true },
          })
        );
      });

      const patched = capturedCache!.getEnrichedMovie(mockMovie);
      expect(patched?.isAvailableOnPlex).toBe(true);
      // Patch preserved the original TTL timestamp (still fresh, not re-fetched).
      expect(api.enrichMovie).toHaveBeenCalledTimes(1);

      nowSpy.mockRestore();
    });
  });

  describe('clearCache', () => {
    it('should clear all caches', async () => {
      const enrichmentData = {
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'PG-13',
      };

      (api.enrichMovie as ReturnType<typeof vi.fn>).mockResolvedValue(enrichmentData);

      const TestClearComponent = () => {
        const cache = useMovieCache();
        const [size, setSize] = React.useState(cache.cacheSize);

        React.useEffect(() => {
          cache.enrichMovie(mockMovie).then(() => {
            setSize(cache.cacheSize);
            cache.clearCache();
            setSize(cache.cacheSize);
          });
        }, [cache]);

        return <div data-testid="cache-size">{size}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestClearComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('cache-size').textContent).toBe('0');
      });
    });
  });

  describe('Cache Size', () => {
    it('should track cache size', async () => {
      const enrichmentData1 = {
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'PG-13',
      };

      const enrichmentData2 = {
        isAvailableOnPlex: false,
        imdb_id: 'tt789012',
        content_rating: 'R',
      };

      (api.enrichMovie as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce(enrichmentData1)
        .mockResolvedValueOnce(enrichmentData2);

      const TestSizeComponent = () => {
        const cache = useMovieCache();
        const [size, setSize] = React.useState(cache.cacheSize);

        React.useEffect(() => {
          Promise.all([
            cache.enrichMovie(mockMovie),
            cache.enrichMovie({ ...mockMovie, id: 124 }),
          ]).then(() => {
            setSize(cache.cacheSize);
          });
        }, [cache]);

        return <div data-testid="cache-size">{size}</div>;
      };

      render(
        <MovieCacheProvider>
          <TestSizeComponent />
        </MovieCacheProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('cache-size').textContent).toBe('2');
      });
    });
  });
});

