import { Router } from 'express';
import { getPlexAvailabilityService } from '../services/plexAvailabilityService';
import plexSearchService from '../services/plexSearchService';
import plexService from '../services/plexService';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';
import { pool } from '../../../shared/database/db';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('PlexAvailability');
const router = Router();

// Get last check status for UI polling (authenticated users)
router.get('/status', authenticateToken, async (_req, res) => {
  try {
    const service = getPlexAvailabilityService();
    if (!service) {
      return res.status(503).json({ error: 'Plex availability service not initialized' });
    }

    const stats = service.getLastCheckStats();
    res.json(stats);
  } catch (error) {
    logger.error('Error getting Plex availability status:', error);
    res.status(500).json({ error: 'Failed to get Plex availability status' });
  }
});

// Get Plex availability settings (admin only)
router.get('/settings', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    const service = getPlexAvailabilityService();
    if (!service) {
      return res.status(503).json({ error: 'Plex availability service not initialized' });
    }

    const status = await service.getStatus();
    res.json(status);
  } catch (error) {
    logger.error('Error getting Plex availability settings:', error);
    res.status(500).json({ error: 'Failed to get Plex availability settings' });
  }
});

// Update Plex availability settings (admin only)
router.put('/settings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const service = getPlexAvailabilityService();
    if (!service) {
      return res.status(503).json({ error: 'Plex availability service not initialized' });
    }

    const { enabled, intervalMinutes, batchSize, reverseCheckEnabled } = req.body;
    await service.updateSettings({
      enabled,
      intervalMinutes,
      batchSize,
      reverseCheckEnabled
    });

    res.json({ message: 'Plex availability settings updated successfully' });
  } catch (error) {
    logger.error('Error updating Plex availability settings:', error);
    res.status(500).json({ error: 'Failed to update Plex availability settings' });
  }
});

// Manually check Plex availability for a specific request (admin only)
router.post('/check/:requestId', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const service = getPlexAvailabilityService();
    if (!service) {
      logger.error('PlexAvailabilityService singleton is null - service was never initialized during startup');
      return res.status(503).json({ error: 'Plex availability service not initialized' });
    }

    const requestId = parseInt(req.params.requestId, 10);
    if (isNaN(requestId)) {
      return res.status(400).json({ error: 'Invalid request ID' });
    }

    const result = await service.manualCheck(requestId);
    res.json({
      success: true,
      requestId,
      isAvailable: result.isAvailable,
      wasAvailable: result.wasAvailable,
      statusChanged: result.statusChanged,
      message: result.statusChanged 
        ? `Status changed: ${result.wasAvailable ? 'Available → Not Available' : 'Not Available → Available'}`
        : 'No status change detected'
    });
  } catch (error) {
    logger.error('Error checking Plex availability:', error);
    const message = error instanceof Error ? error.message : 'Failed to check Plex availability';
    res.status(500).json({ error: message });
  }
});

// Trigger comprehensive Plex availability check for all movies (admin only)
router.post('/check-all', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    const service = getPlexAvailabilityService();
    if (!service) {
      return res.status(503).json({ error: 'Plex availability service not initialized' });
    }

    // Run comprehensive check in background, mark as manual
    service.checkAllAvailability('manual').catch(error => {
      logger.error('Background Plex availability check failed:', error);
    });

    res.json({ message: 'Comprehensive Plex availability check started in background' });
  } catch (error) {
    logger.error('Error triggering Plex availability check:', error);
    res.status(500).json({ error: 'Failed to trigger Plex availability check' });
  }
});

// Get Plex availability logs for a specific request (admin only)
router.get('/logs/:requestId', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const requestId = parseInt(req.params.requestId, 10);
    if (isNaN(requestId)) {
      return res.status(400).json({ error: 'Invalid request ID' });
    }

    const { pool } = await import('../../../shared/database/db');
    const query = `
      SELECT 
        id,
        plex_available_before,
        plex_available_after,
        library_key,
        checked_at,
        error_message
      FROM plex_availability_logs
      WHERE request_id = $1
      ORDER BY checked_at DESC
      LIMIT 50
    `;

    const result = await pool.query(query, [requestId]);
    res.json({
      logs: result.rows,
      total: result.rows.length
    });
  } catch (error) {
    logger.error('Error getting Plex availability logs:', error);
    res.status(500).json({ error: 'Failed to get Plex availability logs' });
  }
});

