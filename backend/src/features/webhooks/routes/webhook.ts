import { Router, Request, Response } from 'express';
import { WebhookAuth } from '../utils/webhookAuth';
import { webhookRateLimiter } from '../middleware/rateLimiter';
import settingsService from '../../admin/services/settingsService';
import { SchedulerService } from '../../admin/services/schedulerService';
import { getPlexAvailabilityService } from '../../plex/services/plexAvailabilityService';
import { getPlexSyncService } from '../../plex/services/plexSyncService';
import plexSearchService from '../../plex/services/plexSearchService';
import plexScrobbleSignalService from '../../personalization/services/plexScrobbleSignalService';
import { createAvailabilityCheckService } from '../../requests/services/availabilityCheckService';
import { resolveShowTmdbIdFromRatingKey, reconcileEpisodeRequestsForShow, resolveSyncRatingKeyForEvent } from '../services/tvRequestReconciler';
import { pool } from '../../../shared/database/db';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';
import multer from 'multer';
import { sseManager } from '../../../shared/services/sseManager';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Webhook');
const router = Router();
// Plex's multipart body is a JSON `payload` field plus at most one thumbnail.
// Bound it in memory so an unauthenticated caller can't stream a huge upload
// into the process (PLX-397).
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 10, fieldSize: 1024 * 1024 },
});
const MATCHABLE_REQUEST_STATUSES = ['acquiring', 'approved', 'wanted', 'pending'];

/**
 * Check if any requests match the newly synced Plex content and update them to available
 * @returns The number of requests that were updated to 'available' status
 */
async function checkAndUpdateMatchingRequests(ratingKey: string, type: 'movie' | 'show', title?: string): Promise<number> {
  try {
    // Get the synced item's metadata from the database
    let syncedItem: { tmdb_id?: number; imdb_id?: string; title?: string; year?: number } | null = null;
    
    if (type === 'movie') {
      const result = await pool.query(
        'SELECT tmdb_id, imdb_id, title, year FROM plex_movies WHERE plex_rating_key = $1',
        [ratingKey]
      );
      if (result.rows.length > 0) {
        syncedItem = result.rows[0];
      }
    } else {
      // TV: resolve the owning show's tmdb id from the event ratingKey (show
      // or episode), then flip every matchable episode request whose
      // (season, episode) now exists active in plex_tv_episodes. Id-based, so
      // robust to Plex/TMDB title mismatches (e.g. "Schitt$ Creek").
      const showTmdbId = await resolveShowTmdbIdFromRatingKey(pool, ratingKey);
      if (!showTmdbId) {
        logger.debug(`No synced show resolved for TV ratingKey: ${ratingKey}, skipping request matching`);
        return 0;
      }

      const availabilityCheckService = createAvailabilityCheckService(pool);
      const updatedCount = await reconcileEpisodeRequestsForShow(
        pool,
        availabilityCheckService,
        showTmdbId,
        MATCHABLE_REQUEST_STATUSES,
        'plex-webhook:library.new'
      );

      if (updatedCount > 0) {
        logger.info(`Updated ${updatedCount} episode request(s) to available for show tmdb ${showTmdbId} (ratingKey: ${ratingKey})`);
      }
      return updatedCount;
    }
    
    if (!syncedItem) {
      logger.debug(`No synced item found for ratingKey: ${ratingKey}, skipping request matching`);
      return 0;
    }
    
    // Find matching requests (by TMDB ID, IMDB ID, or title+year)
    const queries: string[] = [];
    const params: unknown[] = [];
    let paramIndex = 1;
    
    if (syncedItem.tmdb_id) {
      queries.push(`tmdb_id = $${paramIndex}`);
      params.push(syncedItem.tmdb_id);
      paramIndex++;
    }
    
    if (syncedItem.imdb_id) {
      queries.push(`imdb_id = $${paramIndex}`);
      params.push(syncedItem.imdb_id);
      paramIndex++;
    }
    
    if (syncedItem.title && syncedItem.year) {
      queries.push(`(LOWER(title) = LOWER($${paramIndex}) AND EXTRACT(YEAR FROM release_date::date) = $${paramIndex + 1})`);
      params.push(syncedItem.title, syncedItem.year);
      paramIndex += 2;
    }
    
    if (queries.length === 0) {
      logger.debug(`No matching criteria available for ratingKey: ${ratingKey}, skipping request matching`);
      return 0;
    }
    
    // Find active requests that match. PlexDrop and other clients can leave
    // newly processed requests in either pre-download or in-flight states.
    //
    // The `available AND NOT plex_available` arm is the "downloaded, awaiting a
    // Plex scan" state: put.io completion flips a request to 'available' while
    // Plex hasn't indexed the file yet (UI shows it as "Downloaded"). Matching
    // only on MATCHABLE_REQUEST_STATUSES skipped those rows entirely, so the
    // library.new event never flipped plex_available or sent the availability
    // notification — exactly the case this webhook exists to catch.
    const statusParamIndex = paramIndex;
    params.push(MATCHABLE_REQUEST_STATUSES);
    const matchingRequests = await pool.query(
      `SELECT id, title, status, tmdb_id, imdb_id, content_type, user_id, year
       FROM requests
       WHERE (
           status = ANY($${statusParamIndex})
           OR (status = 'available' AND plex_available = false)
         )
         AND archived_at IS NULL
         AND (${queries.join(' OR ')})
       ORDER BY requested_at DESC`,
      params
    );
    
    if (matchingRequests.rows.length === 0) {
      logger.debug(`No matching requests found for synced item: ${title || syncedItem.title || 'unknown'}`);
      return 0;
    }
    
    logger.info(`Found ${matchingRequests.rows.length} matching request(s) for newly synced content: ${title || syncedItem.title || 'unknown'}`);
    
    // Update each matching request to 'available' status
    let updatedCount = 0;
    const availabilityCheckService = createAvailabilityCheckService(pool);
    for (const request of matchingRequests.rows) {
      try {
        await availabilityCheckService.updateRequestToAvailable(request, 'plex-webhook:library.new', {
          plexMovieKey: ratingKey,
        });
        
        updatedCount++;
        logger.debug(`Updated request ${request.id} (${request.title}) from '${request.status}' to 'available' - matched newly synced Plex content`);
      } catch (error) {
        logger.error(`Failed to update request ${request.id}:`, error);
      }
    }
    
    return updatedCount;
  } catch (error) {
    logger.error('Error checking and updating matching requests:', error);
    throw error;
  }
}

