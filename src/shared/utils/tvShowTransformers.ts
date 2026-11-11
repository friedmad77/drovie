import type { TVShow, TVShowRequest, Episode } from '../types';

/**
 * Centralized TV Show Data Transformation Utilities
 *
 * This module consolidates all TV show data transformation logic to eliminate duplication
 * and ensure consistent data handling across the application.
 */

// ============================================================================
// Episode Grouping Utilities
// ============================================================================

/**
 * Groups episodes by season number from a flat array
 * @param episodes - Array of episode objects with season and episode numbers
 * @returns Object with season numbers as keys and arrays of episode numbers as values
 */
export function groupEpisodesBySeasonNumber(
  episodes: Array<{ season: number; episode: number }>
): Record<number, number[]> {
  return episodes.reduce((acc, ep) => {
    if (!acc[ep.season]) {
      acc[ep.season] = [];
    }
    if (!acc[ep.season].includes(ep.episode)) {
      acc[ep.season].push(ep.episode);
    }
    return acc;
  }, {} as Record<number, number[]>);
}

/**
 * Flattens grouped episodes back to a flat array
 * @param groupedEpisodes - Object with season numbers as keys and episode arrays as values
 * @returns Array of episode objects with season and episode numbers
 */
export function flattenGroupedEpisodes(
  groupedEpisodes: Record<string | number, number[] | 'all'>
): Array<{ season: number; episode: number }> {
  const episodes: Array<{ season: number; episode: number }> = [];

  Object.entries(groupedEpisodes).forEach(([season, episodeNums]) => {
    if (episodeNums !== 'all' && Array.isArray(episodeNums)) {
      episodeNums.forEach(episode => {
        episodes.push({
          season: parseInt(season, 10),
          episode
        });
      });
    }
  });

  return episodes;
}

/**
 * Counts total episodes from grouped episodes
 * @param groupedEpisodes - Object with season numbers as keys and episode arrays as values
 * @returns Total count of episodes
 */
export function countGroupedEpisodes(
  groupedEpisodes: Record<string | number, number[] | 'all'>
): number {
  return Object.values(groupedEpisodes).reduce((total, episodes) => {
    if (episodes === 'all') return total; // Can't count 'all'
    return total + (Array.isArray(episodes) ? episodes.length : 0);
  }, 0);
}

// ============================================================================
// API Response Normalization
// ============================================================================

// Backend API TV Show Request interface (snake_case)
interface ApiTVShowRequest {
  id: string;
  tmdb_id: number;
  show_title: string;
  show_overview?: string;
  poster_path?: string;
  backdrop_path?: string;
  first_air_date?: string;
  vote_average?: number;
  genre_ids?: number[];
  number_of_seasons?: number;
  number_of_episodes?: number;
  imdb_id?: string;
  content_rating?: string;
  requested_seasons?: number[] | 'all';
  requested_episodes?: Array<{ season: number; episode: number }>;
  notes?: string;
  status: 'pending' | 'wanted' | 'approved' | 'rejected' | 'available' | 'acquiring' | 'downloaded';
  requested_by: string;
  requested_at: string;
  updated_at?: string;
}

/**
 * Normalizes API TV show data from snake_case to camelCase frontend format
 * @param apiData - Raw TV show data from API
 * @returns Normalized TV show object
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeTVShowData(apiData: any): TVShow {
  return {
    id: apiData.tmdb_id || apiData.id,
    name: apiData.show_title || apiData.name || apiData.title,
    title: apiData.show_title || apiData.name || apiData.title, // Alias for compatibility
    overview: apiData.show_overview || apiData.overview || '',
    poster_path: apiData.poster_path || null,
    backdrop_path: apiData.backdrop_path || null,
    first_air_date: apiData.first_air_date || '',
    vote_average: apiData.vote_average || 0,
    genre_ids: apiData.genre_ids || [],
    number_of_seasons: apiData.number_of_seasons,
    number_of_episodes: apiData.number_of_episodes,
    imdb_id: apiData.imdb_id,
    content_rating: apiData.content_rating,
    // Additional fields that might be present
    popularity: apiData.popularity,
    isAvailableOnPlex: apiData.isAvailableOnPlex || apiData.is_available_on_plex,
    isManualOverride: apiData.isManualOverride || apiData.is_manual_override,
    genres: apiData.genres,
    networks: apiData.networks,
    status: apiData.show_status || apiData.status,
    type: apiData.type,
    homepage: apiData.homepage,
    in_production: apiData.in_production,
    last_air_date: apiData.last_air_date,
    seasons: apiData.seasons,
  };
}

/**
 * Normalizes API TV show request from backend format to frontend format
 * @param apiRequest - Raw TV show request from API
 * @returns Normalized TV show request object
 */
