import nodemailer, { type Transporter, type TransportOptions } from 'nodemailer';
import { pool } from '../../../shared/database/db';
import settingsService from '../../admin/services/settingsService';
import plexSearchService from '../../plex/services/plexSearchService';
import auditLogService from '../../admin/services/auditLogService';
import { createServiceLogger } from '../../../utils/logger';
import { getActiveProvider, EmailSendOptions, EmailSendResult } from './emailProviders';
import { posterUrl } from '../../../shared/tmdb/imageUrls';
import { getGenreNames } from '../../../shared/utils/tmdbGenres';
import { toIsoDateString } from '../../../shared/utils/dateUtils';
import resendEmailProvider from './emailProviders/resendEmailProvider';
import { getServerNameSync } from './serverNameService';
import { getAppBaseUrlSync } from './appBaseUrlService';
import { isNotificationEventEnabled, EMAIL_PREFERENCE_EVENT } from './notificationEventSettings';
import type { RequestAckEmailProps, MediaAvailableEmailProps, AdminRequestEmailProps, RequestRejectedEmailProps, TorrentAvailableAdminEmailProps } from '../emails';
import { defaultAppUrl } from '../../../shared/utils/basePath';
import { PROXIED_IMAGE_HOSTS, stripTrailingSlashes, urlHostMatches } from '../../../shared/utils/safeText';

// SECURITY (F-8): escape user-controlled text before interpolating into email HTML.
// Notification emails include request title/overview supplied by users, which would
// otherwise allow HTML/script injection in mail clients (esp. the admin notification).
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Return a shallow copy of email data with the free-text fields HTML-escaped, leaving
// URL/number fields (poster, plexUrl, ratings, ids) untouched so links aren't broken.
const EMAIL_HTML_TEXT_FIELDS = [
  'movieTitle', 'mediaTitle', 'tvShowTitle', 'movieOverview', 'mediaOverview',
  'toName', 'requesterName', 'adminName', 'rejectionReason',
  'movieContentRating', 'mediaContentRating',
] as const;
export function htmlSafeEmailData<T>(data: T): T {
  const out = { ...(data as Record<string, unknown>) };
  for (const f of EMAIL_HTML_TEXT_FIELDS) {
    if (typeof out[f] === 'string') out[f] = escapeHtml(out[f] as string);
  }
  for (const f of ['movieGenres', 'mediaGenres']) {
    if (Array.isArray(out[f])) {
      out[f] = (out[f] as unknown[]).map((g) => (typeof g === 'string' ? escapeHtml(g) : g));
    }
  }
  return out as T;
}


/**
 * Coerce the date-typed fields of an `EmailData`-shaped object to the
 * `YYYY-MM-DD` strings the templates assume.
 *
 * Nine template sites render the year as `data.firstAirDate.split('-')[0]`. The
 * interface declares `string`, but callers populate it straight from a query
 * row, and node-postgres returns a `date` column as a JS `Date` — so the field
 * arrived as a Date and `.split` threw, taking the whole notification with it.
 * Callers should normalize at their own DB boundary (see `toIsoDateString`);
 * this is the backstop that turns a repeat mistake into a missing year instead
 * of a thrown email.
 */
export function normalizeEmailDates<T extends { firstAirDate?: unknown }>(
  data: T
): Omit<T, 'firstAirDate'> & { firstAirDate?: string } {
  return {
    ...data,
    firstAirDate: toIsoDateString(data.firstAirDate as string | Date | null | undefined),
  };
}

export interface EmailTemplate {
  subject: string;
  bodyText: string;
  bodyHtml: string;
}

export interface TorrentAvailabilityData {
  count: number;
  healthScore: number;
  bestQuality: string | null;
  bestSeeders: number;
}

export interface EmailData {
  toEmail: string;
  toName?: string;
  toUserId?: number;
  toUsername?: string;
  requestId?: number | string;
  // Unified media fields (preferred)
  mediaTitle?: string;
  mediaType?: 'movie' | 'tvshow';
  mediaYear?: string;
  mediaId?: number;
  // Legacy movie fields (for backward compatibility)
  movieId?: number; // TMDB movie ID for correct URL linking
  movieTitle?: string;
  movieYear?: string;
  movieOverview?: string;
  moviePoster?: string;
  movieRating?: number;
  movieGenres?: string[];
  movieContentRating?: string;
  movieBackground?: string;  // Background image URL for rich email templates
  movieClearLogo?: string;   // ClearLogo image URL for rich email templates
  // TV Show specific fields
  tvShowId?: number; // TMDB TV show ID for correct URL linking
  tvShowTitle?: string;
  tvShowOverview?: string;
  tvShowPoster?: string;
  tvShowRating?: number;
  tvShowGenres?: string[];
  tvShowContentRating?: string;
  tvShowSeasons?: number[];
  tvShowEpisodes?: {[season: number]: number[]};
  tvShowBackground?: string;  // Background image URL for rich email templates
  tvShowClearLogo?: string;   // ClearLogo image URL for rich email templates
  firstAirDate?: string;
  // TV show episode fields for unified media
  seasonNumber?: number;
  episodeNumbers?: number[];
  episodeDetails?: string;
  // Common fields
  plexUrl?: string;
  appUrl?: string;
  adminName?: string;
  requesterName?: string;
  requesterEmail?: string;
  torrentAvailability?: TorrentAvailabilityData;
  rejectionReason?: string;
}

/**
 * Media data for unified email notification templates
 */
export interface MediaEmailData {
  mediaTitle: string;
  mediaType: 'movie' | 'tvshow';
  mediaYear?: string;
  mediaId: number;
  requestId: number | string;
  toEmail: string;
  toName?: string;
  toUserId?: number;
  toUsername?: string;
  // Media details
  mediaPoster?: string;
  mediaOverview?: string;
  mediaRating?: number;
  mediaGenres?: string[];
  mediaContentRating?: string;
  // Visual elements for rich email templates
  mediaBackground?: string;   // squareBackground image URL
  mediaClearLogo?: string;    // clearLogo image URL
  mediaRuntime?: string;      // Runtime (e.g., "2h 15m" or "45m")
  // TV show specific
  seasonNumber?: number;
  episodeNumbers?: number[];
  episodeDetails?: string; // e.g., "Season 1: Episodes 1, 2, 3"
  tvShowEpisodes?: {[season: number]: number[]};
  firstAirDate?: string;
  // Common fields
  plexUrl?: string;
  appUrl?: string;
  requesterName?: string;
  requesterEmail?: string;
  adminName?: string;
  torrentAvailability?: TorrentAvailabilityData;
}

class EmailService {
  private transporter: Transporter | null = null;
  private logger = createServiceLogger('Email');

  /**
   * Convert external image URLs to proxied URLs for emails.
   * This allows Fanart.tv and TMDB images to display in email clients
   * that would otherwise be blocked due to hotlinking restrictions.
   *
   * IMPORTANT: Uses hardcoded production URL because email clients (Gmail, Outlook)
   * need to fetch images from a publicly accessible server, not localhost.
   *
   * @param imageUrl - The original image URL (Fanart.tv, TMDB, or Plex)
   * @returns The proxied URL or undefined if no image URL provided
   */
  private getProxiedImageUrl(imageUrl: string | undefined): string | undefined {
    if (!imageUrl) return undefined;

    // Check if the URL is from a source that needs proxying
    const needsProxy =
      urlHostMatches(imageUrl, PROXIED_IMAGE_HOSTS);

    if (!needsProxy) {
      // Return as-is for Plex URLs or other sources
      return imageUrl;
    }

    // Email clients need publicly accessible URLs: the Public address setting, else APP_URL
    const productionBaseUrl = getAppBaseUrlSync();
    const proxyUrl = `${productionBaseUrl}/api/plex/proxy-image?url=${encodeURIComponent(imageUrl)}`;
    return proxyUrl;
  }

  private getTorrentAvailabilityText(availability: TorrentAvailabilityData): string {
    if (availability.count === 0) {
      return 'No torrents currently available. Your request will be monitored for new releases.';
    }
    
    let text = `Found ${availability.count} torrent${availability.count > 1 ? 's' : ''} available`;
    if (availability.bestQuality) {
      text += ` (including ${availability.bestQuality})`;
    }
    if (availability.bestSeeders > 0) {
      text += ` with ${availability.bestSeeders} seeders`;
    }
    
    if (availability.healthScore >= 3) {
      text += ' - Excellent availability! Your request should be processed quickly.';
    } else if (availability.healthScore >= 2) {
      text += ' - Good availability, processing should be smooth.';
    } else {
      text += ' - Limited availability, may take longer to process.';
    }
    
    return text;
  }

  private getTorrentAvailabilityHtml(availability: TorrentAvailabilityData): string {
    const getHealthColor = (score: number) => {
      if (score >= 3) return '#10b981'; // green
      if (score >= 2) return '#f59e0b'; // orange
      return '#ef4444'; // red
    };

    const getHealthLabel = (score: number) => {
      if (score >= 3) return 'Excellent';
      if (score >= 2) return 'Good';
      return 'Limited';
    };

    const healthColor = getHealthColor(availability.healthScore);
    const healthLabel = getHealthLabel(availability.healthScore);

    if (availability.count === 0) {
      return `
        <div style="background: #fef3c7; border: 1px solid #f59e0b; border-radius: 8px; padding: 15px; margin: 15px 0;">
          <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px;">
            <span style="color: #f59e0b; font-size: 16px;">⏳</span>
            <strong style="color: #92400e;">Torrent Availability</strong>
          </div>
          <p style="margin: 0; color: #92400e; font-size: 14px;">
            No torrents currently available. Your request will be monitored for new releases.
          </p>
        </div>
      `;
    }

    return `
      <div style="background: #f0f9ff; border: 1px solid ${healthColor}; border-radius: 8px; padding: 15px; margin: 15px 0;">
        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px;">
          <span style="color: ${healthColor}; font-size: 16px;">🌱</span>
          <strong style="color: ${healthColor};">Torrent Availability: ${healthLabel}</strong>
        </div>
        <div style="color: #374151; font-size: 14px; line-height: 1.4;">
          <p style="margin: 5px 0;">
            <strong>Found ${availability.count} torrent${availability.count > 1 ? 's' : ''}</strong>
            ${availability.bestQuality ? ` (including ${availability.bestQuality})` : ''}
          </p>
          ${availability.bestSeeders > 0 ? `<p style="margin: 5px 0;">Best seeders: ${availability.bestSeeders}</p>` : ''}
          <p style="margin: 5px 0 0 0; font-style: italic;">
            ${availability.healthScore >= 3 ? 'Your request should be processed quickly!' : 
              availability.healthScore >= 2 ? 'Processing should be smooth.' : 
              'May take longer to process due to limited availability.'}
          </p>
        </div>
      </div>
    `;
  }

  private async getTransporter(): Promise<Transporter> {
    if (this.transporter) {
      return this.transporter;
    }

    const config = await settingsService.getEmailConfig();
    
    // Gmail SMTP requires special handling for port 587
    const isGmail = config.smtpHost?.trim().toLowerCase() === 'smtp.gmail.com';
    const port = config.smtpPort;
    
    this.transporter = nodemailer.createTransport({
      host: config.smtpHost!,
      port: port,
      secure: port === 465, // true for 465, false for other ports like 587
      requireTLS: port === 587, // Force STARTTLS for port 587
      auth: config.smtpUsername && config.smtpPassword ? {
        user: config.smtpUsername,
        pass: config.smtpPassword,
      } : undefined,
      tls: {
        // Don't fail on invalid certs for Gmail
        rejectUnauthorized: !isGmail
      }
    } as TransportOptions);

    return this.transporter!;
  }

  async isConfigured(): Promise<boolean> {
    try {
      const provider = await getActiveProvider();
      return await provider.isConfigured();
    } catch (error) {
      this.logger.error('Error checking email configuration:', error);
      return false;
    }
  }

  /**
   * Send email via the active provider (SMTP or Resend)
   * Returns the result with success status and any error information
   */
  private async sendViaProvider(options: EmailSendOptions): Promise<EmailSendResult> {
    const provider = await getActiveProvider();
    this.logger.serviceDebug('email', `Sending email via ${provider.name} provider to ${options.to}`);
    return await provider.sendEmail(options);
  }

  /**
   * Check if Resend is the active email provider
   */
  private async isResendActive(): Promise<boolean> {
    try {
      const provider = await getActiveProvider();
      return provider.name === 'resend';
    } catch {
      return false;
    }
  }

  /**
   * Generate episode details string from tvShowEpisodes object or episodeDetails
   * Format: "Season 1: Episodes 1, 2, 3" or multiple lines for multiple seasons
   */
  private generateEpisodeDetails(data: MediaEmailData): string | undefined {
    // If episodeDetails is already provided, use it
    if (data.episodeDetails) {
      return data.episodeDetails;
    }

    // Generate from tvShowEpisodes if available
    if (data.tvShowEpisodes && Object.keys(data.tvShowEpisodes).length > 0) {
      return Object.entries(data.tvShowEpisodes)
        .map(([season, episodes]) => {
          const episodeList = Array.isArray(episodes) ? episodes : [];
          return `Season ${season}: Episode${episodeList.length > 1 ? 's' : ''} ${episodeList.join(', ')}`;
        })
        .join('\n');
    }

    // Generate from seasonNumber and episodeNumbers if available
    if (data.seasonNumber && data.episodeNumbers && data.episodeNumbers.length > 0) {
      return `Season ${data.seasonNumber}: Episode${data.episodeNumbers.length > 1 ? 's' : ''} ${data.episodeNumbers.join(', ')}`;
    }

    return undefined;
  }

  /**
   * Convert MediaEmailData to RequestAckEmailProps for React Email
   */
  private convertToRequestAckProps(data: MediaEmailData, appUrl: string): RequestAckEmailProps {
    const isMovie = data.mediaType === 'movie';
    return {
      toName: data.toName || 'there',
      appUrl,
      requestId: String(data.requestId),
      mediaId: data.mediaId,
      mediaTitle: data.mediaTitle,
      mediaType: isMovie ? 'Movie' : 'TV Show',
      mediaTypeLower: isMovie ? 'movie' : 'TV show',
      mediaEmoji: isMovie ? '🎬' : '📺',
      mediaYear: data.mediaYear,
      mediaRuntime: data.mediaRuntime,
      mediaOverview: data.mediaOverview,
      mediaGenres: data.mediaGenres?.join(', '),
      mediaDetails: isMovie ? undefined : this.generateEpisodeDetails(data),
      // Proxy external images through our server to avoid hotlinking blocks
      mediaPoster: this.getProxiedImageUrl(data.mediaPoster),
      mediaBackground: this.getProxiedImageUrl(data.mediaBackground),
      mediaClearLogo: this.getProxiedImageUrl(data.mediaClearLogo),
      mediaRating: data.mediaRating ? `${data.mediaRating}/10` : undefined,
      // Torrent availability info
      torrentCount: data.torrentAvailability?.count,
      // Convert 0-4 signal bars to 0-100 percentage for email display
      // 0→0%, 1→25%, 2→50%, 3→75%, 4→100%
      torrentHealthScore: data.torrentAvailability?.healthScore !== undefined
        ? data.torrentAvailability.healthScore * 25
        : undefined,
      torrentBestQuality: data.torrentAvailability?.bestQuality || undefined,
      torrentBestSeeders: data.torrentAvailability?.bestSeeders,
    };
  }

  /**
   * Convert MediaEmailData to MediaAvailableEmailProps for React Email
   */
  private convertToMediaAvailableProps(data: MediaEmailData, appUrl: string, plexUrl: string): MediaAvailableEmailProps {
    const isMovie = data.mediaType === 'movie';
    return {
      toName: data.toName || 'there',
      appUrl,
      plexUrl,
      mediaId: data.mediaId,
      mediaTitle: data.mediaTitle,
      mediaType: isMovie ? 'Movie' : 'TV Show',
      mediaTypeLower: isMovie ? 'movie' : 'TV show',
      mediaEmoji: isMovie ? '🎬' : '📺',
      mediaYear: data.mediaYear,
      mediaRuntime: data.mediaRuntime,
      mediaOverview: data.mediaOverview,
      mediaGenres: data.mediaGenres?.join(', '),
      mediaDetails: isMovie ? undefined : this.generateEpisodeDetails(data),
      // Proxy external images through our server to avoid hotlinking blocks
      mediaPoster: this.getProxiedImageUrl(data.mediaPoster),
      mediaBackground: this.getProxiedImageUrl(data.mediaBackground),
      mediaClearLogo: this.getProxiedImageUrl(data.mediaClearLogo),
      mediaRating: data.mediaRating ? `${data.mediaRating}/10` : undefined,
    };
  }

  /**
   * Convert MediaEmailData to AdminRequestEmailProps for React Email
   */
  private convertToAdminRequestProps(
    data: MediaEmailData,
    appUrl: string,
    adminName: string,
    requesterName: string,
    requesterEmail: string
  ): AdminRequestEmailProps {
    const isMovie = data.mediaType === 'movie';
    return {
      toName: adminName,
      appUrl,
      requestId: String(data.requestId),
      mediaId: data.mediaId,
      adminName,
      requesterName,
      requesterEmail,
      mediaTitle: data.mediaTitle,
      mediaType: isMovie ? 'Movie' : 'TV Show',
      mediaTypeLower: isMovie ? 'movie' : 'TV show',
      mediaEmoji: isMovie ? '🎬' : '📺',
      mediaYear: data.mediaYear,
      mediaRuntime: data.mediaRuntime,
      mediaOverview: data.mediaOverview,
      mediaGenres: data.mediaGenres?.join(', '),
      mediaDetails: isMovie ? undefined : this.generateEpisodeDetails(data),
      // Proxy external images through our server to avoid hotlinking blocks
      mediaPoster: this.getProxiedImageUrl(data.mediaPoster),
      mediaBackground: this.getProxiedImageUrl(data.mediaBackground),
      mediaClearLogo: this.getProxiedImageUrl(data.mediaClearLogo),
      mediaRating: data.mediaRating ? `${data.mediaRating}/10` : undefined,
      // Torrent availability info
      torrentCount: data.torrentAvailability?.count,
      // Convert 0-4 signal bars to 0-100 percentage for email display
      torrentHealthScore: data.torrentAvailability?.healthScore !== undefined
        ? data.torrentAvailability.healthScore * 25
        : undefined,
      torrentBestQuality: data.torrentAvailability?.bestQuality || undefined,
      torrentBestSeeders: data.torrentAvailability?.bestSeeders,
    };
  }

