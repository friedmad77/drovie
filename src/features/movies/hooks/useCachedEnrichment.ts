import { useEffect, useRef, useState, useCallback } from 'react';
import { Movie } from '../../../shared/types';
import { useMovieCache } from '../../../shared/contexts/MovieCacheContext';

interface UseCachedEnrichmentOptions {
  /** When true, enrichment happens immediately without waiting for IntersectionObserver */
  immediate?: boolean;
}

interface UseCachedEnrichmentReturn {
  enrichedMovie: Movie;
  isEnriching: boolean;
  isEnriched: boolean;
  elementRef: React.RefObject<HTMLDivElement>;
}

export const useCachedEnrichment = (movie: Movie, options?: UseCachedEnrichmentOptions): UseCachedEnrichmentReturn => {
  const immediate = options?.immediate ?? false;
  const { enrichMovie, getEnrichedMovie } = useMovieCache();
  const [currentMovie, setCurrentMovie] = useState<Movie>(movie);
  const [isEnriching, setIsEnriching] = useState(false);
  const [isEnriched, setIsEnriched] = useState(false);
  const elementRef = useRef<HTMLDivElement>(null);
  const hasStartedEnrichment = useRef(false);

  // Check if movie is already cached (only for valid movies)
  const cachedMovie = (movie?.id && typeof movie.id === 'number' && movie.id > 0) 
    ? getEnrichedMovie(movie) 
    : null;
  
  // Check if movie is already fully enriched (no API call needed)
  const isAlreadyEnriched = movie?.isAvailableOnPlex !== undefined && 
                           movie?.imdb_id !== undefined && 
                           movie?.rotten_tomatoes !== undefined && 
                           movie?.content_rating !== undefined;

  const performEnrichment = useCallback(async () => {
    if (hasStartedEnrichment.current || isAlreadyEnriched || isEnriching) {
      return;
    }

    // Skip enrichment if movie ID is invalid
    if (!movie?.id || typeof movie.id !== 'number' || movie.id <= 0) {
      console.warn('Skipping enrichment for invalid movie ID:', movie?.id);
      setIsEnriched(true);
      return;
    }

    hasStartedEnrichment.current = true;
    setIsEnriching(true);

    // Single retry after a 2s pause — handles transient TMDB/network blips that
    // previously stranded a card showing whatever (possibly empty) data the
    // backend persisted at request time.
    const tryOnce = async () => {
      const enriched = await enrichMovie(movie);
      setCurrentMovie(enriched);
      setIsEnriched(true);
    };

    try {
      await tryOnce();
    } catch (firstError) {
      console.warn('Movie enrichment failed, retrying in 2s:', firstError);
      try {
        await new Promise(resolve => setTimeout(resolve, 2000));
        await tryOnce();
      } catch (secondError) {
        console.error('Movie enrichment retry also failed:', secondError);
        setIsEnriched(true); // give up after one retry
      }
    } finally {
      setIsEnriching(false);
    }
  }, [movie, enrichMovie, isAlreadyEnriched, isEnriching]);

  useEffect(() => {
    // If we have a cached version, use it immediately
    if (cachedMovie) {
      setCurrentMovie(cachedMovie);
      setIsEnriched(true);
      return;
    }

    // If already enriched, no need for intersection observer
    if (isAlreadyEnriched) {
      setCurrentMovie(movie);
      setIsEnriched(true);
      return;
    }

    // Immediate mode: enrich right away without waiting for intersection
    // Used for movie detail pages where the user is viewing a specific movie
    if (immediate) {
      performEnrichment();
      return;
    }

    // Set up intersection observer for lazy loading (used for movie cards in lists)
    const element = elementRef.current;
    if (!element) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (entry.isIntersecting) {
          performEnrichment();
          observer.unobserve(element);
        }
      },
      {
        rootMargin: '300px', // Start loading 300px before element is visible (was 100px)
        threshold: 0.01 // Trigger as soon as element starts entering viewport (was 0.1)
      }
    );

    observer.observe(element);

    return () => {
      observer.unobserve(element);
    };
  }, [cachedMovie, isAlreadyEnriched, movie, performEnrichment, immediate]);

  // Update current movie if the input movie changes
  useEffect(() => {
    if (!cachedMovie && !isEnriching) {
      setCurrentMovie(movie);
    }
  }, [movie, cachedMovie, isEnriching]);

  // Listen for availability update events to immediately update the displayed movie
  // This handles the case where the movie isn't in the enrichment cache
  // (e.g., when isAlreadyEnriched is true, the movie skips enrichment and is never cached)
  useEffect(() => {
    if (!movie?.id) return;

    const handleAvailabilityUpdate = (event: Event) => {
      const { movieId, isAvailable } = (event as CustomEvent<{movieId: number, isAvailable: boolean}>).detail;
      if (movieId === movie.id) {
        setCurrentMovie(prev => ({
          ...prev,
          isAvailableOnPlex: isAvailable
        }));
      }
    };

    window.addEventListener('movieAvailabilityUpdate', handleAvailabilityUpdate);
    return () => {
      window.removeEventListener('movieAvailabilityUpdate', handleAvailabilityUpdate);
    };
  }, [movie.id]);

  return {
    enrichedMovie: currentMovie,
    isEnriching,
    isEnriched: isEnriched || !!cachedMovie || isAlreadyEnriched,
    elementRef
  };
};