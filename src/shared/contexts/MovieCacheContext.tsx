import React, { createContext, useContext, useState, useCallback, ReactNode, useEffect, useRef } from 'react';
import { Movie, TVShow } from '../types';
import api from '../utils/apiClient';
import { addCacheBustListener, CacheBustEvent } from '../utils/cacheBusting';
import { useOptionalServerEvents, RequestChangedEvent } from './ServerEventsContext';
import { broadcastMovieAvailabilityUpdate } from '../hooks/usePlexAvailabilityCheck';

interface MovieCacheContextType {
  enrichMovie: (movie: Movie) => Promise<Movie>;
  getEnrichedMovie: (movie: Movie) => Movie | null;
  clearCache: () => void;
  cacheSize: number;
  // API response caching
  getRelatedMovies: (movieId: number) => Promise<Movie[]>;
  getCachedRelatedMovies: (movieId: number) => Movie[] | null;
  getActorMovies: (actorId: number) => Promise<Movie[]>;
  getCachedActorMovies: (actorId: number) => Movie[] | null;
  getActorTVShows: (actorId: number) => Promise<TVShow[]>;
  getCachedActorTVShows: (actorId: number) => TVShow[] | null;
  // Home page section caching
  getTrendingMovies: () => Promise<Movie[]>;
  getCachedTrendingMovies: () => Movie[] | null;
  getInTheatersMovies: () => Promise<Movie[]>;
  getCachedInTheatersMovies: () => Movie[] | null;
  getStreamingMovies: () => Promise<Movie[]>;
  getCachedStreamingMovies: () => Movie[] | null;
  // Plex section caching with cache busting
  getRecentlyAddedPlexMovies: () => Promise<Movie[]>;
  getCachedRecentlyAddedPlexMovies: () => Movie[] | null;
  bustRecentlyAddedPlexCache: () => void;
  // Continue watching section caching
  getContinueWatching: () => Promise<ContinueWatchingItem[]>;
  getCachedContinueWatching: () => ContinueWatchingItem[] | null;
  bustContinueWatchingCache: () => void;
  // Cache busting methods for sections
  bustTrendingMoviesCache: () => void;
  bustInTheatersMoviesCache: () => void;
  bustStreamingMoviesCache: () => void;
}

// Type for continue watching items (movies or episodes with progress)
export interface ContinueWatchingItem {
  id: number;
  title: string;
  name?: string; // For TV show compatibility
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average: number;
  genre_ids: number[];
  popularity: number;
  isAvailableOnPlex: boolean;
  isManualOverride: boolean;
  runtime?: number;
  viewOffset: number; // milliseconds watched
  watchDuration: number; // total duration in milliseconds
  lastViewedAt: number;
  contentType: 'movie' | 'episode';
  imdb_id?: string;
  content_rating?: string;
  plexRatingKey?: string; // Plex rating key for video playback
  episodeInfo?: {
    seasonNumber?: number;
    episodeNumber?: number;
    episodeTitle?: string;
    showId?: number; // TMDB TV show ID for navigation
  };
}

const MovieCacheContext = createContext<MovieCacheContextType | undefined>(undefined);

interface MovieCacheProviderProps {
  children: ReactNode;
}

// Helper function to check if a movie is fully enriched
const isFullyEnriched = (movie: Movie): boolean => {
  return movie.isAvailableOnPlex !== undefined &&
         movie.imdb_id !== undefined &&
         movie.rotten_tomatoes !== undefined &&
         movie.content_rating !== undefined;
};

// The enriched-movie cache is bounded on two axes so a long-lived tab neither
// grows without limit nor serves indefinitely-stale data:
//   - MAX_ENRICHED_MOVIES caps the number of entries (LRU eviction) -> memory bound.
//   - ENRICHED_MOVIE_TTL_MS ages entries out so fields other than availability
//     (RT scores, content rating, artwork) re-fetch on next access instead of
//     staying stale until a full page reload. Matches the backend's
//     cache_movie_data_hours (24h) default.
// (Availability itself is also self-healed live via the `movieAvailabilityUpdate`
// window event; the TTL is the backstop for every other field.)
export const MAX_ENRICHED_MOVIES = 200;
export const ENRICHED_MOVIE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedMovieEntry {
  movie: Movie;
  cachedAt: number; // Date.now() when stored; drives TTL staleness checks
}

// An entry is fresh when it exists and is younger than the TTL. Narrows the type
// so callers can access `entry.movie` without a further null check.
const isEntryFresh = (
  entry: CachedMovieEntry | undefined,
  now: number
): entry is CachedMovieEntry => !!entry && now - entry.cachedAt < ENRICHED_MOVIE_TTL_MS;