  /**
   * Convert EmailData to RequestRejectedEmailProps for React Email
   * Handles both legacy movie fields and unified media fields
   */
  private convertToRequestRejectedProps(data: EmailData, appUrl: string): RequestRejectedEmailProps {
    // Support both legacy movie fields and unified media fields
    const title = data.movieTitle || data.mediaTitle || 'Unknown Title';
    const year = data.movieYear || data.mediaYear;
    const overview = data.movieOverview;
    const genres = data.movieGenres?.join(', ');
    const mediaId = data.movieId || data.mediaId || 0;
    const isMovie = !data.tvShowId; // If no TV show ID, assume movie

    return {
      toName: data.toName || 'there',
      appUrl,
      requestId: String(data.requestId || ''),
      mediaId,
      mediaTitle: title,
      mediaType: isMovie ? 'Movie' : 'TV Show',
      mediaTypeLower: isMovie ? 'movie' : 'TV show',
      mediaEmoji: isMovie ? '🎬' : '📺',
      mediaYear: year,
      mediaOverview: overview,
      mediaGenres: genres,
      // Proxy external images through our server to avoid hotlinking blocks
      mediaPoster: this.getProxiedImageUrl(data.moviePoster),
      mediaBackground: this.getProxiedImageUrl(data.movieBackground),
      mediaClearLogo: this.getProxiedImageUrl(data.movieClearLogo),
      rejectionReason: data.rejectionReason,
    };
  }

  /**
   * Convert torrent available data to TorrentAvailableAdminEmailProps for React Email
   */
  private convertToTorrentAvailableAdminProps(
    data: {
      mediaTitle: string;
      mediaType: 'movie' | 'tvshow';
      mediaYear?: string;
      mediaId?: number;
      requestId: number | string;
      mediaRuntime?: string;
      mediaOverview?: string;
      mediaGenres?: string;
      mediaDetails?: string;
      mediaBackground?: string;
      mediaClearLogo?: string;
      torrentCount: number;
      bestQuality?: string | null;
      bestSeeders?: number;
      healthScore?: number;
      bestSize?: string;
      bestSource?: string;
    },
    appUrl: string,
    adminName: string,
    requesterName: string,
    requesterEmail: string
  ): TorrentAvailableAdminEmailProps {
    const isMovie = data.mediaType === 'movie';
    return {
      toName: adminName,
      appUrl,
      requestId: String(data.requestId),
      mediaId: data.mediaId || 0,
      adminName,
      requesterName,
      requesterEmail,
      mediaTitle: data.mediaTitle,
      mediaType: isMovie ? 'Movie' : 'TV Show',
      mediaTypeLower: isMovie ? 'movie' : 'TV show',
      mediaEmoji: isMovie ? '🎬' : '📺',
      mediaYear: data.mediaYear,
      mediaRuntime: data.mediaRuntime,
      mediaOverview: data.mediaOverview,
      mediaGenres: data.mediaGenres,
      mediaDetails: data.mediaDetails,
      // Proxy external images through our server to avoid hotlinking blocks
      mediaBackground: this.getProxiedImageUrl(data.mediaBackground),
      mediaClearLogo: this.getProxiedImageUrl(data.mediaClearLogo),
      // Torrent availability info
      torrentCount: data.torrentCount,
      // Convert 0-4 signal bars to 0-100 percentage for email display
      // 0→0%, 1→25%, 2→50%, 3→75%, 4→100%
      torrentHealthScore: data.healthScore !== undefined
        ? data.healthScore * 25
        : undefined,
      torrentBestQuality: data.bestQuality || undefined,
      torrentBestSeeders: data.bestSeeders,
      torrentBestSize: data.bestSize,
      torrentBestSource: data.bestSource,
    };
  }

  async testConnection(): Promise<boolean> {
    try {
      const provider = await getActiveProvider();
      const result = await provider.testConnection();
      if (!result.success) {
        this.logger.error('Email connection test failed:', result.message);
      }
      return result.success;
    } catch (error) {
      this.logger.error('Email connection test failed:', error);
      return false;
    }
  }

  /**
   * Check if a specific delivery method is immediate for a given email type
   */
  private async isImmediateDelivery(emailType: 'user_request' | 'admin_request' | 'movie_available'): Promise<boolean> {
    try {
      const setting = await settingsService.getSetting(`email_delivery_${emailType}`);
      return setting?.value === 'immediate';
    } catch (error) {
      this.logger.error(`Error checking delivery method for ${emailType}:`, error);
      // Default fallback based on email type
      return emailType === 'user_request' || emailType === 'admin_request';
    }
  }

  /**
   * Check if a user has email notifications enabled for a specific notification type
   */
  private async isUserEmailNotificationEnabled(
    username: string, 
    userId: number, 
    notificationType: 'email_on_my_requests' | 'email_on_movie_available' | 'email_on_media_available' | 'email_on_new_requests' | 'email_on_torrent_available'
  ): Promise<boolean> {
    try {
      // Handle unified media_available preference with fallback to movie_available for backward compatibility
      let columnName = notificationType;
      let fallbackColumn: string | null = null;
      
      if (notificationType === 'email_on_media_available') {
        columnName = 'email_on_media_available';
        fallbackColumn = 'email_on_movie_available';
      }
      
      const result = await pool.query(`
        SELECT ${columnName}${fallbackColumn ? `, ${fallbackColumn}` : ''}
        FROM user_notification_preferences 
        WHERE user_id = $1 AND username = $2
      `, [userId, username]);


      if (result.rows.length === 0) {
        // If no preferences set, default to enabled for backward compatibility
        return true;
      }

      // For unified media_available, check the unified column first, then fall back to movie_available
      let preference: boolean | null;
      if (notificationType === 'email_on_media_available' && fallbackColumn) {
        preference = result.rows[0][columnName] ?? result.rows[0][fallbackColumn];
      } else {
        preference = result.rows[0][columnName];
      }
      
      const enabled = preference !== false;
      
      // Return the user's preference, defaulting to true if null
      return enabled;
    } catch (error) {
      this.logger.error(`Failed to check email notification preference for ${username}:`, error);
      // Default to enabled if there's an error
      return true;
    }
  }

