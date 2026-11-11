import { Season, TVShow, Episode } from '../types';

export type SeasonStatus = 'Completed' | 'Airing' | 'Upcoming' | 'Unknown';
export type SeasonAvailabilityState = 'loading' | 'unavailable' | 'partial' | 'full';

/**
 * Generic availability calculator for any episode collection
 * @param items - Array of items with optional isAvailableOnPlex property
 * @param options - Configuration options for the calculation
 * @returns The availability state (loading, unavailable, partial, or full)
 */
export function calculateAvailabilityState<T extends { isAvailableOnPlex?: boolean }>(
  items: T[],
  options: {
    loading?: boolean;
    allowUndefined?: boolean;
  } = {}
): SeasonAvailabilityState {
  // If loading or no items, return appropriate state
  if (options.loading) return 'loading';
  if (items.length === 0) return 'unavailable';

  // Filter items based on whether undefined availability is allowed
  const itemsWithKnownAvailability = options.allowUndefined
    ? items
    : items.filter(item => item.isAvailableOnPlex !== undefined);

  // If no items have known availability, return unavailable
  if (itemsWithKnownAvailability.length === 0) return 'unavailable';

  // Count available items
  const availableCount = itemsWithKnownAvailability.filter(
    item => item.isAvailableOnPlex === true
  ).length;

  // Determine state based on available count
  if (availableCount === 0) return 'unavailable';
  if (availableCount === itemsWithKnownAvailability.length) return 'full';
  return 'partial';
}

/**
 * Determines the status of a TV season based on air dates and episode data
 */
export const getSeasonStatus = (season: Season): SeasonStatus => {
  if (!season.air_date) return 'Unknown';
  
  const now = new Date();
  const startDate = new Date(season.air_date);
  
  // If season hasn't started airing yet
  if (startDate > now) return 'Upcoming';
  
  // If we have last air date and it's in the past
  if (season.last_air_date) {
    const endDate = new Date(season.last_air_date);
    if (endDate < now) return 'Completed';
  }
  
  // If we have episodes and can determine completion
  if (season.episodes && season.episodes.length > 0) {
    const lastEpisode = season.episodes[season.episodes.length - 1];
    if (lastEpisode.air_date) {
      const lastEpisodeDate = new Date(lastEpisode.air_date);
      if (lastEpisodeDate < now) return 'Completed';
    }
  }
  
  // For older seasons without episode data, assume completed if more than a year old
  const yearAgo = new Date();
  yearAgo.setFullYear(yearAgo.getFullYear() - 1);
  if (startDate < yearAgo) return 'Completed';
  
  // Default to airing if started but not completed
  return 'Airing';
};

/**
 * Gets the CSS classes for a season status badge
 */
export const getSeasonStatusStyles = (status: SeasonStatus): string => {
  switch (status) {
    case 'Completed':
      return 'bg-gray-600/30 text-gray-300/80 border border-gray-500/50';
    case 'Airing':
      return 'bg-blue-900/30 text-blue-400/80 border border-blue-700/50';
    case 'Upcoming':
      return 'bg-purple-900/30 text-purple-400/80 border border-purple-700/50';
    case 'Unknown':
    default:
      return 'bg-gray-900/30 text-gray-400/80 border border-gray-700/50';
  }
};

/**
 * Calculates the availability state for all seasons in a TV show
 */
export const calculateSeasonAvailability = (
  tvShow: TVShow | null,
  isEnriching: boolean = false
): Record<number, SeasonAvailabilityState> => {
  if (!tvShow?.seasons) return {};

  const availability: Record<number, SeasonAvailabilityState> = {};

  tvShow.seasons.forEach(season => {
    const episodes = season.episodes || [];

    // If season has no episodes but has season-level availability flag, use that
    if (episodes.length === 0 && season.isAvailableOnPlex !== undefined) {
      availability[season.season_number] = season.isAvailableOnPlex ? 'full' : 'unavailable';
      return;
    }

    // Use the generic availability calculator for seasons with episode data
    availability[season.season_number] = calculateAvailabilityState(episodes, {
      loading: tvShow.isAvailableOnPlex === undefined || isEnriching
    });
  });

  return availability;
};

