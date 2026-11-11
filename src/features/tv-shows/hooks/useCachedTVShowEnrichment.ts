import { useEffect, useRef, useState, useCallback } from 'react';
import { TVShow } from '../../../shared/types';
import { useTVShowCache } from '../../../shared/contexts/TVShowCacheContext';

interface UseCachedTVShowEnrichmentReturn {
  enrichedTVShow: TVShow | null;
  isEnriching: boolean;
  isEnriched: boolean;
  elementRef: React.RefObject<HTMLDivElement>;
}

export const useCachedTVShowEnrichment = (tvShow: TVShow | null): UseCachedTVShowEnrichmentReturn => {
  const { enrichTVShow, getEnrichedTVShow } = useTVShowCache();
  const [currentTVShow, setCurrentTVShow] = useState<TVShow | null>(tvShow);
  const [isEnriching, setIsEnriching] = useState(false);
  const [isEnriched, setIsEnriched] = useState(false);
  const elementRef = useRef<HTMLDivElement>(null);


  // Check if TV show is already cached (only for valid TV shows)
  const cachedTVShow = (tvShow?.id && typeof tvShow.id === 'number' && tvShow.id > 0)
    ? getEnrichedTVShow(tvShow.id)
    : null;
  
  // Check if we have detailed season/episode data - required for accurate Plex availability merging
  const hasDetailedSeasonData = tvShow?.seasons?.some(s => s.episodes && s.episodes.length > 0) || false;

  // Check if TV show is already fully enriched (no API call needed)
  // Must have both basic enrichment AND detailed episode data
  const isAlreadyEnriched = tvShow?.isAvailableOnPlex !== undefined && 
                           tvShow?.imdb_id !== undefined && 
                           tvShow?.content_rating !== undefined &&
                           hasDetailedSeasonData; // Require detailed episode data too
  // Note: rotten_tomatoes is always undefined for TV shows (OMDb doesn't provide RT for TV)

  const performEnrichment = useCallback(async () => {
    
    if (isAlreadyEnriched || isEnriching) {
      return;
    }

    // Skip enrichment if TV show ID is invalid
    if (!tvShow?.id || typeof tvShow.id !== 'number' || tvShow.id <= 0) {
      setIsEnriched(true);
      return;
    }

    // Note: We don't require detailed season/episode data for basic enrichment
    // Basic enrichment (Plex availability, content rating, IMDB ID) can proceed without detailed episodes
    // Episode-level Plex availability will be merged when detailed data becomes available

    // Debug: Log what data we have when starting enrichment

    setIsEnriching(true);

    // Single retry after a 2s pause to recover from transient TMDB/network blips
    // — previously a one-time failure left the card stuck on "Unknown TV Show".
    const tryOnce = async () => {
      const enriched = await enrichTVShow(tvShow);
      setCurrentTVShow(enriched);
      setIsEnriched(true);
    };

    try {
      await tryOnce();
    } catch (firstError) {
      console.warn('TV show enrichment failed, retrying in 2s:', firstError);
      try {
        await new Promise(resolve => setTimeout(resolve, 2000));
        await tryOnce();
      } catch (secondError) {
        console.error('TV show enrichment retry also failed:', secondError);
        setIsEnriched(true); // give up after one retry
      }
    } finally {
      setIsEnriching(false);
    }
  }, [tvShow, enrichTVShow, isAlreadyEnriched, isEnriching]);

  useEffect(() => {

    // If we have a cached version, use it immediately
    if (cachedTVShow) {
      setCurrentTVShow(cachedTVShow);
      setIsEnriched(true);
      return;
    }

    // If already enriched, no need for intersection observer
    if (isAlreadyEnriched) {
      setCurrentTVShow(tvShow);
      setIsEnriched(true);
      return;
    }

    // Set up intersection observer for lazy loading
    const element = elementRef.current;
    if (!element) {
      return;
    }

    // Check if element is already visible in viewport
    const rect = element.getBoundingClientRect();
    const isVisible = (
      rect.top >= 0 &&
      rect.left >= 0 &&
      rect.bottom <= (window.innerHeight || document.documentElement.clientHeight) &&
      rect.right <= (window.innerWidth || document.documentElement.clientWidth)
    );


    // If already visible, enrich immediately for better UX (especially for search results)
    if (isVisible) {
      performEnrichment();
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
        rootMargin: '100px', // Start loading 100px before element is visible
        threshold: 0.1
      }
    );

    observer.observe(element);

    return () => {
      observer.unobserve(element);
    };
  }, [cachedTVShow, isAlreadyEnriched, tvShow, performEnrichment]);

  // Update current TV show if the input TV show changes
  useEffect(() => {
    if (!cachedTVShow && !isEnriching) {
      setCurrentTVShow(tvShow);
    }
  }, [tvShow, cachedTVShow, isEnriching]);


  // Early return if no TV show, but after all hooks are called
  if (!tvShow) {
    return {
      enrichedTVShow: null,
      isEnriching: false,
      isEnriched: false,
      elementRef
    };
  }

  // Debug: Log the final returned TV show data

  return {
    enrichedTVShow: currentTVShow,
    isEnriching,
    isEnriched: isEnriched || !!cachedTVShow || isAlreadyEnriched,
    elementRef
  };
};