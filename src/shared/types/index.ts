export interface Movie {
  id: number;
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path?: string | null;
  release_date: string;
  vote_average: number;
  genre_ids: number[];
  runtime?: number;
  genres?: Genre[];
  director?: string;
  cast?: CastMember[];
  tagline?: string;
  imdb_id?: string;
  rotten_tomatoes?: {
    critics_score?: number;
    audience_score?: number;
  };
  content_rating?: string;
  popularity?: number;
  isAvailableOnPlex?: boolean;
  isManualOverride?: boolean;
  traktRank?: number;
  production_companies?: ProductionCompany[];
  watch_providers?: WatchProvider[];
  backgroundSquare?: string | null;
  clearLogo?: string | null;
  ultrablurColors?: {
    topLeft: string;
    topRight: string;
    bottomLeft: string;
    bottomRight: string;
  } | null;
  // Watch progress (for Continue Watching section)
  viewOffset?: number; // Progress in milliseconds
  watchDuration?: number; // Total duration in milliseconds
  plexRatingKey?: string; // Plex rating key for video playback
  // Episode info (for Continue Watching TV episodes)
  contentType?: 'movie' | 'episode';
  episodeInfo?: {
    seasonNumber?: number;
    episodeNumber?: number;
    episodeTitle?: string;
    showId?: number; // TMDB TV show ID for navigation
  };
}

/** TV show creator info from TMDB's created_by field */
export interface CreatedByPerson {
  id: number;
  credit_id?: string;
  name: string;
  gender?: number;
  profile_path: string | null;
}

export interface TVShow {
  id: number;
  name: string;
  title?: string; // Alias for compatibility with backend API
  overview: string;
  poster_path: string | null;
  backdrop_path?: string | null;
  first_air_date: string;
  vote_average: number;
  genre_ids: number[];
  plexRatingKey?: string; // Plex rating key for video playback
  genres?: Genre[];
  creator?: string[];
  /** Full creator info from TMDB with IDs for navigation */
  created_by?: CreatedByPerson[];
  cast?: CastMember[];
  tagline?: string;
  imdb_id?: string;
  rotten_tomatoes?: {
    critics_score?: number;
    audience_score?: number;
  };
  content_rating?: string;
  popularity?: number;
  isAvailableOnPlex?: boolean;
  isManualOverride?: boolean;
  traktRank?: number;
  production_companies?: ProductionCompany[];
  number_of_seasons?: number;
  number_of_episodes?: number;
  episode_run_time?: number[];
  status?: string; // "Ended", "Returning Series", "In Production", etc.
  type?: string; // "Scripted", "Documentary", "News", etc.
  networks?: Network[];
  // Additional TMDB TV fields
  origin_country?: string[];
  original_language?: string;
  original_name?: string;
  languages?: string[];
  homepage?: string;
  in_production?: boolean;
  last_air_date?: string;
  next_episode_to_air?: Episode | null;
  last_episode_to_air?: Episode | null;
  seasons?: Season[];
  backgroundSquare?: string | null;
  clearLogo?: string | null;
}

export interface Episode {
  id: number;
  name: string;
  overview: string;
  vote_average: number;
  vote_count: number;
  air_date: string;
  episode_number: number;
  season_number: number;
  still_path: string | null;
  runtime: number | null;
  isAvailableOnPlex?: boolean;
  guest_stars?: CastMember[];
  watchStatus?: {
    isWatched: boolean;
    viewCount?: number;
    lastViewedAt?: string | number;
    plexRatingKey?: string;
    viewOffset?: number; // Progress in milliseconds
    duration?: number; // Total duration in milliseconds
  };
}

export interface Season {
  id: number;
  name: string;
  overview: string;
  poster_path: string | null;
  season_number: number;
  episode_count: number;
  air_date: string;
  vote_average?: number;
  episodes?: Episode[];
  cast?: CastMember[];
  // Additional season details
  status?: string; // "Completed", "Airing", "Upcoming"
  content_rating?: string; // Age rating like TV-14, TV-MA
  content_advisories?: string[]; // Violence, language, adult themes
  networks?: Network[]; // Original network/platform
  last_air_date?: string; // When season finished airing
  // Plex availability (for seasons without loaded episodes)
  isAvailableOnPlex?: boolean;
}