/**
 * Calculates the availability state for a single season based on its episodes
 * @deprecated Use calculateAvailabilityState instead
 */
export const calculateSingleSeasonAvailability = (
  season: Season | null,
  episodes: Episode[] = []
): SeasonAvailabilityState => {
  if (!season) return 'unavailable';

  const seasonEpisodes = episodes.length > 0 ? episodes : season.episodes || [];
  return calculateAvailabilityState(seasonEpisodes);
};

/**
 * Gets the CSS classes for availability badges
 */
export const getAvailabilityBadgeStyles = (state: SeasonAvailabilityState): string => {
  switch (state) {
    case 'full':
      return 'bg-green-900/50 border border-green-600 text-green-300';
    case 'partial':
      return 'bg-yellow-900/50 border border-yellow-600 text-yellow-300';
    case 'loading':
      return 'bg-gray-900/50 border border-gray-600 text-gray-300';
    case 'unavailable':
    default:
      return 'bg-red-900/50 border border-red-600 text-red-300';
  }
};

/**
 * Determines if a TV show is currently airing (has any season with "Airing" status)
 */
export const isShowCurrentlyAiring = (tvShow: TVShow | null): boolean => {
  if (!tvShow?.seasons || tvShow.seasons.length === 0) return false;
  
  return tvShow.seasons.some(season => {
    if (season.season_number === 0) return false; // Skip specials
    return getSeasonStatus(season) === 'Airing';
  });
};

/**
 * Gets the CSS classes for show airing status badge
 */
export const getAiringStatusStyles = (): string => {
  return 'bg-blue-900/30 text-blue-400/80 border border-blue-700/50';
};

/**
 * Calculates overall TV show availability status based on episode counts (excluding specials)
 */
export const getShowAvailabilityStatus = (tvShow: TVShow | null): {
  status: 'full' | 'partial' | 'unavailable' | 'loading';
  availableCount: number;
  totalCount: number;
} => {
  if (!tvShow?.seasons || tvShow.seasons.length === 0) {
    return { status: 'unavailable', availableCount: 0, totalCount: 0 };
  }

  // If still enriching or no Plex availability data
  if (tvShow.isAvailableOnPlex === undefined) {
    return { status: 'loading', availableCount: 0, totalCount: 0 };
  }

  let totalEpisodes = 0;
  let availableEpisodes = 0;

  // Count episodes from non-special seasons only
  tvShow.seasons.forEach(season => {
    if (season.season_number === 0) return; // Skip specials

    const episodes = season.episodes || [];
    if (episodes.length > 0 && episodes.some(ep => ep.isAvailableOnPlex !== undefined)) {
      // Use episode-level data if available
      totalEpisodes += episodes.length;
      availableEpisodes += episodes.filter(ep => ep.isAvailableOnPlex === true).length;
    } else if (season.episode_count && season.episode_count > 0) {
      // Fallback to season episode count
      totalEpisodes += season.episode_count;
      // If no episode-level data, assume none are available unless show is marked as available
      if (tvShow.isAvailableOnPlex) {
        availableEpisodes += season.episode_count;
      }
    }
  });

  if (totalEpisodes === 0) {
    return { status: 'unavailable', availableCount: 0, totalCount: 0 };
  }

  if (availableEpisodes === 0) {
    return { status: 'unavailable', availableCount: 0, totalCount: totalEpisodes };
  } else if (availableEpisodes === totalEpisodes) {
    return { status: 'full', availableCount: availableEpisodes, totalCount: totalEpisodes };
  } else {
    return { status: 'partial', availableCount: availableEpisodes, totalCount: totalEpisodes };
  }
};

/**
 * Result interface for calculateNextUnwatchedEpisode
 */
