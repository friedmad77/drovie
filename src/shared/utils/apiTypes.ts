import type {
  Movie,
  MovieRequest as TrackedMovieRequest,
  TVShowRequest as TrackedShowRequest,
} from '../types';

export type { TrackedMovieRequest, TrackedShowRequest };

// API Response Types
export interface APIResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

// Common API Error
export interface APIError {
  error: string;
  status?: number;
  details?: Record<string, unknown>;
}

// Movie API Types
export interface TMDBSearchResponse {
  page: number;
  results: Movie[];
  total_pages: number;
  total_results: number;
}

export interface MovieDetailsResponse {
  id: number;
  title: string;
  overview: string;
  release_date: string;
  poster_path: string | null;
  backdrop_path: string | null;
  vote_average: number;
  popularity?: number;
  genre_ids: number[];
  genres?: Array<{ id: number; name: string }>;
  runtime?: number;
  tagline?: string;
  content_rating?: string;
  imdb_id?: string;
  director?: string;
  cast?: CastMember[];
  production_companies?: Array<{ id: number; name: string; logo_path: string | null }>;
  isAvailableOnPlex?: boolean;
  isManualOverride?: boolean;
  rotten_tomatoes?: {
    critics_score: number;
    audience_score?: number;
  };
  backgroundSquare?: string | null;
  clearLogo?: string | null;
  ultrablurColors?: {
    topLeft: string;
    topRight: string;
    bottomLeft: string;
    bottomRight: string;
  } | null;
  watchStatus?: {
    isWatched: boolean;
    viewCount: number;
    plexRatingKey?: string;
  } | null;
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profile_path: string | null;
  order: number;
}

export interface PersonCreditsResponse {
  results: Movie[];
  cast_count: number;
  crew_count: number;
  job_counts: Record<string, number>;
  job_movies?: Record<string, Movie[]>;
}

// Movie Requests Types
export interface MovieRequest {
  id: string;
  movie: Movie;
  notes?: string;
  status: 'pending' | 'wanted' | 'approved' | 'rejected' | 'available' | 'acquiring' | 'downloaded';
  requestedBy: string;
  requestedAt: string;
  updatedAt?: string;
  /** 'radarr' when Radarr downloads it (no release is picked by hand); null for put.io. */
  acquisitionProvider?: 'putio' | 'radarr' | 'sonarr' | null;
  putioTransferId?: number;
  putioTransferStatus?: string;
  putioTransferProgress?: number;
  putioTransferCompletionProgress?: number | null;
  putioTransferSpeed?: number;
  putioTransferEta?: number;
  putioTransferAddedAt?: string;
  putioTransferCompletedAt?: string;
  release_date?: string;
  torrentAvailability?: {
    count: number;
    bestQuality: string | null;
    bestSeeders: number;
    healthScore: number;
    lastChecked: Date;
  }; // Additional data from availability checks
  isScreener?: boolean; // Lower-quality screener flag (admin-set or auto-detected)
}

// Plex API Types
export interface PlexMovieUrlResponse {
  url: string;
}

/** GET /api/plex/server-info: the Plex server this backend talks to. */
export interface PlexServerInfoResponse {
  machineIdentifier: string;
  /** The server's friendly name in Plex; null when Plex didn't report one. */
  name: string | null;
}

export interface PlexStatusResponse {
  status: 'online' | 'offline';
  version?: string;
  libraries?: Array<{
    key: string;
    title: string;
    type: string;
  }>;
}

export interface PlexRecentlyWatchedResponse {
  movies: Array<{
    title: string;
    year: number;
    poster: string;
    watchedAt: string;
  }>;
}

// Putio Types
export interface PutioTransferResponse {
  transfer: {
    id: number;
    name: string;
    status: string;
    percentDone: number;
    downloadSpeed?: number;
    eta?: number;
    createdAt?: string;
    completedAt?: string;
  };
}

// Torrent Search Types
export interface TorrentSearchResponse {
  results: Array<{
    title: string;
    size: string;
    seeders: number;
    leechers: number;
    downloadUrl: string;
    magnetUrl?: string;
    indexer: string;
  }>;
}

