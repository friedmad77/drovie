import { useMemo } from 'react';
import { TVShow } from '../../../shared/types';

interface TVShowWatchStatus {
  hasWatchedEpisodes: boolean;
  watchedEpisodeCount: number;
  totalAvailableEpisodes: number;
  unwatchedEpisodeCount: number;
  watchProgress: number; // 0-1
  isFullyWatched: boolean;
}

/**
 * Hook to calculate TV show watch status from enriched TV show data
 * This relies on the episode-level watch status data from the enrichment endpoint
 */
export const useTVShowWatchStatus = (enrichedTVShow: TVShow | null): TVShowWatchStatus => {
  const watchStatus = useMemo((): TVShowWatchStatus => {
    if (!enrichedTVShow?.seasons || !enrichedTVShow.seasons.length) {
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

    // Count watched episodes across all seasons
    for (const season of enrichedTVShow.seasons) {
      if (season.episodes) {
        for (const episode of season.episodes) {
          // Only count episodes that are available on Plex
          if (episode.isAvailableOnPlex) {
            totalAvailable++;
            
            // Check if episode has watch status and is watched
            const watchStatus = episode.watchStatus;
            if (watchStatus?.isWatched) {
              watchedCount++;
            }
          }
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
  }, [enrichedTVShow]);

  return watchStatus;
};