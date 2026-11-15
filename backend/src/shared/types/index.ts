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
  cast?: string[];
  tagline?: string;
  imdb_id?: string;
  rotten_tomatoes?: {
    critics_score?: number;
    audience_score?: number;
  };
  content_rating?: string;
  popularity?: number;
  original_language?: string;
  vote_count?: number;
  isAvailableOnPlex?: boolean;
  isManualOverride?: boolean;
  production_companies?: ProductionCompany[];
  watch_providers?: Array<{
    id: number;
    name: string;
    logo_path: string | null;
  }>;
  backgroundSquare?: string | null;
  clearLogo?: string | null;
}

export interface ProductionCompany {
  id: number;
  name: string;
  logo_path: string | null;
  origin_country: string;
}

export interface MovieRequest {
  id: string;
  movie: Movie;
  requestedBy: string;
  requestedAt: Date;
  status: 'pending' | 'wanted' | 'acquiring' | 'available' | 'rejected';
  notes?: string;
  rejectionReason?: string | null;
  // Put.io transfer tracking
  putioTransferId?: number | null;
  putioTransferStatus?: string | null;
  putioTransferProgress?: number | null;
  putioTransferSpeed?: number | null;
  putioTransferEta?: number | null;
  putioTransferAddedAt?: Date | null;
  putioTransferCompletedAt?: Date | null;
  // Notification and archiving
  notificationSent?: boolean;
  notificationSentAt?: Date | null;
  archivedAt?: Date | null;
  requestorEmail?: string;
  // Torrent availability tracking
  torrentAvailability?: {
    count: number;
    bestQuality: string | null;
    bestSeeders: number;
    healthScore: number;
    lastChecked: Date | null;
  };
  // Follow fields
  isFollowedByMe?: boolean;
  followerCount?: number;
  // Screener quality flag (admin-set or auto-detected from torrent title)
  isScreener?: boolean;
}

export interface Genre {
  id: number;
  name: string;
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

// Plex API Types
export interface PlexGuidData {
  id: string;
}

export interface PlexMovieMetadata {
  key: string;
  ratingKey: string;
  title: string;
  year: number;
  originalTitle?: string;
  /** Primary Plex GUID (e.g. "plex://movie/<id>"). A plain string in the JSON. */
  guid?: string;
  /** External-id array (TMDB/IMDB/TVDB). Plex returns this under capital-G. */
  Guid?: PlexGuidData[];
  addedAt: number;
  updatedAt: number;
  summary?: string;
  rating?: number;
  contentRating?: string;
  duration?: number;
}

export interface PlexMediaContainer<T = unknown> {
  size?: number;
  totalSize?: number;
  machineIdentifier?: string;
  friendlyName?: string;
  Directory?: T[];
  Metadata?: T[];
}

export interface PlexServerInfo {
  machineIdentifier: string;
  name: string | null;
}

export interface PlexServerResponse {
  MediaContainer: PlexMediaContainer;
}

export interface PlexLibraryResponse {
  MediaContainer: PlexMediaContainer<PlexLibrary>;
}

export interface PlexMoviesResponse {
  MediaContainer: PlexMediaContainer<PlexMovieMetadata>;
}

export interface PlexLibrary {
  key: string;
  title: string;
  type: string;
  scanner: string;
  agent: string;
  refreshing: boolean;
  updatedAt: number;
}

// Trakt API Types
export interface TraktIds {
  trakt?: number;
  slug?: string;
  imdb?: string;
  tmdb?: number;
}

export interface TraktMovie {
  title: string;
  year: number;
  ids: TraktIds;
  tagline?: string;
  overview?: string;
  released?: string;
  runtime?: number;
  rating?: number;
  votes?: number;
  genres?: string[];
}

export interface TraktListData {
  name: string;
  description?: string;
  privacy?: string;
  display_numbers?: boolean;
  allow_comments?: boolean;
  sort_by?: string;
  sort_how?: string;
  created_at?: string;
  updated_at?: string;
  item_count?: number;
  comment_count?: number;
  like_count?: number;
  ids: TraktIds;
  user?: {
    username: string;
    private?: boolean;
    name?: string;
    vip?: boolean;
    vip_ep?: boolean;
  };
}

export interface TraktListItem {
  rank?: number;
  listed_at?: string;
  type?: string;
  movie?: TraktMovie;
  list?: TraktListData;
}

export interface TraktListResponse {
  list?: TraktListData;
  items?: TraktListItem[];
}