export function normalizeApiTVShowRequest(apiRequest: ApiTVShowRequest): TVShowRequest {
  const tvshow = normalizeTVShowData({
    id: apiRequest.tmdb_id,
    name: apiRequest.show_title,
    overview: apiRequest.show_overview,
    poster_path: apiRequest.poster_path,
    backdrop_path: apiRequest.backdrop_path,
    first_air_date: apiRequest.first_air_date,
    vote_average: apiRequest.vote_average,
    genre_ids: apiRequest.genre_ids,
    number_of_seasons: apiRequest.number_of_seasons,
    number_of_episodes: apiRequest.number_of_episodes,
    imdb_id: apiRequest.imdb_id,
    content_rating: apiRequest.content_rating,
  });

  return {
    id: apiRequest.id,
    tvshow,
    requestedBy: apiRequest.requested_by,
    requestedAt: new Date(apiRequest.requested_at),
    status: apiRequest.status as TVShowRequest['status'],
    requestedSeasons: apiRequest.requested_seasons,
    requestedEpisodes: apiRequest.requested_episodes
      ? groupEpisodesBySeasonNumber(apiRequest.requested_episodes)
      : undefined,
    notes: apiRequest.notes,
  };
}

/**
 * Transforms frontend TV show request to backend API format
 * @param request - Frontend TV show request object
 * @returns API-compatible request object with snake_case fields
 */
export function transformToApiTVShowRequest(request: TVShowRequest): ApiTVShowRequest {
  return {
    id: request.id,
    tmdb_id: request.tvshow.id,
    show_title: request.tvshow.name || request.tvshow.title || '',
    show_overview: request.tvshow.overview,
    poster_path: request.tvshow.poster_path || undefined,
    backdrop_path: request.tvshow.backdrop_path || undefined,
    first_air_date: request.tvshow.first_air_date,
    vote_average: request.tvshow.vote_average,
    genre_ids: request.tvshow.genre_ids,
    number_of_seasons: request.tvshow.number_of_seasons,
    number_of_episodes: request.tvshow.number_of_episodes,
    imdb_id: request.tvshow.imdb_id,
    content_rating: request.tvshow.content_rating,
    requested_seasons: request.requestedSeasons,
    requested_episodes: request.requestedEpisodes
      ? flattenGroupedEpisodes(request.requestedEpisodes)
      : undefined,
    notes: request.notes,
    status: request.status,
    requested_by: request.requestedBy,
    requested_at: request.requestedAt.toISOString(),
  };
}

// ============================================================================
// Type Guards and Validation
// ============================================================================

/**
 * Type guard to check if data is a valid TV show object
 * @param data - Unknown data to validate
 * @returns True if data matches TVShow interface
 */
export function isTVShowData(data: unknown): data is TVShow {
  return (
    typeof data === 'object' &&
    data !== null &&
    'id' in data &&
    typeof (data as Record<string, unknown>).id === 'number' &&
    ('name' in data || 'title' in data) &&
    typeof ((data as Record<string, unknown>).name || (data as Record<string, unknown>).title) === 'string'
  );
}

/**
 * Type guard to check if data is a valid TV show request
 * @param data - Unknown data to validate
 * @returns True if data matches TVShowRequest interface
 */
export function isTVShowRequest(data: unknown): data is TVShowRequest {
  return (
    typeof data === 'object' &&
    data !== null &&
    'id' in data &&
    'tvshow' in data &&
    isTVShowData((data as Record<string, unknown>).tvshow) &&
    'requestedBy' in data &&
    'requestedAt' in data &&
    'status' in data
  );
}

/**
 * Type guard to check if data is a valid Episode object
 * @param data - Unknown data to validate
 * @returns True if data matches Episode interface
 */
export function isEpisodeData(data: unknown): data is Episode {
  return (
    typeof data === 'object' &&
    data !== null &&
    'id' in data &&
    'name' in data &&
    'episode_number' in data &&
    'season_number' in data
  );
}

// ============================================================================
// Formatting Utilities
// ============================================================================

/**
 * Formats requested content description for display
 * @param request - TV show request object
 * @returns Human-readable description of requested content
 */
export function formatRequestedContent(request: TVShowRequest): string {
  if (request.requestedSeasons === 'all') {
    return 'All Seasons';
  } else if (request.requestedSeasons && Array.isArray(request.requestedSeasons)) {
    const seasonText = request.requestedSeasons.length === 1 ? 'Season' : 'Seasons';
    return `${seasonText} ${request.requestedSeasons.join(', ')}`;
  } else if (request.requestedEpisodes) {
    const episodeCount = countGroupedEpisodes(request.requestedEpisodes);
    return `${episodeCount} episode${episodeCount !== 1 ? 's' : ''}`;
  }
  return 'Requested';
}