export interface ProductionCompany {
  id: number;
  name: string;
  logo_path: string | null;
  origin_country: string;
}

export interface Network {
  id: number;
  name: string;
  logo_path: string | null;
  origin_country: string;
}

export interface WatchProvider {
  id: number;
  name: string;
  logo_path: string | null;
}

export interface MovieRequest {
  id: string;
  movie: Movie;
  requestedBy: string;
  requestedAt: Date;
  status: 'wanted' | 'acquiring' | 'available' | 'downloaded' | 'rejected';
  notes?: string;
  /** Who downloads it; 'radarr' once approved to Radarr. Absent on older backends. */
  acquisitionProvider?: 'putio' | 'radarr' | null;
  // Put.io transfer tracking
  putioTransferId?: number | null;
  putioTransferStatus?: string | null;
  putioTransferProgress?: number | null;
  putioTransferCompletionProgress?: number | null;
  putioTransferSpeed?: number | null;
  putioTransferEta?: number | null;
  putioTransferAddedAt?: Date | null;
  putioTransferCompletedAt?: Date | null;
  // Notification and archiving
  notificationSent?: boolean;
  notificationSentAt?: Date | null;
  archivedAt?: Date | null;
  availableAt?: Date | null;
  // Torrent availability tracking
  torrentAvailability?: {
    count: number;
    bestQuality: string | null;
    bestSeeders: number;
    healthScore: number; // 0-4 signal bars
    lastChecked: Date;
  };
  // Screener quality flag (admin-set or auto-detected from torrent title)
  isScreener?: boolean;
}

export interface TVShowRequest {
  id: string;
  tvshow: TVShow;
  requestedBy: string;
  requestedAt: Date;
  status: 'wanted' | 'acquiring' | 'available' | 'downloaded' | 'rejected';
  notes?: string;
  // Season/Episode-specific request details
  requestedSeasons?: number[] | 'all';
  requestedEpisodes?: { [seasonNumber: number]: number[] };
  // Put.io transfer tracking
  putioTransferId?: number | null;
  putioTransferStatus?: string | null;
  putioTransferProgress?: number | null;
  putioTransferCompletionProgress?: number | null;
  putioTransferSpeed?: number | null;
  putioTransferEta?: number | null;
  putioTransferAddedAt?: Date | null;
  putioTransferCompletedAt?: Date | null;
  // Notification and archiving
  notificationSent?: boolean;
  notificationSentAt?: Date | null;
  archivedAt?: Date | null;
  availableAt?: Date | null;
  // Torrent availability tracking
  torrentAvailability?: {
    count: number;
    bestQuality: string | null;
    bestSeeders: number;
    healthScore: number; // 0-4 signal bars
    lastChecked: Date;
  };
}

export interface TVEpisodeRequest {
  id: number;
  tvshow: TVShow;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle?: string;
  episodeAirDate?: string | null;
  requestedBy: string;
  requestedAt: Date;
  /** `pending`: waiting for an admin, only while TV downloads with Sonarr. */
  status: 'pending' | 'wanted' | 'acquiring' | 'available' | 'downloaded' | 'rejected';
  notes?: string;
  archivedAt?: Date | null;
  // Put.io transfer tracking
  putioTransferId?: number | null;
  putioTransferStatus?: string | null;
  putioTransferProgress?: number | null;
  putioTransferCompletionProgress?: number | null;
  putioTransferSpeed?: number | null;
  putioTransferEta?: number | null;
  putioTransferAddedAt?: Date | null;
  putioTransferCompletedAt?: Date | null;
  // Notification
  notificationSent?: boolean;
  notificationSentAt?: Date | null;
  // Torrent availability
  torrent_count?: number | null;
  torrent_best_quality?: string | null;
  torrent_best_seeders?: number | null;
  torrent_health_score?: number | null;
  torrent_last_checked?: Date | null;
  /** 'sonarr' when Sonarr downloads it; absent or null for put.io. */
  acquisitionProvider?: 'putio' | 'radarr' | 'sonarr' | null;
}

