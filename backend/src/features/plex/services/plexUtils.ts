/**
 * Shared Plex utility types and helper functions.
 *
 * These are consumed by both plexService (search, availability, streaming facades)
 * and plexLibraryService (library enumeration, recently-added, seasons/episodes).
 * Extracted here to avoid circular dependencies.
 */

import { PlexGuidData } from '../../../shared/types/index';

// ─── Plex API response shapes ──────────────────────────────────────

export interface PlexAPIResponse {
  MediaContainer?: {
    Metadata?: PlexMediaItem[];
  };
}

export interface PlexMediaItem {
  key?: string;
  ratingKey?: string;
  title?: string;
  year?: number;
  originalTitle?: string;
  /** Primary Plex GUID, e.g. "plex://show/<id>". A plain string in the
   * JSON response — separate from the Guid array of external ids. */
  guid?: string;
  /** External id array (TMDB / IMDB / TVDB). Plex returns this under the
   * capital-G key in JSON; the lowercase `guid` is the single primary id. */
  Guid?: PlexGuidData[];
  addedAt?: number;
  updatedAt?: number;
  summary?: string;
  rating?: number;
  contentRating?: string;
  leafCount?: number;
  childCount?: number;
  index?: number;
  parentIndex?: number;
  duration?: number;
}

// Broader variant used by several Plex API endpoints
export interface PlexApiResponse {
  MediaContainer?: {
    Metadata?: Array<{
      key?: string;
      ratingKey?: string;
      parentRatingKey?: string;
      grandparentRatingKey?: string;
      title?: string;
      index?: number;
      parentIndex?: number;
      duration?: number;
      addedAt?: number;
      updatedAt?: number;
      viewCount?: number;
      lastViewedAt?: string | number;
      summary?: string;
      thumb?: string;
      art?: string;
      guid?: string;
      [key: string]: unknown;
    }>;
    size?: number;
    totalSize?: number;
    [key: string]: unknown;
  };
}

// ─── Domain types ───────────────────────────────────────────────────

export interface PlexMovie {
  key: string;
  ratingKey: string;
  title: string;
  year: number;
  originalTitle?: string;
  guid?: string; // Raw Plex GUID string (needed for sync service)
  imdbId?: string;
  tmdbId?: string;
  addedAt: number;
  updatedAt: number;
  summary?: string;
  rating?: number;
  contentRating?: string;
  duration?: number;
  clearLogo?: string;
  backgroundSquare?: string;
  thumb?: string; // Plex poster URL path (e.g., /library/metadata/12345/thumb/1234567890)
}

export interface PlexTVShow {
  key: string;
  ratingKey: string;
  title: string;
  year: number;
  originalTitle?: string;
  guid?: string; // Raw Plex GUID string (needed for sync service)
  /**
   * Which kind of Plex item this is. Section listings for a TV library return
   * episodes and seasons, not just shows — carry the discriminant so consumers
   * can tell, because every id field below is scoped to *this* item.
   */
  type?: 'show' | 'season' | 'episode';
  /**
   * ⚠️ SHOW-scoped ids, and only populated for `type === 'show'`.
   *
   * An episode's Plex GUID points at the *episode's* TMDB entry and a season's
   * at the season's — never the show's. TMDB's episode and show id spaces
   * overlap in the low range (Breaking Bad S1E1 is episode 62085; `GET
   * /tv/62085` is the unrelated show "Shades of Guilt"), so passing one where a
   * show id is expected fails silently and plausibly rather than 404ing.
   *
   * To get a show id for an episode, resolve the grandparent rating key against
   * `plex_tv_shows` — see `/plex/continue-watching` in movies/routes/plex.ts.
   */
  imdbId?: string;
  tmdbId?: string;
  tvdbId?: string;
  addedAt: number;
  updatedAt: number;
  summary?: string;
  rating?: number;
  contentRating?: string;
  leafCount?: number; // Total episodes
  childCount?: number; // Total seasons
  seasons?: PlexSeason[];
  clearLogo?: string;
  backgroundSquare?: string;
  thumb?: string; // Plex poster URL path - for episodes this is episode screenshot
  parentThumb?: string; // Season poster path (for episodes)
  grandparentThumb?: string; // Show poster path (for episodes)
  // Episode-specific properties for recently added episodes
  showTitle?: string; // Show name when this is an episode
  showKey?: string; // Show key when this is an episode
  seasonTitle?: string; // Season title when this is an episode
  episodeIndex?: number; // Episode number when this is an episode
  seasonIndex?: number; // Season number when this is an episode
  episodeSummary?: string; // Episode summary when this is an episode
  originallyAvailableAt?: string; // Episode air date when this is an episode
  duration?: number; // Episode duration
}

