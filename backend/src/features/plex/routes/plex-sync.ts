import express from 'express';
import { pool } from '../../../shared/database/db';
import { createPlexSyncService } from '../services/plexSyncService';
import { authenticateToken } from '../../../shared/middleware/auth';
import { requireAdmin } from '../../../shared/middleware/auth';
import { convertHttpToHttps } from '../../../shared/utils/httpUtils';
import forYouAggregator from '../../personalization/services/forYouAggregator';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('PlexSync');
const router = express.Router();

// Global sync service instance
const plexSyncService = createPlexSyncService(pool);

/**
 * Get sync service status
 */
router.get('/status', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    const status = plexSyncService.getStatus();
    res.json(status);
  } catch (error) {
    logger.error('Error getting Plex sync status:', error);
    res.status(500).json({ error: 'Failed to get sync status' });
  }
});

/**
 * The first library sync, for the Home card (PLX-355): progress while it
 * runs, and whether a full scan has ever finished.
 */
router.get('/first-run', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    res.json(await plexSyncService.getFirstSyncStatus());
  } catch (error) {
    logger.error('Error getting first Plex sync status:', error);
    res.status(500).json({ error: 'Failed to get the library sync status' });
  }
});

/**
 * Trigger manual sync
 * Query param: ?full=true to force a full sync
 */
router.post('/sync', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const forceFull = req.query.full === 'true' || req.body.full === true;
    const stats = await plexSyncService.triggerManualSync(forceFull);
    res.json({
      message: forceFull ? 'Full manual sync completed' : 'Manual sync completed',
      stats
    });
  } catch (error) {
    logger.error('Error triggering manual sync:', error);
    res.status(500).json({ error: 'Failed to trigger manual sync' });
  }
});


/**
 * Update sync service settings
 */
router.put('/settings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { enabled, intervalMinutes } = req.body;
    
    // Validate inputs
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'enabled must be a boolean' });
    }
    
    if (typeof intervalMinutes !== 'number' || intervalMinutes < 15) {
      return res.status(400).json({ error: 'intervalMinutes must be a number >= 15' });
    }

    // Update settings in database
    const settingsService = (await import('../../admin/services/settingsService')).default;
    await settingsService.updateSetting('plex_sync_enabled', enabled.toString());
    await settingsService.updateSetting('plex_sync_interval_minutes', intervalMinutes.toString());

    // Start, stop or re-arm the running timer to match
    await plexSyncService.applySettings(enabled, intervalMinutes);

    res.json({ 
      message: 'Plex sync settings updated successfully',
      enabled,
      intervalMinutes
    });
  } catch (error) {
    logger.error('Error updating Plex sync settings:', error);
    res.status(500).json({ error: 'Failed to update sync settings' });
  }
});

/**
 * Get sync service settings
 */
router.get('/settings', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    const settingsService = (await import('../../admin/services/settingsService')).default;
    
    const enabledSetting = await settingsService.getSetting('plex_sync_enabled');
    const intervalSetting = await settingsService.getSetting('plex_sync_interval_minutes');
    const fullScanSetting = await settingsService.getSetting('plex_sync_full_scan_hours');
    const lastRunSetting = await settingsService.getSetting('plex_sync_last_run');
    const incrementalSetting = await settingsService.getSetting('plex_sync_incremental_enabled');

    res.json({
      enabled: enabledSetting?.value === 'true',
      intervalMinutes: parseInt(intervalSetting?.value || '60'),
      fullScanHours: parseInt(fullScanSetting?.value || '24'),
      lastRun: lastRunSetting?.value || null,
      incrementalEnabled: incrementalSetting?.value !== 'false'
    });
  } catch (error) {
    logger.error('Error getting Plex sync settings:', error);
    res.status(500).json({ error: 'Failed to get sync settings' });
  }
});

/**
 * Get sync statistics from database
 */
router.get('/stats', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    // Get basic statistics about synced content
    const movieStatsQuery = `
      SELECT 
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE is_active = true) as active,
        COUNT(*) FILTER (WHERE is_active = false) as inactive,
        MAX(synced_at) as last_sync
      FROM plex_movies
    `;
    
    const tvStatsQuery = `
      SELECT 
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE is_active = true) as active,
        COUNT(*) FILTER (WHERE is_active = false) as inactive,
        MAX(synced_at) as last_sync
      FROM plex_tv_shows
    `;

    const episodeStatsQuery = `
      SELECT 
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE is_active = true) as active,
        COUNT(*) FILTER (WHERE is_active = false) as inactive,
        MAX(synced_at) as last_sync
      FROM plex_tv_episodes
    `;

    const [movieStats, tvStats, episodeStats] = await Promise.all([
      pool.query(movieStatsQuery),
      pool.query(tvStatsQuery),
      pool.query(episodeStatsQuery)
    ]);

    res.json({
      movies: movieStats.rows[0],
      tvShows: tvStats.rows[0],
      episodes: episodeStats.rows[0]
    });
  } catch (error) {
    logger.error('Error getting Plex sync stats:', error);
    res.status(500).json({ error: 'Failed to get sync stats' });
  }
});