/**
 * Formats a single episode identifier for display (e.g., "S01E05").
 * Zero-pads both season and episode to 2 digits.
 */
export function formatEpisodeLabel(season: number, episode: number): string {
  return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
}

/**
 * Formats episode list for display (e.g., "S01E01, S01E02, S02E05")
 * @param episodes - Grouped episodes object
 * @returns Formatted string of episode identifiers
 */
export function formatEpisodeList(
  episodes: Record<string | number, number[] | 'all'>
): string {
  const formatted: string[] = [];

  Object.entries(episodes)
    .sort(([a], [b]) => parseInt(a, 10) - parseInt(b, 10))
    .forEach(([season, episodeNums]) => {
      const seasonNum = parseInt(season, 10);
      if (episodeNums === 'all') {
        formatted.push(`S${String(seasonNum).padStart(2, '0')} (all)`);
      } else if (Array.isArray(episodeNums)) {
        episodeNums.sort((a, b) => a - b).forEach(ep => {
          formatted.push(formatEpisodeLabel(seasonNum, ep));
        });
      }
    });

  return formatted.join(', ');
}

/**
 * Gets the earliest request date from an array of TV show requests
 * @param requests - Array of TV show requests
 * @returns Earliest request date or null if no requests
 */
export function getEarliestRequestDate(requests: TVShowRequest[]): Date | null {
  if (requests.length === 0) return null;

  return requests.reduce((earliest, request) => {
    const requestDate = new Date(request.requestedAt);
    return requestDate < earliest ? requestDate : earliest;
  }, new Date(requests[0].requestedAt));
}

// ============================================================================
// Request Aggregation Utilities
// ============================================================================

/**
 * Groups TV show requests by show ID
 * @param requests - Array of TV show requests
 * @returns Object with show IDs as keys and request arrays as values
 */
export function groupRequestsByShow(
  requests: TVShowRequest[]
): Record<number, TVShowRequest[]> {
  return requests.reduce((acc, request) => {
    const showId = request.tvshow.id;
    if (!acc[showId]) {
      acc[showId] = [];
    }
    acc[showId].push(request);
    return acc;
  }, {} as Record<number, TVShowRequest[]>);
}

/**
 * Merges multiple requests for the same show into a single consolidated request
 * @param requests - Array of TV show requests for the same show
 * @returns Consolidated request with merged episodes/seasons
 */
export function mergeShowRequests(requests: TVShowRequest[]): TVShowRequest {
  if (requests.length === 0) {
    throw new Error('Cannot merge empty request array');
  }

  if (requests.length === 1) {
    return requests[0];
  }

  const base = requests[0];
  let hasAllSeasons = false;
  const mergedSeasons = new Set<number>();
  const mergedEpisodes: Record<number, Set<number>> = {};

  // Check if any request has 'all' seasons
  for (const request of requests) {
    if (request.requestedSeasons === 'all') {
      hasAllSeasons = true;
      break;
    }
  }

  // If any request has 'all' seasons, return early with 'all'
  if (hasAllSeasons) {
    return {
      ...base,
      requestedSeasons: 'all',
      requestedAt: getEarliestRequestDate(requests) || base.requestedAt,
    };
  }

  // Otherwise merge individual seasons and episodes
  requests.forEach(request => {
    // Merge seasons
    if (Array.isArray(request.requestedSeasons)) {
      request.requestedSeasons.forEach(season => mergedSeasons.add(season));
    }

    // Merge episodes
    if (request.requestedEpisodes) {
      Object.entries(request.requestedEpisodes).forEach(([season, episodes]) => {
        const seasonNum = parseInt(season, 10);
        if (!mergedEpisodes[seasonNum]) {
          mergedEpisodes[seasonNum] = new Set();
        }
        if (Array.isArray(episodes)) {
          episodes.forEach(ep => mergedEpisodes[seasonNum].add(ep));
        }
      });
    }
  });

  // Convert sets back to arrays
  const finalEpisodes: Record<number, number[]> = {};
  Object.entries(mergedEpisodes).forEach(([season, episodes]) => {
    finalEpisodes[parseInt(season, 10)] = Array.from(episodes).sort((a, b) => a - b);
  });

  return {
    ...base,
    requestedSeasons: mergedSeasons.size > 0 ? Array.from(mergedSeasons).sort((a, b) => a - b) : undefined,
    requestedEpisodes: Object.keys(finalEpisodes).length > 0 ? finalEpisodes : undefined,
    requestedAt: getEarliestRequestDate(requests) || base.requestedAt,
  };
}