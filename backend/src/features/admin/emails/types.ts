/**
 * Shared types for React Email templates
 */

// Base props shared across all email templates
export interface BaseEmailProps {
  toName: string;
  appUrl: string;
}

// Media-related props
export interface MediaProps {
  mediaId: number;            // TMDB ID for linking to details page
  mediaTitle: string;
  mediaType: string;          // "Movie" or "TV Show"
  mediaTypeLower: string;     // "movie" or "TV show"
  mediaEmoji: string;         // "🎬" or "📺"
  mediaYear?: string;
  mediaRuntime?: string;
  mediaOverview?: string;
  mediaGenres?: string;
  mediaDetails?: string;      // Episode details for TV shows
  mediaPoster?: string;
  mediaBackground?: string;   // Background image URL
  mediaClearLogo?: string;    // ClearLogo image URL (optional)
  mediaRating?: string;
}

// Torrent availability info for request emails
export interface TorrentAvailabilityProps {
  torrentCount?: number;
  torrentHealthScore?: number;  // 0-100
  torrentBestQuality?: string;
  torrentBestSeeders?: number;
}

// Request Acknowledgment email props
export interface RequestAckEmailProps extends BaseEmailProps, MediaProps, TorrentAvailabilityProps {
  requestId: string;
}

// Media Available email props
export interface MediaAvailableEmailProps extends BaseEmailProps, MediaProps {
  plexUrl: string;
}

// Admin New Request email props
export interface AdminRequestEmailProps extends BaseEmailProps, MediaProps, TorrentAvailabilityProps {
  requestId: string;
  adminName: string;
  requesterName: string;
  requesterEmail: string;
}

// Request Rejected/Canceled email props
export interface RequestRejectedEmailProps extends BaseEmailProps, MediaProps {
  requestId: string;
  rejectionReason?: string;
}

// Extended torrent availability info for admin torrent emails
export interface ExtendedTorrentAvailabilityProps extends TorrentAvailabilityProps {
  torrentBestSize?: string;    // e.g., "8.5 GB"
  torrentBestSource?: string;  // e.g., "BluRay", "WEB-DL"
}

// Admin Torrent Available email props
export interface TorrentAvailableAdminEmailProps extends BaseEmailProps, MediaProps, ExtendedTorrentAvailabilityProps {
  requestId: string;
  adminName: string;
  requesterName: string;
  requesterEmail: string;
}