// Batch check Plex availability for multiple items (authenticated users)
// Used by filmography and other bulk listing components
router.post('/check-batch', authenticateToken, async (req, res) => {
  try {
    const { items } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Items array is required' });
    }

    // Limit batch size to prevent abuse
    const MAX_BATCH_SIZE = 50;
    if (items.length > MAX_BATCH_SIZE) {
      return res.status(400).json({ error: `Maximum batch size is ${MAX_BATCH_SIZE} items` });
    }

    // The live Plex fallback used to run unconditionally; flipped to
    // opt-in because at concurrency 5 it adds 1-2s per HTTP request
    // when most items aren't in the synced DB (typical for actor
    // filmographies). Staleness is bounded by the next plex_movies
    // sync. Pass `?liveCheck=true` for up-to-the-second precision.
    const liveCheck = req.query.liveCheck === 'true';

    const results: Record<string, { isAvailable: boolean; mediaType: 'movie' | 'tv' }> = {};

    // Check the synced plex_movies database first (fast, same as web app discover)
    const movieIds = items.filter((i: { mediaType: string }) => i.mediaType === 'movie').map((i: { id: number }) => i.id);
    const dbAvailable = new Set<number>();
    const dbOverriddenUnavailable = new Set<number>();

    if (movieIds.length > 0) {
      const [plexMoviesResult, overridesResult] = await Promise.all([
        pool.query('SELECT tmdb_id FROM plex_movies WHERE tmdb_id = ANY($1) AND is_active = true', [movieIds]),
        pool.query('SELECT tmdb_id, is_available FROM plex_availability WHERE tmdb_id = ANY($1)', [movieIds])
      ]);

      for (const row of plexMoviesResult.rows) {
        dbAvailable.add(row.tmdb_id);
      }
      // Manual overrides take precedence
      for (const row of overridesResult.rows) {
        if (row.is_available) {
          dbAvailable.add(row.tmdb_id);
        } else {
          dbAvailable.delete(row.tmdb_id);
          dbOverriddenUnavailable.add(row.tmdb_id);
        }
      }
    }

    // Set results from DB lookup, collect items needing live fallback
    const needsLiveCheck: Array<{ id: number; title: string; mediaType: 'movie' | 'tv'; year?: number }> = [];
    for (const item of items) {
      const key = `${item.mediaType}-${item.id}`;
      if (item.mediaType === 'movie' && dbAvailable.has(item.id)) {
        results[key] = { isAvailable: true, mediaType: item.mediaType };
      } else if (item.mediaType === 'movie' && dbOverriddenUnavailable.has(item.id)) {
        // Manual override as unavailable — skip live check
        results[key] = { isAvailable: false, mediaType: item.mediaType };
      } else {
        results[key] = { isAvailable: false, mediaType: item.mediaType };
        if (liveCheck) needsLiveCheck.push(item);
      }
    }

    // Live Plex search for items not in the synced DB — opt-in.
    if (liveCheck && needsLiveCheck.length > 0) {
      const isConfigured = await plexService.isConfigured();
      if (isConfigured) {
        const CONCURRENCY_LIMIT = 5;
        for (let i = 0; i < needsLiveCheck.length; i += CONCURRENCY_LIMIT) {
          const batch = needsLiveCheck.slice(i, i + CONCURRENCY_LIMIT);
          await Promise.all(
            batch.map(async (item: { id: number; title: string; mediaType: 'movie' | 'tv'; year?: number }) => {
              const key = `${item.mediaType}-${item.id}`;
              try {
                let isAvailable = false;
                if (item.mediaType === 'movie') {
                  isAvailable = await plexSearchService.isMovieAvailable(item.title, item.year, item.id);
                } else if (item.mediaType === 'tv') {
                  isAvailable = await plexSearchService.isTVShowAvailable(item.title, item.year);
                }
                results[key] = { isAvailable, mediaType: item.mediaType };
              } catch (error) {
                logger.debug(`Error checking availability for ${item.title}:`, error);
              }
            })
          );
        }
      }
    }

    res.json({ results });
  } catch (error) {
    logger.error('Error in batch Plex availability check:', error);
    res.status(500).json({ error: 'Failed to check Plex availability' });
  }
});

// Check Plex availability for any movie by TMDB ID (admin only)
router.post('/check-movie/:tmdbId', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const service = getPlexAvailabilityService();
    if (!service) {
      logger.error('PlexAvailabilityService singleton is null - service was never initialized during startup');
      return res.status(503).json({ error: 'Plex availability service not initialized' });
    }

    const tmdbId = parseInt(req.params.tmdbId, 10);
    if (isNaN(tmdbId)) {
      return res.status(400).json({ error: 'Invalid TMDB ID' });
    }

    const { title } = req.body;
    if (!title) {
      return res.status(400).json({ error: 'Movie title is required' });
    }

    logger.info(`Manual Plex check for movie "${title}" (TMDB: ${tmdbId})`);
    const result = await service.checkMovieInPlex(title, undefined, tmdbId);
    logger.info(`Manual Plex check result for "${title}": found=${result.found}`);

    res.json({
      success: true,
      tmdbId,
      isAvailable: result.found,
      libraryKey: result.libraryKey,
      message: result.found
        ? `✅ "${title}" is available on Plex`
        : `⚠️ "${title}" is not found on Plex`
    });
  } catch (error) {
    logger.error('Error checking movie in Plex:', error);
    const message = error instanceof Error ? error.message : 'Failed to check movie availability';
    res.status(500).json({ error: message });
  }
});

export default router;