  private getMovieAvailableTemplate(data: EmailData): EmailTemplate {
    const subject = `🎬 "${data.movieTitle}" is ready to watch on Plex`;
    
    const bodyText = `
Hi ${data.toName || 'there'}!

Great news! The movie "${data.movieTitle}"${data.movieYear ? ` (${data.movieYear})` : ''} that you requested is now available on your Plex server.

You can start watching it right away!

Best regards,
${getServerNameSync()}
    `.trim();

    const htmlData = htmlSafeEmailData(data);
    const bodyHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Movie Available</title>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #e5a00d; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
    .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px; }
    .movie-title { color: #e5a00d; font-weight: bold; font-size: 1.2em; }
    .footer { margin-top: 20px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 0.9em; color: #666; }
    .cta-button { background: #e5a00d; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block; margin: 15px 0; }
  </style>
</head>
<body>
  <div class="header">
    <h1>🎬 Movie Available!</h1>
  </div>
  <div class="content">
    <p>Hi ${htmlData.toName || 'there'}!</p>
    
    <p>Great news! The movie <span class="movie-title">"${htmlData.movieTitle}"${htmlData.movieYear ? ` (${htmlData.movieYear})` : ''}</span> that you requested is now available on your Plex server.</p>
    
    <p>You can start watching it right away!</p>
    
    <div class="footer">
      <p>Best regards,<br>${escapeHtml(getServerNameSync())}</p>
    </div>
  </div>
</body>
</html>
    `.trim();

    return { subject, bodyText, bodyHtml };
  }

  private getTorrentAvailableAdminTemplate(data: {
    mediaTitle: string;
    mediaType: 'movie' | 'tvshow';
    mediaYear?: string;
    requestId: number | string;
    requesterName: string;
    requesterEmail: string;
    torrentCount: number;
    bestQuality?: string | null;
    bestSeeders?: number;
    healthScore?: number;
    mediaDetails?: string;
  }): EmailTemplate {
    const isMovie = data.mediaType === 'movie';
    const mediaTypeLabel = isMovie ? 'Movie' : 'TV Show';
    const mediaEmoji = isMovie ? '🎬' : '📺';
    const subject = `${mediaEmoji} Torrents available for "${data.mediaTitle}" - Admin Action Required`;
    
    const qualityText = data.bestQuality ? ` (${data.bestQuality})` : '';
    const seedersText = data.bestSeeders && data.bestSeeders > 0 ? ` with ${data.bestSeeders} seeders` : '';
    const yearText = data.mediaYear ? ` (${data.mediaYear})` : '';
    const detailsText = data.mediaDetails ? `\n${data.mediaDetails}` : '';
    
    const bodyText = `
Hi Admin!

New torrents have been detected for a requested ${mediaTypeLabel.toLowerCase()} that requires your attention:

${mediaTypeLabel}: "${data.mediaTitle}"${yearText}${detailsText}
Requested by: ${data.requesterName} (${data.requesterEmail})
Request ID: ${data.requestId}

Torrent Details:
• Found: ${data.torrentCount} torrent${data.torrentCount > 1 ? 's' : ''}${qualityText}${seedersText}
• Health Score: ${data.healthScore || 0}/4

Please review the available torrents and initiate the download process.

Best regards,
${getServerNameSync()}
    `.trim();

    const htmlData = htmlSafeEmailData(data);
    const bodyHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Admin: Torrents Available</title>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #dc3545; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
    .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px; }
    .movie-title { color: #dc3545; font-weight: bold; font-size: 1.2em; }
    .request-info { background: #f8d7da; padding: 15px; border-radius: 4px; margin: 15px 0; border-left: 4px solid #dc3545; }
    .torrent-info { background: #d4edda; padding: 15px; border-radius: 4px; margin: 15px 0; border-left: 4px solid #28a745; }
    .footer { margin-top: 20px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 0.9em; color: #666; }
    .action-needed { background: #fff3cd; padding: 10px; border-radius: 4px; border-left: 4px solid #ffc107; margin: 15px 0; }
  </style>
</head>
<body>
  <div class="header">
    <h1>🎯 Admin: Torrents Available</h1>
  </div>
  <div class="content">
    <p>Hi Admin!</p>
    
    <p>New torrents have been detected for a requested ${mediaTypeLabel.toLowerCase()} that requires your attention:</p>
    
    <div class="request-info">
      <strong>Request Details:</strong><br>
      • ${mediaTypeLabel}: <span class="movie-title">"${htmlData.mediaTitle}"${yearText}</span>${detailsText ? `<br>${detailsText}` : ''}<br>
      • Requested by: ${htmlData.requesterName} (${htmlData.requesterEmail})<br>
      • Request ID: ${htmlData.requestId}
    </div>
    
    <div class="torrent-info">
      <strong>Torrent Details:</strong><br>
      • Found: ${htmlData.torrentCount} torrent${htmlData.torrentCount > 1 ? 's' : ''}${qualityText}${seedersText}<br>
      • Health Score: ${htmlData.healthScore || 0}/4 signal bars
    </div>
    
    <div class="action-needed">
      <strong>⚠️ Action Required:</strong> Please review the available torrents and initiate the download process.
    </div>
    
    <div class="footer">
      <p>Best regards,<br>${escapeHtml(getServerNameSync())}</p>
    </div>
  </div>
</body>
</html>
    `.trim();

    return { subject, bodyText, bodyHtml };
  }

  private getRequestAcknowledgmentTemplate(data: EmailData): EmailTemplate {
    const subject = `🎬 Request received: "${data.movieTitle}"`;
    
    // Build genre string
    const genreText = data.movieGenres && data.movieGenres.length > 0 
      ? data.movieGenres.join(', ') 
      : 'Not specified';
    
    // Build rating text
    const ratingText = data.movieRating 
      ? `${data.movieRating}/10` 
      : 'Not rated';
    
    const bodyText = `
Hi ${data.toName || 'there'}!

Thanks for your movie request! We've received your request for "${data.movieTitle}"${data.movieYear ? ` (${data.movieYear})` : ''}.

Your request has been added to the queue and will be reviewed by our team. You'll receive another email when the movie becomes available on Plex.

Request details:
- Movie: ${data.movieTitle}${data.movieYear ? ` (${data.movieYear})` : ''}
- Rating: ${ratingText}
- Genres: ${genreText}
- Status: Wanted
- Request ID: #${data.requestId}

${data.torrentAvailability ? `
Torrent Availability:
${this.getTorrentAvailabilityText(data.torrentAvailability)}
` : ''}
${data.movieOverview ? `Plot: ${data.movieOverview}` : ''}

Best regards,
${getServerNameSync()}
    `.trim();

    const htmlData = htmlSafeEmailData(data);
    const bodyHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Request Received</title>
  <style>
    body { 
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; 
      line-height: 1.5; 
      color: #333; 
      margin: 0; 
      padding: 20px; 
      background-color: #f5f5f5; 
    }
    .email-container { 
      max-width: 600px; 
      margin: 0 auto; 
      background: white; 
      border-radius: 8px; 
      overflow: hidden; 
      box-shadow: 0 2px 10px rgba(0,0,0,0.1); 
    }
    .header { 
      background: #e5a00d; 
      color: white; 
      padding: 20px; 
      text-align: center; 
    }
    .header h1 { 
      margin: 0; 
      font-size: 22px; 
      font-weight: 600; 
    }
    .content { 
      padding: 25px; 
    }
    .greeting { 
      font-size: 16px; 
      margin-bottom: 15px; 
    }
    .movie-card { 
      border: 1px solid #e0e0e0; 
      border-radius: 8px; 
      padding: 20px; 
      margin: 20px 0; 
      background: #fafafa; 
    }
    .movie-header { 
      display: flex; 
      align-items: flex-start; 
      gap: 15px; 
      margin-bottom: 15px; 
    }
    .movie-poster { 
      flex-shrink: 0; 
      padding: 15px; 
      background: white; 
      border-radius: 8px; 
    }
    .movie-poster img { 
      width: 96px; 
      height: 144px; 
      object-fit: cover; 
      border-radius: 6px; 
    }
    .movie-details { 
      flex: 1; 
    }
    .movie-title { 
      font-size: 18px; 
      font-weight: 600; 
      color: #e5a00d; 
      margin: 0 0 8px 0; 
    }
    .movie-info { 
      font-size: 14px; 
      color: #666; 
      margin-bottom: 10px; 
    }
    .info-row { 
      margin-bottom: 5px; 
    }
    .info-label { 
      font-weight: 600; 
      display: inline-block; 
      width: 60px; 
    }
    .plot-section { 
      margin-top: 15px; 
      padding-top: 15px; 
      border-top: 1px solid #e0e0e0; 
    }
    .plot-text { 
      font-size: 14px; 
      line-height: 1.4; 
      color: #555; 
      margin: 5px 0 0 0; 
    }
    .status-section { 
      background: #e8f5e8; 
      border: 1px solid #c8e6c9; 
      border-radius: 6px; 
      padding: 15px; 
      margin: 20px 0; 
    }
    .status-title { 
      font-size: 16px; 
      font-weight: 600; 
      color: #2e7d32; 
      margin: 0 0 10px 0; 
    }
    .status-badge { 
      background: #4caf50; 
      color: white; 
      padding: 4px 12px; 
      border-radius: 12px; 
      font-size: 12px; 
      font-weight: 600; 
      text-transform: uppercase; 
    }
    .footer { 
      margin-top: 25px; 
      padding-top: 20px; 
      border-top: 1px solid #e0e0e0; 
      font-size: 14px; 
      color: #666; 
      text-align: center; 
    }
    @media (max-width: 480px) {
      .movie-header { flex-direction: column; text-align: center; }
      .movie-poster img { width: 120px; height: 180px; }
      .info-label { width: auto; }
    }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="header">
      <h1>🎬 Request Received</h1>
    </div>
    <div class="content">
      <div class="greeting">
        Hi <strong>${htmlData.toName || 'there'}</strong>!
      </div>
      
      <p>Thanks for your movie request! We've received your request and it has been added to our queue for review.</p>
      
      <div class="movie-card">
        <div class="movie-header">
          ${htmlData.moviePoster ? `
          <div class="movie-poster">
            <img src="${htmlData.moviePoster}" alt="${htmlData.movieTitle} Poster" onerror="this.style.display='none'">
          </div>
          ` : ''}
          <div class="movie-details">
            <h2 class="movie-title">"${htmlData.movieTitle}"${htmlData.movieYear ? ` (${htmlData.movieYear})` : ''}</h2>
            <div class="movie-info">
              ${htmlData.movieRating ? `
              <div class="info-row">
                <span class="info-label">Rating:</span> ⭐ ${htmlData.movieRating}/10
              </div>
              ` : ''}
              ${htmlData.movieContentRating ? `
              <div class="info-row">
                <span class="info-label">Rated:</span> ${htmlData.movieContentRating}
              </div>
              ` : ''}
              ${htmlData.movieGenres && htmlData.movieGenres.length > 0 ? `
              <div class="info-row">
                <span class="info-label">Genres:</span> ${htmlData.movieGenres.join(', ')}
              </div>
              ` : ''}
            </div>
          </div>
        </div>
        
        ${htmlData.movieOverview ? `
        <div class="plot-section">
          <strong>Plot:</strong>
          <p class="plot-text">${htmlData.movieOverview.length > 250 ? htmlData.movieOverview.substring(0, 250) + '...' : htmlData.movieOverview}</p>
        </div>
        ` : ''}
      </div>
      
      ${htmlData.torrentAvailability ? this.getTorrentAvailabilityHtml(htmlData.torrentAvailability) : ''}
      
      <div class="status-section">
        <h3 class="status-title">✅ Request Status</h3>
        <p><strong>Status:</strong> <span class="status-badge">Wanted</span></p>
        <p><strong>Request ID:</strong> #${htmlData.requestId}</p>
        <p style="margin-bottom: 0;"><strong>Next Step:</strong> You'll receive another email when the movie becomes available on Plex!</p>
      </div>
      
      <div class="footer">
        <p>Best regards,<br><strong>${escapeHtml(getServerNameSync())}</strong></p>
      </div>
    </div>
  </div>
</body>
</html>
    `.trim();

    return { subject, bodyText, bodyHtml };
  }

  private getMovieAvailableWithLinkTemplate(data: EmailData): EmailTemplate {
    const subject = `🎬 "${data.movieTitle}" is ready to watch on Plex`;
    
    // Build genre string
    const genreText = data.movieGenres && data.movieGenres.length > 0 
      ? data.movieGenres.join(', ') 
      : 'Not specified';
    
    // Build rating text
    const ratingText = data.movieRating 
      ? `${data.movieRating}/10` 
      : 'Not rated';
    
    const bodyText = `
Hi ${data.toName || 'there'}!

Great news! The movie "${data.movieTitle}"${data.movieYear ? ` (${data.movieYear})` : ''} that you requested is now available on your Plex server.

Movie details:
- Rating: ${ratingText}
- Genres: ${genreText}
${data.movieContentRating ? `- Content Rating: ${data.movieContentRating}` : ''}

${data.movieOverview ? `Plot: ${data.movieOverview}` : ''}

${data.plexUrl ? `Click here to watch it now: ${data.plexUrl}` : 'You can start watching it right away on your Plex server!'}

Best regards,
${getServerNameSync()}
    `.trim();

    const htmlData = htmlSafeEmailData(data);
    const bodyHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Movie Available</title>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background: #f4f4f4; }
    .email-container { background: white; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
    .header { background: linear-gradient(135deg, #10b981 0%, #34d399 100%); color: white; padding: 30px 20px; text-align: center; }
    .header h1 { margin: 0; font-size: 28px; font-weight: 300; }
    .content { padding: 30px; }
    .movie-card { border: 1px solid #e0e0e0; border-radius: 8px; padding: 20px; margin: 20px 0; background: #fafafa; }
    .movie-header { display: flex; align-items: flex-start; gap: 15px; margin-bottom: 15px; }
    .movie-poster { flex-shrink: 0; padding: 15px; background: white; border-radius: 8px; }
    .movie-poster img { width: 96px; height: 144px; object-fit: cover; border-radius: 6px; }
    .movie-details { flex: 1; }
    .movie-title { font-size: 18px; font-weight: 600; color: #10b981; margin: 0 0 8px 0; }
    .movie-info { font-size: 14px; color: #666; margin-bottom: 10px; }
    .info-row { margin-bottom: 5px; }
    .info-label { font-weight: 600; display: inline-block; width: 60px; }
    .plot-section { margin-top: 15px; padding-top: 15px; border-top: 1px solid #e0e0e0; }
    .plot-text { font-size: 14px; line-height: 1.4; color: #555; margin: 5px 0 0 0; }
    .movie-meta { display: flex; flex-wrap: wrap; gap: 15px; margin: 10px 0; }
    .meta-item { display: flex; align-items: center; gap: 5px; font-size: 0.9em; color: #666; }
    .rating-star { color: #ffd700; }
    .content-rating { background: #6c757d; color: white; padding: 2px 6px; border-radius: 3px; font-size: 0.8em; font-weight: bold; }
    .genres { color: #6f42c1; font-weight: 500; }
    .overview { margin: 15px 0; padding: 15px; background: white; border-left: 4px solid #10b981; border-radius: 4px; line-height: 1.5; }
    .cta-section { background: #e8f5e8; padding: 20px; border-radius: 8px; text-align: center; margin: 20px 0; }
    .cta-button { background: #10b981; color: white; padding: 15px 30px; text-decoration: none; border-radius: 8px; display: inline-block; font-weight: bold; font-size: 1.1em; transition: background 0.3s; }
    .cta-button:hover { background: #059669; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 0.9em; color: #666; text-align: center; }
    @media (max-width: 480px) {
      .movie-header { flex-direction: column; text-align: center; }
      .movie-poster img { width: 120px; height: 180px; }
      .info-label { width: auto; }
    }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="header">
      <h1>🎬 Now Available on Plex!</h1>
    </div>
    <div class="content">
      <p>Hi <strong>${htmlData.toName || 'there'}</strong>!</p>
      
      <p>Great news! The movie you requested is now available and ready to watch on your Plex server.</p>
      
      <div class="movie-card">
        <div class="movie-header">
          ${htmlData.moviePoster ? `
          <div class="movie-poster">
            <img src="${htmlData.moviePoster}" alt="${htmlData.movieTitle} Poster" onerror="this.style.display='none'">
          </div>
          ` : ''}
          <div class="movie-details">
            <h2 class="movie-title">"${htmlData.movieTitle}"${htmlData.movieYear ? ` (${htmlData.movieYear})` : ''}</h2>
            <div class="movie-info">
              ${htmlData.movieRating ? `
              <div class="info-row">
                <span class="info-label">Rating:</span> ⭐ ${htmlData.movieRating}/10
              </div>
              ` : ''}
              ${htmlData.movieContentRating ? `
              <div class="info-row">
                <span class="info-label">Rated:</span> ${htmlData.movieContentRating}
              </div>
              ` : ''}
              ${htmlData.movieGenres && htmlData.movieGenres.length > 0 ? `
              <div class="info-row">
                <span class="info-label">Genres:</span> ${htmlData.movieGenres.join(', ')}
              </div>
              ` : ''}
            </div>
          </div>
        </div>
        
        ${htmlData.movieOverview ? `
        <div class="plot-section">
          <strong>Plot:</strong>
          <p class="plot-text">${htmlData.movieOverview.length > 250 ? htmlData.movieOverview.substring(0, 250) + '...' : htmlData.movieOverview}</p>
        </div>
        ` : ''}
      </div>
      
      ${htmlData.plexUrl ? `
      <div class="cta-section">
        <h3 style="margin-top: 0; color: #10b981;">🎉 Ready to Watch!</h3>
        <p style="margin-bottom: 20px;">Your movie is now available and ready to stream.</p>
        <a href="${htmlData.plexUrl}" class="cta-button">▶️ Watch Now on Plex</a>
      </div>
      ` : `
      <div class="cta-section">
        <h3 style="margin-top: 0; color: #10b981;">🎉 Ready to Watch!</h3>
        <p style="margin-bottom: 0;">Your movie is now available on your Plex server!</p>
      </div>
      `}
      
      <div class="footer">
        <p>Best regards,<br><strong>${escapeHtml(getServerNameSync())}</strong></p>
      </div>
    </div>
  </div>
</body>
</html>
    `.trim();

    return { subject, bodyText, bodyHtml };
  }

  private getMovieRejectedTemplate(data: EmailData): EmailTemplate {
    const subject = `❌ Your request for "${data.movieTitle}" could not be fulfilled`;
    
    // Build genre string
    const genreText = data.movieGenres && data.movieGenres.length > 0 
      ? data.movieGenres.join(', ') 
      : 'Not specified';
    
    // Build rating text
    const ratingText = data.movieRating 
      ? `${data.movieRating}/10` 
      : 'Not rated';
    
    const bodyText = `
Hi ${data.toName || 'there'},

We're sorry to inform you that your request for "${data.movieTitle}"${data.movieYear ? ` (${data.movieYear})` : ''} could not be fulfilled at this time.

Reason for rejection:
${data.rejectionReason || 'No specific reason provided.'}

Movie details:
- Rating: ${ratingText}
- Genres: ${genreText}
${data.movieContentRating ? `- Content Rating: ${data.movieContentRating}` : ''}

${data.movieOverview ? `Plot: ${data.movieOverview}` : ''}

You can submit new requests for other movies at any time through ${getServerNameSync()}.

Best regards,
${getServerNameSync()}
    `.trim();

    const htmlData = htmlSafeEmailData(data);
    const bodyHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Request declined</title>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background: #f4f4f4; }
    .email-container { background: white; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
    .header { background: linear-gradient(135deg, #dc2626 0%, #ef4444 100%); color: white; padding: 30px 20px; text-align: center; }
    .header h1 { margin: 0; font-size: 28px; font-weight: 300; }
    .content { padding: 30px; }
    .movie-card { border: 1px solid #e0e0e0; border-radius: 8px; padding: 20px; margin: 20px 0; background: #fafafa; }
    .movie-header { display: flex; align-items: flex-start; gap: 15px; margin-bottom: 15px; }
    .movie-poster { flex-shrink: 0; padding: 15px; background: white; border-radius: 8px; }
    .movie-poster img { width: 96px; height: 144px; object-fit: cover; border-radius: 6px; }
    .movie-details { flex: 1; }
    .movie-title { font-size: 18px; font-weight: 600; color: #dc2626; margin: 0 0 8px 0; }
    .movie-info { font-size: 14px; color: #666; margin-bottom: 10px; }
    .info-row { margin-bottom: 5px; }
    .info-label { font-weight: 600; display: inline-block; width: 60px; }
    .rejection-reason { background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 15px; margin: 20px 0; }
    .rejection-reason h3 { margin: 0 0 10px 0; color: #dc2626; font-size: 16px; }
    .rejection-reason p { margin: 0; color: #991b1b; line-height: 1.5; }
    .plot-section { margin-top: 15px; padding-top: 15px; border-top: 1px solid #e0e0e0; }
    .plot-text { font-size: 14px; line-height: 1.4; color: #555; margin: 5px 0 0 0; }
    .content-rating { background: #6c757d; color: white; padding: 2px 6px; border-radius: 3px; font-size: 0.8em; font-weight: bold; }
    .genres { color: #6f42c1; font-weight: 500; }
    .overview { margin: 15px 0; padding: 15px; background: white; border-left: 4px solid #dc2626; border-radius: 4px; line-height: 1.5; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 0.9em; color: #666; text-align: center; }
    @media (max-width: 480px) {
      .movie-header { flex-direction: column; text-align: center; }
      .movie-poster img { width: 120px; height: 180px; }
      .info-label { width: auto; }
    }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="header">
      <h1>❌ Request Could Not Be Fulfilled</h1>
    </div>
    <div class="content">
      <p>Hi <strong>${htmlData.toName || 'there'}</strong>,</p>
      
      <p>We're sorry to inform you that your request could not be fulfilled at this time.</p>
      
      <div class="movie-card">
        <div class="movie-header">
          ${htmlData.moviePoster ? `
          <div class="movie-poster">
            <img src="${htmlData.moviePoster}" alt="${htmlData.movieTitle} Poster" onerror="this.style.display='none'">
          </div>
          ` : ''}
          <div class="movie-details">
            <h2 class="movie-title">"${htmlData.movieTitle}"${htmlData.movieYear ? ` (${htmlData.movieYear})` : ''}</h2>
            <div class="movie-info">
              ${htmlData.movieRating ? `
              <div class="info-row">
                <span class="info-label">Rating:</span> ⭐ ${htmlData.movieRating}/10
              </div>
              ` : ''}
              ${htmlData.movieContentRating ? `
              <div class="info-row">
                <span class="info-label">Rated:</span> <span class="content-rating">${htmlData.movieContentRating}</span>
              </div>
              ` : ''}
              <div class="info-row">
                <span class="info-label">Genres:</span> <span class="genres">${genreText}</span>
              </div>
            </div>
          </div>
        </div>
        
        ${htmlData.movieOverview ? `
        <div class="plot-section">
          <div class="plot-text">${htmlData.movieOverview}</div>
        </div>
        ` : ''}
      </div>

      <div class="rejection-reason">
        <h3>Reason for rejection:</h3>
        <p>${htmlData.rejectionReason || 'No specific reason provided.'}</p>
      </div>
      
      <p>You can submit new requests for other movies at any time through ${getServerNameSync()}. We appreciate your understanding.</p>

      <div class="footer">
        <p>Best regards,<br><strong>${escapeHtml(getServerNameSync())}</strong></p>
      </div>
    </div>
  </div>
</body>
</html>
    `.trim();

    return { subject, bodyText, bodyHtml };
  }

  private getAdminNewRequestTemplate(data: EmailData): EmailTemplate {
    const subject = `🔔 New movie request: "${data.movieTitle}"`;

    // Build genre string
    const genreText = data.movieGenres && data.movieGenres.length > 0
      ? data.movieGenres.join(', ')
      : 'Not specified';

    // Build rating text
    const ratingText = data.movieRating
      ? `${data.movieRating}/10`
      : 'Not rated';

    const bodyText = `
Hi ${data.adminName || 'Admin'}!

A new movie request has been submitted and needs your review.

Request details:
- Movie: "${data.movieTitle}"${data.movieYear ? ` (${data.movieYear})` : ''}
- Requested by: ${data.requesterName} (${data.requesterEmail})
- Request ID: #${data.requestId}
- Rating: ${ratingText}
- Genres: ${genreText}
${data.movieContentRating ? `- Content Rating: ${data.movieContentRating}` : ''}

${data.torrentAvailability ? `
Torrent Availability:
${this.getTorrentAvailabilityText(data.torrentAvailability)}
` : ''}
${data.movieOverview ? `Plot: ${data.movieOverview}` : ''}

View and manage this request: ${getAppBaseUrlSync()}/movie/${data.movieId}

Best regards,
${getServerNameSync()}
    `.trim();

    const htmlData = htmlSafeEmailData(data);
    const bodyHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New Movie Request</title>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background: #f4f4f4; }
    .email-container { background: white; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
    .header { background: linear-gradient(135deg, #dc3545 0%, #c82333 100%); color: white; padding: 30px 20px; text-align: center; }
    .header h1 { margin: 0; font-size: 28px; font-weight: 300; }
    .content { padding: 30px; }
    .urgent { background: #fff3cd; border: 1px solid #ffeaa7; color: #856404; padding: 15px; border-radius: 8px; margin: 20px 0; text-align: center; }
    .movie-card { border: 1px solid #e0e0e0; border-radius: 8px; padding: 20px; margin: 20px 0; background: #fafafa; }
    .movie-header { display: flex; align-items: flex-start; gap: 15px; margin-bottom: 15px; }
    .movie-poster { flex-shrink: 0; padding: 15px; background: white; border-radius: 8px; }
    .movie-poster img { width: 96px; height: 144px; object-fit: cover; border-radius: 6px; }
    .movie-details { flex: 1; }
    .movie-title { font-size: 18px; font-weight: 600; color: #dc3545; margin: 0 0 8px 0; }
    .movie-info { font-size: 14px; color: #666; margin-bottom: 10px; }
    .info-row { margin-bottom: 5px; }
    .info-label { font-weight: 600; display: inline-block; width: 60px; }
    .plot-section { margin-top: 15px; padding-top: 15px; border-top: 1px solid #e0e0e0; }
    .plot-text { font-size: 14px; line-height: 1.4; color: #555; margin: 5px 0 0 0; }
    .movie-meta { display: flex; flex-wrap: wrap; gap: 15px; margin: 10px 0; }
    .meta-item { display: flex; align-items: center; gap: 5px; font-size: 0.9em; color: #666; }
    .rating-star { color: #ffd700; }
    .content-rating { background: #6c757d; color: white; padding: 2px 6px; border-radius: 3px; font-size: 0.8em; font-weight: bold; }
    .genres { color: #6f42c1; font-weight: 500; }
    .overview { margin: 15px 0; padding: 15px; background: white; border-left: 4px solid #dc3545; border-radius: 4px; line-height: 1.5; }
    .request-details { background: #ffeaa7; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #dc3545; }
    .cta-section { text-align: center; margin: 20px 0; }
    .cta-button { background: #dc3545; color: white; padding: 15px 30px; text-decoration: none; border-radius: 8px; display: inline-block; font-weight: bold; font-size: 1.1em; transition: background 0.3s; }
    .cta-button:hover { background: #c82333; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 0.9em; color: #666; text-align: center; }
    @media (max-width: 480px) {
      .movie-header { flex-direction: column; text-align: center; }
      .movie-poster img { width: 120px; height: 180px; }
      .movie-meta { justify-content: center; }
    }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="header">
      <h1>🔔 New Movie Request</h1>
    </div>
    <div class="content">
      <p>Hi <strong>${htmlData.adminName || 'Admin'}</strong>!</p>
      
      <div class="urgent">
        <strong>⚡ Action Required:</strong> A new movie request has been submitted and needs your review.
      </div>
      
      <div class="movie-card">
        <div class="movie-header">
          ${htmlData.moviePoster ? `
          <div class="movie-poster">
            <img src="${htmlData.moviePoster}" alt="${htmlData.movieTitle} Poster" onerror="this.style.display='none'">
          </div>
          ` : ''}
          <div class="movie-details">
            <h2 class="movie-title">"${htmlData.movieTitle}"${htmlData.movieYear ? ` (${htmlData.movieYear})` : ''}</h2>
            <div class="movie-info">
              ${htmlData.movieRating ? `
              <div class="info-row">
                <span class="info-label">Rating:</span> ⭐ ${htmlData.movieRating}/10
              </div>
              ` : ''}
              ${htmlData.movieContentRating ? `
              <div class="info-row">
                <span class="info-label">Rated:</span> ${htmlData.movieContentRating}
              </div>
              ` : ''}
              ${htmlData.movieGenres && htmlData.movieGenres.length > 0 ? `
              <div class="info-row">
                <span class="info-label">Genres:</span> ${htmlData.movieGenres.join(', ')}
              </div>
              ` : ''}
            </div>
          </div>
        </div>
        
        ${htmlData.movieOverview ? `
        <div class="plot-section">
          <strong>Plot:</strong>
          <p class="plot-text">${htmlData.movieOverview.length > 250 ? htmlData.movieOverview.substring(0, 250) + '...' : htmlData.movieOverview}</p>
        </div>
        ` : ''}
      </div>
      
      ${htmlData.torrentAvailability ? this.getTorrentAvailabilityHtml(htmlData.torrentAvailability) : ''}
      
      <div class="request-details">
        <h3 style="margin-top: 0; color: #dc3545;">📋 Request Information</h3>
        <p><strong>Requested by:</strong> ${htmlData.requesterName} (${htmlData.requesterEmail})</p>
        <p><strong>Request ID:</strong> #${htmlData.requestId}</p>
        <p style="margin-bottom: 0;"><strong>Status:</strong> Waiting for admin review</p>
      </div>
      
      <div class="cta-section">
        <a href="${getAppBaseUrlSync()}/movie/${htmlData.movieId}" class="cta-button">📋 Review & Manage Request</a>
      </div>
      
      <div class="footer">
        <p>Best regards,<br><strong>${escapeHtml(getServerNameSync())}</strong></p>
      </div>
    </div>
  </div>
</body>
</html>
    `.trim();

    return { subject, bodyText, bodyHtml };
  }

  // ===== TV SHOW EMAIL TEMPLATES =====

  private getTVShowRequestAcknowledgmentTemplate(data: EmailData): EmailTemplate {
    const subject = `📺 TV Show request received: "${data.tvShowTitle}"`;

    // Build genre string
    const genreText = data.tvShowGenres && data.tvShowGenres.length > 0
      ? data.tvShowGenres.join(', ')
      : 'Not specified';

    // Build rating text
    const ratingText = data.tvShowRating
      ? `${data.tvShowRating}/10`
      : 'Not rated';

    // Build seasons/episodes text
    const episodesText = data.tvShowEpisodes ?
      Object.entries(data.tvShowEpisodes)
        .map(([season, episodes]) => `Season ${season}: Episodes ${episodes.join(', ')}`)
        .join('\n')
      : 'All episodes';

    const bodyText = `
Hi ${data.toName || 'there'}!

Thanks for your TV show request! We've received your request for "${data.tvShowTitle}"${data.firstAirDate ? ` (${data.firstAirDate.split('-')[0]})` : ''}.

Your request has been added to the queue and will be reviewed by our team. You'll receive another email when the episodes become available on Plex.

Request details:
- TV Show: ${data.tvShowTitle}${data.firstAirDate ? ` (${data.firstAirDate.split('-')[0]})` : ''}
- Rating: ${ratingText}
- Genres: ${genreText}
- Episodes:
${episodesText}
- Status: Wanted
- Request ID: #${data.requestId}

${data.torrentAvailability ? `
Torrent Availability:
${this.getTorrentAvailabilityText(data.torrentAvailability)}
` : ''}
${data.tvShowOverview ? `Plot: ${data.tvShowOverview}` : ''}

Best regards,
${getServerNameSync()}
    `.trim();

    const htmlData = htmlSafeEmailData(data);
    const bodyHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>TV Show Request Received</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.5;
      color: #333;
      margin: 0;
      padding: 20px;
      background-color: #f5f5f5;
    }
    .email-container {
      max-width: 600px;
      margin: 0 auto;
      background: white;
      border-radius: 8px;
      overflow: hidden;
      box-shadow: 0 2px 10px rgba(0,0,0,0.1);
    }
    .header {
      background: #8b5cf6;
      color: white;
      padding: 20px;
      text-align: center;
    }
    .header h1 {
      margin: 0;
      font-size: 22px;
      font-weight: 600;
    }
    .content {
      padding: 25px;
    }
    .greeting {
      font-size: 16px;
      margin-bottom: 15px;
    }
    .tvshow-card {
      border: 1px solid #e0e0e0;
      border-radius: 8px;
      padding: 20px;
      margin: 20px 0;
      background: #fafafa;
    }
    .tvshow-header {
      display: flex;
      align-items: flex-start;
      gap: 15px;
      margin-bottom: 15px;
    }
    .tvshow-poster {
      flex-shrink: 0;
      padding: 15px;
      background: white;
      border-radius: 8px;
    }
    .tvshow-poster img {
      width: 96px;
      height: 144px;
      object-fit: cover;
      border-radius: 6px;
    }
    .tvshow-details {
      flex: 1;
    }
    .tvshow-title {
      font-size: 18px;
      font-weight: 600;
      color: #8b5cf6;
      margin: 0 0 8px 0;
    }
    .tvshow-info {
      font-size: 14px;
      color: #666;
      margin-bottom: 10px;
    }
    .info-row {
      margin-bottom: 5px;
    }
    .info-label {
      font-weight: 600;
      display: inline-block;
      width: 60px;
    }
    .episodes-section {
      margin-top: 15px;
      padding-top: 15px;
      border-top: 1px solid #e0e0e0;
    }
    .episodes-text {
      font-size: 14px;
      line-height: 1.4;
      color: #555;
      margin: 5px 0 0 0;
      white-space: pre-line;
    }
    .plot-section {
      margin-top: 15px;
      padding-top: 15px;
      border-top: 1px solid #e0e0e0;
    }
    .plot-text {
      font-size: 14px;
      line-height: 1.4;
      color: #555;
      margin: 5px 0 0 0;
    }
    .status-section {
      background: #e8f5e8;
      border: 1px solid #c8e6c9;
      border-radius: 6px;
      padding: 15px;
      margin: 20px 0;
    }
    .status-title {
      font-size: 16px;
      font-weight: 600;
      color: #2e7d32;
      margin: 0 0 10px 0;
    }
    .status-badge {
      background: #4caf50;
      color: white;
      padding: 4px 12px;
      border-radius: 12px;
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
    }
    .footer {
      margin-top: 25px;
      padding-top: 20px;
      border-top: 1px solid #e0e0e0;
      font-size: 14px;
      color: #666;
      text-align: center;
    }
    @media (max-width: 480px) {
      .tvshow-header { flex-direction: column; text-align: center; }
      .tvshow-poster img { width: 120px; height: 180px; }
      .info-label { width: auto; }
    }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="header">
      <h1>📺 TV Show Request Received</h1>
    </div>
    <div class="content">
      <div class="greeting">
        Hi <strong>${htmlData.toName || 'there'}</strong>!
      </div>

      <p>Thanks for your TV show request! We've received your request and it has been added to our queue for review.</p>

      <div class="tvshow-card">
        <div class="tvshow-header">
          ${htmlData.tvShowPoster ? `
          <div class="tvshow-poster">
            <img src="${htmlData.tvShowPoster}" alt="${htmlData.tvShowTitle} Poster" onerror="this.style.display='none'">
          </div>
          ` : ''}
          <div class="tvshow-details">
            <h2 class="tvshow-title">"${htmlData.tvShowTitle}"${htmlData.firstAirDate ? ` (${htmlData.firstAirDate.split('-')[0]})` : ''}</h2>
            <div class="tvshow-info">
              ${htmlData.tvShowRating ? `
              <div class="info-row">
                <span class="info-label">Rating:</span> ⭐ ${htmlData.tvShowRating}/10
              </div>
              ` : ''}
              ${htmlData.tvShowContentRating ? `
              <div class="info-row">
                <span class="info-label">Rated:</span> ${htmlData.tvShowContentRating}
              </div>
              ` : ''}
              ${htmlData.tvShowGenres && htmlData.tvShowGenres.length > 0 ? `
              <div class="info-row">
                <span class="info-label">Genres:</span> ${htmlData.tvShowGenres.join(', ')}
              </div>
              ` : ''}
            </div>
          </div>
        </div>

        ${htmlData.tvShowEpisodes ? `
        <div class="episodes-section">
          <strong>Requested Episodes:</strong>
          <div class="episodes-text">${Object.entries(htmlData.tvShowEpisodes)
            .map(([season, episodes]) => `Season ${season}: Episodes ${episodes.join(', ')}`)
            .join('\n')}</div>
        </div>
        ` : ''}

        ${htmlData.tvShowOverview ? `
        <div class="plot-section">
          <strong>Plot:</strong>
          <p class="plot-text">${htmlData.tvShowOverview.length > 250 ? htmlData.tvShowOverview.substring(0, 250) + '...' : htmlData.tvShowOverview}</p>
        </div>
        ` : ''}
      </div>

      ${htmlData.torrentAvailability ? this.getTorrentAvailabilityHtml(htmlData.torrentAvailability) : ''}

      <div class="status-section">
        <h3 class="status-title">✅ Request Status</h3>
        <p><strong>Status:</strong> <span class="status-badge">Wanted</span></p>
        <p><strong>Request ID:</strong> #${htmlData.requestId}</p>
        <p style="margin-bottom: 0;"><strong>Next Step:</strong> You'll receive another email when the episodes become available on Plex!</p>
      </div>

      <div class="footer">
        <p>Best regards,<br><strong>${escapeHtml(getServerNameSync())}</strong></p>
      </div>
    </div>
  </div>
</body>
</html>
    `.trim();

    return { subject, bodyText, bodyHtml };
  }

  private getTVShowAvailableTemplate(data: EmailData): EmailTemplate {
    const subject = `📺 "${data.tvShowTitle}" episodes are now available on Plex!`;

    // Build episode text
    const episodesText = data.tvShowEpisodes ?
      Object.entries(data.tvShowEpisodes)
        .map(([season, episodes]) => `Season ${season}: Episodes ${episodes.join(', ')}`)
        .join('\n')
      : 'Episodes';

    const bodyText = `
Hi ${data.toName || 'there'}!

Great news! The episodes of "${data.tvShowTitle}"${data.firstAirDate ? ` (${data.firstAirDate.split('-')[0]})` : ''} that you requested are now available on your Plex server.

Available episodes:
${episodesText}

You can start watching them right away!

Best regards,
${getServerNameSync()}
    `.trim();

    const htmlData = htmlSafeEmailData(data);
    const bodyHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>TV Show Episodes Available</title>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background: #f4f4f4; }
    .email-container { background: white; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
    .header { background: linear-gradient(135deg, #8b5cf6 0%, #a855f7 100%); color: white; padding: 30px 20px; text-align: center; }
    .header h1 { margin: 0; font-size: 28px; font-weight: 300; }
    .content { padding: 30px; }
    .tvshow-card { border: 1px solid #e0e0e0; border-radius: 8px; padding: 20px; margin: 20px 0; background: #fafafa; }
    .tvshow-header { display: flex; align-items: flex-start; gap: 15px; margin-bottom: 15px; }
    .tvshow-poster { flex-shrink: 0; padding: 15px; background: white; border-radius: 8px; }
    .tvshow-poster img { width: 96px; height: 144px; object-fit: cover; border-radius: 6px; }
    .tvshow-details { flex: 1; }
    .tvshow-title { font-size: 18px; font-weight: 600; color: #8b5cf6; margin: 0 0 8px 0; }
    .episodes-section { margin-top: 15px; padding-top: 15px; border-top: 1px solid #e0e0e0; }
    .episodes-text { font-size: 14px; line-height: 1.4; color: #555; margin: 5px 0 0 0; white-space: pre-line; }
    .cta-section { background: #f3f4f6; padding: 20px; border-radius: 8px; text-align: center; margin: 20px 0; }
    .cta-button { background: #8b5cf6; color: white; padding: 15px 30px; text-decoration: none; border-radius: 8px; display: inline-block; font-weight: bold; font-size: 1.1em; transition: background 0.3s; }
    .cta-button:hover { background: #7c3aed; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 0.9em; color: #666; text-align: center; }
    @media (max-width: 480px) {
      .tvshow-header { flex-direction: column; text-align: center; }
      .tvshow-poster img { width: 120px; height: 180px; }
    }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="header">
      <h1>📺 Episodes Now Available on Plex!</h1>
    </div>
    <div class="content">
      <p>Hi <strong>${htmlData.toName || 'there'}</strong>!</p>

      <p>Great news! The episodes you requested are now available and ready to watch on your Plex server.</p>

      <div class="tvshow-card">
        <div class="tvshow-header">
          ${htmlData.tvShowPoster ? `
          <div class="tvshow-poster">
            <img src="${htmlData.tvShowPoster}" alt="${htmlData.tvShowTitle} Poster" onerror="this.style.display='none'">
          </div>
          ` : ''}
          <div class="tvshow-details">
            <h2 class="tvshow-title">"${htmlData.tvShowTitle}"${htmlData.firstAirDate ? ` (${htmlData.firstAirDate.split('-')[0]})` : ''}</h2>
          </div>
        </div>

        ${htmlData.tvShowEpisodes ? `
        <div class="episodes-section">
          <strong>Available Episodes:</strong>
          <div class="episodes-text">${Object.entries(htmlData.tvShowEpisodes)
            .map(([season, episodes]) => `Season ${season}: Episodes ${episodes.join(', ')}`)
            .join('\n')}</div>
        </div>
        ` : ''}
      </div>

      ${htmlData.plexUrl ? `
      <div class="cta-section">
        <h3 style="margin-top: 0; color: #8b5cf6;">🎉 Ready to Watch!</h3>
        <p style="margin-bottom: 20px;">Your episodes are now available and ready to stream.</p>
        <a href="${htmlData.plexUrl}" class="cta-button">▶️ Watch Now on Plex</a>
      </div>
      ` : `
      <div class="cta-section">
        <h3 style="margin-top: 0; color: #8b5cf6;">🎉 Ready to Watch!</h3>
        <p style="margin-bottom: 0;">Your episodes are now available on your Plex server!</p>
      </div>
      `}

      <div class="footer">
        <p>Best regards,<br><strong>${escapeHtml(getServerNameSync())}</strong></p>
      </div>
    </div>
  </div>
</body>
</html>
    `.trim();

    return { subject, bodyText, bodyHtml };
  }

  private getAdminNewTVShowRequestTemplate(data: EmailData): EmailTemplate {
    const subject = `🔔 New TV show request: "${data.tvShowTitle}"`;

    // Build genre string
    const genreText = data.tvShowGenres && data.tvShowGenres.length > 0
      ? data.tvShowGenres.join(', ')
      : 'Not specified';

    // Build rating text
    const ratingText = data.tvShowRating
      ? `${data.tvShowRating}/10`
      : 'Not rated';

    // Build episodes text
    const episodesText = data.tvShowEpisodes ?
      Object.entries(data.tvShowEpisodes)
        .map(([season, episodes]) => `Season ${season}: Episodes ${episodes.join(', ')}`)
        .join('\n')
      : 'All episodes';

    const bodyText = `
Hi ${data.adminName || 'Admin'}!

A new TV show request has been submitted and needs your review.

Request details:
- TV Show: "${data.tvShowTitle}"${data.firstAirDate ? ` (${data.firstAirDate.split('-')[0]})` : ''}
- Requested by: ${data.requesterName} (${data.requesterEmail})
- Request ID: #${data.requestId}
- Rating: ${ratingText}
- Genres: ${genreText}
${data.tvShowContentRating ? `- Content Rating: ${data.tvShowContentRating}` : ''}

Requested Episodes:
${episodesText}

${data.torrentAvailability ? `
Torrent Availability:
${this.getTorrentAvailabilityText(data.torrentAvailability)}
` : ''}
${data.tvShowOverview ? `Plot: ${data.tvShowOverview}` : ''}

View and manage this request: ${getAppBaseUrlSync()}/tv/${data.tvShowId}

Best regards,
${getServerNameSync()}
    `.trim();

    const htmlData = htmlSafeEmailData(data);
    const bodyHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New TV Show Request</title>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background: #f4f4f4; }
    .email-container { background: white; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
    .header { background: linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%); color: white; padding: 30px 20px; text-align: center; }
    .header h1 { margin: 0; font-size: 28px; font-weight: 300; }
    .content { padding: 30px; }
    .urgent { background: #fff3cd; border: 1px solid #ffeaa7; color: #856404; padding: 15px; border-radius: 8px; margin: 20px 0; text-align: center; }
    .tvshow-card { border: 1px solid #e0e0e0; border-radius: 8px; padding: 20px; margin: 20px 0; background: #fafafa; }
    .tvshow-header { display: flex; align-items: flex-start; gap: 15px; margin-bottom: 15px; }
    .tvshow-poster { flex-shrink: 0; padding: 15px; background: white; border-radius: 8px; }
    .tvshow-poster img { width: 96px; height: 144px; object-fit: cover; border-radius: 6px; }
    .tvshow-details { flex: 1; }
    .tvshow-title { font-size: 18px; font-weight: 600; color: #8b5cf6; margin: 0 0 8px 0; }
    .tvshow-info { font-size: 14px; color: #666; margin-bottom: 10px; }
    .info-row { margin-bottom: 5px; }
    .info-label { font-weight: 600; display: inline-block; width: 60px; }
    .episodes-section { margin-top: 15px; padding-top: 15px; border-top: 1px solid #e0e0e0; }
    .episodes-text { font-size: 14px; line-height: 1.4; color: #555; margin: 5px 0 0 0; white-space: pre-line; }
    .plot-section { margin-top: 15px; padding-top: 15px; border-top: 1px solid #e0e0e0; }
    .plot-text { font-size: 14px; line-height: 1.4; color: #555; margin: 5px 0 0 0; }
    .request-details { background: #ffeaa7; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #8b5cf6; }
    .cta-section { text-align: center; margin: 20px 0; }
    .cta-button { background: #8b5cf6; color: white; padding: 15px 30px; text-decoration: none; border-radius: 8px; display: inline-block; font-weight: bold; font-size: 1.1em; transition: background 0.3s; }
    .cta-button:hover { background: #7c3aed; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 0.9em; color: #666; text-align: center; }
    @media (max-width: 480px) {
      .tvshow-header { flex-direction: column; text-align: center; }
      .tvshow-poster img { width: 120px; height: 180px; }
    }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="header">
      <h1>🔔 New TV Show Request</h1>
    </div>
    <div class="content">
      <p>Hi <strong>${htmlData.adminName || 'Admin'}</strong>!</p>

      <div class="urgent">
        <strong>⚡ Action Required:</strong> A new TV show request has been submitted and needs your review.
      </div>

      <div class="tvshow-card">
        <div class="tvshow-header">
          ${htmlData.tvShowPoster ? `
          <div class="tvshow-poster">
            <img src="${htmlData.tvShowPoster}" alt="${htmlData.tvShowTitle} Poster" onerror="this.style.display='none'">
          </div>
          ` : ''}
          <div class="tvshow-details">
            <h2 class="tvshow-title">"${htmlData.tvShowTitle}"${htmlData.firstAirDate ? ` (${htmlData.firstAirDate.split('-')[0]})` : ''}</h2>
            <div class="tvshow-info">
              ${htmlData.tvShowRating ? `
              <div class="info-row">
                <span class="info-label">Rating:</span> ⭐ ${htmlData.tvShowRating}/10
              </div>
              ` : ''}
              ${htmlData.tvShowContentRating ? `
              <div class="info-row">
                <span class="info-label">Rated:</span> ${htmlData.tvShowContentRating}
              </div>
              ` : ''}
              ${htmlData.tvShowGenres && htmlData.tvShowGenres.length > 0 ? `
              <div class="info-row">
                <span class="info-label">Genres:</span> ${htmlData.tvShowGenres.join(', ')}
              </div>
              ` : ''}
            </div>
          </div>
        </div>

        ${htmlData.tvShowEpisodes ? `
        <div class="episodes-section">
          <strong>Requested Episodes:</strong>
          <div class="episodes-text">${Object.entries(htmlData.tvShowEpisodes)
            .map(([season, episodes]) => `Season ${season}: Episodes ${episodes.join(', ')}`)
            .join('\n')}</div>
        </div>
        ` : ''}

        ${htmlData.tvShowOverview ? `
        <div class="plot-section">
          <strong>Plot:</strong>
          <p class="plot-text">${htmlData.tvShowOverview.length > 250 ? htmlData.tvShowOverview.substring(0, 250) + '...' : htmlData.tvShowOverview}</p>
        </div>
        ` : ''}
      </div>

      ${htmlData.torrentAvailability ? this.getTorrentAvailabilityHtml(htmlData.torrentAvailability) : ''}

      <div class="request-details">
        <h3 style="margin-top: 0; color: #8b5cf6;">📋 Request Information</h3>
        <p><strong>Requested by:</strong> ${htmlData.requesterName} (${htmlData.requesterEmail})</p>
        <p><strong>Request ID:</strong> #${htmlData.requestId}</p>
        <p style="margin-bottom: 0;"><strong>Status:</strong> Waiting for admin review</p>
      </div>

      <div class="cta-section">
        <a href="${getAppBaseUrlSync()}/tv/${htmlData.tvShowId}" class="cta-button">📋 Review & Manage Request</a>
      </div>

      <div class="footer">
        <p>Best regards,<br><strong>${escapeHtml(getServerNameSync())}</strong></p>
      </div>
    </div>
  </div>
</body>
</html>
    `.trim();

    return { subject, bodyText, bodyHtml };
  }

  // =============================================
  // UNIFIED MEDIA EMAIL NOTIFICATION METHODS
  // =============================================

  /**
   * Process email template with variable substitution
   * Supports both {variable} (legacy) and {{variable}} (Resend) syntax
   * The {{variable}} format is preferred for Resend template compatibility
   */
  private processEmailTemplate(template: string, variables: Record<string, string | number | undefined>): string {
    let processed = template;
    for (const [key, value] of Object.entries(variables)) {
      const replacement = value !== undefined && value !== null ? String(value) : '';

      // Replace {{variable}} format (Resend syntax - preferred)
      const doubleBracePlaceholder = `{{${key}}}`;
      processed = processed.replace(
        new RegExp(doubleBracePlaceholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
        replacement
      );

      // Replace {variable} format (legacy syntax - for backward compatibility)
      const singleBracePlaceholder = `{${key}}`;
      processed = processed.replace(
        new RegExp(singleBracePlaceholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
        replacement
      );
    }
    return processed;
  }

  /**
   * Build unified media email template variables from MediaEmailData
   * Converts media-specific data into template placeholders
   */
  private buildMediaEmailTemplateVariables(data: MediaEmailData): Record<string, string | number | undefined> {
    const isMovie = data.mediaType === 'movie';

    // Build mediaDetails string for TV shows
    let mediaDetails = '';
    if (!isMovie && data.episodeDetails) {
      mediaDetails = data.episodeDetails;
    } else if (!isMovie && data.seasonNumber && data.episodeNumbers && data.episodeNumbers.length > 0) {
      mediaDetails = `Season ${data.seasonNumber}: Episode${data.episodeNumbers.length > 1 ? 's' : ''} ${data.episodeNumbers.join(', ')}`;
    } else if (!isMovie && data.tvShowEpisodes) {
      mediaDetails = Object.entries(data.tvShowEpisodes)
        .map(([season, episodes]) => `Season ${season}: Episodes ${episodes.join(', ')}`)
        .join('\n');
    }

    // Format year with parentheses if present
    const mediaYearFormatted = data.mediaYear ? ` (${data.mediaYear})` : '';

    return {
      mediaTitle: data.mediaTitle,
      mediaType: isMovie ? 'Movie' : 'TV Show',
      mediaTypeLower: isMovie ? 'movie' : 'tv show',
      mediaYear: mediaYearFormatted,
      mediaYearRaw: data.mediaYear || '',
      mediaId: data.mediaId,
      requestId: data.requestId,
      mediaEmoji: isMovie ? '🎬' : '📺',
      mediaDetails: mediaDetails,
      toName: data.toName || 'there',
      requesterName: data.requesterName || 'Unknown',
      requesterEmail: data.requesterEmail || '',
      adminName: data.adminName || 'Admin',
      mediaPoster: data.mediaPoster || '',
      mediaOverview: data.mediaOverview || '',
      mediaRating: data.mediaRating || '',
      mediaGenres: data.mediaGenres?.join(', ') || '',
      mediaContentRating: data.mediaContentRating || '',
      // Visual elements for rich email templates
      mediaBackground: data.mediaBackground || '',
      mediaClearLogo: data.mediaClearLogo || '',
      mediaRuntime: data.mediaRuntime || '',
      plexUrl: data.plexUrl || '',
      appUrl: data.appUrl || '',
      serverName: getServerNameSync(),
      // Legacy placeholders for backward compatibility
      movieTitle: data.mediaTitle,
      movieYear: data.mediaYear || '',
      movieId: data.mediaId,
      tvShowTitle: data.mediaTitle,
      tvShowId: data.mediaId,
      firstAirDate: data.firstAirDate || ''
    };
  }

  /**
   * Get unified media email template from settings
   * Supports both movies and TV shows with dynamic placeholders
   */
  private async getMediaEmailTemplate(
    type: 'media_available' | 'media_request_ack' | 'admin_media_request',
    data: MediaEmailData
  ): Promise<EmailTemplate> {
    try {
      const [subjectSetting, bodyTextSetting, bodyHtmlSetting] = await Promise.all([
        settingsService.getSetting(`email_template_${type}_subject`),
        settingsService.getSetting(`email_template_${type}_body_text`),
        settingsService.getSetting(`email_template_${type}_body_html`)
      ]);

      const variables = this.buildMediaEmailTemplateVariables(data);

      // Process templates if they exist, otherwise use default templates
      let subject = subjectSetting?.value || '';
      let bodyText = bodyTextSetting?.value || '';
      let bodyHtml = bodyHtmlSetting?.value || '';

      // If templates are empty, fall back to default template methods
      const isMovie = data.mediaType === 'movie';
      if (!subject || !bodyText) {
        if (type === 'media_available') {
          const defaultTemplate = isMovie 
            ? this.getMovieAvailableTemplate(this.convertMediaEmailDataToEmailData(data))
            : this.getTVShowAvailableTemplate(this.convertMediaEmailDataToEmailData(data));
          return defaultTemplate;
        } else if (type === 'media_request_ack') {
          const defaultTemplate = isMovie
            ? this.getRequestAcknowledgmentTemplate(this.convertMediaEmailDataToEmailData(data))
            : this.getTVShowRequestAcknowledgmentTemplate(this.convertMediaEmailDataToEmailData(data));
          return defaultTemplate;
        } else if (type === 'admin_media_request') {
          const defaultTemplate = isMovie
            ? this.getAdminNewRequestTemplate(this.convertMediaEmailDataToEmailData(data))
            : this.getAdminNewTVShowRequestTemplate(this.convertMediaEmailDataToEmailData(data));
          return defaultTemplate;
        }
      }

      // Process templates with variables
      subject = this.processEmailTemplate(subject, variables);
      bodyText = this.processEmailTemplate(bodyText, variables);

      // If HTML template is provided, use it; otherwise generate from bodyText
      if (bodyHtml) {
        // SECURITY (F-8): HTML-escape free-text variable values before substituting
        // into the HTML body. URL fields are left raw so links aren't broken.
        const urlKeys = new Set(['mediaPoster', 'mediaBackground', 'mediaClearLogo', 'plexUrl', 'appUrl']);
        const htmlVariables: Record<string, string | number | undefined> = {};
        for (const [k, v] of Object.entries(variables)) {
          htmlVariables[k] = urlKeys.has(k) || typeof v !== 'string' ? v : escapeHtml(v);
        }
        bodyHtml = this.processEmailTemplate(bodyHtml, htmlVariables);
      } else {
        // Generate simple HTML from bodyText (preserve line breaks)
        bodyHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; }
    .content { background: #f9f9f9; padding: 30px; border-radius: 8px; }
    .footer { margin-top: 20px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 0.9em; color: #666; }
  </style>
</head>
<body>
  <div class="content">
    ${bodyText.replace(/\n/g, '<br>')}
    <div class="footer">
      <p>Best regards,<br><strong>${escapeHtml(getServerNameSync())}</strong></p>
    </div>
  </div>
</body>
</html>
        `.trim();
      }

      return { subject, bodyText, bodyHtml };
    } catch (error) {
      this.logger.error(`Failed to get media email template for ${type}:`, error);
      // Fallback to default template
      const isMovie = data.mediaType === 'movie';
      const emailData = this.convertMediaEmailDataToEmailData(data);
      if (type === 'media_available') {
        return isMovie 
          ? this.getMovieAvailableTemplate(emailData)
          : this.getTVShowAvailableTemplate(emailData);
      } else if (type === 'media_request_ack') {
        return isMovie
          ? this.getRequestAcknowledgmentTemplate(emailData)
          : this.getTVShowRequestAcknowledgmentTemplate(emailData);
      } else {
        return isMovie
          ? this.getAdminNewRequestTemplate(emailData)
          : this.getAdminNewTVShowRequestTemplate(emailData);
      }
    }
  }

  /**
   * Convert EmailData to MediaEmailData for use with unified methods
   */
  private convertEmailDataToMediaEmailData(dataIn: EmailData): MediaEmailData | null {
    // The `firstAirDate?.split('-')` below is where a Date-valued field threw
    // and killed every TV availability notification. Normalize on the way in so
    // this funnel — shared by the movie and TV unified-template paths — cannot
    // be broken by a caller that hands over a raw query-row value again.
    const data = normalizeEmailDates(dataIn);

    // Determine if it's a movie or TV show
    const isMovie = !!data.movieTitle;
    const isTVShow = !!data.tvShowTitle;

    if (!isMovie && !isTVShow) {
      return null; // Can't determine media type
    }

    return {
      mediaTitle: isMovie ? data.movieTitle! : data.tvShowTitle!,
      mediaType: isMovie ? 'movie' : 'tvshow',
      mediaYear: isMovie ? data.movieYear : data.firstAirDate?.split('-')[0],
      mediaId: isMovie ? data.movieId! : data.tvShowId!,
      requestId: data.requestId!,
      toEmail: data.toEmail,
      toName: data.toName,
      toUserId: data.toUserId,
      toUsername: data.toUsername,
      mediaPoster: isMovie ? data.moviePoster : data.tvShowPoster,
      mediaOverview: isMovie ? data.movieOverview : data.tvShowOverview,
      mediaRating: isMovie ? data.movieRating : data.tvShowRating,
      mediaGenres: isMovie ? data.movieGenres : data.tvShowGenres,
      mediaContentRating: isMovie ? data.movieContentRating : data.tvShowContentRating,
      // Rich email template images (same as app displays)
      mediaBackground: isMovie ? data.movieBackground : data.tvShowBackground,
      mediaClearLogo: isMovie ? data.movieClearLogo : data.tvShowClearLogo,
      // TV show specific fields
      seasonNumber: data.seasonNumber,
      episodeNumbers: data.episodeNumbers,
      episodeDetails: data.episodeDetails,
      tvShowEpisodes: data.tvShowEpisodes,
      firstAirDate: data.firstAirDate,
      plexUrl: data.plexUrl,
      appUrl: data.appUrl,
      requesterName: data.requesterName,
      requesterEmail: data.requesterEmail,
      adminName: data.adminName,
      torrentAvailability: data.torrentAvailability
    };
  }

  /**
   * Convert MediaEmailData to EmailData for use with existing template methods
   */
  private convertMediaEmailDataToEmailData(data: MediaEmailData): EmailData {
    const isMovie = data.mediaType === 'movie';
    return {
      toEmail: data.toEmail,
      toName: data.toName,
      toUserId: data.toUserId,
      toUsername: data.toUsername,
      requestId: data.requestId,
      movieId: isMovie ? data.mediaId : undefined,
      movieTitle: isMovie ? data.mediaTitle : undefined,
      movieYear: isMovie ? data.mediaYear : undefined,
      movieOverview: isMovie ? data.mediaOverview : undefined,
      moviePoster: isMovie ? data.mediaPoster : undefined,
      movieRating: isMovie ? data.mediaRating : undefined,
      movieGenres: isMovie ? data.mediaGenres : undefined,
      movieContentRating: isMovie ? data.mediaContentRating : undefined,
      tvShowId: !isMovie ? data.mediaId : undefined,
      tvShowTitle: !isMovie ? data.mediaTitle : undefined,
      tvShowOverview: !isMovie ? data.mediaOverview : undefined,
      tvShowPoster: !isMovie ? data.mediaPoster : undefined,
      tvShowRating: !isMovie ? data.mediaRating : undefined,
      tvShowGenres: !isMovie ? data.mediaGenres : undefined,
      tvShowContentRating: !isMovie ? data.mediaContentRating : undefined,
      tvShowSeasons: !isMovie ? data.seasonNumber ? [data.seasonNumber] : undefined : undefined,
      tvShowEpisodes: !isMovie ? data.tvShowEpisodes : undefined,
      firstAirDate: !isMovie ? data.firstAirDate : undefined,
      plexUrl: data.plexUrl,
      appUrl: data.appUrl,
      adminName: data.adminName,
      requesterName: data.requesterName,
      requesterEmail: data.requesterEmail,
      torrentAvailability: data.torrentAvailability
    };
  }

  /**
   * Send unified media available email notification
   * Works for both movies and TV shows using unified templates
   */
  async sendMediaAvailableEmail(data: MediaEmailData): Promise<void> {
    // Server-wide switch for this event (Settings › Notifications › What gets sent)
    if (!(await isNotificationEventEnabled('email', 'media_available'))) {
      this.logger.serviceDebug('email', 'Skipping email_on_media_available email: turned off in notification settings');
      return;
    }
    // Check if user wants email notifications for media available
    if (data.toUserId && data.toUsername) {
      const userWantsEmail = await this.isUserEmailNotificationEnabled(
        data.toUsername,
        data.toUserId,
        'email_on_media_available' // Use unified preference
      );

      if (!userWantsEmail) {
        this.logger.serviceDebug('email', `Skipping media available email for ${data.toUsername} - email notifications disabled`);
        return;
      }
    }

    const useImmediate = await this.isImmediateDelivery('movie_available');
    if (useImmediate) {
      await this.sendMediaAvailableEmailImmediate(data);
    } else {
      await this.queueMediaAvailableEmail(data);
    }
  }

  /**
   * Send unified media available email immediately
   */
  async sendMediaAvailableEmailImmediate(data: MediaEmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate media available email');
        return;
      }

      // Try to get direct Plex URL
      let plexUrl = data.plexUrl;
      if (data.mediaTitle) {
        try {
          const directUrl = data.mediaType === 'movie'
            ? await plexSearchService.getMovieDirectUrl(data.mediaTitle, data.mediaYear)
            : await plexSearchService.getTVShowDirectUrl(data.mediaTitle, data.firstAirDate?.split('-')[0]);
          if (directUrl) {
            plexUrl = directUrl;
            this.logger.serviceDebug('email', `Using direct Plex URL for "${data.mediaTitle}": ${directUrl}`);
          }
        } catch (error) {
          this.logger.serviceDebug('email', `Error getting direct Plex URL for "${data.mediaTitle}":`, error);
        }
      }

      const dataWithDirectUrl = { ...data, plexUrl };

      // Get app URL for React Email templates
      const appUrlSetting = await settingsService.getSetting('email_app_url');
      const rawAppUrl = appUrlSetting?.value || process.env.APP_URL || defaultAppUrl();
      const appUrl = stripTrailingSlashes(rawAppUrl); // Remove trailing slashes

      // Check if we should use React Email (Resend provider)
      let result: EmailSendResult;
      if (await this.isResendActive()) {
        // Use React Email with Resend
        const isMovie = data.mediaType === 'movie';
        const subject = `${isMovie ? '🎬' : '📺'} "${data.mediaTitle}" is ready to watch on Plex`;
        const props = this.convertToMediaAvailableProps(dataWithDirectUrl, appUrl, plexUrl || appUrl);
        result = await resendEmailProvider.sendMediaAvailableEmail(
          data.toEmail,
          data.toName || 'there',
          subject,
          props
        );
      } else {
        // Use SMTP with HTML template
        const template = await this.getMediaEmailTemplate('media_available', dataWithDirectUrl);
        result = await this.sendViaProvider({
          to: data.toEmail,
          toName: data.toName,
          subject: template.subject,
          bodyText: template.bodyText,
          bodyHtml: template.bodyHtml,
          requestId: data.requestId,
        });
      }

      if (!result.success) {
        // Check if error is retryable - if so, queue for retry
        if (result.error?.retryable) {
          this.logger.warn(`Retryable error sending media available email, queueing for retry: ${result.error.message}`);
          await this.queueMediaAvailableEmail(data);
          return;
        }
        // Non-retryable error - log and don't retry
        this.logger.error(`Non-retryable error sending media available email: ${result.error?.message}`);
        throw new Error(result.error?.message || 'Unknown email error');
      }

      this.logger.info(`Sent immediate ${data.mediaType} available email to ${data.toEmail}: "${data.mediaTitle}"`);

      // Log audit event
      try {
        await auditLogService.logEvent(
          null,
          'notification_sent',
          {
            notification_type: `email_${data.mediaType}_available`,
            recipient_email: data.toEmail,
            recipient_name: data.toName || null,
            recipient_user_id: data.toUserId || null,
            media_title: data.mediaTitle,
            media_year: data.mediaYear || null,
            request_id: data.requestId,
            plex_url: plexUrl || null
          },
          data.toUserId || undefined
        );
      } catch (auditError) {
        this.logger.error('Failed to log audit event for media available email:', auditError);
      }
    } catch (error) {
      this.logger.error('Error sending immediate media available email:', error);
      // Fall back to queueing if immediate send fails
      this.logger.serviceDebug('email', 'Falling back to queued email...');
      await this.queueMediaAvailableEmail(data);
    }
  }

  /**
   * Queue unified media available email
   */
  async queueMediaAvailableEmail(data: MediaEmailData): Promise<void> {
    try {
      const template = await this.getMediaEmailTemplate('media_available', data);
      
      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued ${data.mediaType} available email for ${data.toEmail}: "${data.mediaTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing media available email:', error);
      throw error;
    }
  }

  /**
   * Send unified media request acknowledgment email notification
   * Works for both movies and TV shows
   */
  async sendMediaRequestAcknowledgmentEmail(data: MediaEmailData): Promise<void> {
    // Check if user wants email notifications for request acknowledgment
    // Server-wide switch for this event (Settings › Notifications › What gets sent)
    if (!(await isNotificationEventEnabled('email', EMAIL_PREFERENCE_EVENT['email_on_my_requests']))) {
      this.logger.serviceDebug('email', 'Skipping email_on_my_requests email: turned off in notification settings');
      return;
    }
    if (data.toUserId && data.toUsername) {
      const userWantsEmail = await this.isUserEmailNotificationEnabled(
        data.toUsername,
        data.toUserId,
        'email_on_my_requests'
      );

      if (!userWantsEmail) {
        this.logger.serviceDebug('email', `Skipping media request acknowledgment email for ${data.toUsername} - email notifications disabled`);
        return;
      }
    }

    const useImmediate = await this.isImmediateDelivery('user_request');
    if (useImmediate) {
      await this.sendMediaRequestAcknowledgmentEmailImmediate(data);
    } else {
      await this.queueMediaRequestAcknowledgmentEmail(data);
    }
  }

  /**
   * Send unified media request acknowledgment email immediately
   */
  async sendMediaRequestAcknowledgmentEmailImmediate(data: MediaEmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate media request acknowledgment email');
        return;
      }

      // Get app URL for React Email templates
      const appUrlSetting = await settingsService.getSetting('email_app_url');
      const rawAppUrl = appUrlSetting?.value || process.env.APP_URL || defaultAppUrl();
      const appUrl = stripTrailingSlashes(rawAppUrl); // Remove trailing slashes

      // Check if we should use React Email (Resend provider)
      let result: EmailSendResult;
      if (await this.isResendActive()) {
        // Use React Email with Resend
        const isMovie = data.mediaType === 'movie';
        const subject = `${isMovie ? '🎬' : '📺'} Request received: "${data.mediaTitle}"`;
        const props = this.convertToRequestAckProps(data, appUrl);
        result = await resendEmailProvider.sendRequestAckEmail(
          data.toEmail,
          data.toName || 'there',
          subject,
          props
        );
      } else {
        // Use SMTP with HTML template
        const template = await this.getMediaEmailTemplate('media_request_ack', data);
        result = await this.sendViaProvider({
          to: data.toEmail,
          toName: data.toName,
          subject: template.subject,
          bodyText: template.bodyText,
          bodyHtml: template.bodyHtml,
          requestId: data.requestId,
        });
      }

      if (!result.success) {
        if (result.error?.retryable) {
          this.logger.warn(`Retryable error sending request acknowledgment email, queueing for retry: ${result.error.message}`);
          await this.queueMediaRequestAcknowledgmentEmail(data);
          return;
        }
        this.logger.error(`Non-retryable error sending request acknowledgment email: ${result.error?.message}`);
        throw new Error(result.error?.message || 'Unknown email error');
      }

      this.logger.info(`Sent immediate ${data.mediaType} request acknowledgment email to ${data.toEmail}: "${data.mediaTitle}"`);
    } catch (error) {
      this.logger.error('Error sending immediate media request acknowledgment email:', error);
      // Fall back to queueing if immediate send fails
      this.logger.serviceDebug('email', 'Falling back to queued email...');
      await this.queueMediaRequestAcknowledgmentEmail(data);
    }
  }

  /**
   * Queue unified media request acknowledgment email
   */
  async queueMediaRequestAcknowledgmentEmail(data: MediaEmailData): Promise<void> {
    try {
      const template = await this.getMediaEmailTemplate('media_request_ack', data);
      
      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued ${data.mediaType} request acknowledgment email for ${data.toEmail}: "${data.mediaTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing media request acknowledgment email:', error);
      throw error;
    }
  }

  /**
   * Send unified admin new media request email notification
   * Works for both movies and TV shows
   */
  async sendAdminNewMediaRequestEmail(data: MediaEmailData): Promise<void> {
    // Check if admin wants email notifications for new requests
    // Server-wide switch for this event (Settings › Notifications › What gets sent)
    if (!(await isNotificationEventEnabled('email', EMAIL_PREFERENCE_EVENT['email_on_new_requests']))) {
      this.logger.serviceDebug('email', 'Skipping email_on_new_requests email: turned off in notification settings');
      return;
    }
    if (data.toUserId && data.toUsername) {
      const adminWantsEmail = await this.isUserEmailNotificationEnabled(
        data.toUsername,
        data.toUserId,
        'email_on_new_requests'
      );
      
      if (!adminWantsEmail) {
        this.logger.serviceDebug('email', `Skipping admin new media request email for ${data.toUsername} - email notifications disabled`);
        return;
      }
    }

    const useImmediate = await this.isImmediateDelivery('admin_request');
    if (useImmediate) {
      await this.sendAdminNewMediaRequestEmailImmediate(data);
    } else {
      await this.queueAdminNewMediaRequestEmail(data);
    }
  }

  /**
   * Send unified admin new media request email immediately
   */
  async sendAdminNewMediaRequestEmailImmediate(data: MediaEmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate admin new media request email');
        return;
      }

      // Get app URL for React Email templates
      const appUrlSetting = await settingsService.getSetting('email_app_url');
      const rawAppUrl = appUrlSetting?.value || process.env.APP_URL || defaultAppUrl();
      const appUrl = stripTrailingSlashes(rawAppUrl); // Remove trailing slashes

      // Check if we should use React Email (Resend provider)
      let result: EmailSendResult;
      if (await this.isResendActive()) {
        // Use React Email with Resend
        const isMovie = data.mediaType === 'movie';
        const subject = `${isMovie ? '🎬' : '📺'} New ${isMovie ? 'Movie' : 'TV Show'} Request: "${data.mediaTitle}"`;
        const props = this.convertToAdminRequestProps(
          data,
          appUrl,
          data.adminName || data.toName || 'Admin',
          data.requesterName || 'Unknown User',
          data.requesterEmail || 'unknown@email.com'
        );
        result = await resendEmailProvider.sendAdminRequestEmail(
          data.toEmail,
          data.toName || 'Admin',
          subject,
          props
        );
      } else {
        // Use SMTP with HTML template
        const template = await this.getMediaEmailTemplate('admin_media_request', data);
        result = await this.sendViaProvider({
          to: data.toEmail,
          toName: data.toName,
          subject: template.subject,
          bodyText: template.bodyText,
          bodyHtml: template.bodyHtml,
          requestId: data.requestId,
        });
      }

      if (!result.success) {
        if (result.error?.retryable) {
          this.logger.warn(`Retryable error sending admin new request email, queueing for retry: ${result.error.message}`);
          await this.queueAdminNewMediaRequestEmail(data);
          return;
        }
        this.logger.error(`Non-retryable error sending admin new request email: ${result.error?.message}`);
        throw new Error(result.error?.message || 'Unknown email error');
      }

      this.logger.info(`Sent immediate admin new ${data.mediaType} request email to ${data.toEmail}: "${data.mediaTitle}"`);
    } catch (error) {
      this.logger.error('Error sending immediate admin new media request email:', error);
      // Fall back to queueing if immediate send fails
      this.logger.serviceDebug('email', 'Falling back to queued email...');
      await this.queueAdminNewMediaRequestEmail(data);
    }
  }

  /**
   * Queue unified admin new media request email
   */
  async queueAdminNewMediaRequestEmail(data: MediaEmailData): Promise<void> {
    try {
      const template = await this.getMediaEmailTemplate('admin_media_request', data);
      
      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued admin new ${data.mediaType} request email for ${data.toEmail}: "${data.mediaTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing admin new media request email:', error);
      throw error;
    }
  }

  async queueMovieAvailableEmail(data: EmailData): Promise<void> {
    try {
      const template = this.getMovieAvailableTemplate(data);
      
      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued movie available email for ${data.toEmail}: "${data.movieTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing movie available email:', error);
      throw error;
    }
  }

  /**
   * Send admin torrent available notification email (respects delivery method preference and user preferences)
   */
  async sendAdminTorrentAvailableEmail(data: EmailData): Promise<void> {
    // Check if admin wants email notifications for torrent available
    // Server-wide switch for this event (Settings › Notifications › What gets sent)
    if (!(await isNotificationEventEnabled('email', EMAIL_PREFERENCE_EVENT['email_on_torrent_available']))) {
      this.logger.serviceDebug('email', 'Skipping email_on_torrent_available email: turned off in notification settings');
      return;
    }
    if (data.toUserId && data.toUsername) {
      const adminWantsEmail = await this.isUserEmailNotificationEnabled(
        data.toUsername, 
        data.toUserId, 
        'email_on_torrent_available'
      );
      
      if (!adminWantsEmail) {
        this.logger.serviceDebug('email', `Skipping admin torrent available email for ${data.toUsername} - email notifications disabled`);
        return;
      }
    }

    // For torrent available emails, always use immediate delivery since they're time-sensitive
    await this.sendAdminTorrentAvailableEmailImmediate(data);
  }

  async sendAdminTorrentAvailableEmailImmediate(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate admin torrent available email');
        return;
      }

      // Convert EmailData to unified media format for template
      const mediaTitle = data.mediaTitle || data.movieTitle || 'Unknown';
      const mediaType: 'movie' | 'tvshow' = data.mediaType || (data.movieTitle ? 'movie' : 'tvshow');
      const mediaYear = data.mediaYear || data.movieYear;

      // Build media details for TV shows
      let mediaDetails = '';
      if (mediaType === 'tvshow' && data.episodeDetails) {
        mediaDetails = data.episodeDetails;
      } else if (mediaType === 'tvshow' && data.seasonNumber && data.episodeNumbers && data.episodeNumbers.length > 0) {
        mediaDetails = `Season ${data.seasonNumber}: Episode${data.episodeNumbers.length > 1 ? 's' : ''} ${data.episodeNumbers.join(', ')}`;
      }

      // Get app URL for React Email templates
      const appUrlSetting = await settingsService.getSetting('email_app_url');
      const rawAppUrl = appUrlSetting?.value || process.env.APP_URL || defaultAppUrl();
      const appUrl = stripTrailingSlashes(rawAppUrl); // Remove trailing slashes

      // Check if we should use React Email (Resend provider)
      let result: EmailSendResult;
      if (await this.isResendActive()) {
        // Use React Email with Resend
        const isMovie = mediaType === 'movie';
        const subject = `${isMovie ? '🎬' : '📺'} Torrents now available for "${mediaTitle}" - Admin Action Required`;

        // Get additional media data from database if available (for rich email templates)
        let mediaOverview: string | undefined;
        let mediaGenres: string | undefined;
        let mediaBackground: string | undefined;
        let mediaClearLogo: string | undefined;

        try {
          // Reads only columns that are actually written. This query used to select
          // r.genres, r.background_url and r.clear_logo_url — none of which is
          // written anywhere, so this email's genre line, background and clearLogo
          // had always been blank. Genres come from the genre_ids that the request
          // INSERT does populate; artwork comes from the fanart cache that
          // fanartService fills, which is the same source the availability email uses.
          const requestResult = await pool.query(`
            SELECT
              r.overview,
              r.genre_ids,
              mic.background_url,
              mic.clearlogo_url
            FROM requests r
            LEFT JOIN media_image_cache mic
              ON mic.tmdb_id = r.tmdb_id
             AND mic.media_type = CASE
                   WHEN r.content_type = 'episode' THEN 'tv'
                   ELSE 'movie'
                 END
            WHERE r.id = $1
          `, [data.requestId]);

          if (requestResult.rows.length > 0) {
            const row = requestResult.rows[0];
            mediaOverview = row.overview;
            const genreNames = getGenreNames(row.genre_ids);
            mediaGenres = genreNames.length > 0 ? genreNames.join(', ') : undefined;
            mediaBackground = row.background_url ?? undefined;
            mediaClearLogo = row.clearlogo_url ?? undefined;
          }
        } catch {
          this.logger.serviceDebug('email', 'Could not fetch additional media data for torrent email, using minimal data');
        }

        const props = this.convertToTorrentAvailableAdminProps(
          {
            mediaTitle,
            mediaType,
            mediaYear,
            mediaId: data.mediaId,
            requestId: data.requestId!,
            mediaOverview,
            mediaGenres,
            mediaDetails,
            mediaBackground,
            mediaClearLogo,
            torrentCount: data.torrentAvailability?.count || 0,
            bestQuality: data.torrentAvailability?.bestQuality,
            bestSeeders: data.torrentAvailability?.bestSeeders,
            healthScore: data.torrentAvailability?.healthScore,
          },
          appUrl,
          data.toName || 'Admin',
          data.requesterName || data.adminName || 'Unknown User',
          data.requesterEmail || data.toEmail
        );

        result = await resendEmailProvider.sendTorrentAvailableAdminEmail(
          data.toEmail,
          data.toName || 'Admin',
          subject,
          props
        );
      } else {
        // Use SMTP with HTML template (fallback)
        const templateData = {
          mediaTitle,
          mediaType,
          mediaYear,
          requestId: data.requestId!,
          requesterName: data.requesterName || data.adminName || 'Unknown',
          requesterEmail: data.requesterEmail || data.toEmail,
          torrentCount: data.torrentAvailability?.count || 0,
          bestQuality: data.torrentAvailability?.bestQuality,
          bestSeeders: data.torrentAvailability?.bestSeeders,
          healthScore: data.torrentAvailability?.healthScore,
          mediaDetails
        };

        const template = this.getTorrentAvailableAdminTemplate(templateData);
        const transporter = await this.getTransporter();
        const fromAddress = await settingsService.getSetting('email_from_address');

        await transporter.sendMail({
          from: fromAddress?.value || 'noreply@plexrequest.app',
          to: data.toEmail,
          subject: template.subject,
          text: template.bodyText,
          html: template.bodyHtml,
        });

        result = { success: true };
      }

      if (!result.success) {
        this.logger.error(`Failed to send torrent available email: ${result.error?.message}`);
        throw new Error(result.error?.message || 'Unknown email error');
      }

      this.logger.info(`Sent admin torrent available email to ${data.toEmail}: "${mediaTitle}"`);

      // Log audit event for notification sent
      try {
        await auditLogService.logEvent(
          null,
          'notification_sent',
          {
            notification_type: 'email_admin_torrent_available',
            recipient_email: data.toEmail,
            recipient_name: data.toName || null,
            recipient_user_id: data.toUserId || null,
            media_title: mediaTitle,
            media_type: mediaType,
            media_year: mediaYear || null,
            movie_title: mediaTitle, // Legacy field for backward compatibility
            movie_year: mediaYear || null,
            request_id: data.requestId || null,
            torrent_count: data.torrentAvailability?.count || null,
            torrent_quality: data.torrentAvailability?.bestQuality || null
          },
          data.toUserId || undefined
        );
      } catch (auditError) {
        this.logger.error('Failed to log audit event for admin torrent available email:', auditError);
      }
    } catch (error) {
      this.logger.error('Failed to send admin torrent available email:', error);
      throw error;
    }
  }

  async queueTorrentAvailableAdminEmail(data: {
    mediaTitle: string;
    mediaType: 'movie' | 'tvshow';
    mediaYear?: string;
    requestId: number | string;
    requesterName: string;
    requesterEmail: string;
    torrentCount: number;
    bestQuality?: string | null;
    bestSeeders?: number;
    healthScore?: number;
    mediaDetails?: string;
    // Legacy fields for backward compatibility
    movieTitle?: string;
    movieYear?: string;
  }): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }
      
      // Convert to unified format if legacy fields are provided
      const templateData = {
        mediaTitle: data.mediaTitle || data.movieTitle || 'Unknown',
        mediaType: data.mediaType || (data.movieTitle ? 'movie' : 'tvshow'),
        mediaYear: data.mediaYear || data.movieYear,
        requestId: data.requestId,
        requesterName: data.requesterName,
        requesterEmail: data.requesterEmail,
        torrentCount: data.torrentCount,
        bestQuality: data.bestQuality,
        bestSeeders: data.bestSeeders,
        healthScore: data.healthScore,
        mediaDetails: data.mediaDetails
      };
      
      const template = this.getTorrentAvailableAdminTemplate(templateData);
      
      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        'admin@plexrequest.app', // Admin email - should be configurable
        'Admin',
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued torrent available admin email for "${templateData.mediaTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing torrent available admin email:', error);
      throw error;
    }
  }

  async queueRequestAcknowledgmentEmail(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }
      
      const template = this.getRequestAcknowledgmentTemplate(data);
      
      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued request acknowledgment email for ${data.toEmail}: "${data.movieTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing request acknowledgment email:', error);
      throw error;
    }
  }

  async queueMovieAvailableWithLinkEmail(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }
      
      // Try to get direct Plex movie URL
      let plexUrl = data.plexUrl;
      if (data.movieTitle) {
        try {
          const directUrl = await plexSearchService.getMovieDirectUrl(data.movieTitle, data.movieYear);
          if (directUrl) {
            plexUrl = directUrl;
            this.logger.serviceDebug('email', `Using direct Plex URL for "${data.movieTitle}": ${directUrl}`);
          } else {
            this.logger.serviceDebug('email', `Could not generate direct Plex URL for "${data.movieTitle}", using fallback`);
          }
        } catch (error) {
          this.logger.serviceDebug('email', `Error getting direct Plex URL for "${data.movieTitle}":`, error);
        }
      }
      
      const dataWithDirectUrl = { ...data, plexUrl };
      const template = this.getMovieAvailableWithLinkTemplate(dataWithDirectUrl);
      
      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued movie available with link email for ${data.toEmail}: "${data.movieTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing movie available with link email:', error);
      throw error;
    }
  }

  async queueAdminNewRequestEmail(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }
      
      const template = this.getAdminNewRequestTemplate(data);
      
      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued admin new request email for ${data.toEmail}: "${data.movieTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing admin new request email:', error);
      throw error;
    }
  }

  async processPendingEmails(): Promise<void> {
    try {
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping email processing');
        return;
      }

      const result = await pool.query(`
        SELECT id, to_email, to_name, subject, body_text, body_html, request_id, attempts
        FROM email_queue
        WHERE status = 'pending' AND attempts < 3
        ORDER BY created_at ASC
        LIMIT 10
      `);

      if (result.rows.length === 0) {
        this.logger.serviceDebug('email', 'No pending emails to process');
        return;
      }

      const transporter = await this.getTransporter();
      const config = await settingsService.getEmailConfig();

      let sentCount = 0;
      let errorCount = 0;

      for (const email of result.rows) {
        try {
          await transporter.sendMail({
            from: `"${config.fromName}" <${config.fromAddress}>`,
            to: email.to_name ? `"${email.to_name}" <${email.to_email}>` : email.to_email,
            subject: email.subject,
            text: email.body_text,
            html: email.body_html,
          });

          // Mark as sent
          await pool.query(`
            UPDATE email_queue
            SET status = 'sent', sent_at = CURRENT_TIMESTAMP
            WHERE id = $1
          `, [email.id]);

          sentCount++;

          // Log audit event for notification sent
          try {
            await auditLogService.logEvent(
              null,
              'notification_sent',
              {
                notification_type: 'email_queued',
                recipient_email: email.to_email,
                recipient_name: email.to_name || null,
                subject: email.subject,
                request_id: email.request_id || null
              }
            );
          } catch (auditError) {
            this.logger.error('Failed to log audit event for queued email:', auditError);
          }

        } catch (error) {
          errorCount++;
          this.logger.serviceDebug('email', `Failed to send email to ${email.to_email}: ${error instanceof Error ? error.message : 'Unknown error'}`);

          // Update attempt count and error
          await pool.query(`
            UPDATE email_queue
            SET attempts = attempts + 1,
                last_attempt_at = CURRENT_TIMESTAMP,
                error_message = $2,
                status = CASE WHEN attempts + 1 >= 3 THEN 'failed' ELSE 'pending' END
            WHERE id = $1
          `, [email.id, error instanceof Error ? error.message : 'Unknown error']);
        }
      }

      // Batch summary logging
      const summary = [`processed ${result.rows.length} emails`];
      if (sentCount > 0) summary.push(`${sentCount} sent`);
      if (errorCount > 0) summary.push(`${errorCount} errors`);
      this.logger.batch('Email queue processing completed', result.rows.length, summary.join(', '));

    } catch (error) {
      this.logger.error('Error processing pending emails:', error);
    }
  }

  async getQueueStats(): Promise<{
    pending: number;
    sent: number;
    failed: number;
  }> {
    try {
      const result = await pool.query(`
        SELECT 
          COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
          COUNT(CASE WHEN status = 'sent' THEN 1 END) as sent,
          COUNT(CASE WHEN status = 'failed' THEN 1 END) as failed
        FROM email_queue
        WHERE created_at > CURRENT_TIMESTAMP - INTERVAL '7 days'
      `);

      return result.rows[0];
    } catch (error) {
      this.logger.error('Error getting email queue stats:', error);
      return { pending: 0, sent: 0, failed: 0 };
    }
  }

  async cleanupOldEmails(daysOld: number = 30): Promise<number> {
    try {
      const result = await pool.query(`
        DELETE FROM email_queue 
        WHERE created_at < CURRENT_TIMESTAMP - INTERVAL '${daysOld} days'
        AND status IN ('sent', 'failed')
      `);

      this.logger.info(`Cleaned up ${result.rowCount} old email records`);
      return result.rowCount || 0;
    } catch (error) {
      this.logger.error('Error cleaning up old emails:', error);
      return 0;
    }
  }

  /**
   * Plain email to every admin with an address, for a health alert that
   * can't be delivered by push because push itself is what broke (PLX-240).
   * Skipped when email is off or not set up. Never throws.
   */
  async sendAdminHealthEmail(data: { subject: string; text: string }): Promise<number> {
    try {
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true' || !await this.isConfigured()) return 0;
      const admins = await pool.query(
        `SELECT email, username FROM users WHERE is_admin = true AND email IS NOT NULL AND email <> ''`
      );
      const escape = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      let sent = 0;
      for (const admin of admins.rows as Array<{ email: string; username: string }>) {
        const result = await this.sendViaProvider({
          to: admin.email,
          toName: admin.username,
          subject: data.subject,
          bodyText: data.text,
          bodyHtml: `<p>${escape(data.text).replace(/\n/g, '<br>')}</p>`,
        }).catch(() => ({ success: false }));
        if (result.success) sent++;
      }
      return sent;
    } catch (error) {
      this.logger.error('Failed to email admins a health alert:', error);
      return 0;
    }
  }

  async sendTestEmail(toEmail: string, toName?: string): Promise<{ success: boolean; message: string; details?: unknown }> {
    try {
      const provider = await getActiveProvider();

      // Check if email is configured
      if (!await this.isConfigured()) {
        return {
          success: false,
          message: `Email is not properly configured. Please check your ${provider.name.toUpperCase()} settings.`
        };
      }

      // Test connection first
      if (!await this.testConnection()) {
        return {
          success: false,
          message: `${provider.name.toUpperCase()} connection test failed. Please verify your configuration.`
        };
      }

      const appUrlSetting = await settingsService.getSetting('email_app_url');
      const rawAppUrl = appUrlSetting?.value || process.env.APP_URL || defaultAppUrl();
      const appUrl = stripTrailingSlashes(rawAppUrl); // Remove trailing slashes

      // Sample movie data for testing all email templates
      const sampleMovieData = {
        toEmail,
        toName: toName || 'Test User',
        requestId: 12345,
        movieTitle: 'The Matrix',
        movieYear: '1999',
        movieOverview: 'A computer programmer is led to fight an underground war against powerful computers who have constructed his entire reality with a system called the Matrix.',
        moviePoster: posterUrl('/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg', 'w300'),
        movieRating: 8.7,
        movieGenres: ['Action', 'Science Fiction'],
        movieContentRating: 'R',
        // Fallback only — overridden below with the real Plex deep link when
        // one resolves. `appUrl` already ends in the app's base path, so don't
        // append another `/plex` segment to it.
        plexUrl: appUrl,
        appUrl,
        adminName: 'Test Admin',
        torrentAvailability: {
          count: 15,
          healthScore: 3,
          bestQuality: '1080p BluRay',
          bestSeeders: 47
        }
      };

      const emailsSent = [];

      // 1. Send User Request Acknowledgment Test Email
      try {
        const userAckTemplate = this.getRequestAcknowledgmentTemplate(sampleMovieData);
        const result1 = await this.sendViaProvider({
          to: toEmail,
          toName: toName,
          subject: `[TEST] ${userAckTemplate.subject}`,
          bodyText: userAckTemplate.bodyText,
          bodyHtml: userAckTemplate.bodyHtml,
        });
        if (result1.success) {
          emailsSent.push('User Request Acknowledgment');
        } else {
          this.logger.serviceDebug('email', `Failed to send user acknowledgment test email: ${result1.error?.message}`);
        }
      } catch (error) {
        this.logger.serviceDebug('email', 'Failed to send user acknowledgment test email:', error);
      }

      // 2. Send Admin New Request Notification Test Email
      try {
        const adminNotificationTemplate = this.getAdminNewRequestTemplate(sampleMovieData);
        const result2 = await this.sendViaProvider({
          to: toEmail,
          toName: toName,
          subject: `[TEST] ${adminNotificationTemplate.subject}`,
          bodyText: adminNotificationTemplate.bodyText,
          bodyHtml: adminNotificationTemplate.bodyHtml,
        });
        if (result2.success) {
          emailsSent.push('Admin New Request Notification');
        } else {
          this.logger.serviceDebug('email', `Failed to send admin notification test email: ${result2.error?.message}`);
        }
      } catch (error) {
        this.logger.serviceDebug('email', 'Failed to send admin notification test email:', error);
      }

      // 3. Send Movie Available Notification Test Email
      try {
        // Try to get direct Plex URL for test movie
        let testPlexUrl = sampleMovieData.plexUrl;
        try {
          const directUrl = await plexSearchService.getMovieDirectUrl(sampleMovieData.movieTitle, sampleMovieData.movieYear);
          if (directUrl) {
            testPlexUrl = directUrl;
            this.logger.serviceDebug('email', `Using direct Plex URL for test email: ${directUrl}`);
          }
        } catch {
          this.logger.serviceDebug('email', 'Could not get direct Plex URL for test email, using fallback');
        }

        const testDataWithDirectUrl = { ...sampleMovieData, plexUrl: testPlexUrl };
        const movieAvailableTemplate = this.getMovieAvailableWithLinkTemplate(testDataWithDirectUrl);
        const result3 = await this.sendViaProvider({
          to: toEmail,
          toName: toName,
          subject: `[TEST] ${movieAvailableTemplate.subject}`,
          bodyText: movieAvailableTemplate.bodyText,
          bodyHtml: movieAvailableTemplate.bodyHtml,
        });
        if (result3.success) {
          emailsSent.push('Movie Available Notification');
        } else {
          this.logger.serviceDebug('email', `Failed to send movie available test email: ${result3.error?.message}`);
        }
      } catch (emailError) {
        this.logger.serviceDebug('email', 'Failed to send movie available test email:', emailError);
      }

      // 4. Send Admin Torrent Available Notification Test Email
      try {
        // Check if Resend is active for React Email template
        if (await this.isResendActive()) {
          const subject = `[TEST] 🎬 Torrents now available for "${sampleMovieData.movieTitle}" - Admin Action Required`;
          const props = this.convertToTorrentAvailableAdminProps(
            {
              mediaTitle: sampleMovieData.movieTitle,
              mediaType: 'movie',
              mediaYear: sampleMovieData.movieYear,
              mediaId: 603,
              requestId: sampleMovieData.requestId!,
              mediaOverview: sampleMovieData.movieOverview,
              mediaGenres: sampleMovieData.movieGenres?.join(', '),
              torrentCount: sampleMovieData.torrentAvailability!.count,
              bestQuality: sampleMovieData.torrentAvailability!.bestQuality,
              bestSeeders: sampleMovieData.torrentAvailability!.bestSeeders,
              healthScore: sampleMovieData.torrentAvailability!.healthScore,
              bestSource: 'BluRay',
            },
            appUrl,
            toName || 'Test Admin',
            'John Doe',
            'johndoe@example.com'
          );

          const result4 = await resendEmailProvider.sendTorrentAvailableAdminEmail(
            toEmail,
            toName || 'Test Admin',
            subject,
            props
          );

          if (result4.success) {
            emailsSent.push('Admin Torrent Available (React Email)');
          } else {
            this.logger.serviceDebug('email', `Failed to send torrent available test email: ${result4.error?.message}`);
          }
        } else {
          // Use SMTP fallback template
          const torrentTemplate = this.getTorrentAvailableAdminTemplate({
            mediaTitle: sampleMovieData.movieTitle,
            mediaType: 'movie',
            mediaYear: sampleMovieData.movieYear,
            requestId: sampleMovieData.requestId!,
            requesterName: 'John Doe',
            requesterEmail: 'johndoe@example.com',
            torrentCount: sampleMovieData.torrentAvailability!.count,
            bestQuality: sampleMovieData.torrentAvailability!.bestQuality,
            bestSeeders: sampleMovieData.torrentAvailability!.bestSeeders,
            healthScore: sampleMovieData.torrentAvailability!.healthScore,
            mediaDetails: '',
          });

          const result4 = await this.sendViaProvider({
            to: toEmail,
            toName: toName,
            subject: `[TEST] ${torrentTemplate.subject}`,
            bodyText: torrentTemplate.bodyText,
            bodyHtml: torrentTemplate.bodyHtml,
          });

          if (result4.success) {
            emailsSent.push('Admin Torrent Available');
          } else {
            this.logger.serviceDebug('email', `Failed to send torrent available test email: ${result4.error?.message}`);
          }
        }
      } catch (emailError) {
        this.logger.serviceDebug('email', 'Failed to send torrent available test email:', emailError);
      }

      if (emailsSent.length === 0) {
        return {
          success: false,
          message: 'Failed to send any test emails. Check server logs for details.'
        };
      }

      const message = `Successfully sent ${emailsSent.length} test emails to ${toEmail}: ${emailsSent.join(', ')}`;
      this.logger.info(message);

      return {
        success: true,
        message
      };

    } catch (error) {
      this.logger.error('Test email failed:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        message: `Test email failed: ${errorMessage}`,
        details: error
      };
    }
  }

  async sendRequestAcknowledgmentEmailImmediate(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate acknowledgment email');
        return;
      }

      const template = this.getRequestAcknowledgmentTemplate(data);
      const transporter = await this.getTransporter();
      const config = await settingsService.getEmailConfig();

      // Send email immediately
      await transporter.sendMail({
        from: `"${config.fromName}" <${config.fromAddress}>`,
        to: data.toName ? `"${data.toName}" <${data.toEmail}>` : data.toEmail,
        subject: template.subject,
        text: template.bodyText,
        html: template.bodyHtml,
      });

      this.logger.info(`Sent immediate request acknowledgment email to ${data.toEmail}: "${data.movieTitle}"`);

      // Log audit event for notification sent
      try {
        await auditLogService.logEvent(
          null, // No request object in service layer
          'notification_sent',
          {
            notification_type: 'email_request_acknowledgment',
            recipient_email: data.toEmail,
            recipient_name: data.toName || null,
            recipient_user_id: data.toUserId || null,
            movie_title: data.movieTitle,
            movie_year: data.movieYear || null,
            request_id: data.requestId || null
          },
          data.toUserId || undefined
        );
      } catch (auditError) {
        this.logger.error('Failed to log audit event for request acknowledgment email:', auditError);
      }
    } catch (error) {
      this.logger.error('Error sending immediate request acknowledgment email:', error);
      // Fall back to queueing if immediate send fails
      this.logger.serviceDebug('email', 'Falling back to queued email...');
      await this.queueRequestAcknowledgmentEmail(data);
    }
  }

  async sendAdminNewRequestEmailImmediate(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate admin email');
        return;
      }

      const template = this.getAdminNewRequestTemplate(data);
      const transporter = await this.getTransporter();
      const config = await settingsService.getEmailConfig();

      // Send email immediately
      await transporter.sendMail({
        from: `"${config.fromName}" <${config.fromAddress}>`,
        to: data.toName ? `"${data.toName}" <${data.toEmail}>` : data.toEmail,
        subject: template.subject,
        text: template.bodyText,
        html: template.bodyHtml,
      });

      this.logger.info(`Sent immediate admin new request email to ${data.toEmail}: "${data.movieTitle}"`);

      // Log audit event for notification sent
      try {
        await auditLogService.logEvent(
          null,
          'notification_sent',
          {
            notification_type: 'email_admin_new_request',
            recipient_email: data.toEmail,
            recipient_name: data.toName || null,
            recipient_user_id: data.toUserId || null,
            movie_title: data.movieTitle,
            movie_year: data.movieYear || null,
            request_id: data.requestId || null,
            requester_name: data.requesterName || null
          },
          data.toUserId || undefined
        );
      } catch (auditError) {
        this.logger.error('Failed to log audit event for admin new request email:', auditError);
      }
    } catch (error) {
      this.logger.error('Error sending immediate admin new request email:', error);
      // Fall back to queueing if immediate send fails
      this.logger.serviceDebug('email', 'Falling back to queued email...');
      await this.queueAdminNewRequestEmail(data);
    }
  }

  // ===== PUBLIC METHODS WITH DELIVERY METHOD PREFERENCE =====

  /**
   * Send user request acknowledgment email (respects delivery method preference and user preferences)
   */
  async sendUserRequestAcknowledgmentEmail(data: EmailData): Promise<void> {
    // Convert to MediaEmailData and use unified method
    const mediaData = this.convertEmailDataToMediaEmailData(data);
    if (mediaData) {
      await this.sendMediaRequestAcknowledgmentEmail(mediaData);
    } else {
      // Fallback to old method if conversion fails
      this.logger.warn('Could not convert EmailData to MediaEmailData, using legacy method');
      // Server-wide switch for this event (Settings › Notifications › What gets sent)
      if (!(await isNotificationEventEnabled('email', EMAIL_PREFERENCE_EVENT['email_on_my_requests']))) {
        this.logger.serviceDebug('email', 'Skipping email_on_my_requests email: turned off in notification settings');
        return;
      }
      if (data.toUserId && data.toUsername) {
        const userWantsEmail = await this.isUserEmailNotificationEnabled(
          data.toUsername, 
          data.toUserId, 
          'email_on_my_requests'
        );
        
        if (!userWantsEmail) {
          this.logger.serviceDebug('email', `Skipping user request acknowledgment email for ${data.toUsername} - email notifications disabled`);
          return;
        }
      } else {
        this.logger.serviceDebug('email', `Missing user data: toUserId=${data.toUserId}, toUsername=${data.toUsername}`);
      }

      const useImmediate = await this.isImmediateDelivery('user_request');
      if (useImmediate) {
        await this.sendRequestAcknowledgmentEmailImmediate(data);
      } else {
        await this.queueRequestAcknowledgmentEmail(data);
      }
    }
  }

  /**
   * Send admin new request notification email (respects delivery method preference and user preferences)
   */
  async sendAdminNewRequestEmail(data: EmailData): Promise<void> {
    // Convert to MediaEmailData and use unified method
    const mediaData = this.convertEmailDataToMediaEmailData(data);
    if (mediaData) {
      await this.sendAdminNewMediaRequestEmail(mediaData);
    } else {
      // Fallback to old method if conversion fails
      this.logger.warn('Could not convert EmailData to MediaEmailData, using legacy method');
      // Server-wide switch for this event (Settings › Notifications › What gets sent)
      if (!(await isNotificationEventEnabled('email', EMAIL_PREFERENCE_EVENT['email_on_new_requests']))) {
        this.logger.serviceDebug('email', 'Skipping email_on_new_requests email: turned off in notification settings');
        return;
      }
      if (data.toUserId && data.toUsername) {
        const adminWantsEmail = await this.isUserEmailNotificationEnabled(
          data.toUsername, 
          data.toUserId, 
          'email_on_new_requests'
        );
        
        if (!adminWantsEmail) {
          this.logger.serviceDebug('email', `Skipping admin new request email for ${data.toUsername} - email notifications disabled`);
          return;
        }
      }

      const useImmediate = await this.isImmediateDelivery('admin_request');
      if (useImmediate) {
        await this.sendAdminNewRequestEmailImmediate(data);
      } else {
        await this.queueAdminNewRequestEmail(data);
      }
    }
  }

  async sendMovieAvailableEmailImmediate(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate movie available email');
        return;
      }

      // Try to get direct Plex movie URL
      let plexUrl = data.plexUrl;
      if (data.movieTitle) {
        try {
          const directUrl = await plexSearchService.getMovieDirectUrl(data.movieTitle, data.movieYear);
          if (directUrl) {
            plexUrl = directUrl;
            this.logger.serviceDebug('email', `Using direct Plex URL for "${data.movieTitle}": ${directUrl}`);
          } else {
            this.logger.serviceDebug('email', `Could not generate direct Plex URL for "${data.movieTitle}", using fallback`);
          }
        } catch (error) {
          this.logger.serviceDebug('email', `Error getting direct Plex URL for "${data.movieTitle}":`, error);
        }
      }

      const dataWithDirectUrl = { ...data, plexUrl };
      const template = this.getMovieAvailableWithLinkTemplate(dataWithDirectUrl);
      const transporter = await this.getTransporter();
      const config = await settingsService.getEmailConfig();

      // Send email immediately
      await transporter.sendMail({
        from: `"${config.fromName}" <${config.fromAddress}>`,
        to: data.toName ? `"${data.toName}" <${data.toEmail}>` : data.toEmail,
        subject: template.subject,
        text: template.bodyText,
        html: template.bodyHtml,
      });

      this.logger.info(`Sent immediate movie available email to ${data.toEmail}: "${data.movieTitle}"`);

      // Log audit event for notification sent
      try {
        await auditLogService.logEvent(
          null,
          'notification_sent',
          {
            notification_type: 'email_movie_available',
            recipient_email: data.toEmail,
            recipient_name: data.toName || null,
            recipient_user_id: data.toUserId || null,
            movie_title: data.movieTitle,
            movie_year: data.movieYear || null,
            request_id: data.requestId || null,
            plex_url: plexUrl || null
          },
          data.toUserId || undefined
        );
      } catch (auditError) {
        this.logger.error('Failed to log audit event for movie available email:', auditError);
      }
    } catch (error) {
      this.logger.error('Error sending immediate movie available email:', error);
      // Fall back to queueing if immediate send fails
      this.logger.serviceDebug('email', 'Falling back to queued email...');
      await this.queueMovieAvailableWithLinkEmail(data);
    }
  }

  /**
   * Send movie available notification email (respects delivery method preference and user preferences)
   */
  async sendMovieAvailableEmail(data: EmailData): Promise<void> {
    // Convert to MediaEmailData and use unified method
    const mediaData = this.convertEmailDataToMediaEmailData(data);
    if (mediaData) {
      await this.sendMediaAvailableEmail(mediaData);
    } else {
      // Fallback to old method if conversion fails
      this.logger.warn('Could not convert EmailData to MediaEmailData, using legacy method');
      // Server-wide switch for this event (Settings › Notifications › What gets sent)
      if (!(await isNotificationEventEnabled('email', EMAIL_PREFERENCE_EVENT['email_on_movie_available']))) {
        this.logger.serviceDebug('email', 'Skipping email_on_movie_available email: turned off in notification settings');
        return;
      }
      if (data.toUserId && data.toUsername) {
        const userWantsEmail = await this.isUserEmailNotificationEnabled(
          data.toUsername, 
          data.toUserId, 
          'email_on_movie_available'
        );
        
        if (!userWantsEmail) {
          this.logger.serviceDebug('email', `Skipping movie available email for ${data.toUsername} - email notifications disabled`);
          return;
        }
      }

      const useImmediate = await this.isImmediateDelivery('movie_available');
      if (useImmediate) {
        await this.sendMovieAvailableEmailImmediate(data);
      } else {
        await this.queueMovieAvailableWithLinkEmail(data);
      }
    }
  }

  /**
   * Send movie rejected email notification (respects delivery method preference and user preferences)
   */
  async sendMovieRejectedEmail(data: EmailData): Promise<void> {
    // Check if user wants email notifications for movie rejected
    // Server-wide switch for this event (Settings › Notifications › What gets sent)
    if (!(await isNotificationEventEnabled('email', EMAIL_PREFERENCE_EVENT['email_on_my_requests']))) {
      this.logger.serviceDebug('email', 'Skipping email_on_my_requests email: turned off in notification settings');
      return;
    }
    if (data.toUserId && data.toUsername) {
      const userWantsEmail = await this.isUserEmailNotificationEnabled(
        data.toUsername, 
        data.toUserId, 
        'email_on_my_requests'
      );
      
      if (!userWantsEmail) {
        this.logger.serviceDebug('email', `Skipping movie rejected email for ${data.toUsername} - email notifications disabled`);
        return;
      }
    } else {
      this.logger.serviceDebug('email', `Missing user data: toUserId=${data.toUserId}, toUsername=${data.toUsername}`);
    }

    const useImmediate = await this.isImmediateDelivery('user_request');
    if (useImmediate) {
      await this.sendMovieRejectedEmailImmediate(data);
    } else {
      await this.queueMovieRejectedEmail(data);
    }
  }

  /**
   * Send movie rejected email immediately
   */
  async sendMovieRejectedEmailImmediate(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate movie rejected email');
        return;
      }

      const title = data.movieTitle || data.mediaTitle || 'Unknown Title';
      let result: EmailSendResult;

      if (await this.isResendActive()) {
        // Use React Email with Resend
        const appUrlSetting = await settingsService.getSetting('email_app_url');
        const rawAppUrl = appUrlSetting?.value || process.env.APP_URL || defaultAppUrl();
        const appUrl = stripTrailingSlashes(rawAppUrl); // Remove trailing slashes
        const subject = `❌ Your request for "${title}" could not be fulfilled`;
        const props = this.convertToRequestRejectedProps(data, appUrl);
        result = await resendEmailProvider.sendRequestRejectedEmail(
          data.toEmail,
          data.toName || 'there',
          subject,
          props
        );
      } else {
        // Use SMTP with HTML template
        const template = this.getMovieRejectedTemplate(data);
        const transporter = await this.getTransporter();
        const config = await settingsService.getEmailConfig();

        await transporter.sendMail({
          from: `"${config.fromName}" <${config.fromAddress}>`,
          to: data.toName ? `"${data.toName}" <${data.toEmail}>` : data.toEmail,
          subject: template.subject,
          text: template.bodyText,
          html: template.bodyHtml,
        });
        result = { success: true };
      }

      if (!result.success) {
        this.logger.error(`Failed to send movie rejected email: ${result.error?.message}`);
        throw new Error(result.error?.message || 'Unknown email error');
      }

      this.logger.info(`Sent immediate movie rejected email to ${data.toEmail}: "${title}"`);

      // Log audit event for notification sent
      try {
        await auditLogService.logEvent(
          null, // No request context available
          'notification_sent',
          {
            movieTitle: title,
            requestId: data.requestId,
            rejectionReason: data.rejectionReason
          },
          data.toUserId // User ID from email data
        );
      } catch (auditError) {
        this.logger.error('Failed to log audit event for movie rejected email:', auditError);
      }
    } catch (error) {
      this.logger.error('Failed to send immediate movie rejected email:', error);
      throw error;
    }
  }

  /**
   * Queue movie rejected email for background processing
   */
  async queueMovieRejectedEmail(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      const template = this.getMovieRejectedTemplate(data);
      
      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName || data.toUsername || null,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId || null
      ]);

      this.logger.serviceDebug('email', `Queued movie rejected email for ${data.toEmail}: "${data.movieTitle}"`);

      // Log audit event for notification queued
      try {
        await auditLogService.logEvent(
          null, // No request context available
          'notification_sent',
          {
            movieTitle: data.movieTitle,
            requestId: data.requestId,
            rejectionReason: data.rejectionReason
          },
          data.toUserId // User ID from email data
        );
      } catch (auditError) {
        this.logger.error('Failed to log audit event for movie rejected email:', auditError);
      }
    } catch (error) {
      this.logger.error('Failed to queue movie rejected email:', error);
      throw error;
    }
  }

  // ===== TV SHOW EMAIL METHODS =====

  /**
   * Send TV show request acknowledgment email (respects delivery method preference and user preferences)
   */
  async sendTVShowRequestAcknowledgmentEmail(data: EmailData): Promise<void> {
    // Convert to MediaEmailData and use unified method
    const mediaData = this.convertEmailDataToMediaEmailData(data);
    if (mediaData) {
      await this.sendMediaRequestAcknowledgmentEmail(mediaData);
    } else {
      // Fallback to old method if conversion fails
      this.logger.warn('Could not convert EmailData to MediaEmailData, using legacy method');
      // Server-wide switch for this event (Settings › Notifications › What gets sent)
      if (!(await isNotificationEventEnabled('email', EMAIL_PREFERENCE_EVENT['email_on_my_requests']))) {
        this.logger.serviceDebug('email', 'Skipping email_on_my_requests email: turned off in notification settings');
        return;
      }
      if (data.toUserId && data.toUsername) {
        const userWantsEmail = await this.isUserEmailNotificationEnabled(
          data.toUsername,
          data.toUserId,
          'email_on_my_requests'
        );

        if (!userWantsEmail) {
          this.logger.serviceDebug('email', `Skipping TV show request acknowledgment email for ${data.toUsername} - email notifications disabled`);
          return;
        }
      } else {
        this.logger.serviceDebug('email', `Missing user data: toUserId=${data.toUserId}, toUsername=${data.toUsername}`);
      }

      const useImmediate = await this.isImmediateDelivery('user_request');
      if (useImmediate) {
        await this.sendTVShowRequestAcknowledgmentEmailImmediate(data);
      } else {
        await this.queueTVShowRequestAcknowledgmentEmail(data);
      }
    }
  }

  /**
   * Send TV show request acknowledgment email immediately
   */
  async sendTVShowRequestAcknowledgmentEmailImmediate(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate TV show acknowledgment email');
        return;
      }

      const template = this.getTVShowRequestAcknowledgmentTemplate(data);
      const transporter = await this.getTransporter();
      const config = await settingsService.getEmailConfig();

      // Send email immediately
      await transporter.sendMail({
        from: `"${config.fromName}" <${config.fromAddress}>`,
        to: data.toName ? `"${data.toName}" <${data.toEmail}>` : data.toEmail,
        subject: template.subject,
        text: template.bodyText,
        html: template.bodyHtml,
      });

      this.logger.info(`Sent immediate TV show request acknowledgment email to ${data.toEmail}: "${data.tvShowTitle}"`);

      // Log audit event for notification sent
      try {
        await auditLogService.logEvent(
          null,
          'notification_sent',
          {
            notification_type: 'email_tvshow_request_acknowledgment',
            recipient_email: data.toEmail,
            recipient_name: data.toName || null,
            recipient_user_id: data.toUserId || null,
            tvshow_title: data.tvShowTitle,
            first_air_date: data.firstAirDate || null,
            request_id: data.requestId || null
          },
          data.toUserId || undefined
        );
      } catch (auditError) {
        this.logger.error('Failed to log audit event for TV show request acknowledgment email:', auditError);
      }
    } catch (error) {
      this.logger.error('Error sending immediate TV show request acknowledgment email:', error);
      // Fall back to queueing if immediate send fails
      this.logger.serviceDebug('email', 'Falling back to queued email...');
      await this.queueTVShowRequestAcknowledgmentEmail(data);
    }
  }

  /**
   * Queue TV show request acknowledgment email for background processing
   */
  async queueTVShowRequestAcknowledgmentEmail(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      const template = this.getTVShowRequestAcknowledgmentTemplate(data);

      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued TV show request acknowledgment email for ${data.toEmail}: "${data.tvShowTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing TV show request acknowledgment email:', error);
      throw error;
    }
  }

  /**
   * Send admin new TV show request notification email (respects delivery method preference and user preferences)
   */
  async sendAdminNewTVShowRequestEmail(data: EmailData): Promise<void> {
    // Convert to MediaEmailData and use unified method
    const mediaData = this.convertEmailDataToMediaEmailData(data);
    if (mediaData) {
      await this.sendAdminNewMediaRequestEmail(mediaData);
    } else {
      // Fallback to old method if conversion fails
      this.logger.warn('Could not convert EmailData to MediaEmailData, using legacy method');
      // Server-wide switch for this event (Settings › Notifications › What gets sent)
      if (!(await isNotificationEventEnabled('email', EMAIL_PREFERENCE_EVENT['email_on_new_requests']))) {
        this.logger.serviceDebug('email', 'Skipping email_on_new_requests email: turned off in notification settings');
        return;
      }
      if (data.toUserId && data.toUsername) {
        const adminWantsEmail = await this.isUserEmailNotificationEnabled(
          data.toUsername,
          data.toUserId,
          'email_on_new_requests'
        );

        if (!adminWantsEmail) {
          this.logger.serviceDebug('email', `Skipping admin new TV show request email for ${data.toUsername} - email notifications disabled`);
          return;
        }
      }

      const useImmediate = await this.isImmediateDelivery('admin_request');
      if (useImmediate) {
        await this.sendAdminNewTVShowRequestEmailImmediate(data);
      } else {
        await this.queueAdminNewTVShowRequestEmail(data);
      }
    }
  }

  /**
   * Send admin new TV show request notification email immediately
   */
  async sendAdminNewTVShowRequestEmailImmediate(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate admin TV show email');
        return;
      }

      const template = this.getAdminNewTVShowRequestTemplate(data);
      const transporter = await this.getTransporter();
      const config = await settingsService.getEmailConfig();

      // Send email immediately
      await transporter.sendMail({
        from: `"${config.fromName}" <${config.fromAddress}>`,
        to: data.toName ? `"${data.toName}" <${data.toEmail}>` : data.toEmail,
        subject: template.subject,
        text: template.bodyText,
        html: template.bodyHtml,
      });

      this.logger.info(`Sent immediate admin new TV show request email to ${data.toEmail}: "${data.tvShowTitle}"`);

      // Log audit event for notification sent
      try {
        await auditLogService.logEvent(
          null,
          'notification_sent',
          {
            notification_type: 'email_admin_new_tvshow_request',
            recipient_email: data.toEmail,
            recipient_name: data.toName || null,
            recipient_user_id: data.toUserId || null,
            tvshow_title: data.tvShowTitle,
            first_air_date: data.firstAirDate || null,
            request_id: data.requestId || null,
            requester_name: data.requesterName || null
          },
          data.toUserId || undefined
        );
      } catch (auditError) {
        this.logger.error('Failed to log audit event for admin new TV show request email:', auditError);
      }
    } catch (error) {
      this.logger.error('Error sending immediate admin new TV show request email:', error);
      // Fall back to queueing if immediate send fails
      this.logger.serviceDebug('email', 'Falling back to queued email...');
      await this.queueAdminNewTVShowRequestEmail(data);
    }
  }

  /**
   * Queue admin new TV show request notification email for background processing
   */
  async queueAdminNewTVShowRequestEmail(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      const template = this.getAdminNewTVShowRequestTemplate(data);

      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued admin new TV show request email for ${data.toEmail}: "${data.tvShowTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing admin new TV show request email:', error);
      throw error;
    }
  }

  /**
   * Send TV show available notification email (respects delivery method preference and user preferences)
   */
  async sendTVShowAvailableEmail(dataIn: EmailData): Promise<void> {
    // Normalized here as well as inside the converter, because the legacy
    // fallback below bypasses the converter and renders the raw templates.
    const data = normalizeEmailDates(dataIn) as EmailData;

    // Convert to MediaEmailData and use unified method
    const mediaData = this.convertEmailDataToMediaEmailData(data);
    if (mediaData) {
      await this.sendMediaAvailableEmail(mediaData);
    } else {
      // Fallback to old method if conversion fails
      this.logger.warn('Could not convert EmailData to MediaEmailData, using legacy method');
      // Server-wide switch for this event (Settings › Notifications › What gets sent)
      if (!(await isNotificationEventEnabled('email', EMAIL_PREFERENCE_EVENT['email_on_movie_available']))) {
        this.logger.serviceDebug('email', 'Skipping email_on_movie_available email: turned off in notification settings');
        return;
      }
      if (data.toUserId && data.toUsername) {
        const userWantsEmail = await this.isUserEmailNotificationEnabled(
          data.toUsername,
          data.toUserId,
          'email_on_movie_available'
        );

        if (!userWantsEmail) {
          this.logger.serviceDebug('email', `Skipping TV show available email for ${data.toUsername} - email notifications disabled`);
          return;
        }
      }

      const useImmediate = await this.isImmediateDelivery('movie_available');
      if (useImmediate) {
        await this.sendTVShowAvailableEmailImmediate(data);
      } else {
        await this.queueTVShowAvailableEmail(data);
      }
    }
  }

  /**
   * Send TV show available notification email immediately
   */
  async sendTVShowAvailableEmailImmediate(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      // Check if email is configured
      if (!await this.isConfigured()) {
        this.logger.serviceDebug('email', 'Email not configured, skipping immediate TV show available email');
        return;
      }

      const template = this.getTVShowAvailableTemplate(data);
      const transporter = await this.getTransporter();
      const config = await settingsService.getEmailConfig();

      // Send email immediately
      await transporter.sendMail({
        from: `"${config.fromName}" <${config.fromAddress}>`,
        to: data.toName ? `"${data.toName}" <${data.toEmail}>` : data.toEmail,
        subject: template.subject,
        text: template.bodyText,
        html: template.bodyHtml,
      });

      this.logger.info(`Sent immediate TV show available email to ${data.toEmail}: "${data.tvShowTitle}"`);

      // Log audit event for notification sent
      try {
        await auditLogService.logEvent(
          null,
          'notification_sent',
          {
            notification_type: 'email_tvshow_available',
            recipient_email: data.toEmail,
            recipient_name: data.toName || null,
            recipient_user_id: data.toUserId || null,
            tvshow_title: data.tvShowTitle,
            first_air_date: data.firstAirDate || null,
            request_id: data.requestId || null,
            plex_url: data.plexUrl || null
          },
          data.toUserId || undefined
        );
      } catch (auditError) {
        this.logger.error('Failed to log audit event for TV show available email:', auditError);
      }
    } catch (error) {
      this.logger.error('Error sending immediate TV show available email:', error);
      // Fall back to queueing if immediate send fails
      this.logger.serviceDebug('email', 'Falling back to queued email...');
      await this.queueTVShowAvailableEmail(data);
    }
  }

  /**
   * Queue TV show available notification email for background processing
   */
  async queueTVShowAvailableEmail(data: EmailData): Promise<void> {
    try {
      // Check if email notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('email_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        this.logger.serviceDebug('email', 'Email notifications are globally disabled');
        return;
      }

      const template = this.getTVShowAvailableTemplate(data);

      await pool.query(`
        INSERT INTO email_queue (
          to_email, to_name, subject, body_text, body_html, request_id, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
      `, [
        data.toEmail,
        data.toName,
        template.subject,
        template.bodyText,
        template.bodyHtml,
        data.requestId
      ]);

      this.logger.serviceDebug('email', `Queued TV show available email for ${data.toEmail}: "${data.tvShowTitle}"`);
    } catch (error) {
      this.logger.error('Error queueing TV show available email:', error);
      throw error;
    }
  }
}

export default new EmailService();