export interface PlexSeason {
  key: string;
  ratingKey: string;
  title: string;
  index: number; // Season number
  leafCount: number; // Episode count
  episodes?: PlexEpisode[];
}

export interface PlexEpisode {
  key: string;
  ratingKey: string;
  parentRatingKey?: string; // Season rating key
  grandparentRatingKey?: string; // Show rating key
  title: string;
  index: number; // Episode number
  parentIndex: number; // Season number
  year?: number;
  addedAt: number;
  updatedAt: number;
  summary?: string;
  rating?: number;
  duration?: number; // Duration in milliseconds
  originallyAvailableAt?: string; // Episode air date (YYYY-MM-DD format)
  viewCount?: number; // Number of times watched
  lastViewedAt?: string | number;
  thumb?: string;
  art?: string;
  guid?: string;
}

// ─── Availability & continue-watching types ─────────────────────────

export interface TVShowAvailability {
  isAvailable: boolean;
  showKey?: string;
  availableSeasons: {
    [seasonNumber: number]: {
      isAvailable: boolean;
      seasonKey?: string;
      availableEpisodes: {
        [episodeNumber: number]: {
          isAvailable: boolean;
          episodeKey?: string;
        }
      }
    }
  };
}

export interface ContinueWatchingItem {
  key: string;
  ratingKey: string;
  title: string;
  type: 'movie' | 'episode';
  year?: number;
  // Movie/Episode identification
  tmdbId?: string;
  imdbId?: string;
  // Episode fields (for TV)
  showTitle?: string;
  showRatingKey?: string;
  showTmdbId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;      // The actual episode name
  episodeAirDate?: string;    // Episode air date from Plex (YYYY-MM-DD)
  // Progress fields
  viewOffset: number;  // milliseconds watched
  duration: number;    // total duration in milliseconds
  lastViewedAt: number;
  // Display fields
  thumb?: string;
  art?: string;
  summary?: string;
  contentRating?: string;
}

// ─── Helper functions ───────────────────────────────────────────────

/**
 * Extract specific ID from Plex GUID array
 */
export function extractIdFromGuid(guids: PlexGuidData[] | undefined, type: 'imdb' | 'tmdb' | 'tvdb'): string | undefined {
  if (!guids || !Array.isArray(guids)) return undefined;

  for (const guid of guids) {
    if (!guid.id) continue;

    if (type === 'imdb' && guid.id.startsWith('imdb://')) {
      return guid.id.replace('imdb://', '');
    } else if (type === 'tmdb' && guid.id.startsWith('tmdb://')) {
      return guid.id.replace('tmdb://', '');
    } else if (type === 'tvdb' && guid.id.startsWith('tvdb://')) {
      return guid.id.replace('tvdb://', '');
    }
  }

  return undefined;
}

/**
 * Parse Plex API response into PlexTVShow array
 */
export function parsePlexTVShows(data: PlexAPIResponse): PlexTVShow[] {
  const items = data?.MediaContainer?.Metadata || [];
  return items.map((item: PlexMediaItem) => ({
    key: item.key || '',
    ratingKey: item.ratingKey || '',
    title: item.title || '',
    year: item.year || 0,
    originalTitle: item.originalTitle,
    guid: item.guid,
    imdbId: extractIdFromGuid(item.Guid, 'imdb'),
    tmdbId: extractIdFromGuid(item.Guid, 'tmdb'),
    tvdbId: extractIdFromGuid(item.Guid, 'tvdb'),
    addedAt: item.addedAt || 0,
    updatedAt: item.updatedAt || 0,
    summary: item.summary,
    rating: item.rating,
    contentRating: item.contentRating,
    leafCount: item.leafCount,
    childCount: item.childCount
  }));
}

/**
 * Parse Plex API response into PlexSeason array
 */
export function parsePlexSeasons(data: PlexAPIResponse): PlexSeason[] {
  const items = data?.MediaContainer?.Metadata || [];
  return items.map((item: PlexMediaItem) => ({
    key: item.key || '',
    ratingKey: item.ratingKey || '',
    title: item.title || '',
    index: item.index || 0,
    leafCount: item.leafCount || 0
  }));
}

/**
 * Parse Plex API response into PlexEpisode array
 */
export function parsePlexEpisodes(data: PlexAPIResponse): PlexEpisode[] {
  const items = data?.MediaContainer?.Metadata || [];

  return items.map((item: any) => ({
    key: item.key || '',
    ratingKey: item.ratingKey || '',
    title: item.title || '',
    index: item.index || 0,
    parentIndex: item.parentIndex || 0,
    year: item.year,
    addedAt: item.addedAt || 0,
    updatedAt: item.updatedAt || 0,
    summary: item.summary,
    rating: item.rating,
    duration: item.duration,
    originallyAvailableAt: item.originallyAvailableAt
  }));
}