/**
 * Public webhook endpoint for triggering Plex availability checks
 * Called by external download managers when content is ready
 */
router.post(
  '/plex-check',
  // Apply rate limiting
  (req, res, next) => webhookRateLimiter.middleware(req, res, next),
  async (req: Request, res: Response) => {
    const startTime = Date.now();

    // Get client IP
    const ipAddress = getClientIp(req);

    // Initialize response data for logging
    let responseStatus = 200;
    let responseBody: Record<string, unknown> = { success: false };
    let errorMessage: string | undefined;

    try {
      // Check if webhooks are enabled
      if (!(await WebhookAuth.isWebhookEnabled())) {
        responseStatus = 503;
        responseBody = { error: 'Webhook service unavailable' };
        await logWebhookCall(req, ipAddress, responseStatus, responseBody);
        return res.status(responseStatus).json(responseBody);
      }

      // Verify API key
      const providedKey = req.headers['x-webhook-key'] as string;
      if (!providedKey) {
        responseStatus = 401;
        responseBody = { error: 'Missing API key' };
        await logWebhookCall(req, ipAddress, responseStatus, responseBody);
        return res.status(responseStatus).json(responseBody);
      }

      const setting = await settingsService.getSetting('webhook_api_key');
      const storedHash = setting?.value;
      if (!storedHash || !(await WebhookAuth.verifyApiKey(providedKey, storedHash))) {
        responseStatus = 401;
        responseBody = { error: 'Invalid API key' };
        await logWebhookCall(req, ipAddress, responseStatus, responseBody);
        return res.status(responseStatus).json(responseBody);
      }

      // Check IP whitelist
      if (!(await WebhookAuth.isIpAllowed(ipAddress))) {
        responseStatus = 403;
        responseBody = { error: 'IP address not allowed' };
        await logWebhookCall(req, ipAddress, responseStatus, responseBody);
        return res.status(responseStatus).json(responseBody);
      }

      // Parse request body for targeted check (optional)
      const { title, tmdbId, imdbId, type, season, episode } = req.body || {};

      // Log concisely - only show what was actually provided
      const targetInfo = title || tmdbId ? ` for ${title || `TMDB:${tmdbId}`}` : '';
      logger.info(`🪝 Webhook: Plex check triggered${targetInfo} [${ipAddress}]`);

      // Trigger availability check based on provided data
      if (tmdbId || imdbId || title) {
        // Targeted check for specific content
        await performTargetedCheck({
          title,
          tmdbId,
          imdbId,
          type: type || 'movie',
          season,
          episode
        });
      } else {
        // Full check via scheduler
        const scheduler = SchedulerService.getInstance();
        if (scheduler) {
          await scheduler.triggerManualCheck();
        } else {
          // Fallback to direct availability check
          const plexService = getPlexAvailabilityService();
          if (plexService) {
            await plexService.checkAllAvailability();
          }
        }
      }

      // Success response
      responseStatus = 200;
      responseBody = {
        success: true,
        message: 'Plex availability check triggered',
        timestamp: new Date().toISOString(),
        processingTime: Date.now() - startTime
      };

      // Log successful webhook call
      await logWebhookCall(req, ipAddress, responseStatus, responseBody);

      res.status(responseStatus).json(responseBody);
    } catch (error) {
      logger.error('❌ Webhook error:', error);
      errorMessage = error instanceof Error ? error.message : 'Internal server error';

      responseStatus = 500;
      responseBody = { error: 'Internal server error' };

      // Log error
      await logWebhookCall(req, ipAddress, responseStatus, responseBody, errorMessage);

      res.status(responseStatus).json(responseBody);
    }
  }
);

