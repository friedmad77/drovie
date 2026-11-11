import { useEffect, useCallback, useRef } from 'react';
import { useMovieCache } from '../../shared/contexts/MovieCacheContext';
import { apiClient } from '../utils/apiClient';

// Hook to periodically check for Plex cache invalidation signals
// This provides a fallback mechanism when direct cache busting events don't work
export const usePlexCacheInvalidation = (intervalMinutes: number = 10) => {
  const { bustRecentlyAddedPlexCache, getCachedRecentlyAddedPlexMovies } = useMovieCache();
  const lastCheckRef = useRef<Date | null>(null);
  const intervalRef = useRef<number | null>(null);

  const checkForInvalidation = useCallback(async () => {
    try {
      // Only check if we have cached data
      const cachedMovies = getCachedRecentlyAddedPlexMovies();
      if (!cachedMovies || cachedMovies.length === 0) {
        return;
      }

      // Get the timestamp of when our cache was last populated
      const cacheTimestamp = lastCheckRef.current || new Date(Date.now() - intervalMinutes * 60 * 1000);

      // Check if there are any new 'available' requests since our cache timestamp
      const data = await apiClient.getRequestsByQuery({
        status: 'available',
        since: cacheTimestamp.toISOString(),
        limit: 1
      });
      
      if (data.requests && data.requests.length > 0) {
        console.log('[PlexCacheInvalidation] New available requests detected, busting Recently Added cache');
        bustRecentlyAddedPlexCache();
      }

      lastCheckRef.current = new Date();
    } catch (error) {
      console.error('[PlexCacheInvalidation] Error checking for cache invalidation:', error);
    }
  }, [bustRecentlyAddedPlexCache, getCachedRecentlyAddedPlexMovies, intervalMinutes]);

  useEffect(() => {
    // Set up periodic checking
    intervalRef.current = window.setInterval(checkForInvalidation, intervalMinutes * 60 * 1000);
    
    // Initial check
    checkForInvalidation();

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [checkForInvalidation, intervalMinutes]);

  return {
    checkForInvalidation: checkForInvalidation
  };
};