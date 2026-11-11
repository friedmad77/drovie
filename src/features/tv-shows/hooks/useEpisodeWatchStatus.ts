import { useMemo } from 'react';
import { Episode } from '../../../shared/types';

interface EpisodeWatchStatus {
  isWatched: boolean;
  isAvailableOnPlex: boolean;
  viewCount: number;
  lastViewedAt?: string | number;
  plexRatingKey?: string;
  viewOffset?: number; // Progress in milliseconds
  duration?: number; // Total duration in milliseconds (watchDuration from Episode)
}

/**
 * Hook to get episode watch status from episode data
 * This relies on the episode-level watch status data from the enrichment endpoint
 */
export const useEpisodeWatchStatus = (episode: Episode | null): EpisodeWatchStatus => {
  const watchStatus = useMemo((): EpisodeWatchStatus => {
    if (!episode) {
      return {
        isWatched: false,
        isAvailableOnPlex: false,
        viewCount: 0
      };
    }

    const isAvailable = (episode as Episode & { isAvailableOnPlex?: boolean }).isAvailableOnPlex || false;
    const watchData = (episode as Episode & { watchStatus?: { isWatched?: boolean; viewCount?: number; lastViewedAt?: string; plexRatingKey?: string; viewOffset?: number; duration?: number } }).watchStatus;


    return {
      isWatched: watchData?.isWatched || false,
      isAvailableOnPlex: isAvailable,
      viewCount: watchData?.viewCount || 0,
      lastViewedAt: watchData?.lastViewedAt,
      plexRatingKey: watchData?.plexRatingKey,
      viewOffset: watchData?.viewOffset,
      duration: watchData?.duration
    };
  }, [episode]);

  return watchStatus;
};