/**
 * Plex webhook endpoint for real-time library events (Phase 3)
 * Receives events from Plex Media Server for instant sync updates
 *
 * Supported events:
 * - media.scrobble: User finished watching (update watch status)
 * - media.stop: User stopped playback (broadcast SSE)
 * - media.pause: User paused playback (broadcast SSE)
 * - library.new: New content added to library (sync new item)
 * - library.on.deck: Content added to continue watching
 */
router.post(
  '/plex-event',
  // Plex sends multipart/form-data, need multer to parse
  // upload.any() accepts any field name; the limits above still apply, and a
  // body over them is answered 413 rather than reaching the error handler.
  (req, res, next) => upload.any()(req, res, (err?: unknown) => {
    if (err instanceof multer.MulterError) {
      return res.status(413).json({ error: 'Webhook body too large' });
    }
    return next(err);
  }),
  // Apply rate limiting
  (req, res, next) => webhookRateLimiter.middleware(req, res, next),
  async (req: Request, res: Response) => {
    const startTime = Date.now();
    const ipAddress = getClientIp(req);

    let responseStatus = 200;
    let responseBody: Record<string, unknown> = { success: false };
    let errorMessage: string | undefined;
    let event: string | undefined;

    try {
      // Check if webhooks are enabled
      if (!(await WebhookAuth.isWebhookEnabled())) {
        responseStatus = 503;
        responseBody = { error: 'Webhook service unavailable' };
        await logWebhookCall(req, ipAddress, responseStatus, responseBody);
        return res.status(responseStatus).json(responseBody);
      }

      // Verify API key from header OR query parameter (Plex limitation workaround)
      const providedKey = (req.headers['x-webhook-key'] as string) || (req.query.api_key as string);
      if (!providedKey) {
        responseStatus = 401;
        responseBody = { error: 'Missing API key (provide via X-Webhook-Key header or api_key query param)' };
        await logWebhookCall(req, ipAddress, responseStatus, responseBody);
        return res.status(responseStatus).json(responseBody);
      }

      const setting = await settingsService.getSetting('webhook_api_key');
      const storedHash = setting?.value;
      if (!storedHash || !(await WebhookAuth.verifyApiKey(providedKey, storedHash))) {
        responseStatus = 401;
        responseBody = { error: 'Invalid API key' };
        await logWebhookCall(req, ipAddress, responseStatus, responseBody);
        return res.status(responseStatus).json(responseBody);
      }

      // Check IP whitelist
      if (!(await WebhookAuth.isIpAllowed(ipAddress))) {
        responseStatus = 403;
        responseBody = { error: 'IP address not allowed' };
        await logWebhookCall(req, ipAddress, responseStatus, responseBody);
        return res.status(responseStatus).json(responseBody);
      }

      // Parse Plex payload (sent as multipart form data with JSON in 'payload' field)
      const payloadStr = req.body.payload;
      if (!payloadStr) {
        responseStatus = 400;
        responseBody = { error: 'Missing payload field' };
        await logWebhookCall(req, ipAddress, responseStatus, responseBody);
        return res.status(responseStatus).json(responseBody);
      }

      const payload = JSON.parse(payloadStr);
      event = payload.event;
      const metadata = payload.Metadata;

      logger.info(`🪝 Plex Webhook: Received event "${event}" for ${metadata?.title || 'unknown'} [${ipAddress}]`);

      // Helper function to check if user is admin
      const isAdminUser = async (userId: number): Promise<boolean> => {
        try {
          const result = await pool.query('SELECT is_admin FROM users WHERE id = $1', [userId]);
          return result.rows.length > 0 && result.rows[0].is_admin === true;
        } catch {
          return false;
        }
      };

      // Broadcast notification to all admin users
      try {
        await sseManager.broadcastToAdmins('plex:webhook-event', {
          event,
          title: metadata?.title || 'Unknown',
          type: metadata?.type || 'unknown',
          ratingKey: metadata?.ratingKey,
          timestamp: new Date().toISOString()
        }, isAdminUser);
        logger.debug(`📢 Broadcasted plex:webhook-event to admin users`);
      } catch (error) {
        logger.warn('Failed to broadcast webhook event to admins:', error);
        // Continue execution - SSE failure shouldn't block webhook processing
      }

      // Get sync service
      const plexSyncService = getPlexSyncService(pool);

      // Handle different Plex events
      switch (event) {
        case 'media.scrobble':
          // User finished watching - update watch status
          if (metadata?.ratingKey && metadata?.viewCount !== undefined) {
            await plexSyncService.updateWatchStatus(
              metadata.ratingKey,
              metadata.viewCount
            );
            // Invalidate watch status cache so fresh data is fetched immediately
            plexSearchService.invalidateWatchStatusCache(metadata.ratingKey);
          }
          // Feed the watch into the account's taste profile (PLX-342).
          // Never throws, and not awaited: Plex expects a quick 200.
          void plexScrobbleSignalService.record(payload.Account, metadata);
          break;

        case 'library.new':
          // New content added - sync the item
          if (metadata?.ratingKey && metadata?.type) {
            const itemType = metadata.type === 'movie' ? 'movie' : 'show';
            // For TV, library.new fires at episode/season/show level. Sync (and
            // match against) the owning SHOW ratingKey so syncSingleItem('show')
            // populates plex_tv_shows + plex_tv_episodes; a /children fetch on an
            // episode/season ratingKey returns no episodes (so the new episode
            // would never land in plex_tv_episodes and nothing would reconcile).
            const syncRatingKey = resolveSyncRatingKeyForEvent(metadata) ?? metadata.ratingKey;
            await plexSyncService.syncSingleItem(syncRatingKey, itemType);

            // After syncing, check if any requests match this newly added content
            let updatedRequestCount = 0;
            try {
              updatedRequestCount = await checkAndUpdateMatchingRequests(syncRatingKey, itemType, metadata?.title);
            } catch (error) {
              logger.warn('Failed to check matching requests after library.new sync:', error);
              // Continue - this is a non-critical operation
            }
            
            // Emit SSE event to trigger homepage section refreshes
            // Only emit if requests were actually updated, and include the actual count
            try {
              sseManager.broadcast('plex:library-new', {
                type: itemType,
                ratingKey: metadata.ratingKey,
                title: metadata.title,
                updatedRequestCount,
                timestamp: Date.now()
              });
              logger.debug(`📡 Broadcasted SSE event 'plex:library-new' for ${itemType}: ${metadata.title} (${updatedRequestCount} requests updated)`);
            } catch (error) {
              logger.warn('Failed to broadcast plex:library-new SSE event:', error);
            }
          }
          break;

        case 'library.on.deck':
          // Content added to continue watching - could update watch status
          if (metadata?.ratingKey && metadata?.viewCount !== undefined) {
            await plexSyncService.updateWatchStatus(
              metadata.ratingKey,
              metadata.viewCount
            );
          }
          break;

        case 'media.stop':
        case 'media.pause':
          // Playback state change - broadcast to all clients for real-time UI updates
          sseManager.broadcast('plex:playback-state', {
            event,
            ratingKey: metadata?.ratingKey,
            title: metadata?.title,
            type: metadata?.type,
            user: payload.Account?.title,
            timestamp: Date.now()
          });
          logger.debug(`📡 Broadcasted SSE 'plex:playback-state' for "${event}" - ${metadata?.title || 'unknown'} (user: ${payload.Account?.title || 'unknown'})`);
          break;

        default:
          logger.info(`ℹ️  Plex Webhook: Ignoring unsupported event type "${event}"`);
      }

      responseStatus = 200;
      responseBody = {
        success: true,
        message: `Plex event "${event}" processed`,
        timestamp: new Date().toISOString(),
        processingTime: Date.now() - startTime
      };

      await logWebhookCall(req, ipAddress, responseStatus, responseBody, undefined, event);
      res.status(responseStatus).json(responseBody);

    } catch (error) {
      logger.error('❌ Plex webhook error:', error);
      errorMessage = error instanceof Error ? error.message : 'Internal server error';

      responseStatus = 500;
      responseBody = { error: 'Internal server error' };

      // Try to extract event name from body if not already set
      if (!event && req.body?.payload) {
        try {
          const payload = typeof req.body.payload === 'string' 
            ? JSON.parse(req.body.payload) 
            : req.body.payload;
          event = payload?.event;
        } catch {
          // Ignore parse errors - event will remain undefined
        }
      }

      await logWebhookCall(req, ipAddress, responseStatus, responseBody, errorMessage, event);
      res.status(responseStatus).json(responseBody);
    }
  }
);

