import { useEffect, useRef, useState, useCallback } from 'react';
import { Movie } from '../types';
import { useMovieCache } from '../../shared/contexts/MovieCacheContext';

interface UseEagerCachedEnrichmentReturn {
  enrichedMovie: Movie;
  isEnriching: boolean;
  isEnriched: boolean;
  elementRef: React.RefObject<HTMLDivElement>;
}

export const useEagerCachedEnrichment = (movie: Movie, isEager: boolean = false): UseEagerCachedEnrichmentReturn => {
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

    try {
      const enriched = await enrichMovie(movie);
      setCurrentMovie(enriched);
      setIsEnriched(true);
    } catch (error) {
      console.error('Failed to enrich movie:', error);
      setIsEnriched(true); // Mark as enriched to prevent retries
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

    // If eager loading is requested, start enrichment immediately
    if (isEager) {
      performEnrichment();
      return;
    }

    // Set up intersection observer for lazy loading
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
        rootMargin: '300px', // Start loading 300px before element is visible
        threshold: 0.01 // Trigger as soon as element starts entering viewport
      }
    );

    observer.observe(element);

    return () => {
      observer.unobserve(element);
    };
  }, [cachedMovie, isAlreadyEnriched, movie, performEnrichment, isEager]);

  // Update current movie if the input movie changes
  useEffect(() => {
    if (!cachedMovie && !isEnriching) {
      setCurrentMovie(movie);
    }
  }, [movie, cachedMovie, isEnriching]);

  return {
    enrichedMovie: currentMovie,
    isEnriching,
    isEnriched: isEnriched || !!cachedMovie || isAlreadyEnriched,
    elementRef
  };
};