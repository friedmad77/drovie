import { useState, useEffect, useRef } from 'react';
import { apiClient } from '../../../shared/utils/apiClient';
import { useAuth } from '../../authentication/AuthContext';

interface WatchStatus {
  isWatched: boolean;
  isLoading: boolean;
  error?: string;
}

// Simple in-memory cache for watch status
const watchStatusCache = new Map<string, { data: boolean; timestamp: number }>();
const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

/**
 * Custom hook to fetch and cache movie watch status
 * Prevents excessive API calls by caching results for 5 minutes
 */
export const useMovieWatchStatus = (tmdbId: number | undefined): WatchStatus => {
  const { user } = useAuth();
  const [watchStatus, setWatchStatus] = useState<WatchStatus>({ 
    isWatched: false, 
    isLoading: false 
  });
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const fetchWatchStatus = async () => {
      if (!user || !tmdbId) {
        setWatchStatus({ isWatched: false, isLoading: false });
        return;
      }
      
      // Create cache key
      const cacheKey = `${user.id}-${tmdbId}`;
      
      // Check cache first
      const cached = watchStatusCache.get(cacheKey);
      const now = Date.now();
      
      if (cached && (now - cached.timestamp) < CACHE_DURATION) {
        setWatchStatus({ isWatched: cached.data, isLoading: false });
        return;
      }
      
      // Cancel previous request if still pending
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      
      abortControllerRef.current = new AbortController();
      setWatchStatus(prev => ({ ...prev, isLoading: true, error: undefined }));
      
      try {
        const result = await apiClient.getMovieWatchStatus(tmdbId);
        
        // Only update if this request hasn't been aborted
        if (!abortControllerRef.current?.signal.aborted) {
          const isWatched = result.isWatched;
          
          // Cache the result
          watchStatusCache.set(cacheKey, { 
            data: isWatched, 
            timestamp: now 
          });
          
          setWatchStatus({ isWatched, isLoading: false });
        }
      } catch (error) {
        if (!abortControllerRef.current?.signal.aborted) {
          console.error('Error fetching movie watch status:', error);
          setWatchStatus({ 
            isWatched: false, 
            isLoading: false, 
            error: error instanceof Error ? error.message : 'Failed to fetch watch status'
          });
        }
      }
    };

    fetchWatchStatus();
    
    // Cleanup function to abort pending requests
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [user, tmdbId]);

  return watchStatus;
};

/**
 * Utility function to clear watch status cache
 * Useful when user's watch status might have changed (e.g., after watching a movie)
 */
export const clearWatchStatusCache = (tmdbId?: number, userId?: number) => {
  if (tmdbId && userId) {
    // Clear specific movie cache
    const cacheKey = `${userId}-${tmdbId}`;
    watchStatusCache.delete(cacheKey);
  } else {
    // Clear all cache
    watchStatusCache.clear();
  }
};

/**
 * Utility function to prefetch watch status for multiple movies
 * Useful for optimizing performance when loading movie lists
 */
export const prefetchWatchStatus = async (tmdbIds: number[], userId: number) => {
  const promises = tmdbIds.map(async (tmdbId) => {
    const cacheKey = `${userId}-${tmdbId}`;
    
    // Skip if already cached
    const cached = watchStatusCache.get(cacheKey);
    const now = Date.now();
    
    if (cached && (now - cached.timestamp) < CACHE_DURATION) {
      return;
    }
    
    try {
      const result = await apiClient.getMovieWatchStatus(tmdbId);
      watchStatusCache.set(cacheKey, { 
        data: result.isWatched, 
        timestamp: now 
      });
    } catch (error) {
      console.error(`Error prefetching watch status for movie ${tmdbId}:`, error);
    }
  });

  await Promise.all(promises);
};