// Insert/refresh an entry, marking it most-recently-used, then evict the
// least-recently-used entries once the cap is exceeded. Map iteration order is
// insertion order, so deleting an existing key before re-setting it moves the
// entry to the newest position (an LRU "touch" on write).
const putEnrichedMovie = (
  prev: Map<number, CachedMovieEntry>,
  key: number,
  movie: Movie,
  now: number
): Map<number, CachedMovieEntry> => {
  const next = new Map(prev);
  next.delete(key);
  next.set(key, { movie, cachedAt: now });
  while (next.size > MAX_ENRICHED_MOVIES) {
    const oldest = next.keys().next().value;
    if (oldest === undefined) break;
    next.delete(oldest);
  }
  return next;
};

// Patch the movie of an existing entry in place, preserving its cachedAt (a
// targeted field update like an availability or RT change is not a full
// re-enrichment, so it must not reset the TTL). No-op if the entry is gone.
const patchEnrichedMovie = (
  prev: Map<number, CachedMovieEntry>,
  key: number,
  update: (movie: Movie) => Movie
): Map<number, CachedMovieEntry> => {
  const entry = prev.get(key);
  if (!entry) return prev;
  const next = new Map(prev);
  next.set(key, { movie: update(entry.movie), cachedAt: entry.cachedAt });
  return next;
};