/**
 * Get recently synced content
 */
router.get('/recent', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 100);
    
    const recentMoviesQuery = `
      SELECT title, year, tmdb_id, synced_at, is_active
      FROM plex_movies 
      ORDER BY synced_at DESC 
      LIMIT $1
    `;
    
    const recentTVQuery = `
      SELECT title, year, tmdb_id, synced_at, is_active
      FROM plex_tv_shows 
      ORDER BY synced_at DESC 
      LIMIT $1
    `;

    const [recentMovies, recentTV] = await Promise.all([
      pool.query(recentMoviesQuery, [limit]),
      pool.query(recentTVQuery, [limit])
    ]);

    res.json({
      movies: recentMovies.rows,
      tvShows: recentTV.rows
    });
  } catch (error) {
    logger.error('Error getting recently synced content:', error);
    res.status(500).json({ error: 'Failed to get recent content' });
  }
});

/**
 * Clear Plex sync database and trigger fresh sync
 */
router.post('/clear', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    logger.info('🗑️ Clearing Plex sync database...');
    
    // Clear all sync tables
    await Promise.all([
      pool.query('DELETE FROM plex_tv_episodes'),
      pool.query('DELETE FROM plex_tv_shows'), 
      pool.query('DELETE FROM plex_movies')
    ]);
    
    logger.info('✅ Plex sync database cleared');
    
    // Trigger a fresh sync to repopulate
    const stats = await plexSyncService.triggerManualSync();
    
    res.json({
      message: 'Plex sync database cleared and refreshed',
      stats
    });
  } catch (error) {
    logger.error('Error clearing Plex sync database:', error);
    res.status(500).json({ error: 'Failed to clear sync database' });
  }
});

/**
 * Resync a single item by ratingKey and return the refreshed row.
 * Used by the iOS admin artwork editor after a successful PUT to Plex.
 */
router.post('/items/:kind/:ratingKey/resync', authenticateToken, requireAdmin, async (req, res) => {
  const { kind, ratingKey } = req.params;

  if (kind !== 'movie' && kind !== 'show') {
    return res.status(400).json({ error: "kind must be 'movie' or 'show'" });
  }

  try {
    // force=true: bypasses the change-detection heuristic so the row's
    // image fields get refreshed even when Plex's updatedAt hasn't moved.
    // The artwork-edit flow specifically depends on this — the heuristic
    // was designed for full-library syncs where skipping unchanged items
    // is a perf win, but here we know something changed.
    await plexSyncService.syncSingleItem(ratingKey, kind, true);
  } catch (error) {
    logger.error(`Resync failed for ${kind} ${ratingKey}:`, error);
    return res.status(502).json({ error: 'Failed to resync from Plex' });
  }

  // Bust the calling user's per-user for-you cache so the next /discover/for-you
  // fetch (triggered by the iOS .plexArtworkChanged notification) sees the new
  // image URLs in the "Recently available for you" shelf rather than the
  // 6-hour cached payload that still holds the pre-change paths.
  const userId = (req as { user?: { id?: number } }).user?.id;
  if (typeof userId === 'number') {
    forYouAggregator.invalidate(userId);
  }

  const table = kind === 'movie' ? 'plex_movies' : 'plex_tv_shows';
  try {
    const result = await pool.query(
      `SELECT poster_url, thumb_url, art_url, background_square_url, clearlogo_url
       FROM ${table}
       WHERE plex_rating_key = $1 AND is_active = true
       LIMIT 1`,
      [ratingKey]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: `${kind} not found in cache after sync` });
    }
    // Apply the same http -> proxy-image conversion the enrich endpoints
    // use, so the URLs we return match the URLs already in the iOS detail
    // VM (otherwise applying these would break image loads when iOS is off
    // the LAN that hosts the PMS).
    const requestHost = req.get('host');
    const row = result.rows[0];
    return res.json({
      poster_url: convertHttpToHttps(row.poster_url, requestHost),
      thumb_url: convertHttpToHttps(row.thumb_url, requestHost),
      art_url: convertHttpToHttps(row.art_url, requestHost),
      background_square_url: convertHttpToHttps(row.background_square_url, requestHost),
      clearlogo_url: convertHttpToHttps(row.clearlogo_url, requestHost),
    });
  } catch (error) {
    logger.error(`DB lookup failed for ${kind} ${ratingKey} after resync:`, error);
    return res.status(500).json({ error: 'Internal error' });
  }
});

export default router;