export interface JackettIndexersResponse {
  indexers: Array<{
    id: string;
    name: string;
    status: 'healthy' | 'unhealthy' | 'unknown';
    lastError?: string;
  }>;
}

// Settings Types
export interface Setting {
  id: number;
  key: string;
  value: string | null;
  description: string;
  category: string;
  is_sensitive: boolean;
  created_at: string;
  updated_at: string;
}

export type SettingsResponse = Setting[];

export interface SchedulerSettingsResponse {
  enabled: boolean;
  interval_minutes: number;
}

/** GET /api/settings/scheduler/status — the background jobs timer. */
export interface SchedulerStatusResponse {
  /** A timer is armed in this process right now. */
  isRunning: boolean;
  /** The stored on/off switch (`plex_auto_detection`). */
  isEnabled: boolean;
  /** The stored interval in minutes. */
  intervalMinutes: number;
  /** The interval the armed timer uses, or null when stopped. */
  runningIntervalMinutes: number | null;
  /** When the last run finished (ISO), or null if none since the server started. */
  lastRunAt: string | null;
  /** When the next run is due (ISO), or null when stopped. */
  nextRunAt: string | null;
}

// User Administration Types
export interface PlexUser {
  id: string;
  username: string;
  title: string;
  email?: string;
  thumb?: string;
  admin: boolean;
  guest: boolean;
}

export interface AppUser {
  id: string;
  username: string;
  title?: string;
  email?: string;
  thumb?: string;
  plex_id: string;
  is_admin: boolean;
  last_login?: string;
}

export interface CreateUserFromPlexRequest {
  plexId: string;
  username: string;
  title: string;
  email?: string;
  thumb?: string;
}

// TV Show Types
export interface TVShow {
  id: number;
  name: string;
  overview: string;
  first_air_date: string;
  poster_path: string | null;
  backdrop_path: string | null;
  vote_average: number;
  genre_ids: number[];
  number_of_seasons: number;
  number_of_episodes: number;
  imdb_id?: string;
  content_rating?: string;
  clearLogo?: string | null;
}

/**
 * Request body shape for `POST /api/tv-requests`. NOT a response type.
 * Responses from `/api/tv-requests` use the canonical nested `TVShowRequest`
 * from `src/shared/types` (`{ id, tvshow: {...}, ... }`).
 */
export interface CreateTVShowRequestBody {
  id: string;
  tmdbId: number;
  showTitle: string;
  showOverview?: string;
  posterPath?: string;
  backdropPath?: string;
  firstAirDate?: string;
  voteAverage?: number;
  genreIds?: number[];
  numberOfSeasons?: number;
  numberOfEpisodes?: number;
  imdbId?: string;
  contentRating?: string;
  requestedSeasons?: number[];
  requestedEpisodes?: Record<string, number[] | 'all'>;
  episodeMetadata?: { [seasonNumber: string]: { [episodeNumber: number]: { title?: string; airDate?: string } } };
  notes?: string;
  status: 'pending' | 'wanted' | 'approved' | 'rejected' | 'available' | 'acquiring' | 'downloaded';
  requestedBy: string;
  requestedAt: string;
  updatedAt?: string;
}

// Movie Blocking Types
export interface BlockedMovieResponse {
  tmdb_id: number;
  title: string;
  year?: number;
  poster_path?: string;
  release_date?: string;
  overview?: string;
  reason?: string;
  blocked_by: string;
  blocked_at: string;
}

export interface MovieBlockedCheckResponse {
  blocked: boolean;
  reason?: string;
  blocked_by?: string;
  blocked_at?: string;
}

export interface BlockMovieRequest {
  reason?: string;
}

// Availability Types
export interface AvailabilityCheckResponse {
  movieId: number;
  isAvailable: boolean;
  lastChecked: string;
}

