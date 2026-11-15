import { Pool } from 'pg';
import emailService from '../../admin/services/emailService';
import pushNotificationService from '../../external-services/services/pushNotificationService';
import { createServiceLogger } from '../../../utils/logger';
import { logBatchedErrors } from '../../../utils/sentryLogger';
import { sseManager } from '../../../shared/services/sseManager';
import torrentSearchService, { RequestItem, TorrentResult } from '../../torrents/services/torrentSearchService';
import settingsService from '../../admin/services/settingsService';
import { autoPickRelease, isAutoPickEnabled } from '../../acquisition/putioAutoPick';

/**
 * Torrent searches are for releases an admin picks by hand. Radarr and Sonarr
 * search for themselves, so skip requests they own, every movie while
 * "Download with" for movies is Radarr (PLX-220), and every episode while it
 * is Sonarr for TV (PLX-221).
 */
const NOT_HANDLED_BY_ARR = `r.acquisition_provider IS DISTINCT FROM 'radarr'
          AND r.acquisition_provider IS DISTINCT FROM 'sonarr'
          AND NOT (COALESCE(r.content_type, 'movie') = 'movie'
                   AND EXISTS (SELECT 1 FROM settings WHERE key = 'download_provider_movies' AND value = 'radarr'))
          AND NOT (r.content_type = 'episode'
                   AND EXISTS (SELECT 1 FROM settings WHERE key = 'download_provider_tv' AND value = 'sonarr'))`;

const logger = createServiceLogger('Availability');

/**
 * Thrown by manualCheck when Jackett isn't set up. Without it the search would
 * "succeed" with zero results and stamp torrent_last_checked, so every surface
 * would say "no sources found" when nothing was searched.
 */
export class TorrentSearchNotConfiguredError extends Error {
  constructor() {
    super('Torrent search is not set up. Add Jackett in Settings to check for sources.');
    this.name = 'TorrentSearchNotConfiguredError';
  }
}

interface AvailabilityResult {
  torrentCount: number;
  bestQuality: string | null;
  bestSeeders: number;
  healthScore: number; // 0-4 signal bars
}

class AvailabilityService {
  private pool: Pool;
  private checkInterval: NodeJS.Timeout | null = null;
  private isScheduled: boolean = false;
  private isCheckInProgress: boolean = false;
  private lastCheckTime: Date = new Date();
  // private _jackettUrl: string;
  // private _jackettApiKey: string;

  constructor(pool: Pool) {
    this.pool = pool;
    // this._jackettUrl = process.env.JACKETT_URL || 'http://localhost:9117';
    // this._jackettApiKey = process.env.JACKETT_API_KEY || '';
  }

  async start(): Promise<void> {
    const settings = await this.getSettings();
    if (settings.enabled) {
      await this.scheduleCheck(settings.intervalMinutes);
      this.isScheduled = true;
      logger.info(`Started with ${settings.intervalMinutes} minute interval`);
    } else {
      this.isScheduled = false;
      logger.info('Service is disabled');
    }
  }

  async stop(): Promise<void> {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
    this.isScheduled = false;
    logger.info('Stopped');
  }