export interface NextEpisodeResult {
  episode: Episode;
  seasonNumber: number;
  episodeNumber: number;
  isFirstEpisode: boolean;  // True if S1E1
  isRewatch: boolean;       // True if all episodes watched
  remainingTime?: number;   // Milliseconds remaining for partially watched
}

/**
 * Calculates the next unwatched episode to play
 * Handles: unwatched, partially watched (1-95%), all watched (rewatch), unavailable (skip)
 * @param seasons - Array of seasons with episode data
 * @param options - Configuration options
 * @returns NextEpisodeResult or null if no episodes found
 */
export function calculateNextUnwatchedEpisode(
  seasons: Season[],
  options?: {
    seasonNumber?: number;  // If provided, only search within this season
    skipUnavailable?: boolean;  // Default true - skip episodes where isAvailableOnPlex !== true
  }
): NextEpisodeResult | null {
  const skipUnavailable = options?.skipUnavailable ?? true;

  // Filter and sort seasons
  const targetSeasons = options?.seasonNumber
    ? seasons.filter(s => s.season_number === options.seasonNumber)
    : seasons.filter(s => s.season_number > 0).sort((a, b) => a.season_number - b.season_number);

  let firstAvailableEpisode: { episode: Episode; seasonNumber: number } | null = null;
  let firstUnwatchedEpisode: NextEpisodeResult | null = null;
  let latestInProgressEpisode: NextEpisodeResult | null = null;

  // Iterate through seasons and episodes
  for (const season of targetSeasons) {
    const episodes = season.episodes || [];

    for (const episode of episodes) {
      // Skip unavailable episodes if configured
      if (skipUnavailable && episode.isAvailableOnPlex !== true) {
        continue;
      }

      // Track first available episode for rewatch fallback
      if (!firstAvailableEpisode) {
        firstAvailableEpisode = { episode, seasonNumber: season.season_number };
      }

      // Get watch status
      const watchStatus = episode.watchStatus;
      const duration = watchStatus?.duration || 0;
      const viewOffset = watchStatus?.viewOffset || 0;

      // Calculate progress percentage
      const progressPercent = duration > 0 ? (viewOffset / duration) * 100 : 0;

      // Partially watched = 1-95% progress
      const isPartiallyWatched = progressPercent >= 1 && progressPercent < 95;

      // Track the latest in-progress episode (last one found wins, since we iterate in order)
      if (isPartiallyWatched) {
        latestInProgressEpisode = {
          episode,
          seasonNumber: season.season_number,
          episodeNumber: episode.episode_number,
          isFirstEpisode: season.season_number === 1 && episode.episode_number === 1,
          isRewatch: false,
          remainingTime: duration - viewOffset
        };
      }

      // Track first unwatched episode
      if (!firstUnwatchedEpisode && (!watchStatus?.isWatched || isPartiallyWatched)) {
        firstUnwatchedEpisode = {
          episode,
          seasonNumber: season.season_number,
          episodeNumber: episode.episode_number,
          isFirstEpisode: season.season_number === 1 && episode.episode_number === 1,
          isRewatch: false,
          remainingTime: isPartiallyWatched ? duration - viewOffset : undefined
        };
      }
    }
  }

  // Priority: in-progress episode > first unwatched > rewatch
  if (latestInProgressEpisode) {
    return latestInProgressEpisode;
  }

  if (firstUnwatchedEpisode) {
    return firstUnwatchedEpisode;
  }

  // All episodes watched - offer rewatch from first available episode
  if (firstAvailableEpisode) {
    return {
      episode: firstAvailableEpisode.episode,
      seasonNumber: firstAvailableEpisode.seasonNumber,
      episodeNumber: firstAvailableEpisode.episode.episode_number,
      isFirstEpisode: firstAvailableEpisode.seasonNumber === 1 && firstAvailableEpisode.episode.episode_number === 1,
      isRewatch: true,
      remainingTime: undefined
    };
  }

  // No episodes found
  return null;
}