// Downloading Movie Response
export interface DownloadingMovieResponse {
  id: string;
  tmdbId: number;
  title: string;
  year: number;
  posterPath: string | null;
  overview: string | null;
  status: string;
  requestedAt: string;
  requesterName: string;
  /** Which client is downloading it. Absent on servers before PLX-222. */
  provider?: 'putio' | 'radarr';
  /** Progress for every provider (the name predates Radarr). */
  putioTransfer: {
    /** put.io's transfer id; null for Radarr. */
    id: number | null;
    status: string;
    progress: number;
    completionProgress: number | null;
    speed: number;
    eta: number | null;
    addedAt: string;
    completedAt: string | null;
    isStalled: boolean;
    stalledSince: number | null;
    // put.io finished >= 2h ago but Plex never indexed it. REST-only; absent
    // on older backends (read as false).
    plexMissing?: boolean;
    // Plex indexed the download as a different movie: what it matched.
    // REST-only; absent on older backends (read as null).
    plexMismatch?: PlexMismatch | null;
    // Final-mile stage fields.
    //
    // ⚠️ `GET /api/movie-requests/downloading` NEVER populates these. The stage
    // is derived per-tick inside the put.io poller and is not persisted, so a
    // list endpoint has nothing to read it from. They are populated ONLY by the
    // SSE merge in DownloadingMoviesContext / DownloadingEpisodesContext, which
    // folds `transfer:progress` payloads onto the fetched rows (and carries
    // them across the 5s refetch). Read them straight off a fetch response and
    // you will get `undefined` every time.
    //
    // All optional — older servers and several other emitters omit them;
    // absence must keep today's rendering exactly.
    stage?: 'putio_download' | 'putio_finalize' | 'library_download' | 'library_copy' | 'plex_scan';
    localProgress?: number | null;
    localSpeed?: number | null;
    localEta?: number | null;
    localBytesDone?: number | null;
    localSizeBytes?: number | null;
    processorStale?: boolean;
  };
}

// Bulk Torrent Search Types
export interface TorrentScore {
  total: number; // 0-100
  breakdown: {
    quality: number;
    seeders: number;
    size: number;
    source: number;
    encode: number;
  };
  weights: {
    quality: number;
    seeders: number;
    size: number;
    source: number;
    encode: number;
  };
  confidence: 'high' | 'medium' | 'low';
  warnings?: string[];
  penalties?: {
    sizePenalty?: number;
    noSeeders?: boolean;
  };
  /** Title carries a year matching the show's first-air year (±1). Absent on older stored operations. */
  yearMatch?: boolean;
  /** Bonus points already included in `total`. Absent on older stored operations. */
  bonuses?: {
    yearMatch?: number;
  };
  details?: {
    quality: {
      detected: string;
      score: number;
      reasoning: string;
    };
    seeders: {
      count: number;
      score: number;
      reasoning: string;
    };
    size: {
      sizeGb: number;
      minGb: number;
      maxGb: number;
      optimalGb: number;
      score: number;
      reasoning: string;
    };
    source: {
      detected: string;
      score: number;
      reasoning: string;
    };
    encode: {
      detected: string;
      score: number;
      reasoning: string;
    };
  };
}

// Detailed logging types for torrent search
export interface TorrentFilterDecision {
  torrentTitle: string;
  tracker: string;
  seeders: number;
  size: number;
  passed: boolean;
  filters: {
    seeders: {
      passed: boolean;
      actual: number;
      minimum: number;
    };
    contentMatch: {
      passed: boolean;
      matchResult?: {
        matches: boolean;
        normalized: {
          torrent: string;
          expected: string;
        };
        yearCheck?: {
          torrentYear: number | null;
          expectedYear: number | null;
          withinTolerance: boolean;
        };
        patternMatched?: string;
        showAtStart?: boolean;
        episodeTitleMatch?: {
          checked: boolean;
          hasYear: boolean;
          wordsMatched?: number;
          totalWords?: number;
        };
        rejectionReason?: string;
      };
      reason?: string;
    };
    excludedTerms: {
      passed: boolean;
      configuredTerms?: string[];
      matchedTerm?: string;
    };
  };
}

export interface FilteringStats {
  totalResults: number;
  filteredBySeeders: number;
  filteredByContentMatch: number;
  filteredByExcludedTerms: number;
  finalResults: number;
}