export const MovieCacheProvider: React.FC<MovieCacheProviderProps> = ({ children }) => {
  // Optional: the SSE→cache availability bridge is a non-critical enhancement.
  // Degrade gracefully (no live patching) if no ServerEventsProvider is mounted
  // rather than crashing the app / isolated tests.
  const subscribe = useOptionalServerEvents()?.subscribe;
  const [cache, setCache] = useState<Map<number, CachedMovieEntry>>(new Map());
  const [enrichmentPromises, setEnrichmentPromises] = useState<Map<number, Promise<Movie>>>(new Map());
  
  // API response caches
  const [relatedMoviesCache, setRelatedMoviesCache] = useState<Map<number, Movie[]>>(new Map());
  const [relatedMoviesPromises, setRelatedMoviesPromises] = useState<Map<number, Promise<Movie[]>>>(new Map());
  const [actorMoviesCache, setActorMoviesCache] = useState<Map<number, Movie[]>>(new Map());
  // Use refs for synchronous promise tracking to prevent race conditions
  const actorMoviesPromisesRef = useRef<Map<number, Promise<Movie[]>>>(new Map());
  const [actorTVShowsCache, setActorTVShowsCache] = useState<Map<number, TVShow[]>>(new Map());
  // Use refs for synchronous promise tracking to prevent race conditions
  const actorTVShowsPromisesRef = useRef<Map<number, Promise<TVShow[]>>>(new Map());
  
  // Home page section caches
  const [trendingMoviesCache, setTrendingMoviesCache] = useState<Movie[] | null>(null);
  const [trendingMoviesPromise, setTrendingMoviesPromise] = useState<Promise<Movie[]> | null>(null);
  const [inTheatersMoviesCache, setInTheatersMoviesCache] = useState<Movie[] | null>(null);
  const [inTheatersMoviesPromise, setInTheatersMoviesPromise] = useState<Promise<Movie[]> | null>(null);
  const [streamingMoviesCache, setStreamingMoviesCache] = useState<Movie[] | null>(null);
  const [streamingMoviesPromise, setStreamingMoviesPromise] = useState<Promise<Movie[]> | null>(null);

  // Refs to track when backend cache should be refreshed (set by bust methods, cleared after fetch)
  const trendingNeedsBackendRefresh = useRef(false);
  const inTheatersNeedsBackendRefresh = useRef(false);
  const streamingNeedsBackendRefresh = useRef(false);
  const recentlyAddedPlexNeedsBackendRefresh = useRef(false);
  const continueWatchingNeedsBackendRefresh = useRef(false);

  // Plex section caches
  const [recentlyAddedPlexCache, setRecentlyAddedPlexCache] = useState<Movie[] | null>(null);
  const [recentlyAddedPlexPromise, setRecentlyAddedPlexPromise] = useState<Promise<Movie[]> | null>(null);

  // Continue watching cache
  const [continueWatchingCache, setContinueWatchingCache] = useState<ContinueWatchingItem[] | null>(null);
  const [continueWatchingPromise, setContinueWatchingPromise] = useState<Promise<ContinueWatchingItem[]> | null>(null);

  const enrichMovie = useCallback(async (movie: Movie): Promise<Movie> => {
    const cacheKey = movie.id;
    
    // Return cached version if it exists and hasn't aged past the TTL. A stale
    // entry falls through and re-enriches, refreshing every field (not just the
    // availability the SSE patch keeps live).
    const cached = cache.get(cacheKey);
    if (isEntryFresh(cached, Date.now())) {
      // Debug: Log if cached version is missing backgroundSquare
      if (import.meta.env.MODE === 'development' && cached.movie.backgroundSquare === undefined) {
        console.log(`[MovieCache] Cached movie ${cacheKey} missing backgroundSquare - will refresh on next enrichment`);
      }
      return cached.movie;
    }

    // If movie is already fully enriched, cache and return it
    if (isFullyEnriched(movie)) {
      setCache(prev => putEnrichedMovie(prev, cacheKey, movie, Date.now()));
      return movie;
    }
    
    // If enrichment is already in progress, return the existing promise
    if (enrichmentPromises.has(cacheKey)) {
      return enrichmentPromises.get(cacheKey)!;
    }
    
    // Start new enrichment
    const enrichmentPromise = api.enrichMovie(movie.id).then(async enrichmentData => {
      // Debug: Log enrichment data received
      if (import.meta.env.MODE === 'development') {
        console.log(`[MovieCache] Enrichment data for movie ${movie.id}:`, {
          hasClearLogo: !!enrichmentData.clearLogo,
          clearLogo: enrichmentData.clearLogo,
          hasBackgroundSquare: !!enrichmentData.backgroundSquare,
          backgroundSquare: enrichmentData.backgroundSquare,
          isAvailableOnPlex: enrichmentData.isAvailableOnPlex
        });
      }
      
      const enrichedMovie: Movie = {
        ...movie,
        ...enrichmentData,
        // Preserve original poster_path - enrichment doesn't include this
        poster_path: movie.poster_path,
        // Use backdrop_path from enrichment if available, otherwise preserve original
        backdrop_path: enrichmentData.backdrop_path || movie.backdrop_path,
        // Preserve backgroundSquare from enrichment if available, otherwise preserve original
        backgroundSquare: enrichmentData.backgroundSquare || movie.backgroundSquare,
        // Preserve clearLogo from enrichment if available, otherwise preserve original
        clearLogo: enrichmentData.clearLogo || movie.clearLogo,
        // Preserve ultrablurColors from enrichment if available, otherwise preserve original
        ultrablurColors: enrichmentData.ultrablurColors || movie.ultrablurColors,
        // Extract plexRatingKey from watchStatus for play button functionality
        plexRatingKey: enrichmentData.watchStatus?.plexRatingKey || movie.plexRatingKey,
        // Map production companies to include origin_country
        production_companies: enrichmentData.production_companies?.map((company: { id: number; name: string; logo_path: string | null; origin_country?: string }) => ({
          ...company,
          origin_country: company.origin_country || ''
        }))
      };

      // Update cache with immediate data (without RT ratings)
      setCache(prev => putEnrichedMovie(prev, cacheKey, enrichedMovie, Date.now()));

      // Remove from pending promises
      setEnrichmentPromises(prev => {
        const newMap = new Map(prev);
        newMap.delete(cacheKey);
        return newMap;
      });

      // Fetch Rotten Tomatoes ratings asynchronously (non-blocking)
      api.getRottenTomatoesRatings(movie.id).then((rtData: { movieId: number; rotten_tomatoes?: { critics_score?: number; audience_score?: number } }) => {
        if (rtData.rotten_tomatoes) {
          // Patch RT onto the current cached entry (preserving cachedAt and any
          // availability update that landed in the meantime). No-op if evicted.
          setCache(prev => patchEnrichedMovie(prev, cacheKey, m => ({
            ...m,
            rotten_tomatoes: rtData.rotten_tomatoes
          })));
        }
      }).catch((error: Error) => {
        console.warn('Failed to fetch RT ratings for movie:', movie.id, error);
      });

      return enrichedMovie;
    }).catch(error => {
      console.error('Failed to enrich movie:', { movieId: movie.id, error });
      
      // On error, cache the original movie to prevent retries
      const fallbackMovie = { ...movie };
      setCache(prev => putEnrichedMovie(prev, cacheKey, fallbackMovie, Date.now()));
      
      // Remove from pending promises
      setEnrichmentPromises(prev => {
        const newMap = new Map(prev);
        newMap.delete(cacheKey);
        return newMap;
      });
      
      return fallbackMovie;
    });
    
    // Store the promise to prevent duplicate requests
    setEnrichmentPromises(prev => new Map(prev).set(cacheKey, enrichmentPromise));
    
    return enrichmentPromise;
  }, [cache, enrichmentPromises]);

  const getEnrichedMovie = useCallback((movie: Movie): Movie | null => {
    const entry = cache.get(movie.id);
    // Treat aged-out entries as a miss so consumers re-enrich instead of
    // rendering stale data indefinitely.
    return isEntryFresh(entry, Date.now()) ? entry.movie : null;
  }, [cache]);

  const getRelatedMovies = useCallback(async (movieId: number): Promise<Movie[]> => {
    // Return cached version if available
    if (relatedMoviesCache.has(movieId)) {
      return relatedMoviesCache.get(movieId)!;
    }
    
    // If request is already in progress, return the existing promise
    if (relatedMoviesPromises.has(movieId)) {
      return relatedMoviesPromises.get(movieId)!;
    }
    
    // Start new request
    const promise = fetch(`/api/movies/${movieId}/recommendations`)
      .then(response => {
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response.json();
      })
      .then(data => {
        const movies = data.results || [];
        
        // Update cache
        setRelatedMoviesCache(prev => new Map(prev).set(movieId, movies));
        
        // Remove from pending promises
        setRelatedMoviesPromises(prev => {
          const newMap = new Map(prev);
          newMap.delete(movieId);
          return newMap;
        });
        
        return movies;
      })
      .catch(error => {
        console.error('Failed to fetch related movies:', error);
        
        // Cache empty array on error to prevent retries
        const fallbackMovies: Movie[] = [];
        setRelatedMoviesCache(prev => new Map(prev).set(movieId, fallbackMovies));
        
        // Remove from pending promises
        setRelatedMoviesPromises(prev => {
          const newMap = new Map(prev);
          newMap.delete(movieId);
          return newMap;
        });
        
        return fallbackMovies;
      });
    
    // Store the promise to prevent duplicate requests
    setRelatedMoviesPromises(prev => new Map(prev).set(movieId, promise));
    
    return promise;
  }, [relatedMoviesCache, relatedMoviesPromises]);

  const getCachedRelatedMovies = useCallback((movieId: number): Movie[] | null => {
    return relatedMoviesCache.get(movieId) || null;
  }, [relatedMoviesCache]);

  const getActorMovies = useCallback(async (actorId: number): Promise<Movie[]> => {
    // Return cached version if available
    if (actorMoviesCache.has(actorId)) {
      return actorMoviesCache.get(actorId)!;
    }
    
    // If request is already in progress, return the existing promise
    // Check ref synchronously to prevent race conditions
    if (actorMoviesPromisesRef.current.has(actorId)) {
      return actorMoviesPromisesRef.current.get(actorId)!;
    }
    
    // Start new request using fast endpoint (no RT enrichment)
    const promise = api.getPersonMovieCreditsFast(actorId)
      .then(data => {
        // Filter out movies without posters (unrated new releases stay: see backend ratingGate.ts), sort by popularity/vote_average
        const filteredMovies = (data.results || [])
          .filter((movie: Movie) => movie.poster_path)
          .sort((a: Movie, b: Movie) => {
            // Sort by popularity first, then by vote_average
            if ((a.popularity || 0) !== (b.popularity || 0)) {
              return (b.popularity || 0) - (a.popularity || 0);
            }
            return b.vote_average - a.vote_average;
          })
          .slice(0, 20); // Limit to 20 movies
        
        // Update cache
        setActorMoviesCache(prev => new Map(prev).set(actorId, filteredMovies));
        
        // Remove from pending promises
        actorMoviesPromisesRef.current.delete(actorId);
        
        return filteredMovies;
      })
      .catch(error => {
        console.error('Failed to fetch actor movies:', error);
        
        // Cache empty array on error to prevent retries
        const fallbackMovies: Movie[] = [];
        setActorMoviesCache(prev => new Map(prev).set(actorId, fallbackMovies));
        
        // Remove from pending promises
        actorMoviesPromisesRef.current.delete(actorId);
        
        return fallbackMovies;
      });
    
    // Store the promise synchronously in ref to prevent duplicate requests
    actorMoviesPromisesRef.current.set(actorId, promise);
    
    return promise;
  }, [actorMoviesCache]);

  const getCachedActorMovies = useCallback((actorId: number): Movie[] | null => {
    return actorMoviesCache.get(actorId) || null;
  }, [actorMoviesCache]);

  const getActorTVShows = useCallback(async (actorId: number): Promise<TVShow[]> => {
    // Return cached version if available
    if (actorTVShowsCache.has(actorId)) {
      return actorTVShowsCache.get(actorId)!;
    }
    
    // If request is already in progress, return the existing promise
    // Check ref synchronously to prevent race conditions
    if (actorTVShowsPromisesRef.current.has(actorId)) {
      return actorTVShowsPromisesRef.current.get(actorId)!;
    }
    
    // Start new request using fast endpoint (no RT enrichment)
    const promise = api.getPersonTVShowCreditsFast(actorId)
      .then(data => {
        // Filter out TV shows without posters (unrated new releases stay: see backend ratingGate.ts), sort by popularity/vote_average
        const filteredTVShows = (data.results || [])
          .filter((tvShow: TVShow) => tvShow.poster_path)
          .sort((a: TVShow, b: TVShow) => {
            // Sort by popularity first, then by vote_average
            if ((a.popularity || 0) !== (b.popularity || 0)) {
              return (b.popularity || 0) - (a.popularity || 0);
            }
            return b.vote_average - a.vote_average;
          })
          .slice(0, 20); // Limit to 20 TV shows
        
        // Update cache
        setActorTVShowsCache(prev => new Map(prev).set(actorId, filteredTVShows));
        
        // Remove from pending promises
        actorTVShowsPromisesRef.current.delete(actorId);
        
        return filteredTVShows;
      })
      .catch(error => {
        console.error('Failed to fetch actor TV shows:', error);
        
        // Cache empty array on error to prevent retries
        const fallbackTVShows: TVShow[] = [];
        setActorTVShowsCache(prev => new Map(prev).set(actorId, fallbackTVShows));
        
        // Remove from pending promises
        actorTVShowsPromisesRef.current.delete(actorId);
        
        return fallbackTVShows;
      });
    
    // Store the promise synchronously in ref to prevent duplicate requests
    actorTVShowsPromisesRef.current.set(actorId, promise);
    
    return promise;
  }, [actorTVShowsCache]);

  const getCachedActorTVShows = useCallback((actorId: number): TVShow[] | null => {
    return actorTVShowsCache.get(actorId) || null;
  }, [actorTVShowsCache]);

  // Home page section methods
  const getTrendingMovies = useCallback(async (): Promise<Movie[]> => {
    // Check if we need to bypass the backend cache FIRST (set by bustTrendingMoviesCache)
    // This must be checked before the cache to avoid race conditions with async state updates
    const needsBackendRefresh = trendingNeedsBackendRefresh.current;
    if (needsBackendRefresh) {
      trendingNeedsBackendRefresh.current = false; // Clear the flag
    }

    // Return cached version if available (only when not forcing refresh)
    if (!needsBackendRefresh && trendingMoviesCache) {
      return trendingMoviesCache;
    }

    // If request is already in progress and not forcing refresh, return the existing promise
    if (!needsBackendRefresh && trendingMoviesPromise) {
      return trendingMoviesPromise;
    }

    // Start new request
    const url = needsBackendRefresh ? '/api/movies/trending/week?refresh=true' : '/api/movies/trending/week';
    const promise = fetch(url)
      .then(response => {
        if (!response.ok) {
          throw new Error('Failed to fetch trending movies');
        }
        return response.json();
      })
      .then(data => {
        const movies = data.results || [];

        // Update cache
        setTrendingMoviesCache(movies);
        setTrendingMoviesPromise(null);

        return movies;
      })
      .catch(error => {
        console.error('Failed to fetch trending movies:', error);

        // Cache empty array on error to prevent retries
        const fallbackMovies: Movie[] = [];
        setTrendingMoviesCache(fallbackMovies);
        setTrendingMoviesPromise(null);

        return fallbackMovies;
      });

    // Store the promise to prevent duplicate requests
    setTrendingMoviesPromise(promise);

    return promise;
  }, [trendingMoviesCache, trendingMoviesPromise]);

  const getCachedTrendingMovies = useCallback((): Movie[] | null => {
    return trendingMoviesCache;
  }, [trendingMoviesCache]);

  const getInTheatersMovies = useCallback(async (): Promise<Movie[]> => {
    // Check if we need to bypass the backend cache FIRST (set by bustInTheatersMoviesCache)
    // This must be checked before the cache to avoid race conditions with async state updates
    const needsBackendRefresh = inTheatersNeedsBackendRefresh.current;
    if (needsBackendRefresh) {
      inTheatersNeedsBackendRefresh.current = false; // Clear the flag
    }

    // Return cached version if available (only when not forcing refresh)
    if (!needsBackendRefresh && inTheatersMoviesCache) {
      return inTheatersMoviesCache;
    }

    // If request is already in progress and not forcing refresh, return the existing promise
    if (!needsBackendRefresh && inTheatersMoviesPromise) {
      return inTheatersMoviesPromise;
    }

    // Start new request
    const url = needsBackendRefresh ? '/api/movies/now-playing?refresh=true' : '/api/movies/now-playing';
    const promise = fetch(url)
      .then(response => {
        if (!response.ok) {
          throw new Error('Failed to fetch now playing movies');
        }
        return response.json();
      })
      .then(data => {
        const movies = data.results || [];

        // Update cache
        setInTheatersMoviesCache(movies);
        setInTheatersMoviesPromise(null);

        return movies;
      })
      .catch(error => {
        console.error('Failed to fetch in theaters movies:', error);

        // Cache empty array on error to prevent retries
        const fallbackMovies: Movie[] = [];
        setInTheatersMoviesCache(fallbackMovies);
        setInTheatersMoviesPromise(null);

        return fallbackMovies;
      });

    // Store the promise to prevent duplicate requests
    setInTheatersMoviesPromise(promise);

    return promise;
  }, [inTheatersMoviesCache, inTheatersMoviesPromise]);

  const getCachedInTheatersMovies = useCallback((): Movie[] | null => {
    return inTheatersMoviesCache;
  }, [inTheatersMoviesCache]);

  const getStreamingMovies = useCallback(async (): Promise<Movie[]> => {
    // Check if we need to bypass the backend cache FIRST (set by bustStreamingMoviesCache)
    // This must be checked before the cache to avoid race conditions with async state updates
    const needsBackendRefresh = streamingNeedsBackendRefresh.current;
    if (needsBackendRefresh) {
      streamingNeedsBackendRefresh.current = false; // Clear the flag
    }

    // Return cached version if available (only when not forcing refresh)
    if (!needsBackendRefresh && streamingMoviesCache) {
      return streamingMoviesCache;
    }

    // If request is already in progress and not forcing refresh, return the existing promise
    if (!needsBackendRefresh && streamingMoviesPromise) {
      return streamingMoviesPromise;
    }

    // Start new request
    const url = needsBackendRefresh ? '/api/movies/streaming?refresh=true' : '/api/movies/streaming';
    const promise = fetch(url)
      .then(response => {
        if (!response.ok) {
          if (response.status === 503) {
            return response.json().then(errorData => {
              throw new Error(errorData.details || 'Streaming service temporarily unavailable');
            });
          } else {
            throw new Error('Failed to fetch streaming movies');
          }
        }
        return response.json();
      })
      .then(data => {
        const movies = Array.isArray(data) ? data : [];

        // Update cache
        setStreamingMoviesCache(movies);
        setStreamingMoviesPromise(null);

        return movies;
      })
      .catch(error => {
        console.error('Failed to fetch streaming movies:', error);

        // Cache empty array on error to prevent retries
        const fallbackMovies: Movie[] = [];
        setStreamingMoviesCache(fallbackMovies);
        setStreamingMoviesPromise(null);

        return fallbackMovies;
      });

    // Store the promise to prevent duplicate requests
    setStreamingMoviesPromise(promise);

    return promise;
  }, [streamingMoviesCache, streamingMoviesPromise]);

  const getCachedStreamingMovies = useCallback((): Movie[] | null => {
    return streamingMoviesCache;
  }, [streamingMoviesCache]);

  // Recently Added Plex methods
  const getRecentlyAddedPlexMovies = useCallback(async (): Promise<Movie[]> => {
    // Check if we need to bypass the backend cache FIRST (set by bustRecentlyAddedPlexCache)
    // This must be checked before the cache to avoid race conditions with async state updates
    const needsBackendRefresh = recentlyAddedPlexNeedsBackendRefresh.current;
    if (needsBackendRefresh) {
      recentlyAddedPlexNeedsBackendRefresh.current = false; // Clear the flag
    }

    // Return cached version if available (only when not forcing refresh)
    if (!needsBackendRefresh && recentlyAddedPlexCache) {
      return recentlyAddedPlexCache;
    }

    // If request is already in progress and not forcing refresh, return the existing promise
    if (!needsBackendRefresh && recentlyAddedPlexPromise) {
      return recentlyAddedPlexPromise;
    }

    // Start new request
    const url = needsBackendRefresh ? '/api/movies/plex/recently-added?limit=12&refresh=true' : '/api/movies/plex/recently-added?limit=12';
    const promise = fetch(url)
      .then(response => {
        if (!response.ok) {
          throw new Error('Failed to fetch recently added movies');
        }
        return response.json();
      })
      .then(data => {
        const movies = data.results || [];
        
        // Update cache
        setRecentlyAddedPlexCache(movies);
        setRecentlyAddedPlexPromise(null);
        
        return movies;
      })
      .catch(error => {
        console.error('Failed to fetch recently added Plex movies:', error);
        
        // Cache empty array on error to prevent retries
        const fallbackMovies: Movie[] = [];
        setRecentlyAddedPlexCache(fallbackMovies);
        setRecentlyAddedPlexPromise(null);
        
        return fallbackMovies;
      });
    
    // Store the promise to prevent duplicate requests
    setRecentlyAddedPlexPromise(promise);
    
    return promise;
  }, [recentlyAddedPlexCache, recentlyAddedPlexPromise]);

  const getCachedRecentlyAddedPlexMovies = useCallback((): Movie[] | null => {
    return recentlyAddedPlexCache;
  }, [recentlyAddedPlexCache]);

  const bustRecentlyAddedPlexCache = useCallback(() => {
    console.log('[MovieCacheContext] Busting Recently Added Plex cache (frontend + backend)');
    setRecentlyAddedPlexCache(null);
    setRecentlyAddedPlexPromise(null);
    recentlyAddedPlexNeedsBackendRefresh.current = true; // Signal next fetch to bypass backend cache
  }, []);

  // Continue watching cache methods
  const getContinueWatching = useCallback(async (): Promise<ContinueWatchingItem[]> => {
    // Check if we need to bypass the backend cache FIRST (set by bustContinueWatchingCache)
    const needsBackendRefresh = continueWatchingNeedsBackendRefresh.current;
    if (needsBackendRefresh) {
      continueWatchingNeedsBackendRefresh.current = false; // Clear the flag
    }

    // Return cached version if available (only when not forcing refresh)
    if (!needsBackendRefresh && continueWatchingCache) {
      return continueWatchingCache;
    }

    // If request is already in progress and not forcing refresh, return the existing promise
    if (!needsBackendRefresh && continueWatchingPromise) {
      return continueWatchingPromise;
    }

    // Start new request
    const url = needsBackendRefresh ? '/api/movies/plex/continue-watching?limit=12&refresh=true' : '/api/movies/plex/continue-watching?limit=12';
    const promise = fetch(url, {
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
        'Content-Type': 'application/json'
      }
    })
      .then(response => {
        if (!response.ok) {
          if (response.status === 401) {
            // User not authenticated or no Plex token
            return { results: [] };
          }
          throw new Error('Failed to fetch continue watching');
        }
        return response.json();
      })
      .then(data => {
        const items = data.results || [];

        // Update cache
        setContinueWatchingCache(items);
        setContinueWatchingPromise(null);

        return items;
      })
      .catch(error => {
        console.error('Failed to fetch continue watching:', error);

        // Cache empty array on error to prevent retries
        const fallbackItems: ContinueWatchingItem[] = [];
        setContinueWatchingCache(fallbackItems);
        setContinueWatchingPromise(null);

        return fallbackItems;
      });

    // Store the promise to prevent duplicate requests
    setContinueWatchingPromise(promise);

    return promise;
  }, [continueWatchingCache, continueWatchingPromise]);

  const getCachedContinueWatching = useCallback((): ContinueWatchingItem[] | null => {
    return continueWatchingCache;
  }, [continueWatchingCache]);

  const bustContinueWatchingCache = useCallback(() => {
    console.log('[MovieCacheContext] Busting Continue Watching cache (frontend + backend)');
    setContinueWatchingCache(null);
    setContinueWatchingPromise(null);
    continueWatchingNeedsBackendRefresh.current = true; // Signal next fetch to bypass backend cache
  }, []);

  const bustTrendingMoviesCache = useCallback(() => {
    console.log('[MovieCacheContext] Busting Trending Movies cache (frontend + backend)');
    setTrendingMoviesCache(null);
    setTrendingMoviesPromise(null);
    trendingNeedsBackendRefresh.current = true; // Signal next fetch to bypass backend cache
  }, []);

  const bustInTheatersMoviesCache = useCallback(() => {
    console.log('[MovieCacheContext] Busting In Theaters Movies cache (frontend + backend)');
    setInTheatersMoviesCache(null);
    setInTheatersMoviesPromise(null);
    inTheatersNeedsBackendRefresh.current = true; // Signal next fetch to bypass backend cache
  }, []);

  const bustStreamingMoviesCache = useCallback(() => {
    console.log('[MovieCacheContext] Busting Streaming Movies cache (frontend + backend)');
    setStreamingMoviesCache(null);
    setStreamingMoviesPromise(null);
    streamingNeedsBackendRefresh.current = true; // Signal next fetch to bypass backend cache
  }, []);

  // Listen for cache bust events
  useEffect(() => {
    const unsubscribe = addCacheBustListener((event: CacheBustEvent) => {
      switch (event.type) {
        case 'RECENTLY_ADDED_PLEX_UPDATED':
          console.log('[MovieCacheContext] Received cache bust event for Recently Added Plex');
          bustRecentlyAddedPlexCache();
          break;
        default:
          console.log('[MovieCacheContext] Unknown cache bust event type:', event.type);
      }
    });

    return unsubscribe;
  }, [bustRecentlyAddedPlexCache]);

  const clearCache = useCallback(() => {
    setCache(new Map());
    setEnrichmentPromises(new Map());
    setRelatedMoviesCache(new Map());
    setRelatedMoviesPromises(new Map());
    setActorMoviesCache(new Map());
    actorMoviesPromisesRef.current.clear();
    setActorTVShowsCache(new Map());
    actorTVShowsPromisesRef.current.clear();
    setTrendingMoviesCache(null);
    setTrendingMoviesPromise(null);
    setInTheatersMoviesCache(null);
    setInTheatersMoviesPromise(null);
    setStreamingMoviesCache(null);
    setStreamingMoviesPromise(null);
    setRecentlyAddedPlexCache(null);
    setRecentlyAddedPlexPromise(null);
  }, []);

  const value: MovieCacheContextType = {
    enrichMovie,
    getEnrichedMovie,
    clearCache,
    cacheSize: cache.size,
    getRelatedMovies,
    getCachedRelatedMovies,
    getActorMovies,
    getCachedActorMovies,
    getActorTVShows,
    getCachedActorTVShows,
    getTrendingMovies,
    getCachedTrendingMovies,
    getInTheatersMovies,
    getCachedInTheatersMovies,
    getStreamingMovies,
    getCachedStreamingMovies,
    getRecentlyAddedPlexMovies,
    getCachedRecentlyAddedPlexMovies,
    bustRecentlyAddedPlexCache,
    getContinueWatching,
    getCachedContinueWatching,
    bustContinueWatchingCache,
    bustTrendingMoviesCache,
    bustInTheatersMoviesCache,
    bustStreamingMoviesCache
  };

  // Listen for Plex availability updates for movies
  useEffect(() => {
    const handleMovieAvailabilityUpdate = (event: CustomEvent<{movieId: number, isAvailable: boolean}>) => {
      const { movieId, isAvailable } = event.detail;

      // Patch the cached movie's availability status in place (preserving its
      // TTL timestamp). No-op if the movie isn't cached / was evicted.
      setCache(prev => patchEnrichedMovie(prev, movieId, m => ({
        ...m,
        isAvailableOnPlex: isAvailable
      })));

      console.log(`🎬 Updated cached movie availability: ${movieId} -> ${isAvailable ? 'Available' : 'Not Available'}`);
    };

    window.addEventListener('movieAvailabilityUpdate', handleMovieAvailabilityUpdate as EventListener);

    return () => {
      window.removeEventListener('movieAvailabilityUpdate', handleMovieAvailabilityUpdate as EventListener);
    };
  }, []);

  // Bridge SSE availability flips into the enrichment cache. When a background service
  // (scheduler, Put.io completion, admin action) marks a movie available on Plex, the
  // per-movie cache would otherwise stay stale until a full reload — the enrichment Map
  // has no TTL. Re-broadcasting as a movieAvailabilityUpdate patches both the cached Map
  // entry (handler above) and any useCachedEnrichment component holding local state.
  useEffect(() => {
    if (!subscribe) return;
    const unsubscribe = subscribe<RequestChangedEvent>('request:changed', (data) => {
      if (
        data.newStatus === 'available' &&
        data.contentType === 'movie' &&
        typeof data.tmdbId === 'number'
      ) {
        broadcastMovieAvailabilityUpdate(data.tmdbId, true);
      }
    });
    return unsubscribe;
  }, [subscribe]);

  return (
    <MovieCacheContext.Provider value={value}>
      {children}
    </MovieCacheContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useMovieCache = (): MovieCacheContextType => {
  const context = useContext(MovieCacheContext);
  if (context === undefined) {
    throw new Error('useMovieCache must be used within a MovieCacheProvider');
  }
  return context;
};