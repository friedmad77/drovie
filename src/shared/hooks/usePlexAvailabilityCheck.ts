import { useState, useCallback } from 'react';
import { api } from '../utils/api';
import { PlexCheckResult, PlexAvailabilityStats } from '../components/modals/PlexAvailabilityModal';

// Global event broadcasters for Plex availability updates
export const broadcastMovieAvailabilityUpdate = (movieId: number, isAvailable: boolean) => {
  window.dispatchEvent(new CustomEvent('movieAvailabilityUpdate', {
    detail: { movieId, isAvailable }
  }));
};

export const broadcastEpisodeAvailabilityUpdate = (tvShowId: number, seasonNumber: number, episodeNumber: number, isAvailable: boolean) => {
  window.dispatchEvent(new CustomEvent('episodeAvailabilityUpdate', {
    detail: { tvShowId, seasonNumber, episodeNumber, isAvailable }
  }));
};

export const broadcastTVShowAvailabilityUpdate = (tvShowId: number, availableSeasons?: number[], availableEpisodes?: {[seasonNumber: number]: number[]}) => {
  window.dispatchEvent(new CustomEvent('tvShowAvailabilityUpdate', {
    detail: { tvShowId, availableSeasons, availableEpisodes }
  }));
};

export interface UsePlexAvailabilityCheckReturn {
  isModalOpen: boolean;
  isRunning: boolean;
  stats: PlexAvailabilityStats;
  results: PlexCheckResult[];
  isComplete: boolean;
  error: string | null;
  startCheck: () => Promise<void>;
  closeModal: () => void;
}