export interface DetailedSearchLogs {
  filtering?: {
    jackettResultsCount: number;
    filteringStats: FilteringStats;
    filteringDecisions: TorrentFilterDecision[];
    searchQuery: string; // May hold several queries joined by " | "
    showYear?: number; // Show's first-air year used to filter results
    yearRejectedCount?: number; // Raw results rejected for carrying a different year
    error?: string; // Error message if search failed
  };
  scoring?: {
    scoredTorrents: Array<{
      torrent: {
        title: string;
        downloadUrl: string;
        size: number;
        seeders: number;
        tracker: string;
        quality?: string;
        source?: string;
      };
      score: TorrentScore;
    }>;
    selectedIndex: number | null;
  };
}

export interface SelectedTorrent {
  title: string;
  download_url: string;
  size: number;
  seeders: number;
  quality?: string;
  source?: string;
  score: TorrentScore;
  index: number; // Index in torrents array
}

export interface BulkSearchResult {
  // What the backend actually sends (matched to bulkSearchService.ts line 271-282)
  request_info: {
    title: string;
    year?: number;
    tmdb_id: number;
    type: 'movie' | 'episode';  // Backend sends 'episode', not 'tv_episode'
  };
  torrents_found: Array<{  // Backend sends 'torrents_found', not 'torrents'
    title: string;
    downloadUrl: string;  // Note: camelCase in backend
    size: number;
    seeders: number;
    leechers: number;
    tracker: string;
    quality?: string;
    resolution?: string;
    source?: string;
  }>;
  all_scored_torrents?: SelectedTorrent[]; // All torrents with scores for manual selection
  selected_torrent?: SelectedTorrent;
  error?: string;
  detailedLogs?: DetailedSearchLogs; // Detailed filtering and scoring logs

  // Legacy fields - keeping for backward compatibility but marked optional
  status?: 'searching' | 'found' | 'no_results' | 'error';
  request_id?: number;
  title?: string;
  year?: number;
  content_type?: 'movie' | 'tv_episode';
  tmdb_id?: number;
  season_number?: number;
  episode_number?: number;
  torrents?: Array<{
    title: string;
    download_url: string;
    size: number;
    seeders: number;
    quality?: string;
    source?: string;
    score: TorrentScore;
  }>;
  search_duration_ms?: number;
}

export interface TVShowGrouping {
  show_name: string;
  tmdb_id: number;
  season: number;
  episodes: Array<{
    episode_number: number;
    id: number;  // Backend sends id, not request_id
    title: string;
  }>;
  searchMode: 'season_pack' | 'individual';
  selectedMode?: 'season_pack' | 'individual'; // User's choice for execution (defaults to searchMode)
  reason: 'user_preference' | 'too_few_episodes' | 'still_airing' | 'complete_season';
  allEpisodesAired: boolean;
  seasonPackResult?: {
    torrents: Array<{
      title: string;
      download_url: string;
      size: number;
      seeders: number;
      quality?: string;
      source?: string;
      score: TorrentScore;
    }>;
    selected?: SelectedTorrent;
    detailedLogs?: DetailedSearchLogs; // Filtering pipeline + scoring details for the season pack search
  };
}

export interface BulkOperation {
  id: string;
  status: 'initializing' | 'searching' | 'review' | 'executing' | 'transferring' | 'completed' | 'failed' | 'cancelled';
  createdAt: string; // Backend sends camelCase
  createdBy: number; // Backend sends camelCase
  totalRequests: number; // Backend sends camelCase
  processedRequests: number; // Backend sends camelCase
  successfulTransfers: number; // Backend sends camelCase
  failedTransfers: number; // Backend sends camelCase
  results: Record<string, BulkSearchResult & { detailedLogs?: Record<number, DetailedSearchLogs> }>;
  tvGroupings?: Record<string, TVShowGrouping>; // Backend sends camelCase
  duplicateCheckResults?: Record<string, unknown>; // Backend sends camelCase
  completedTransferIds?: string[]; // Backend sends camelCase
  executionLog?: Array<{ // Backend sends camelCase
    timestamp: string;
    level: 'info' | 'warn' | 'error';
    message: string;
    details?: unknown;
  }>;
  stats?: {
    searchDurationMs?: number; // Backend sends camelCase
    averageScore?: number; // Backend sends camelCase
    totalSizeBytes?: number; // Backend sends camelCase
    movies?: number;
    tvIndividualEpisodes?: number; // Backend sends camelCase
    tvSeasonPacks?: number; // Backend sends camelCase
    noResultsCount?: number; // Backend sends camelCase
    transferStartedAt?: string; // Backend sends camelCase
    transferCompletedAt?: string; // Backend sends camelCase
    duplicateCount?: number; // Backend sends camelCase
  };
}