/**
 * Get recent webhook logs (admin only)
 * This endpoint requires standard admin authentication
 */
// PLX-394: these rows hold Plex payloads (accounts, player IPs, viewing).
router.get('/logs', authenticateToken, requireAdmin, async (req: Request, res: Response) => {
  try {
    const limit = Math.min(parseInt(req.query.limit as string) || 100, 1000);
    const offset = parseInt(req.query.offset as string) || 0;

    const result = await pool.query(
      `SELECT * FROM webhook_logs
       ORDER BY created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    res.json({
      logs: result.rows,
      total: result.rowCount
    });
  } catch (error) {
    logger.error('Error fetching webhook logs:', error);
    res.status(500).json({ error: 'Failed to fetch webhook logs' });
  }
});

/**
 * The caller's IP, for the allowlist and the audit log (PLX-397).
 *
 * `req.ip` honours the `trust proxy` setting, so X-Forwarded-For counts only
 * when TRUST_PROXY says a proxy sets it. Reading the header directly let any
 * client name an allowlisted address and pass the IP check.
 */
function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/**
 * Log webhook call for audit trail
 */
async function logWebhookCall(
  req: Request,
  ipAddress: string,
  responseStatus: number,
  responseBody: Record<string, unknown>,
  error?: string,
  eventName?: string
): Promise<void> {
  // Extract event name from body if not provided
  let extractedEventName = eventName;
  
  if (!extractedEventName && req.body) {
    // For plex-event webhook, extract from payload
    if (req.body.payload) {
      try {
        const payload = typeof req.body.payload === 'string' 
          ? JSON.parse(req.body.payload) 
          : req.body.payload;
        extractedEventName = payload.event;
      } catch {
        // Ignore parse errors
      }
    }
  }

  await WebhookAuth.logWebhookCall({
    endpoint: req.path,
    method: req.method,
    ipAddress,
    headers: req.headers,
    body: req.body,
    responseStatus,
    responseBody,
    error,
    eventName: extractedEventName
  });
}

/**
 * Perform targeted check for specific content
 */
async function performTargetedCheck(params: {
  title?: string;
  tmdbId?: number;
  imdbId?: string;
  type: string;
  season?: number;
  episode?: number;
}): Promise<void> {
  const targetInfo = params.title || params.tmdbId || params.imdbId || 'unspecified content';
  logger.info(`🎯 Performing targeted check: ${targetInfo}`);

  // For now, trigger a full check
  // TODO: In the future, implement targeted checks for specific content
  const plexService = getPlexAvailabilityService();

  if (!plexService) {
    logger.warn('⚠️ PlexAvailabilityService unavailable');
    return;
  }

  await plexService.checkAllAvailability();
}

export default router;