  async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }

  private async scheduleCheck(intervalMinutes: number): Promise<void> {
    // Clear any existing interval
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
    }

    // Run initial check in background (don't block startup sequence)
    this.checkAvailability().catch(error => {
      logger.error('Initial availability check failed:', error);
    });

    // Schedule recurring checks
    const intervalMs = intervalMinutes * 60 * 1000;
    this.checkInterval = setInterval(async () => {
      await this.checkAvailability();
    }, intervalMs);
  }

  async checkAvailability(manualCheck: boolean = false, silent: boolean = false): Promise<void> {
    if (this.isCheckInProgress) {
      logger.info('Check already in progress, skipping');
      return;
    }

    // No Jackett means no search: leave torrent_last_checked NULL so clients show
    // "not checked" rather than "no sources found".
    if (!(await settingsService.isJackettConfigured())) {
      logger.info('Torrent search is not set up; skipping availability check');
      return;
    }

    this.isCheckInProgress = true;
    this.lastCheckTime = new Date();

    try {
      const checkType = manualCheck ? 'manual' : 'automatic';
      logger.info(`Starting ${checkType} availability check`);
      const settings = await this.getSettings();
      
      let query: string;
      let queryParams: unknown[];
      
      if (manualCheck) {
        // For manual checks, check all requested content (movies and episodes)
        query = `
          SELECT r.id, r.title, r.year, r.tmdb_id, r.imdb_id, r.content_type, r.show_id, r.season_number, r.episode_number, r.episode_title,
                 ts.show_title,
                 EXTRACT(YEAR FROM ts.first_air_date) AS show_year
          FROM requests r
          LEFT JOIN tv_shows ts ON r.show_id = ts.id
          WHERE r.status IN ('wanted', 'pending')
          AND ${NOT_HANDLED_BY_ARR}
          ORDER BY r.title
        `;
        queryParams = [];
      } else {
        // For automatic checks, respect the cutoff time and batch size
        const cutoffTime = new Date(Date.now() - (settings.intervalMinutes * 60 * 1000));
        query = `
          SELECT r.id, r.title, r.year, r.tmdb_id, r.imdb_id, r.content_type, r.show_id, r.season_number, r.episode_number, r.episode_title,
                 ts.show_title,
                 EXTRACT(YEAR FROM ts.first_air_date) AS show_year
          FROM requests r
          LEFT JOIN tv_shows ts ON r.show_id = ts.id
          WHERE r.status IN ('wanted', 'pending')
          AND ${NOT_HANDLED_BY_ARR}
          AND (r.torrent_last_checked IS NULL OR r.torrent_last_checked < $1)
          ORDER BY r.torrent_last_checked ASC NULLS FIRST
          LIMIT $2
        `;
        queryParams = [cutoffTime, settings.batchSize];
      }
      
      const result = await this.pool.query(query, queryParams);
      
      if (result.rows.length === 0) {
        logger.info('No content needs availability checking');
        return;
      }

      logger.info(`Checking availability for ${result.rows.length} requests`);
      const autoPickOn = await isAutoPickEnabled();

      // Check each request's availability
      // Collect errors for batched reporting to avoid N+1 Sentry API calls
      const batchErrors: Array<{ message: string; error?: Error; context?: Record<string, unknown> }> = [];

      for (const row of result.rows) {
        try {
          let availability: AvailabilityResult;
          
          if (row.content_type === 'episode') {
            // TV Episode availability check
            const episode = {
              showTitle: row.show_title,
              seasonNumber: row.season_number,
              episodeNumber: row.episode_number,
              episodeTitle: row.episode_title || row.title,
              showYear: row.show_year ? Number(row.show_year) : undefined
            };
            availability = await this.checkEpisodeAvailability(episode);
          } else {
            // Movie availability check
            const movie = {
              title: row.title,
              year: row.year ? Number(row.year) : undefined,
              imdbId: row.imdb_id || undefined,
              tmdbId: row.tmdb_id || undefined
            };
            availability = await this.checkMovieAvailability(movie);
          }
          
          // Update the database with results
          await this.updateAvailability(row.id, availability, silent);

          // Log the check
          await this.logAvailabilityCheck(row.id, availability);

          // put.io auto-pick: a request that had nothing good enough last time
          // gets another try whenever this check finds releases.
          if (availability.torrentCount > 0 && autoPickOn) {
            await autoPickRelease(row.id, { source: 'SourceCheck' });
          }

          // Rate limiting - wait between checks to avoid overwhelming Jackett
          await this.sleep(500); // 500ms delay between checks (reduced from 2s for faster batch operations)
        } catch (error) {
          // Collect error for batched reporting instead of logging immediately
          const errorObj = error instanceof Error ? error : new Error(String(error));
          batchErrors.push({
            message: `Error checking request ${row.id}`,
            error: errorObj,
            context: {
              requestId: row.id,
              requestTitle: row.title,
              contentType: row.content_type
            }
          });
          // Log error with structured logger for immediate visibility
          logger.error(`Error checking request ${row.id}:`, error);
          await this.logAvailabilityCheck(row.id, null, errorObj.message);
        }
      }

      // Send batched errors to Sentry if any occurred (prevents N+1 API calls)
      if (batchErrors.length > 0) {
        logBatchedErrors(batchErrors, {
          service: 'Availability',
          operation: 'checkAvailability',
          extra: {
            totalChecked: result.rows.length
          }
        });
        logger.warn(`Availability check completed with ${batchErrors.length} error(s) - see Sentry for details`);
      }

      logger.info('Availability check completed');
      
      // Clean up old logs (keep only last 7 days)
      await this.cleanupOldLogs();
      
    } catch (error) {
      logger.error('Error during availability check:', error);
    } finally {
      this.isCheckInProgress = false;
    }
  }

  private async checkMovieAvailabilityWithSignal(
    movie: { title: string; year?: number; imdbId?: string; tmdbId?: number },
    signal?: AbortSignal
  ): Promise<AvailabilityResult> {
    if (signal?.aborted) {
      const error = new Error('Movie availability check aborted');
      error.name = 'AbortError';
      throw error;
    }
    
    // Torrent search cannot be truly aborted mid-flight (axios calls are inside torrentSearchService),
    // but we can enforce a hard upper bound for manual checks to keep UX responsive.
    const manualTimeoutMs = 8000;
    const timeoutPromise = new Promise<AvailabilityResult>((resolve) => {
      setTimeout(() => resolve({
        torrentCount: 0,
        bestQuality: null,
        bestSeeders: 0,
        healthScore: 0
      }), manualTimeoutMs);
    });

    return await Promise.race([
      this.checkMovieAvailability(movie),
      timeoutPromise
    ]);
  }

  async checkEpisodeAvailability(episode: {
    showTitle: string;
    seasonNumber: number;
    episodeNumber: number;
    episodeTitle?: string;
    showYear?: number;  // Year from first_air_date for better torrent matching
  }): Promise<AvailabilityResult> {
    try {
      const seasonPadded = String(episode.seasonNumber).padStart(2, '0');
      const episodePadded = String(episode.episodeNumber).padStart(2, '0');
      const searchTitle = `${episode.showTitle} S${seasonPadded}E${episodePadded}`;

      const requestItem: RequestItem = {
        id: 0,
        type: 'episode',
        tmdb_id: 0,
        title: searchTitle,
        year: episode.showYear,
        show_name: episode.showTitle,
        season_number: episode.seasonNumber,
        episode_number: episode.episodeNumber,
        episode_title: episode.episodeTitle
      };

      return await this.checkRequestAvailability(requestItem);
    } catch (error) {
      logger.error('Torrent episode search error:', error);
      return {
        torrentCount: 0,
        bestQuality: null,
        bestSeeders: 0,
        healthScore: 0
      };
    }
  }

  // Using shared isEpisodeMatch function from utils/torrentMatching

  private async checkMovieAvailability(movie: { title: string; year?: number; imdbId?: string; tmdbId?: number }): Promise<AvailabilityResult> {
    try {
      const requestItem: RequestItem = {
        id: 0,
        type: 'movie',
        tmdb_id: movie.tmdbId || 0,
        title: movie.title,
        year: movie.year,
        imdb_id: movie.imdbId
      };

      return await this.checkRequestAvailability(requestItem);
    } catch (error) {
      logger.error('Torrent movie search error:', error);
      return {
        torrentCount: 0,
        bestQuality: null,
        bestSeeders: 0,
        healthScore: 0
      };
    }
  }

  private getBestQuality(torrents: Array<{ quality?: string }>): string | null {
    if (torrents.length === 0) return null;

    // Quality priority: 4K > 1080p > 720p > others
    const qualityPriority: Record<string, number> = {
      '2160p': 4,
      '4K': 4,
      'UHD': 4,
      '1080p': 3,
      '720p': 2,
      '480p': 1,
      'SD': 0
    };

    let bestQuality: string | null = null;
    let bestPriority = -1;

    for (const torrent of torrents) {
      if (torrent.quality) {
        const priority = qualityPriority[torrent.quality] ?? 0;
        if (priority > bestPriority) {
          bestPriority = priority;
          bestQuality = torrent.quality;
        }
      }
    }

    return bestQuality;
  }

  private getBestSeeders(torrents: Array<{ seeders: number }>): number {
    if (torrents.length === 0) return 0;
    return Math.max(...torrents.map(t => t.seeders || 0));
  }

  // Keep health score consistent with bulk torrent search (seeders-based 0-4 bars)
  private calculateHealthScore(bestSeeders: number): number {
    if (bestSeeders === 0) return 0;
    if (bestSeeders < 3) return 1;
    if (bestSeeders < 10) return 2;
    if (bestSeeders < 50) return 3;
    return 4;
  }

  private async checkRequestAvailability(request: RequestItem): Promise<AvailabilityResult> {
    const searchResult = await torrentSearchService.searchForRequest(request);
    const torrents: TorrentResult[] = searchResult.torrents || [];

    if (torrents.length === 0) {
      return {
        torrentCount: 0,
        bestQuality: null,
        bestSeeders: 0,
        healthScore: 0
      };
    }

    const bestQuality = this.getBestQuality(torrents);
    const bestSeeders = this.getBestSeeders(torrents);
    const healthScore = this.calculateHealthScore(bestSeeders);

    return {
      torrentCount: torrents.length,
      bestQuality,
      bestSeeders,
      healthScore
    };
  }

  private async updateAvailability(requestId: number, availability: AvailabilityResult, silent: boolean = false): Promise<void> {
    try {
      // First, get the current request state to check if this is a new torrent discovery
      const currentStateQuery = `
        SELECT r.id, r.tmdb_id, r.title, r.year, r.torrent_count, r.user_id, r.requested_at,
               r.content_type, r.show_id, r.season_number, r.episode_number,
               u.username, u.email
        FROM requests r
        JOIN users u ON r.user_id = u.id
        WHERE r.id = $1
      `;
      
      const currentStateResult = await this.pool.query(currentStateQuery, [requestId]);
      
      if (currentStateResult.rows.length === 0) {
        logger.warn(`Request ${requestId} not found during availability update`);
        return;
      }
      
      const request = currentStateResult.rows[0];
      const previousTorrentCount = request.torrent_count || 0;
      const newTorrentCount = availability.torrentCount;
      
      // Update the availability data
      const updateQuery = `
        UPDATE requests
        SET 
          torrent_count = $1,
          torrent_best_quality = $2,
          torrent_best_seeders = $3,
          torrent_health_score = $4,
          torrent_last_checked = CURRENT_TIMESTAMP
        WHERE id = $5
      `;
      
      await this.pool.query(updateQuery, [
        availability.torrentCount,
        availability.bestQuality,
        availability.bestSeeders,
        availability.healthScore,
        requestId
      ]);

      // Broadcast SSE event if availability data changed so UI badges refresh in real-time
      // (This is especially important for scheduled checks which otherwise appear "stale" until a manual refresh.)
      // Only broadcast when the count changes (this drives the status badge),
      // to avoid spamming SSE events during scheduled batches.
      if (previousTorrentCount !== newTorrentCount) {
        try {
          sseManager.broadcast('request:changed', {
            changeType: 'update',
            requestId: request.id.toString(),
            title: request.title,
            contentType: request.content_type || 'movie',
            source: 'TorrentAvailabilityCheck',
            timestamp: Date.now()
          });
        } catch (error) {
          logger.warn('Failed to broadcast SSE event for torrent availability update:', error);
        }
      }
      
      // Fire admin notifications on 0 → N torrent transitions, but only when called
      // from the proactive scheduler. Routes that invoke this in response to user
      // action (request creation, iOS stale-refresh, admin "check now") pass
      // silent=true so the user opening the app doesn't generate the very pushes
      // they're meant to receive in the background.
      if (previousTorrentCount === 0 && newTorrentCount > 0 && !silent) {
        logger.info(`New torrent availability detected for "${request.title}" - sending admin notifications`);
        
        // Determine media type
        const isTVShow = request.show_id !== null || request.content_type === 'tv_show';
        const mediaType: 'movie' | 'tvshow' = isTVShow ? 'tvshow' : 'movie';
        
        // Send email notification to admins only
        try {
          const adminUsers = await this.pool.query('SELECT id, email, username FROM users WHERE is_admin = true AND email IS NOT NULL');
          
          for (const admin of adminUsers.rows) {
            await emailService.sendAdminTorrentAvailableEmail({
              toEmail: admin.email,
              toName: admin.username,
              toUserId: admin.id,
              toUsername: admin.username,
              adminName: request.username, // Original requester name for email template
              requestId: request.id,
              // Unified media data
              mediaTitle: request.title,
              mediaType: mediaType,
              mediaYear: request.year?.toString(),
              mediaId: request.tmdb_id,
              // Legacy movie fields for backward compatibility
              movieTitle: request.title,
              movieYear: request.year?.toString(),
              torrentAvailability: {
                count: newTorrentCount,
                healthScore: availability.healthScore,
                bestQuality: availability.bestQuality,
                bestSeeders: availability.bestSeeders
              }
            });
          }
          
          logger.info(`📧 Sent torrent available admin emails for "${request.title}" to ${adminUsers.rows.length} admin(s)`);
        } catch (emailError) {
          logger.error(`❌ Failed to send torrent available admin emails for "${request.title}":`, emailError);
        }
        
        // Send push notification to admins only
        try {
          await pushNotificationService.sendAdminTorrentAvailableNotification({
            mediaTitle: request.title,
            mediaType: mediaType,
            mediaYear: request.year?.toString(),
            mediaId: request.tmdb_id,
            requestId: request.id,
            userId: request.user_id,
            requesterName: request.username,
            torrentCount: newTorrentCount,
            bestQuality: availability.bestQuality,
            bestSeeders: availability.bestSeeders,
            // TV show specific fields
            seasonNumber: request.season_number || undefined,
            episodeNumbers: request.episode_number ? [request.episode_number] : undefined
          });
          
          logger.info(`🔔 Sent torrent available admin push notification for "${request.title}"`);
        } catch (pushError) {
          logger.error(`❌ Failed to send torrent available admin push notification for "${request.title}":`, pushError);
        }
      }
      
    } catch (error) {
      logger.error(`Error updating availability for request ${requestId}:`, error);
      throw error;
    }
  }

  private async logAvailabilityCheck(
    requestId: number, 
    availability: AvailabilityResult | null, 
    errorMessage?: string
  ): Promise<void> {
    const query = `
      INSERT INTO torrent_availability_logs 
      (request_id, torrent_count, best_quality, best_seeders, health_score, error_message)
      VALUES ($1, $2, $3, $4, $5, $6)
    `;
    
    await this.pool.query(query, [
      requestId,
      availability?.torrentCount || null,
      availability?.bestQuality || null,
      availability?.bestSeeders || null,
      availability?.healthScore || null,
      errorMessage || null
    ]);
  }

  private async cleanupOldLogs(): Promise<void> {
    const query = `
      DELETE FROM torrent_availability_logs
      WHERE checked_at < CURRENT_TIMESTAMP - INTERVAL '7 days'
    `;
    
    const result = await this.pool.query(query);
    if (result.rowCount && result.rowCount > 0) {
      logger.info(`Cleaned up ${result.rowCount} old log entries`);
    }
  }

  private async getSettings(): Promise<{
    enabled: boolean;
    intervalMinutes: number;
    batchSize: number;
  }> {
    const query = `
      SELECT key, value 
      FROM settings 
      WHERE key IN ('availability_checker_enabled', 'availability_checker_interval_minutes', 'availability_checker_batch_size')
    `;
    
    const result = await this.pool.query(query);
    const settings = result.rows.reduce((acc, row) => {
      acc[row.key] = row.value;
      return acc;
    }, {} as Record<string, string>);

    return {
      enabled: settings.availability_checker_enabled === 'true',
      intervalMinutes: Math.max(15, parseInt(settings.availability_checker_interval_minutes || '30', 10)),
      batchSize: parseInt(settings.availability_checker_batch_size || '100', 10)
    };
  }

  async updateSettings(settings: {
    enabled?: boolean;
    intervalMinutes?: number;
    batchSize?: number;
  }): Promise<void> {
    const updates = [];
    const values = [];
    let paramCount = 1;

    if (settings.enabled !== undefined) {
      updates.push(`('availability_checker_enabled', $${paramCount++}, 'Enable automatic torrent availability checking')`);
      values.push(settings.enabled.toString());
    }
    
    if (settings.intervalMinutes !== undefined) {
      const minutes = Math.max(15, settings.intervalMinutes);
      updates.push(`('availability_checker_interval_minutes', $${paramCount++}, 'How often to check torrent availability (in minutes, minimum 15)')`);
      values.push(minutes.toString());
    }
    
    if (settings.batchSize !== undefined) {
      updates.push(`('availability_checker_batch_size', $${paramCount++}, 'Number of movies to check per batch')`);
      values.push(settings.batchSize.toString());
    }

    if (updates.length > 0) {
      const query = `
        INSERT INTO settings (key, value, description)
        VALUES ${updates.join(', ')}
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
      `;
      
      await this.pool.query(query, values);
      
      // Restart the service with new settings
      await this.restart();
    }
  }

  async manualCheck(requestId: number, silent: boolean = false): Promise<AvailabilityResult> {
    logger.info(`Starting manual check with 8-second timeout for request ${requestId}${silent ? ' (silent)' : ''}`);

    // Use AbortController for more reliable cancellation
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      logger.info(`Manual check timeout reached for request ${requestId}`);
      controller.abort();
    }, 8000);

    try {
      const result = await this.performManualCheck(requestId, controller.signal, silent);
      clearTimeout(timeoutId);
      logger.info(`Manual check completed successfully for request ${requestId}`);
      return result;
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof Error && error.name === 'AbortError') {
        logger.warn(`Manual check aborted due to timeout for request ${requestId}`);
        return {
          torrentCount: 0,
          bestQuality: null,
          bestSeeders: 0,
          healthScore: 0
        };
      }
      logger.error(`Manual check failed for request ${requestId}:`, error);
      throw error;
    }
  }

  private async performManualCheck(requestId: number, signal?: AbortSignal, silent: boolean = false): Promise<AvailabilityResult> {
    if (signal?.aborted) {
      throw new Error('AbortError');
    }

    if (!(await settingsService.isJackettConfigured())) {
      throw new TorrentSearchNotConfiguredError();
    }

    const query = 'SELECT title, year, imdb_id, tmdb_id FROM requests WHERE id = $1';
    const result = await this.pool.query(query, [requestId]);
    
    if (result.rows.length === 0) {
      throw new Error('Request not found');
    }

    const row = result.rows[0];
    const movie = {
      title: row.title,
      year: row.year ? Number(row.year) : undefined,
      imdbId: row.imdb_id || undefined,
      tmdbId: row.tmdb_id || undefined
    };
    
    logger.info(`Manual check starting for request ${requestId}: "${movie.title}"`);
    
    if (signal?.aborted) {
      const error = new Error('Manual check aborted');
      error.name = 'AbortError';
      throw error;
    }
    
    const availability = await this.checkMovieAvailabilityWithSignal(movie, signal);
    logger.info(`Manual check completed for request ${requestId}:`, availability);

    // Update the database
    await this.updateAvailability(requestId, availability, silent);
    await this.logAvailabilityCheck(requestId, availability);
    
    return availability;
  }


  async getStatus(): Promise<{
    enabled: boolean;
    running: boolean;
    lastCheckTime: Date;
    intervalMinutes: number;
    batchSize: number;
  }> {
    const settings = await this.getSettings();
    return {
      enabled: settings.enabled,
      running: this.isScheduled,
      lastCheckTime: this.lastCheckTime,
      intervalMinutes: settings.intervalMinutes,
      batchSize: settings.batchSize
    };
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async getCheckPreview(): Promise<{
    requests: Array<{
      id: string;
      title: string;
      year?: number;
      posterPath?: string;
      status: string;
      requestedBy: string;
      tmdbId?: number;
    }>;
    total: number;
  }> {
    const query = `
      SELECT r.id, r.title, r.year, r.poster_path, r.status, r.tmdb_id,
             u.username as requested_by
      FROM requests r
      JOIN users u ON r.user_id = u.id
      WHERE r.status IN ('wanted', 'pending')
          AND ${NOT_HANDLED_BY_ARR}
      ORDER BY r.title
    `;
    
    const result = await this.pool.query(query);
    
    const requests = result.rows.map(row => ({
      id: row.id.toString(),
      title: row.title,
      year: row.year,
      posterPath: row.poster_path,
      status: row.status,
      requestedBy: row.requested_by,
      tmdbId: row.tmdb_id
    }));

    return {
      requests,
      total: requests.length
    };
  }

  async checkAvailabilityDetailed(silent: boolean = false): Promise<{
    message: string;
    checkedCount: number;
    updatedCount: number;
    results: Array<{
      id: string;
      title: string;
      year?: number;
      status: 'found' | 'not_found' | 'error';
      errorMessage?: string;
      torrentCount?: number;
      bestQuality?: string | null;
      bestSeeders?: number;
      healthScore?: number;
      posterPath?: string;
    }>;
  }> {
    logger.info('Starting detailed availability check');
    
    // Get all requests that need checking
    const query = `
      SELECT r.id, r.title, r.year, r.poster_path, r.tmdb_id, r.imdb_id,
             r.content_type, r.show_id, r.season_number, r.episode_number, r.episode_title,
             ts.show_title,
             EXTRACT(YEAR FROM ts.first_air_date) AS show_year
      FROM requests r
      LEFT JOIN tv_shows ts ON r.show_id = ts.id
      WHERE r.status IN ('wanted', 'pending')
          AND ${NOT_HANDLED_BY_ARR}
      ORDER BY r.title
    `;
    
    const result = await this.pool.query(query);
    
    if (result.rows.length === 0) {
      logger.info('No requests need availability checking');
      return {
        message: 'No requests found that need torrent availability checking',
        checkedCount: 0,
        updatedCount: 0,
        results: []
      };
    }

    logger.info(`Starting detailed check for ${result.rows.length} requests`);
    
    const results: Array<{
      id: string;
      title: string;
      year?: number;
      status: 'found' | 'not_found' | 'error';
      errorMessage?: string;
      torrentCount?: number;
      bestQuality?: string | null;
      bestSeeders?: number;
      healthScore?: number;
      posterPath?: string;
    }> = [];
    
    let checkedCount = 0;
    let updatedCount = 0;

    // Collect errors for batched reporting to avoid N+1 Sentry API calls
    const batchErrors: Array<{ message: string; error?: Error; context?: Record<string, unknown> }> = [];

    // Check each request's availability (movie or TV episode)
    for (const row of result.rows) {
      try {
        logger.info(`Checking detailed availability for "${row.title}" (${row.content_type || 'movie'})`);
        
        let availability;
        
        if (row.content_type === 'episode') {
          // Handle TV episode
          const episode = {
            showTitle: row.show_title,
            seasonNumber: row.season_number,
            episodeNumber: row.episode_number,
            episodeTitle: row.episode_title || row.title,
            showYear: row.show_year ? Number(row.show_year) : undefined
          };
          availability = await this.checkEpisodeAvailability(episode);
        } else {
          // Handle movie (default case for backward compatibility)
          const movie = {
            title: row.title,
            year: row.year ? Number(row.year) : undefined,
            imdbId: (row as { imdb_id?: string | null }).imdb_id || undefined,
            tmdbId: (row as { tmdb_id?: number | null }).tmdb_id || undefined
          };
          availability = await this.checkMovieAvailability(movie);
        }
        
        // Update the database with results
        await this.updateAvailability(row.id, availability, silent);

        // Log the check
        await this.logAvailabilityCheck(row.id, availability);

        // Add to results (SSE event will be batched and sent at the end)
        results.push({
          id: row.id.toString(),
          title: row.title,
          year: row.year,
          status: availability.torrentCount > 0 ? 'found' : 'not_found',
          torrentCount: availability.torrentCount,
          bestQuality: availability.bestQuality,
          bestSeeders: availability.bestSeeders,
          healthScore: availability.healthScore,
          posterPath: row.poster_path
        });
        
        if (availability.torrentCount > 0) {
          updatedCount++;
        }
        
        checkedCount++;
        
        // Rate limiting - wait between checks to avoid overwhelming Jackett
        if (checkedCount < result.rows.length) {
          await this.sleep(500); // 500ms delay between checks (reduced from 1.5s for faster batch operations)
        }
        
      } catch (error) {
        // Collect error for batched reporting instead of logging immediately
        const errorObj = error instanceof Error ? error : new Error(String(error));
        batchErrors.push({
          message: `Error checking detailed availability for request ${row.id}`,
          error: errorObj,
          context: {
            requestId: row.id,
            requestTitle: row.title,
            contentType: row.content_type || 'movie'
          }
        });
        // Log error with structured logger for immediate visibility
        logger.error(`Error checking detailed availability for request ${row.id}:`, error);

        // Log the error
        await this.logAvailabilityCheck(row.id, null, errorObj.message);
        
        // Add error result
        results.push({
          id: row.id.toString(),
          title: row.title,
          year: row.year,
          status: 'error',
          errorMessage: errorObj.message,
          posterPath: row.poster_path
        });
        
        checkedCount++;
      }
    }

    // Send batched errors to Sentry if any occurred (prevents N+1 API calls)
    if (batchErrors.length > 0) {
      logBatchedErrors(batchErrors, {
        service: 'Availability',
        operation: 'checkAvailabilityDetailed',
        extra: {
          totalChecked: checkedCount,
          totalUpdated: updatedCount
        }
      });
      logger.warn(`Detailed availability check completed with ${batchErrors.length} error(s) - see Sentry for details`);
    }

    logger.info(`Detailed availability check completed: ${checkedCount} checked, ${updatedCount} found torrents`);

    // Send single consolidated SSE event after all checks complete (prevents UI thrashing)
    if (updatedCount > 0) {
      try {
        sseManager.broadcast('request:changed', {
          changeType: 'bulk_update',
          source: 'TorrentAvailabilityCheck',
          checkedCount,
          updatedCount,
          timestamp: Date.now(),
          message: `Torrent availability check complete: ${updatedCount} of ${checkedCount} requests have available torrents`
        });
        logger.info(`📡 Sent consolidated SSE event for ${updatedCount} torrent availability updates`);
      } catch (error) {
        logger.warn('Failed to broadcast consolidated SSE event:', error);
        // Continue execution - SSE failure shouldn't block availability updates
      }
    }

    return {
      message: `Checked ${checkedCount} requests, found torrents for ${updatedCount}`,
      checkedCount,
      updatedCount,
      results
    };
  }
}

// Singleton instance
let instance: AvailabilityService | null = null;

export function initializeAvailabilityService(pool: Pool): AvailabilityService {
  if (!instance) {
    instance = new AvailabilityService(pool);
  }
  return instance;
}

export function getAvailabilityService(): AvailabilityService | null {
  return instance;
}