export interface BulkOperationStartRequest {
  requestIds?: number[];
  config?: {
    minSeeders?: number;
    excludeTerms?: string[];
  };
}

export interface BulkOperationStartResponse {
  operationId: string;
  status: string;
  totalRequests: number;
  message: string;
}

export interface BulkOperationListResponse {
  operations: Array<{
    id: string;
    status: string;
    createdAt: string;
    createdBy: number;
    totalRequests: number;
    processedRequests: number;
    successfulTransfers: number;
    failedTransfers: number;
    stats: Record<string, unknown>;
  }>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
}

export interface BulkSelectionUpdateRequest {
  requestId: number;
  torrentIndex: number;
  reason?: string;
}

export interface BulkExecuteRequest {
  excludeRequestIds?: number[];
}

export interface BulkExecuteResponse {
  success: boolean;
  message: string;
  queued: number;
  excluded: number;
  totalSize: string;
  totalSizeBytes: number;
  operationId: string;
}

export interface FollowedRequestsResponse {
  /**
   * Tracked movie requests use the canonical nested shape from `src/shared/types`
   * (matching backend `GET /api/follows/requests` and the rest of the app), not the
   * flat `MovieRequest` defined in this file. See `TrackedMovieRequest` re-export at
   * the top of the file.
   */
  movies: TrackedMovieRequest[];
  /**
   * Tracked TV show requests use the canonical nested shape from `src/shared/types`
   * (matching backend `GET /api/follows/requests`), not the flat `TVShowRequest`
   * defined in this file. See `TrackedShowRequest` re-export at the top of the file.
   */
  shows: TrackedShowRequest[];
}

export interface FollowMutationResponse {
  contentType: 'movie' | 'show';
  mediaId: number;
  followerCount: number;
}

// Re-export common types from main types file
export type { Movie } from '../types';
// ---------------------------------------------------------------------------
// Updates (PLX-367, PLX-371): GET /api/updates and friends. See docs/API.md.

export type ReleaseChannelName = 'stable' | 'beta' | 'nightly' | 'edge';

export interface ServerVersionInfo {
  name: string;
  version: string;
  channel: ReleaseChannelName | 'dev';
  commit: string | null;
  apiVersion: number;
  features: string[];
  latest: string | null;
  updateAvailable: boolean;
}

export interface ReleaseSummary {
  version: string;
  name: string;
  prerelease: boolean;
  publishedAt: string | null;
  url: string;
  notes: string;
  older: boolean | null;
}

export interface UpdateCheck {
  channel: ReleaseChannelName | null;
  checkedAt: string | null;
  error: string | null;
  latest: { version: string; commit: string | null; publishedAt: string | null; url: string; notes: string } | null;
  updateAvailable: boolean;
  releases: ReleaseSummary[];
  nightlyCommits: { sha: string; message: string; date: string | null }[];
  behindBy: number | null;
  /** Newest build on each channel (PLX-390). Missing from a server older than that. */
  channels?: Record<ReleaseChannelName, ChannelLatest | null>;
}

export interface ChannelLatest {
  version: string;
  commit: string | null;
  publishedAt: string | null;
  /** Release page (stable/beta) or commit history up to the build (nightly/edge). Missing from an older server. */
  url?: string;
}

export interface DesiredVersion {
  channel: ReleaseChannelName | null;
  pin: string | null;
  effectiveChannel: ReleaseChannelName | null;
  target: string | null;
}

export interface UpdatesOverview {
  current: ServerVersionInfo;
  desired: DesiredVersion;
  appliedBy: 'deploy' | 'updater' | null;
  checkEnabled: boolean;
  repo: string;
  check: UpdateCheck | null;
}

/** The movie Plex indexed a download as, when it isn't the requested one. */
export interface PlexMismatch {
  title: string;
  year: number | null;
  tmdbId: number | null;
}