export interface Genre {
  id: number;
  name: string;
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profile_path: string | null;
  order: number;
}

export interface Video {
  id: string;
  key: string;           // YouTube video ID
  name: string;
  site: string;
  type: string;          // "Trailer", "Clip", "Behind the Scenes", "Featurette", "Teaser", "Bloopers"
  size: number;          // Video quality (720, 1080, etc.)
  iso_639_1: string;     // Language code
  iso_3166_1: string;    // Country code
  published_at: string;
}

export interface CrewMember {
  id: number;
  name: string;
  job: string;
  department: string;
  profile_path: string | null;
}

// =============================================================================
// PERSON TYPES
// =============================================================================

export interface Person {
  id: number;
  name: string;
  profile_path: string | null;
  known_for_department?: string;
  birthday?: string | number | null; // Can be date string (YYYY-MM-DD) or timestamp (ms)
  deathday?: string | number | null; // Can be date string (YYYY-MM-DD) or timestamp (ms)
  biography?: string;
  place_of_birth?: string | null;
  popularity?: number;
  gender?: number;
  also_known_as?: string[];
  imdb_id?: string;
}

export interface PersonCredit {
  id: number;
  title?: string; // For movies
  name?: string; // For TV shows
  media_type: 'movie' | 'tv';
  character?: string;
  job?: string;
  department?: string;
  poster_path: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  /** Original first air date before enrichment (for TV shows) */
  original_first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  episode_count?: number;
  credit_id?: string;
  order?: number;
  // Extended fields for Plex integration
  is_available_on_plex?: boolean;
  request_status?: string;
}

export interface PersonCredits {
  cast: PersonCredit[];
  crew: PersonCredit[];
}

export interface PersonImages {
  profiles: Array<{
    file_path: string;
    aspect_ratio?: number;
    height?: number;
    width?: number;
    vote_average?: number;
    vote_count?: number;
  }>;
}

export interface PersonDetails extends Person {
  combined_credits?: PersonCredits;
  known_for?: PersonCredit[];
  images?: PersonImages;
}

/**
 * Represents a person result from TMDB search API.
 * Different from PersonDetails - this is the abbreviated format
 * returned by /search/person endpoint.
 */
export interface PersonSearchResult {
  id: number;
  name: string;
  profile_path: string | null;
  known_for_department: string;
  /** Preview of their most notable works from TMDB search results */
  known_for: PersonCredit[];
  popularity?: number;
  gender?: number;
}

export interface Notification {
  id: string;
  userId: string;
  requestId?: string;
  type: 'movie_available' | 'request_approved' | 'request_rejected';
  title: string;
  message: string;
  read: boolean;
  createdAt: Date;
  readAt?: Date | null;
}

export interface EmailQueueItem {
  id: string;
  toEmail: string;
  toName?: string;
  subject: string;
  bodyText?: string;
  bodyHtml?: string;
  requestId?: string;
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  lastAttemptAt?: Date | null;
  errorMessage?: string;
  createdAt: Date;
  sentAt?: Date | null;
}

export interface CuratedListSampleItem {
  tmdb_id: number;
  media_type: 'movie' | 'tv';
}

export interface CuratedList {
  id: number;
  name: string;
  description: string;
  category: string;
  media_type: 'movie' | 'tv' | 'mixed';
  movie_count: number;
  tv_count: number;
  item_count: number;
  is_pinned: boolean;
  position?: number;
  sample_items?: CuratedListSampleItem[];
  last_synced?: string | null;
}

export interface AvailableTitle {
  id: string;
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  year: number | null;
  availableAt: string;
}