export const usePlexAvailabilityCheck = (): UsePlexAvailabilityCheckReturn => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<PlexAvailabilityStats>({
    total: 0,
    checked: 0,
    found: 0,
    updated: 0,
    errors: 0,
    movies: {
      total: 0,
      found: 0,
      updated: 0
    },
    tvShows: {
      total: 0,
      found: 0,
      updated: 0
    }
  });
  const [results, setResults] = useState<PlexCheckResult[]>([]);

  const resetState = useCallback(() => {
    setStats({ 
      total: 0, 
      checked: 0, 
      found: 0, 
      updated: 0, 
      errors: 0,
      movies: {
        total: 0,
        found: 0,
        updated: 0
      },
      tvShows: {
        total: 0,
        found: 0,
        updated: 0
      }
    });
    setResults([]);
    setIsComplete(false);
    setError(null);
  }, []);

  const startCheck = useCallback(async () => {
    try {
      setIsModalOpen(true);
      setIsRunning(true);
      resetState();

      // First, get the actual requests that will be checked
      console.log('🔍 Fetching requests to be checked for Plex availability...');
      const previewData = await api.getPlexAvailabilityCheckPreview();
      const actualRequests = previewData.requests;

      console.log(`📋 Found ${actualRequests.length} actual requests to check:`, actualRequests.map(r => `"${r.title}"`));

      // If no requests to check, show empty state
      if (actualRequests.length === 0) {
        setStats({ 
          total: 0, 
          checked: 0, 
          found: 0, 
          updated: 0, 
          errors: 0,
          movies: { total: 0, found: 0, updated: 0 },
          tvShows: { total: 0, found: 0, updated: 0 }
        });
        setResults([]);
        setIsComplete(true);
        setIsRunning(false);
        return;
      }

      // Initialize results with actual requests
      const initialResults: PlexCheckResult[] = actualRequests.map(req => ({
        id: req.id,
        title: req.title,
        year: req.year,
        posterPath: req.posterPath,
        status: 'pending' as const,
        type: ((req as {type?: string}).type || 'movie') as 'movie' | 'tv_show',
        requestedSeasons: (req as {requestedSeasons?: number[]}).requestedSeasons,
        requestedEpisodes: (req as {requestedEpisodes?: {[seasonNumber: number]: number[]}}).requestedEpisodes
      }));

      setResults(initialResults);
      setStats(prev => ({ ...prev, total: actualRequests.length }));

      // Give user a moment to see the initial state, then start progress animation
      await new Promise(resolve => setTimeout(resolve, 500));
      
      console.log('🚀 Starting Plex availability check API call...');
      
      // Show slower, more visible progress animation
      let progressIndex = 0;
      const progressInterval = setInterval(() => {
        if (progressIndex < actualRequests.length) {
          // Show the current movie as "checking"
          setResults(prev => prev.map((r, index) => {
            if (index === progressIndex) {
              return { ...r, status: 'checking' as const };
            } else if (index < progressIndex) {
              return { ...r, status: 'checking' as const }; // Keep previous ones as checking until we get real results
            }
            return r;
          }));
          
          // Update progress counter
          setStats(prev => ({
            ...prev,
            checked: progressIndex + 1
          }));
          
          progressIndex++;
        }
      }, 1200); // Slower animation: 1.2 seconds between each movie
      
      try {
        // Start API call and ensure minimum animation duration
        const [apiResponse] = await Promise.all([
          api.triggerPlexAvailabilityCheck(),
          // Ensure at least 2 seconds of animation for good UX
          new Promise(resolve => setTimeout(resolve, 2000))
        ]);
        
        // Clear the progress interval
        clearInterval(progressInterval);
        
        console.log('✅ Plex availability check completed with individual results:', apiResponse);
        
        // Update with real results from the API
        if (apiResponse && apiResponse.results && Array.isArray(apiResponse.results)) {
          
          // Map API results to our frontend format
          const realResults: PlexCheckResult[] = apiResponse.results.map(apiResult => ({
            id: apiResult.id,
            title: apiResult.title,
            year: apiResult.year,
            posterPath: apiResult.posterPath,
            status: apiResult.status === 'found' ? 'found' : 
                   apiResult.status === 'error' ? 'error' : 'not_found',
            errorMessage: apiResult.errorMessage,
            previousStatus: apiResult.previousStatus,
            newStatus: apiResult.newStatus,
            type: ((apiResult as {type?: string}).type || 'movie') as 'movie' | 'tv_show', // Default to movie for backward compatibility
            requestedSeasons: (apiResult as {requestedSeasons?: number[]}).requestedSeasons,
            requestedEpisodes: (apiResult as {requestedEpisodes?: {[seasonNumber: number]: number[]}}).requestedEpisodes,
            availableSeasons: (apiResult as {availableSeasons?: number[]}).availableSeasons,
            availableEpisodes: (apiResult as {availableEpisodes?: {[seasonNumber: number]: number[]}}).availableEpisodes,
            episodeAvailabilityDetails: (apiResult as {episodeAvailabilityDetails?: string}).episodeAvailabilityDetails
          }));
          
          setResults(realResults);

          // Broadcast availability updates for found content
          realResults.forEach(result => {
            if (result.status === 'found') {
              if (result.type === 'movie') {
                broadcastMovieAvailabilityUpdate(parseInt(result.id), true);
              } else if (result.type === 'tv_show') {
                // For TV shows, broadcast both the general show update and specific episode updates
                const tvShowId = parseInt(result.id);
                broadcastTVShowAvailabilityUpdate(tvShowId, result.availableSeasons, result.availableEpisodes);

                // Also broadcast individual episode updates if we have episode data
                if (result.availableEpisodes) {
                  Object.entries(result.availableEpisodes).forEach(([seasonStr, episodes]) => {
                    const seasonNumber = parseInt(seasonStr);
                    episodes.forEach(episodeNumber => {
                      broadcastEpisodeAvailabilityUpdate(tvShowId, seasonNumber, episodeNumber, true);
                    });
                  });
                }
              }
            }
          });

          // Update stats with real numbers from API response
          const totalFound = realResults.filter(r => r.status === 'found').length;
          const totalErrors = realResults.filter(r => r.status === 'error').length;
          
          // Calculate breakdowns by type
          const movieResults = realResults.filter(r => r.type === 'movie');
          const tvResults = realResults.filter(r => r.type === 'tv_show');
          
          setStats({
            total: apiResponse.checkedCount,
            checked: apiResponse.checkedCount,
            found: totalFound,
            updated: apiResponse.updatedCount,
            errors: totalErrors,
            movies: {
              total: movieResults.length,
              found: movieResults.filter(r => r.status === 'found').length,
              updated: movieResults.filter(r => r.status === 'found').length // Assume found = updated for simplicity
            },
            tvShows: {
              total: tvResults.length,
              found: tvResults.filter(r => r.status === 'found').length,
              updated: tvResults.filter(r => r.status === 'found').length // Assume found = updated for simplicity
            }
          });
          
          console.log(`📊 Real individual results received: ${apiResponse.checkedCount} checked, ${totalFound} found, ${apiResponse.updatedCount} updated`);
        } else {
          console.warn('⚠️ API response missing individual results, falling back to summary');
          // Fallback to summary data if individual results are missing
          setStats(prev => ({
            ...prev,
            checked: apiResponse.checkedCount,
            found: apiResponse.updatedCount,
            updated: apiResponse.updatedCount,
            errors: Math.max(0, apiResponse.checkedCount - apiResponse.updatedCount)
          }));
          
          // Mark all as completed with generic status
          setResults(prev => prev.map(r => ({
            ...r,
            status: 'not_found' as const
          })));
        }
        
      } catch (apiError) {
        clearInterval(progressInterval);
        console.error('❌ API call failed:', apiError);
        setError(apiError instanceof Error ? apiError.message : 'API call failed');
        
        // Mark all as error state
        setResults(prev => prev.map(r => ({
          ...r,
          status: 'error' as const,
          errorMessage: 'API call failed'
        })));
      }

      setIsComplete(true);
      setIsRunning(false);

    } catch (err) {
      console.error('Failed to perform Plex availability check:', err);
      setError(err instanceof Error ? err.message : 'Unknown error occurred');
      setIsRunning(false);
      setIsComplete(true);
    }
  }, [resetState]);

  // Real API implementation (commented out for now, will be activated after backend changes)
  /*
  const startCheck = useCallback(async () => {
    try {
      setIsModalOpen(true);
      setIsRunning(true);
      resetState();

      const response = await api.triggerPlexAvailabilityCheck();
      console.log('✅ Plex availability check completed:', response);
      
      setIsComplete(true);
      setIsRunning(false);
    } catch (err) {
      console.error('❌ Failed to trigger Plex availability check:', err);
      setError(err instanceof Error ? err.message : 'Unknown error occurred');
      setIsRunning(false);
      setIsComplete(true);
    }
  }, [resetState]);
  */

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    // Reset state after modal closes
    setTimeout(resetState, 300);
  }, [resetState]);

  return {
    isModalOpen,
    isRunning,
    stats,
    results,
    isComplete,
    error,
    startCheck,
    closeModal
  };
};