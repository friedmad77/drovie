import { useMemo } from 'react';
import { Season, Episode } from '../../../shared/types';

interface SeasonWatchStatus {
  hasWatchedEpisodes: boolean;
  watchedEpisodeCount: number;
  totalAvailableEpisodes: number;
  unwatchedEpisodeCount: number;
  watchProgress: number; // 0-1
  isFullyWatched: boolean;
}

/**
 * Hook to calculate season watch status from season data
 * This relies on the episode-level watch status data from the enrichment endpoint
 */
export const useSeasonWatchStatus = (season: Season | null): SeasonWatchStatus => {
  const watchStatus = useMemo((): SeasonWatchStatus => {
    if (!season?.episodes || !season.episodes.length) {
      return {
        hasWatchedEpisodes: false,
        watchedEpisodeCount: 0,
        totalAvailableEpisodes: 0,
        unwatchedEpisodeCount: 0,
        watchProgress: 0,
        isFullyWatched: false
      };
    }

    let watchedCount = 0;
    let totalAvailable = 0;

    // Count watched episodes in this season
    for (const episode of season.episodes) {
      // Only count episodes that are available on Plex
      const episodeWithStatus = episode as Episode & { 
        isAvailableOnPlex?: boolean; 
        watchStatus?: { isWatched?: boolean; viewCount?: number; lastViewedAt?: string } 
      };
      
      if (episodeWithStatus.isAvailableOnPlex) {
        totalAvailable++;
        
        // Check if episode has watch status and is watched
        if (episodeWithStatus.watchStatus?.isWatched) {
          watchedCount++;
        }
      }
    }

    const watchProgress = totalAvailable > 0 ? watchedCount / totalAvailable : 0;
    const unwatchedCount = totalAvailable - watchedCount;
    
    return {
      hasWatchedEpisodes: watchedCount > 0,
      watchedEpisodeCount: watchedCount,
      totalAvailableEpisodes: totalAvailable,
      unwatchedEpisodeCount: unwatchedCount,
      watchProgress,
      isFullyWatched: totalAvailable > 0 && watchedCount === totalAvailable
    };
  }, [season]);

  return watchStatus;
};