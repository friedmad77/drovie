import { useEffect, useState, useCallback } from 'react';
import { apiClient } from '../../../shared/utils/apiClient';
import { useAuth } from '../../authentication/AuthContext';

interface WatchStatus {
  isWatched: boolean;
  isLoading: boolean;
  error?: string;
  viewOffset?: number; // Progress in milliseconds
  duration?: number; // Total duration in milliseconds
}

// Global refresh listeners - called to force all watch status hooks to refetch
const refreshListeners = new Set<() => void>();

// Flag to indicate next request should skip backend cache
let pendingRefresh = false;

/**
 * Call this function to trigger a refresh of all watch status data.
 * Useful after the player closes to update progress bars.
 * Sets a flag to bypass backend cache on the next request.
 */
export const invalidateWatchStatus = () => {
  pendingRefresh = true;
  refreshListeners.forEach(listener => listener());
};

/**
 * Check if a refresh is pending and reset the flag.
 * Returns true if the next request should skip the backend cache.
 */
const consumePendingRefresh = (): boolean => {
  if (pendingRefresh) {
    pendingRefresh = false;
    return true;
  }
  return false;
};

// Request entry that includes userId to prevent cross-user data leaks
interface PendingRequest {
  resolve: (status: WatchStatus) => void;
  reject: (error: Error) => void;
  userId: number; // Include userId with each request to prevent Bug 2
}

// Global batched request manager
class BatchedWatchStatusManager {
  // Fix Bug 1: Track multiple requests per tmdbId using an array
  private pendingRequests = new Map<number, PendingRequest[]>();
  private batchTimeout: NodeJS.Timeout | null = null;
  private isProcessing = false; // Prevent concurrent batch processing
  private readonly BATCH_DELAY = 50; // Wait 50ms to collect requests
  private readonly MAX_BATCH_SIZE = 50;

  request(tmdbId: number, userId: number): Promise<WatchStatus> {
    return new Promise((resolve, reject) => {
      // Fix Bug 1: Add to array instead of overwriting
      const request: PendingRequest = { resolve, reject, userId };
      const existing = this.pendingRequests.get(tmdbId);
      if (existing) {
        existing.push(request);
      } else {
        this.pendingRequests.set(tmdbId, [request]);
      }

      // Clear existing timeout
      if (this.batchTimeout) {
        clearTimeout(this.batchTimeout);
        this.batchTimeout = null;
      }

      // If we've reached max batch size, process immediately
      // Use setTimeout(0) to ensure the request is fully added to the map before processing
      // (setImmediate is Node.js-only and not available in browsers)
      if (this.pendingRequests.size >= this.MAX_BATCH_SIZE) {
        setTimeout(() => {
          this.processBatch();
        }, 0);
        // The promise will be resolved by processBatch() when it processes this request
        return;
      }

      // Otherwise, wait for more requests
      this.batchTimeout = setTimeout(() => {
        this.processBatch();
      }, this.BATCH_DELAY);
    });
  }

  private async processBatch() {
    // Prevent concurrent processing
    if (this.isProcessing) {
      return;
    }

    this.isProcessing = true;

    try {
      if (this.batchTimeout) {
        clearTimeout(this.batchTimeout);
        this.batchTimeout = null;
      }

      if (this.pendingRequests.size === 0) {
        return;
      }

    // Group requests by userId to prevent Bug 2 (cross-user data leaks)
    const requestsByUser = new Map<number, Map<number, PendingRequest[]>>();
    
    this.pendingRequests.forEach((requests, tmdbId) => {
      requests.forEach(request => {
        if (!requestsByUser.has(request.userId)) {
          requestsByUser.set(request.userId, new Map());
        }
        const userRequests = requestsByUser.get(request.userId)!;
        if (!userRequests.has(tmdbId)) {
          userRequests.set(tmdbId, []);
        }
        userRequests.get(tmdbId)!.push(request);
      });
    });

    // Clear pending requests
    this.pendingRequests.clear();

    // Check if this batch should skip the backend cache (refresh was requested)
    const refresh = consumePendingRefresh();

    // Process each user's batch separately to prevent cross-user data leaks
    const batchPromises = Array.from(requestsByUser.values()).map(async (userRequests) => {
      const tmdbIds = Array.from(userRequests.keys());

      try {
        const response = await apiClient.getBatchMovieWatchStatus(tmdbIds, refresh);
        const resultsMap = new Map(
          response.results.map(result => [result.tmdbId, result])
        );

        // Resolve all requests for this user
        userRequests.forEach((requests, tmdbId) => {
          const result = resultsMap.get(tmdbId);
          const watchStatus: WatchStatus = result ? {
            isWatched: result.isWatched,
            isLoading: false,
            viewOffset: result.viewOffset,
            duration: result.duration
          } : {
            isWatched: false,
            isLoading: false
          };

          // Resolve all requests for this tmdbId (fixes Bug 1)
          requests.forEach(({ resolve }) => {
            resolve(watchStatus);
          });
        });
      } catch (error) {
        // Reject all requests for this user
        const errorMessage = error instanceof Error ? error.message : 'Failed to fetch watch status';
        userRequests.forEach((requests) => {
          requests.forEach(({ reject }) => {
            reject(new Error(errorMessage));
          });
        });
      }
    });

    await Promise.all(batchPromises);
    } finally {
      this.isProcessing = false;
    }
  }

  clear() {
    if (this.batchTimeout) {
      clearTimeout(this.batchTimeout);
      this.batchTimeout = null;
    }
    this.pendingRequests.clear();
  }
}

// Singleton instance
const batchManager = new BatchedWatchStatusManager();

/**
 * Batched version of useMovieWatchStatus that prevents N+1 API calls
 * Automatically batches multiple watch status requests into a single API call
 * 
 * Fixes:
 * - Bug 1: Tracks multiple requests per tmdbId (no overwriting)
 * - Bug 2: Includes userId with each request (prevents cross-user data leaks)
 * - Bug 3: Ensures userId is available before making request (no race condition)
 */
export const useBatchedMovieWatchStatus = (tmdbId: number | undefined): WatchStatus => {
  const { user } = useAuth();
  const [watchStatus, setWatchStatus] = useState<WatchStatus>({
    isWatched: false,
    isLoading: false
  });
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Listen for global refresh events
  useEffect(() => {
    const listener = () => setRefreshTrigger(prev => prev + 1);
    refreshListeners.add(listener);
    return () => {
      refreshListeners.delete(listener);
    };
  }, []);

  const fetchWatchStatus = useCallback(async () => {
    if (!user || !tmdbId || !user.id) {
      setWatchStatus({ isWatched: false, isLoading: false });
      return;
    }

    setWatchStatus(prev => ({ ...prev, isLoading: true, error: undefined }));

    try {
      // Fix Bug 2 & 3: Pass userId with request, ensuring it's available
      const result = await batchManager.request(tmdbId, user.id);
      setWatchStatus(result);
    } catch (error) {
      console.error('Error fetching movie watch status:', error);
      setWatchStatus({
        isWatched: false,
        isLoading: false,
        error: error instanceof Error ? error.message : 'Failed to fetch watch status'
      });
    }
  }, [user, tmdbId]);

  useEffect(() => {
    fetchWatchStatus();
  }, [fetchWatchStatus, refreshTrigger]); // Include refreshTrigger to refetch on invalidation

  return watchStatus;
};
