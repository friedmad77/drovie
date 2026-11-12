import { Router, Response } from 'express';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import settingsService, { SettingUpdate } from '../../admin/services/settingsService';
import configHelper from '../../../shared/utils/configHelper';
import { clearAllCaches, getCacheStats, clearMovieCache } from '../../movies/routes/index';
import { SchedulerService } from '../services/schedulerService';
import emailService from '../services/emailService';
import auditLogService from '../services/auditLogService';
import { WebhookAuth } from '../../webhooks/utils/webhookAuth';
import { pool } from '../../../shared/database/db';
import { FOREIGN_FILTERED_SHELF_CACHES } from '../../../shared/cache/cacheKeys';
import { createServiceLogger } from '../../../utils/logger';
import { resendEmailProvider, smtpEmailProvider, getActiveProvider, clearAllProviderCaches } from '../services/emailProviders';
import traktService from '../../movies/services/traktService';
import plexSearchService from '../../plex/services/plexSearchService';
import { buildSectionConfig } from '../services/sectionConfigService';
import tasteSummaryService from '../../personalization/services/tasteSummaryService';
import forYouAggregator from '../../personalization/services/forYouAggregator';
import { backdropUrl } from '../../../shared/tmdb/imageUrls';
import { defaultAppUrl } from '../../../shared/utils/basePath';
import { getPlexSyncService } from '../../plex/services/plexSyncService';

/** Keys the running Plex sync timer is armed from; saving one re-applies them. */
const PLEX_SYNC_TIMER_KEYS = new Set(['plex_sync_enabled', 'plex_sync_interval_minutes']);
/** Keys the background scheduler is armed from; saving one re-applies them. */
const SCHEDULER_TIMER_KEYS = new Set(['plex_auto_detection', 'plex_detection_interval_minutes']);

const logger = createServiceLogger('Settings');
const router = Router();

// The list of threshold-dependent shelf caches lives in shared/cache/cacheKeys
// so it can be tested against generateCacheKey without importing this route.
const NOTABILITY_SETTING_KEYS = new Set(['min_foreign_vote_count', 'min_foreign_tv_vote_count']);

/**
 * Whether a setting's new value differs from what's currently stored. Must be
 * called BEFORE the update is written. On a read error we assume it changed so
 * the (cheap, idempotent) invalidation still runs.
 */
async function settingValueChanged(key: string, newValue: unknown): Promise<boolean> {
  try {
    const current = await settingsService.getSetting(key);
    return !current || String(current.value) !== String(newValue);
  } catch {
    return true;
  }
}

/**
 * Drop the discovery shelf caches and every user's For You cache so the next
 * request recomputes under the new notability threshold. The admin Settings
 * page submits ALL settings on every save, so callers must gate this on an
 * actual value change (see settingValueChanged) — not mere key presence — to
 * avoid blowing away warm shelves on unrelated saves.
 */
async function invalidateForeignFilteredCaches(): Promise<void> {
  try {
    const ApiResponseCacheService = (await import('../services/apiResponseCacheService')).default;
    const apiCacheService = new ApiResponseCacheService(pool);
    await Promise.all(
      FOREIGN_FILTERED_SHELF_CACHES.map(cacheType => apiCacheService.invalidateCache(cacheType))
    );
    forYouAggregator.invalidateAll();
    logger.info('🌐 Notability threshold changed — invalidated discovery + For You caches');
  } catch (error) {
    logger.error('Failed to invalidate caches after notability threshold change:', error);
  }
}

// Get public UI settings (no authentication required)
// Used by login page and other unauthenticated pages
router.get('/public-ui', async (_req, res: Response) => {
  try {
    const loginDesignSetting = await settingsService.getSetting('login_page_design');

    res.json({
      login_page_design: loginDesignSetting?.value || 'default'
    });
  } catch (error) {
    logger.error('Error fetching public UI settings:', error);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// Get Sentry configuration for frontend (no authentication required)
// Returns only non-sensitive configuration needed for frontend Sentry initialization
router.get('/sentry/frontend', async (_req, res: Response) => {
  try {
    const config = await settingsService.getSentryConfig();

    // Only return non-sensitive frontend configuration
    res.json({
      enabled: config.enabled,
      dsn: config.frontendDsn || null, // Return null if not configured (will use hardcoded fallback)
      environment: config.environment,
      tracesSampleRate: config.tracesSampleRate,
      logLevel: config.logLevel,
      replaySampleRate: config.replaySampleRate,
      replayOnErrorRate: config.replayOnErrorRate
    });
  } catch (error) {
    logger.error('Error fetching Sentry frontend config:', error);
    // Return defaults on error so frontend can still initialize
    res.json({
      enabled: true,
      dsn: null,
      environment: 'production',
      tracesSampleRate: 0.1,
      logLevel: 'warning',
      replaySampleRate: 0.1,
      replayOnErrorRate: 1.0
    });
  }
});

// Get all settings (admin only)
router.get('/', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const settings = await settingsService.getAllSettings();
    logger.info(`📋 Settings fetched: ${settings.length} items`);

    // Return actual values for admin users (no masking)
    res.json(settings);
  } catch (error) {
    logger.error('Error fetching settings:', error);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// Get public settings (for UI feature toggles) - requires authentication
router.get('/public', authenticateToken, async (_req: AuthenticatedRequest, res) => {
  try {
    const settings = await settingsService.getPublicSettings();
    
    // Return as key-value pairs for easier frontend consumption
    const settingsMap = settings.reduce((acc, setting) => {
      acc[setting.key] = setting.value;
      return acc;
    }, {} as Record<string, string | null>);
    
    // Add section configuration to the response (shared builder)
    const sectionConfig = await buildSectionConfig();
    settingsMap._sectionConfig = JSON.stringify(sectionConfig);

    res.json(settingsMap);
  } catch (error) {
    logger.error('Error fetching public settings:', error);
    res.status(500).json({ error: 'Failed to fetch public settings' });
  }
});

// Update section configuration (admin only) - MUST be before /:key route
router.put('/sections', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { sectionOrder, sectionTitles, sectionEnabled } = req.body;

    const updates: SettingUpdate[] = [];
    const titleUpserts: { key: string; value: string; description: string }[] = [];

    // Update section order
    if (sectionOrder && Array.isArray(sectionOrder)) {
      updates.push({
        key: 'homepage_section_order',
        value: JSON.stringify(sectionOrder)
      });
    }

    // Upsert section titles (may not exist in DB yet)
    if (sectionTitles && typeof sectionTitles === 'object') {
      Object.entries(sectionTitles).forEach(([sectionId, title]) => {
        // Convert hyphens to underscores for database storage (database-friendly)
        const dbSectionId = sectionId.replace(/-/g, '_');

        titleUpserts.push({
          key: `section_title_${dbSectionId}`,
          value: title as string,
          description: `Custom title for ${sectionId} section`
        });
      });
    }

    // Update section enabled states
    if (sectionEnabled && typeof sectionEnabled === 'object') {
      Object.entries(sectionEnabled).forEach(([sectionId, enabled]) => {
        // Map section IDs to their corresponding setting keys
        let settingKey = '';
        switch (sectionId) {
          case 'featured-movies':
            settingKey = 'enable_trending_movies';
            break;
          case 'featured-tv':
            settingKey = 'enable_featured_tv_shows';
            break;
          case 'in-theaters':
            settingKey = 'enable_in_theaters';
            break;
          case 'popular-people':
            settingKey = 'enable_popular_people';
            break;
          case 'streaming-movies':
            settingKey = 'enable_streaming_movies';
            break;
          case 'streaming-tv':
            settingKey = 'enable_streaming_tv_shows';
            break;
          case 'recently-added-tv':
            settingKey = 'enable_recently_added_tv_shows';
            break;
          case 'recently-added-movies':
            settingKey = 'enable_recently_added';
            break;
          case 'continue-watching':
            settingKey = 'enable_continue_watching';
            break;
          case 'for-you':
            settingKey = 'enable_for_you';
            break;
          case 'request-stats':
            settingKey = 'enable_request_statistics';
            break;
          case 'curated-lists-promo':
            settingKey = 'enable_curated_lists_promo';
            break;
          // pending-approvals, ready-for-download, and user-requests are always enabled
          case 'pending-approvals':
          case 'ready-for-download':
          case 'user-requests':
            // These sections are always enabled, skip them
            break;
        }

        if (settingKey) {
          updates.push({
            key: settingKey,
            value: enabled ? 'true' : 'false'
          });
        }
      });
    }

    // Update existing settings (order, enabled states)
    if (updates.length > 0) {
      await settingsService.updateMultipleSettings(updates);
      updates.forEach(update => configHelper.clearCache(update.key));
    }

    // Upsert section titles (INSERT or UPDATE since they may not exist yet)
    if (titleUpserts.length > 0) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const upsert of titleUpserts) {
          await client.query(`
            INSERT INTO settings (key, value, description, category, is_sensitive)
            VALUES ($1, $2, $3, 'section_config', false)
            ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP
          `, [upsert.key, upsert.value, upsert.description]);
        }
        await client.query('COMMIT');
        titleUpserts.forEach(u => configHelper.clearCache(u.key));
      } catch (err) {
        await client.query('ROLLBACK');
        logger.error('Error upserting section titles:', err);
      } finally {
        client.release();
      }
    }
    
    // Log audit event for section configuration changes
    await auditLogService.logEvent(
      req,
      'settings_change',
      {
        setting_type: 'section_configuration',
        changes: {
          sectionOrder: sectionOrder || null,
          sectionTitles: sectionTitles || null,
          sectionEnabled: sectionEnabled || null
        }
      }
    );
    
    res.json({ success: true, message: 'Section configuration updated successfully' });
  } catch (error) {
    logger.error('Error updating section configuration:', error);
    res.status(500).json({ error: 'Failed to update section configuration' });
  }
});

// Update scheduler settings and restart if needed (admin only) - MUST be before /:key route
router.put('/scheduler', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { enabled, intervalMinutes } = req.body;

    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'enabled must be a boolean' });
    }

    if (typeof intervalMinutes !== 'number' || intervalMinutes < 5) {
      return res.status(400).json({ error: 'intervalMinutes must be a number >= 5' });
    }
    
    // Update settings
    await settingsService.updateSetting('plex_auto_detection', enabled.toString());
    await settingsService.updateSetting('plex_detection_interval_minutes', intervalMinutes.toString());

    logger.info(`📅 Scheduler: ${enabled ? 'enabled' : 'disabled'}, interval: ${intervalMinutes}min`);

    // Respond immediately
    // Log audit event for scheduler settings changes
    await auditLogService.logEvent(
      req,
      'settings_change',
      {
        setting_type: 'scheduler_settings',
        changes: {
          enabled,
          intervalMinutes
        }
      }
    );
    
    res.json({
      success: true,
      message: 'Scheduler settings updated successfully',
      isEnabled: enabled,
      intervalMinutes
    });

    // Start, stop or re-arm the scheduler to match (fire-and-forget)
    setTimeout(async () => {
      try {
        await SchedulerService.getInstance().applySettings(enabled, intervalMinutes);
      } catch (schedulerError) {
        logger.error('❌ Error updating scheduler:', schedulerError);
      }
    }, 100);
  } catch (error) {
    logger.error('❌ Error updating scheduler settings:', error);
    res.status(500).json({ error: 'Failed to update scheduler settings' });
  }
});

// Update a single setting (admin only)
router.put('/:key', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { key } = req.params;
    const { value } = req.body;
    
    if (value === undefined) {
      return res.status(400).json({ error: 'Value is required' });
    }
    
    // Capture whether a notability threshold actually changed BEFORE writing.
    const isNotabilityKey = NOTABILITY_SETTING_KEYS.has(key);
    const notabilityValueChanged = isNotabilityKey ? await settingValueChanged(key, value) : false;

    const updatedSetting = await settingsService.updateSetting(key, value);

    // Clear cache for this setting (configHelper caches the threshold value)
    configHelper.clearCache(key);
    if (isNotabilityKey && notabilityValueChanged) {
      await invalidateForeignFilteredCaches();
    }
    if (PLEX_SYNC_TIMER_KEYS.has(key)) {
      await getPlexSyncService(pool).applyStoredSettings();
    }
    if (SCHEDULER_TIMER_KEYS.has(key)) {
      await SchedulerService.getInstance().applyStoredSettings();
    }
    if (key === 'anthropic_api_key') {
      // Invalidate the in-memory client/key cache so the new value takes
      // effect on the next signal write instead of waiting on the 5-min TTL.
      tasteSummaryService.invalidateApiKeyCache();
    }
    
    // Mask sensitive value in response
    const maskedSetting = {
      ...updatedSetting,
      value: updatedSetting.is_sensitive && updatedSetting.value ? '••••••••' : updatedSetting.value
    };
    
    // Log audit event for single setting change
    await auditLogService.logEvent(
      req,
      'settings_change',
      {
        setting_type: 'single_setting',
        changes: {
          key,
          value: updatedSetting.is_sensitive ? '[SENSITIVE_VALUE]' : value
        }
      }
    );
    
    res.json(maskedSetting);
  } catch (error) {
    logger.error('Error updating setting:', error);
    if (error instanceof Error && error.message.includes('not found')) {
      res.status(404).json({ error: error.message });
    } else {
      res.status(500).json({ error: 'Failed to update setting' });
    }
  }
});

// Update multiple settings (admin only)
router.put('/', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const updates: SettingUpdate[] = req.body;

    if (!Array.isArray(updates)) {
      return res.status(400).json({ error: 'Request body must be an array of setting updates' });
    }

    // Filter out webhook_api_key updates with special marker
    const filteredUpdates = updates.filter(update => {
      if (update.key === 'webhook_api_key' && update.value === '__keep_existing__') {
        logger.info('🔐 Skipping webhook_api_key update - keeping existing hash');
        return false;
      }
      return true;
    });

    // Validate updates
    for (const update of filteredUpdates) {
      if (!update.key || update.value === undefined) {
        return res.status(400).json({ error: 'Each update must have key and value properties' });
      }
    }

    // Capture which notability thresholds actually changed BEFORE writing — the
    // Settings page submits every key on each save, so presence alone isn't
    // enough to justify invalidating warm shelves.
    const notabilityUpdates = filteredUpdates.filter(update => NOTABILITY_SETTING_KEYS.has(update.key));
    const notabilityValueChanged = notabilityUpdates.length > 0
      && (await Promise.all(notabilityUpdates.map(u => settingValueChanged(u.key, u.value)))).some(Boolean);

    const updatedSettings = await settingsService.updateMultipleSettings(filteredUpdates);

    // Clear cache for all updated settings (configHelper caches threshold values)
    updates.forEach(update => configHelper.clearCache(update.key));
    if (notabilityValueChanged) await invalidateForeignFilteredCaches();
    if (filteredUpdates.some(update => PLEX_SYNC_TIMER_KEYS.has(update.key))) {
      await getPlexSyncService(pool).applyStoredSettings();
    }
    if (filteredUpdates.some(update => SCHEDULER_TIMER_KEYS.has(update.key))) {
      await SchedulerService.getInstance().applyStoredSettings();
    }

    // Mask sensitive values in response
    const maskedSettings = updatedSettings.map(setting => ({
      ...setting,
      value: setting.is_sensitive && setting.value ? '••••••••' : setting.value
    }));
    
    // Log audit event for multiple settings changes
    await auditLogService.logEvent(
      req,
      'settings_change',
      {
        setting_type: 'multiple_settings',
        changes: {
          updated_keys: updates.map(u => u.key),
          sensitive_keys: updatedSettings.filter(s => s.is_sensitive).map(s => s.key)
        }
      }
    );
    
    res.json(maskedSettings);
  } catch (error) {
    logger.error('Error updating settings:', error);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// Get section configuration (admin only) - MUST be before /:key route
router.get('/sections', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const settings = await settingsService.getAllSettings();

    // Get section order
    const orderSetting = settings.find(s => s.key === 'homepage_section_order');
    const sectionOrder = orderSetting ? JSON.parse(orderSetting.value || '[]') : [];

    // Ensure continue-watching is in section order (add after user-requests if missing)
    if (!sectionOrder.includes('continue-watching')) {
      const userRequestsIndex = sectionOrder.indexOf('user-requests');
      if (userRequestsIndex !== -1) {
        sectionOrder.splice(userRequestsIndex + 1, 0, 'continue-watching');
      } else {
        sectionOrder.push('continue-watching');
      }
    }

    // Ensure for-you is in section order (prepend to the first Discover-page
    // section so it lands at the top of the Discover feed). This guarantees the
    // new row shows up in admin reorder UI even before migration 166 runs.
    if (!sectionOrder.includes('for-you')) {
      const firstDiscoverIdx = sectionOrder.findIndex((id: string) =>
        ['featured-movies', 'featured-tv', 'popular-people', 'in-theaters',
         'streaming-movies', 'streaming-tv', 'curated-lists-promo'].includes(id)
      );
      if (firstDiscoverIdx !== -1) {
        sectionOrder.splice(firstDiscoverIdx, 0, 'for-you');
      } else {
        sectionOrder.push('for-you');
      }
    }

    // Get section titles (filter out null/deleted values)
    const titleSettings = settings.filter(s => s.key.startsWith('section_title_') && s.value !== null);
    const sectionTitles = titleSettings.reduce((acc, setting) => {
      const dbSectionId = setting.key.replace('section_title_', '');
      // Convert underscores back to hyphens for frontend consumption
      const frontendSectionId = dbSectionId.replace(/_/g, '-');
      acc[frontendSectionId] = setting.value || '';
      return acc;
    }, {} as Record<string, string>);

    // Get section enabled states
    const enabledSettings = settings.filter(s =>
      s.key.includes('enable_request_statistics') ||
      s.key.includes('enable_trending_movies') ||
      s.key.includes('enable_featured_tv_shows') ||
      s.key.includes('enable_in_theaters') ||
      s.key.includes('enable_popular_people') ||
      s.key.includes('enable_streaming_movies') ||
      s.key.includes('enable_streaming_tv_shows') ||
      s.key.includes('enable_recently_added_tv_shows') ||
      s.key.includes('enable_recently_added') ||
      s.key.includes('enable_continue_watching') ||
      s.key.includes('enable_for_you') ||
      s.key.includes('enable_curated_lists_promo') ||
      s.key.includes('enable_torrent_search')
    );

    const sectionEnabled = enabledSettings.reduce((acc, setting) => {
      let sectionId = '';
      if (setting.key.includes('enable_request_statistics')) sectionId = 'request-stats';
      else if (setting.key.includes('enable_trending_movies')) sectionId = 'featured-movies';
      else if (setting.key.includes('enable_featured_tv_shows')) sectionId = 'featured-tv';
      else if (setting.key.includes('enable_in_theaters')) sectionId = 'in-theaters';
      else if (setting.key.includes('enable_streaming_movies')) sectionId = 'streaming-movies';
      else if (setting.key.includes('enable_streaming_tv_shows')) sectionId = 'streaming-tv';
      else if (setting.key.includes('enable_recently_added_tv_shows')) sectionId = 'recently-added-tv';
      else if (setting.key.includes('enable_recently_added')) sectionId = 'recently-added-movies';
      else if (setting.key.includes('enable_continue_watching')) sectionId = 'continue-watching';
      else if (setting.key.includes('enable_for_you')) sectionId = 'for-you';
      else if (setting.key.includes('enable_curated_lists_promo')) sectionId = 'curated-lists-promo';
      else if (setting.key.includes('enable_popular_people')) sectionId = 'popular-people';

      if (sectionId) {
        acc[sectionId] = setting.value === 'true';
      }
      return acc;
    }, {} as Record<string, boolean>);

    // Admin sections are always enabled
    sectionEnabled['pending-approvals'] = true;
    sectionEnabled['ready-for-download'] = true;
    sectionEnabled['user-requests'] = true;

    // Default continue-watching to true if not explicitly set
    if (sectionEnabled['continue-watching'] === undefined) {
      sectionEnabled['continue-watching'] = true;
    }
    // Default for-you to true if not explicitly set
    if (sectionEnabled['for-you'] === undefined) {
      sectionEnabled['for-you'] = true;
    }

    // Fetch pinned lists and add them to section config
    const pinnedLists = await traktService.getPinnedLists();

    // Track pinned list IDs that should be in section order
    const pinnedSectionIds = pinnedLists.map(list => `pinned-list-${list.id}`);

    // Add pinned lists to section config
    for (const list of pinnedLists) {
      const sectionId = `pinned-list-${list.id}`;
      sectionTitles[sectionId] = list.name;
      sectionEnabled[sectionId] = true; // Always enabled when pinned

      // Add to section order if not already present
      if (!sectionOrder.includes(sectionId)) {
        sectionOrder.push(sectionId);
      }
    }

    // Remove unpinned lists from section order
    const filteredSectionOrder = sectionOrder.filter((sectionId: string) => {
      if (sectionId.startsWith('pinned-list-')) {
        return pinnedSectionIds.includes(sectionId);
      }
      return true;
    });

    // Build page type metadata for admin UI
    const pageTypes: Record<string, 'homepage' | 'discover'> = {
      'pending-approvals': 'homepage',
      'ready-for-download': 'homepage',
      'user-requests': 'homepage',
      'request-stats': 'homepage',
      'for-you': 'discover',
      'featured-movies': 'discover',
      'featured-tv': 'discover',
      'in-theaters': 'discover',
      'popular-people': 'discover',
      'streaming-movies': 'discover',
      'streaming-tv': 'discover',
      'recently-added-movies': 'homepage',
      'recently-added-tv': 'homepage',
      'curated-lists-promo': 'discover',
    };

    // Mark pinned lists as discover page sections
    for (const sectionId of pinnedSectionIds) {
      pageTypes[sectionId] = 'discover';
    }

    res.json({
      sectionOrder: filteredSectionOrder,
      sectionTitles,
      sectionEnabled,
      pageTypes,
      pinnedLists: pinnedLists.map(list => ({
        id: list.id,
        name: list.name,
        sectionId: `pinned-list-${list.id}`
      }))
    });
  } catch (error) {
    logger.error('Error fetching section configuration:', error);
    res.status(500).json({ error: 'Failed to fetch section configuration' });
  }
});

// Get a specific setting value (admin only)
router.get('/:key', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { key } = req.params;
    const { unmask } = req.query;
    const setting = await settingsService.getSetting(key);
    
    if (!setting) {
      return res.status(404).json({ error: 'Setting not found' });
    }
    
    // Mask sensitive value in response unless explicitly requested to unmask
    const shouldMask = setting.is_sensitive && setting.value && unmask !== 'true';
    const maskedSetting = {
      ...setting,
      value: shouldMask ? '••••••••' : setting.value
    };
    
    res.json(maskedSetting);
  } catch (error) {
    logger.error('Error fetching setting:', error);
    res.status(500).json({ error: 'Failed to fetch setting' });
  }
});

// Get cache statistics (admin only)
router.get('/cache/stats', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const stats = await getCacheStats();
    res.json(stats);
  } catch (error) {
    logger.error('Error fetching cache stats:', error);
    res.status(500).json({ error: 'Failed to fetch cache statistics' });
  }
});

// Clear all caches manually (admin only)
router.post('/cache/clear', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const result = await clearAllCaches();
    
    res.json({
      success: true,
      message: 'All caches cleared successfully',
      ...result
    });
  } catch (error) {
    logger.error('Error clearing caches:', error);
    res.status(500).json({ error: 'Failed to clear caches' });
  }
});

// Clear API response cache only (admin only)
router.post('/cache/clear/api-responses', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const { pool } = await import('../../../shared/database/db');
    const ApiResponseCacheService = (await import('../services/apiResponseCacheService')).default;
    const apiCacheService = new ApiResponseCacheService(pool);
    const deletedCount = await apiCacheService.clearAllCache();
    
    res.json({
      success: true,
      message: `API response cache cleared successfully`,
      deletedCount,
      cacheType: 'api_responses'
    });
  } catch (error) {
    logger.error('Error clearing API response cache:', error);
    res.status(500).json({ error: 'Failed to clear API response cache' });
  }
});

// Clear cache for a specific movie (admin only)
router.post('/cache/clear/:movieId', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { movieId } = req.params;
    
    if (!movieId || !/^\d+$/.test(movieId)) {
      return res.status(400).json({ error: 'Valid numeric movie ID is required' });
    }
    
    const result = clearMovieCache(movieId);
    
    res.json({
      success: true,
      message: result.wasInCache 
        ? `Cache cleared for movie ID ${movieId}` 
        : `Movie ID ${movieId} was not in cache`,
      ...result
    });
  } catch (error) {
    logger.error('Error clearing movie cache:', error);
    res.status(500).json({ error: 'Failed to clear movie cache' });
  }
});

// Get scheduler status (admin only)
router.get('/scheduler/status', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const schedulerService = SchedulerService.getInstance();
    const status = schedulerService.getStatus();
    
    // Get current settings
    const enabledSetting = await settingsService.getSetting('plex_auto_detection');
    const isEnabled = enabledSetting?.value === 'true';
    const intervalSetting = await settingsService.getSetting('plex_detection_interval_minutes');
    const intervalMinutes = parseInt(intervalSetting?.value || '60');
    
    res.json({
      ...status,
      isEnabled,
      intervalMinutes
    });
  } catch (error) {
    logger.error('Error fetching scheduler status:', error);
    res.status(500).json({ error: 'Failed to fetch scheduler status' });
  }
});

// Test endpoint
router.put('/test', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  res.json({ success: true, message: 'Test endpoint working' });
});


// Manually trigger scheduler check (admin only)
router.post('/scheduler/check', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const schedulerService = SchedulerService.getInstance();
    
    // Trigger manual check
    await schedulerService.triggerManualCheck();
    
    res.json({
      success: true,
      message: 'Manual scheduler check completed'
    });
  } catch (error) {
    logger.error('Error triggering manual scheduler check:', error);
    res.status(500).json({ error: 'Failed to trigger scheduler check' });
  }
});

// Send test email (admin only)
router.post('/email/test', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { toEmail, toName } = req.body;
    
    if (!toEmail) {
      return res.status(400).json({ error: 'Email address is required' });
    }
    
    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(toEmail)) {
      return res.status(400).json({ error: 'Invalid email address format' });
    }
    
    logger.info(`Sending test email to ${toEmail}`);
    
    const result = await emailService.sendTestEmail(toEmail, toName);
    
    if (result.success) {
      res.json({
        success: true,
        message: result.message
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.message,
        details: result.details
      });
    }
  } catch (error) {
    logger.error('Error sending test email:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Failed to send test email',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Get email queue statistics (admin only)
router.get('/email/stats', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const stats = await emailService.getQueueStats();
    res.json(stats);
  } catch (error) {
    logger.error('Error fetching email stats:', error);
    res.status(500).json({ error: 'Failed to fetch email statistics' });
  }
});

// Get current email provider (admin only)
router.get('/email/provider', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const provider = await settingsService.getEmailProvider();
    const activeProvider = await getActiveProvider();
    const isConfigured = await activeProvider.isConfigured();

    res.json({
      provider,
      isConfigured,
      providerName: activeProvider.name
    });
  } catch (error) {
    logger.error('Error getting email provider:', error);
    res.status(500).json({ error: 'Failed to get email provider' });
  }
});

// Get Resend verified domains (admin only)
router.get('/resend/domains', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    // Check if Resend API key is configured
    const config = await settingsService.getResendConfig();
    if (!config.apiKey) {
      return res.status(400).json({
        error: 'Resend API key is not configured',
        domains: []
      });
    }

    // Fetch verified domains from Resend
    const domains = await resendEmailProvider.getVerifiedDomains();

    // Cache the domains in settings
    await settingsService.updateSetting('resend_verified_domains', domains.join(','));

    logger.info(`Fetched ${domains.length} verified Resend domains`);

    res.json({ domains });
  } catch (error) {
    logger.error('Error fetching Resend domains:', error);
    res.status(500).json({
      error: 'Failed to fetch Resend domains',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Test Resend connection with React Email templates (admin only)
// Accepts optional 'templates' array: ['mediaAvailable', 'requestAck', 'adminRequest']
// If not provided, sends all templates
router.post('/resend/test', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { toEmail, toName, templates } = req.body;

    if (!toEmail) {
      return res.status(400).json({ error: 'Email address is required' });
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(toEmail)) {
      return res.status(400).json({ error: 'Invalid email address format' });
    }

    // Determine which templates to send (default to all)
    const validTemplateKeys = ['mediaAvailableMovie', 'mediaAvailableTV', 'requestAck', 'adminRequest', 'requestRejected', 'torrentAvailable'] as const;
    type TemplateKey = typeof validTemplateKeys[number];

    let templatesToSend: TemplateKey[];
    if (templates && Array.isArray(templates) && templates.length > 0) {
      // Filter to only valid template keys
      templatesToSend = templates.filter((t: string): t is TemplateKey =>
        validTemplateKeys.includes(t as TemplateKey)
      );
      if (templatesToSend.length === 0) {
        return res.status(400).json({
          error: 'No valid templates specified',
          validOptions: validTemplateKeys
        });
      }
    } else {
      templatesToSend = [...validTemplateKeys];
    }

    // First test connection
    const connectionTest = await resendEmailProvider.testConnection();
    if (!connectionTest.success) {
      return res.status(400).json({
        success: false,
        error: connectionTest.message,
        details: connectionTest.details
      });
    }

    // Get email app URL from settings (for publicly accessible email images)
    const appUrlSetting = await settingsService.getSetting('email_app_url');
    const rawAppUrl = appUrlSetting?.value || process.env.APP_URL || defaultAppUrl();
    const appUrl = rawAppUrl.replace(/\/+$/, ''); // Remove trailing slashes

    // Production URL for image proxying (email clients need publicly accessible URLs)
    const productionBaseUrl = appUrl;

    // Helper to proxy image URLs through production backend
    const proxyImageUrl = (url: string | null | undefined): string | undefined => {
      if (!url) return undefined;
      return `${productionBaseUrl}/api/plex/proxy-image?url=${encodeURIComponent(url)}`;
    };

    // Helper to format runtime
    const formatRuntime = (minutes: number | null | undefined): string => {
      if (!minutes) return '';
      const hours = Math.floor(minutes / 60);
      const mins = minutes % 60;
      return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
    };

    // Fetch real movie data from database (tmdb_cache + media_image_cache)
    const movieResult = await pool.query(`
      SELECT
        tc.tmdb_id,
        tc.title,
        tc.overview,
        tc.backdrop_path,
        tc.release_date,
        tc.vote_average,
        tc.genre_ids,
        tc.tmdb_response,
        mic.clearlogo_url,
        mic.background_url
      FROM tmdb_cache tc
      LEFT JOIN media_image_cache mic ON tc.tmdb_id = mic.tmdb_id AND mic.media_type = 'movie'
      WHERE tc.media_type = 'movie'
      ORDER BY tc.popularity DESC NULLS LAST
      LIMIT 1
    `);

    // Fetch real TV show data from tv_show_cache (separate table from movies)
    const tvResult = await pool.query(`
      SELECT
        tsc.tmdb_id,
        tsc.name as title,
        tsc.enriched_data->>'overview' as overview,
        tsc.backdrop_path,
        tsc.first_air_date as release_date,
        tsc.enriched_data->>'vote_average' as vote_average,
        tsc.enriched_data->'genres' as genres,
        tsc.enriched_data->>'number_of_seasons' as number_of_seasons,
        tsc.is_available_on_plex,
        tsc.plex_availability_data,
        mic.clearlogo_url,
        mic.background_url
      FROM tv_show_cache tsc
      LEFT JOIN media_image_cache mic ON tsc.tmdb_id = mic.tmdb_id AND mic.media_type = 'tv'
      ORDER BY tsc.is_available_on_plex DESC, (tsc.enriched_data->>'popularity')::numeric DESC NULLS LAST
      LIMIT 20
    `);

    // Build movie props from real data or use fallback
    let sampleMovieProps;
    if (movieResult.rows.length > 0) {
      const movie = movieResult.rows[0];
      const tmdbResponse = movie.tmdb_response || {};
      const genres = tmdbResponse.genres?.map((g: { name: string }) => g.name).join(', ') || '';
      const year = movie.release_date ? new Date(movie.release_date).getFullYear().toString() : '';

      // Use Fanart.tv background if available, otherwise TMDB backdrop
      const backgroundUrl = movie.background_url ||
        (backdropUrl(movie.backdrop_path));

      sampleMovieProps = {
        toName: toName || 'Test User',
        appUrl,
        mediaId: movie.tmdb_id,
        mediaTitle: movie.title,
        mediaType: 'Movie',
        mediaTypeLower: 'movie',
        mediaEmoji: '🎬',
        mediaYear: year,
        mediaRuntime: formatRuntime(tmdbResponse.runtime),
        mediaOverview: movie.overview || '',
        mediaGenres: genres,
        mediaRating: movie.vote_average ? `${parseFloat(movie.vote_average).toFixed(1)}/10` : '',
        mediaBackground: proxyImageUrl(backgroundUrl),
        mediaClearLogo: proxyImageUrl(movie.clearlogo_url),
      };
      logger.info(`Using real movie data for test email: "${movie.title}" (TMDB: ${movie.tmdb_id})`);
    } else {
      // Fallback to minimal data if no movies in cache
      sampleMovieProps = {
        toName: toName || 'Test User',
        appUrl,
        mediaId: 0,
        mediaTitle: 'Sample Movie',
        mediaType: 'Movie',
        mediaTypeLower: 'movie',
        mediaEmoji: '🎬',
        mediaYear: '2024',
        mediaRuntime: '',
        mediaOverview: 'No movies found in cache. Add some movies to test with real data.',
        mediaGenres: '',
        mediaRating: '',
        mediaBackground: undefined,
        mediaClearLogo: undefined,
      };
      logger.warn('No movies found in tmdb_cache, using fallback data for test email');
    }

    // Fetch Plex direct URL for movie (after sampleMovieProps is fully defined)
    let moviePlexUrl = 'https://app.plex.tv';
    if (sampleMovieProps.mediaTitle && sampleMovieProps.mediaTitle !== 'Sample Movie') {
      try {
        const directUrl = await plexSearchService.getMovieDirectUrl(
          sampleMovieProps.mediaTitle,
          sampleMovieProps.mediaYear ? parseInt(sampleMovieProps.mediaYear) : undefined
        );
        if (directUrl) {
          moviePlexUrl = directUrl;
          logger.info(`Found Plex deep link for movie "${sampleMovieProps.mediaTitle}"`);
        }
      } catch (error) {
        logger.warn(`Could not fetch Plex URL for movie "${sampleMovieProps.mediaTitle}":`, error);
      }
    }

    // Build TV show props from real data
    // Query TV shows that are already marked as available on Plex
    let sampleTVProps;
    let tvPlexUrl = 'https://app.plex.tv';

    // Find the first TV show that's actually on Plex
    const tvOnPlexResult = tvResult.rows.find(tv => tv.is_available_on_plex && tv.plex_availability_data);

    if (tvOnPlexResult) {
      const tv = tvOnPlexResult;
      const genresArray = Array.isArray(tv.genres) ? tv.genres : [];
      const genres = genresArray.map((g: { name: string }) => g.name).join(', ') || '';
      const year = tv.release_date ? new Date(tv.release_date).getFullYear().toString() : '';
      const numSeasons = tv.number_of_seasons ? parseInt(tv.number_of_seasons) : 0;
      const seasons = numSeasons ? `${numSeasons} Season${numSeasons > 1 ? 's' : ''}` : '';

      // Use Fanart.tv background if available, otherwise TMDB backdrop
      const backgroundUrl = tv.background_url ||
        (backdropUrl(tv.backdrop_path));

      sampleTVProps = {
        toName: toName || 'Test User',
        appUrl,
        mediaId: tv.tmdb_id,
        mediaTitle: tv.title,
        mediaType: 'TV Show',
        mediaTypeLower: 'TV show',
        mediaEmoji: '📺',
        mediaYear: year,
        mediaRuntime: seasons,
        mediaOverview: tv.overview || '',
        mediaGenres: genres,
        mediaRating: tv.vote_average ? `${parseFloat(tv.vote_average).toFixed(1)}/10` : '',
        mediaBackground: proxyImageUrl(backgroundUrl),
        mediaClearLogo: proxyImageUrl(tv.clearlogo_url),
        mediaDetails: '',  // Will be filled in below
      };

      // Extract first available episode from cached plex_availability_data
      const plexData = tv.plex_availability_data;
      if (plexData?.availableSeasons) {
        const sortedSeasons = Object.keys(plexData.availableSeasons)
          .map(Number)
          .filter(s => s > 0) // Exclude specials (season 0)
          .sort((a, b) => a - b);

        for (const seasonNum of sortedSeasons) {
          const seasonData = plexData.availableSeasons[seasonNum];
          if (seasonData?.availableEpisodes) {
            const sortedEpisodes = Object.keys(seasonData.availableEpisodes)
              .map(Number)
              .sort((a, b) => a - b);

            if (sortedEpisodes.length > 0) {
              const episodeNum = sortedEpisodes[0];

              // Get episode title/summary and deep link from Plex
              try {
                const episodeResult = await plexSearchService.getTVEpisodeDirectUrl(
                  tv.title,
                  seasonNum,
                  episodeNum,
                  year ? parseInt(year) : undefined
                );

                if (episodeResult) {
                  tvPlexUrl = episodeResult.url;
                  // Change mediaType to "episode" so header says "About this episode"
                  sampleTVProps.mediaType = 'episode';
                  if (episodeResult.episodeTitle) {
                    sampleTVProps.mediaDetails = `Season ${seasonNum}, Episode ${episodeNum}: "${episodeResult.episodeTitle}"`;
                  }
                  if (episodeResult.episodeSummary) {
                    sampleTVProps.mediaOverview = episodeResult.episodeSummary;
                  }
                  // Format episode air date (e.g., "April 14, 2014")
                  if (episodeResult.episodeAirDate) {
                    const airDate = new Date(episodeResult.episodeAirDate);
                    sampleTVProps.mediaYear = airDate.toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric'
                    });
                  }
                  // Format episode runtime (Plex returns milliseconds)
                  if (episodeResult.episodeDuration) {
                    const minutes = Math.round(episodeResult.episodeDuration / 60000);
                    if (minutes >= 60) {
                      const hours = Math.floor(minutes / 60);
                      const mins = minutes % 60;
                      sampleTVProps.mediaRuntime = mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
                    } else {
                      sampleTVProps.mediaRuntime = `${minutes}m`;
                    }
                  }
                  logger.info(`Using TV show on Plex for test email: "${tv.title}" S${seasonNum}E${episodeNum}: "${episodeResult.episodeTitle}"`);
                }
              } catch (err) {
                logger.warn(`Could not fetch episode details for "${tv.title}" S${seasonNum}E${episodeNum}:`, err);
                sampleTVProps.mediaDetails = `Season ${seasonNum}, Episode ${episodeNum}`;
              }
              break; // Found an episode, stop searching
            }
          }
        }
      }
    } else if (tvResult.rows.length > 0) {
      // Fallback to first TV show in cache (not on Plex)
      const tv = tvResult.rows[0];
      const genresArray = Array.isArray(tv.genres) ? tv.genres : [];
      const genres = genresArray.map((g: { name: string }) => g.name).join(', ') || '';
      const year = tv.release_date ? new Date(tv.release_date).getFullYear().toString() : '';
      const numSeasons = tv.number_of_seasons ? parseInt(tv.number_of_seasons) : 0;
      const seasons = numSeasons ? `${numSeasons} Season${numSeasons > 1 ? 's' : ''}` : '';

      const backgroundUrl = tv.background_url ||
        (backdropUrl(tv.backdrop_path));

      sampleTVProps = {
        toName: toName || 'Test User',
        appUrl,
        mediaId: tv.tmdb_id,
        mediaTitle: tv.title,
        mediaType: 'TV Show',
        mediaTypeLower: 'TV show',
        mediaEmoji: '📺',
        mediaYear: year,
        mediaRuntime: seasons,
        mediaOverview: tv.overview || '',
        mediaGenres: genres,
        mediaRating: tv.vote_average ? `${parseFloat(tv.vote_average).toFixed(1)}/10` : '',
        mediaBackground: proxyImageUrl(backgroundUrl),
        mediaClearLogo: proxyImageUrl(tv.clearlogo_url),
        mediaDetails: 'Not available on Plex',
      };
      logger.warn(`No TV shows in cache are on Plex, using "${tv.title}" without Plex data`);
    } else {
      // No TV shows at all in cache
      sampleTVProps = {
        toName: toName || 'Test User',
        appUrl,
        mediaId: 0,
        mediaTitle: 'Sample TV Show',
        mediaType: 'TV Show',
        mediaTypeLower: 'TV show',
        mediaEmoji: '📺',
        mediaYear: '2024',
        mediaRuntime: '',
        mediaOverview: 'No TV shows found in cache. Add some TV shows to test with real data.',
        mediaGenres: '',
        mediaRating: '',
        mediaBackground: undefined,
        mediaClearLogo: undefined,
        mediaDetails: '',
      };
      logger.warn('No TV shows found in tv_show_cache, using fallback data for test email');
    }

    // Alias for backward compatibility with other templates (use movie props as default)
    const sampleProps = sampleMovieProps;

    const results: Array<{ template: string; success: boolean; messageId?: string; error?: string }> = [];

    // Helper to add delay between sends (respect rate limit)
    const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

    // Template display names
    const templateDisplayNames: Record<TemplateKey, string> = {
      mediaAvailableMovie: 'Media Available (Movie)',
      mediaAvailableTV: 'Media Available (TV Show)',
      requestAck: 'Request Acknowledgment',
      adminRequest: 'Admin Notification',
      requestRejected: 'Request Rejected',
      torrentAvailable: 'Torrent Available (Admin)',
    };

    // Send selected templates using React Email
    for (let i = 0; i < templatesToSend.length; i++) {
      const templateKey = templatesToSend[i];
      const displayName = templateDisplayNames[templateKey];

      if (i > 0) {
        await delay(1000); // Wait 1 second between sends to respect rate limit
      }

      logger.info(`Sending test: ${displayName} via React Email to ${toEmail}`);

      let result;
      if (templateKey === 'mediaAvailableMovie') {
        result = await resendEmailProvider.sendMediaAvailableEmail(
          toEmail,
          sampleMovieProps.toName,
          `[TEST] 🎬 "${sampleMovieProps.mediaTitle}" is now available on Plex!`,
          { ...sampleMovieProps, plexUrl: moviePlexUrl }
        );
      } else if (templateKey === 'mediaAvailableTV') {
        result = await resendEmailProvider.sendMediaAvailableEmail(
          toEmail,
          sampleTVProps.toName,
          `[TEST] 📺 "${sampleTVProps.mediaTitle}" is now available on Plex!`,
          { ...sampleTVProps, plexUrl: tvPlexUrl }
        );
      } else if (templateKey === 'requestAck') {
        result = await resendEmailProvider.sendRequestAckEmail(
          toEmail,
          sampleProps.toName,
          `[TEST] 🎬 Request received: "${sampleProps.mediaTitle}"`,
          { ...sampleProps, requestId: 'test-123-abc' }
        );
      } else if (templateKey === 'adminRequest') {
        result = await resendEmailProvider.sendAdminRequestEmail(
          toEmail,
          toName || 'Admin',
          `[TEST] 🎬 New Movie Request: "${sampleProps.mediaTitle}"`,
          {
            ...sampleProps,
            toName: toName || 'Admin',
            requestId: 'test-123-abc',
            adminName: toName || 'Admin',
            requesterName: 'John Doe',
            requesterEmail: 'john@example.com',
          }
        );
      } else if (templateKey === 'requestRejected') {
        result = await resendEmailProvider.sendRequestRejectedEmail(
          toEmail,
          sampleProps.toName,
          `[TEST] 🎬 Your request for "${sampleProps.mediaTitle}" could not be fulfilled`,
          {
            ...sampleProps,
            requestId: 'test-123-abc',
            rejectionReason: 'This is a test rejection email. In a real scenario, this would contain the reason why your request was rejected or canceled.',
          }
        );
      } else {
        // torrentAvailable
        result = await resendEmailProvider.sendTorrentAvailableAdminEmail(
          toEmail,
          toName || 'Admin',
          `[TEST] 🎬 Torrents now available for "${sampleProps.mediaTitle}" - Admin Action Required`,
          {
            ...sampleProps,
            toName: toName || 'Admin',
            requestId: 'test-123-abc',
            adminName: toName || 'Admin',
            requesterName: 'John Doe',
            requesterEmail: 'john@example.com',
            torrentCount: 15,
            torrentHealthScore: 75, // 0-100 scale (Good)
            torrentBestQuality: '1080p BluRay',
            torrentBestSeeders: 47,
            torrentBestSource: 'BluRay',
          }
        );
      }

      results.push({
        template: displayName,
        success: result.success,
        messageId: result.messageId,
        error: result.error?.message
      });
    }

    const allSuccessful = results.every(r => r.success);
    const successCount = results.filter(r => r.success).length;
    const totalCount = results.length;

    logger.info(`Resend React Email test complete: ${successCount}/${totalCount} emails sent successfully`);

    if (allSuccessful) {
      res.json({
        success: true,
        message: `${totalCount === 1 ? 'Test email' : `All ${totalCount} test emails`} sent successfully via React Email`,
        results
      });
    } else {
      res.status(207).json({
        success: false,
        message: `${successCount}/${totalCount} test emails sent successfully`,
        results
      });
    }
  } catch (error) {
    logger.error('Error sending Resend test emails:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to send test emails via Resend',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// DEPRECATED: Sync templates to Resend (admin only)
// This endpoint is no longer needed as we now use React Email components
// which are rendered at send time and don't require hosted templates
router.post('/resend/sync-templates', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  res.json({
    success: true,
    message: 'Template sync is no longer required. Email templates are now rendered using React Email components at send time.',
    deprecated: true,
    info: 'React Email components provide conditional rendering (e.g., clearLogo fallback) that hosted templates cannot support.'
  });
});

// DEPRECATED: Get current Resend template status (admin only)
// This endpoint is no longer needed as we now use React Email components
router.get('/resend/templates', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  res.json({
    configured: true,
    deprecated: true,
    message: 'Template status check is no longer required. React Email components are always available.',
    templates: {
      mediaAvailable: 'React Email Component',
      requestAck: 'React Email Component',
      adminRequest: 'React Email Component'
    }
  });
});

// Test SMTP connection (admin only)
router.post('/smtp/test', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { toEmail, toName } = req.body;

    if (!toEmail) {
      return res.status(400).json({ error: 'Email address is required' });
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(toEmail)) {
      return res.status(400).json({ error: 'Invalid email address format' });
    }

    // First test connection
    const connectionTest = await smtpEmailProvider.testConnection();
    if (!connectionTest.success) {
      return res.status(400).json({
        success: false,
        error: connectionTest.message,
        details: connectionTest.details
      });
    }

    // Then send a test email
    const result = await smtpEmailProvider.sendEmail({
      to: toEmail,
      toName,
      subject: '🎬 SMTP Test - Plex Request App',
      bodyHtml: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>SMTP Test</title>
        </head>
        <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: #e5a00d; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
            <h1>🎬 SMTP Test Successful!</h1>
          </div>
          <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px;">
            <p>Hi ${toName || 'there'}!</p>
            <p>This is a test email from your <strong>Plex Request App</strong> using the <strong>SMTP</strong> email provider.</p>
            <p>If you're receiving this, your SMTP configuration is working correctly! 🎉</p>
            <div style="margin-top: 20px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 0.9em; color: #666;">
              <p>Best regards,<br>Plex Request App</p>
            </div>
          </div>
        </body>
        </html>
      `.trim(),
      bodyText: `Hi ${toName || 'there'}!\n\nThis is a test email from your Plex Request App using the SMTP email provider.\n\nIf you're receiving this, your SMTP configuration is working correctly!\n\nBest regards,\nPlex Request App`
    });

    if (result.success) {
      logger.info(`SMTP test email sent to ${toEmail} (ID: ${result.messageId})`);
      res.json({
        success: true,
        message: 'Test email sent successfully via SMTP',
        messageId: result.messageId
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error?.message || 'Failed to send test email',
        errorType: result.error?.type,
        retryable: result.error?.retryable
      });
    }
  } catch (error) {
    logger.error('Error sending SMTP test email:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to send test email via SMTP',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Clear email provider caches (admin only) - call when settings change
router.post('/email/clear-cache', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    clearAllProviderCaches();
    logger.info('Email provider caches cleared');
    res.json({ success: true, message: 'Email provider caches cleared' });
  } catch (error) {
    logger.error('Error clearing email provider caches:', error);
    res.status(500).json({ error: 'Failed to clear email provider caches' });
  }
});

// Export current email templates for Resend migration (admin only)
router.get('/email/export-templates', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    // Get all current email template settings
    const [
      mediaAvailableSubject,
      mediaAvailableText,
      mediaAvailableHtml,
      requestAckSubject,
      requestAckText,
      requestAckHtml,
      adminRequestSubject,
      adminRequestText,
      adminRequestHtml
    ] = await Promise.all([
      settingsService.getSetting('email_template_media_available_subject'),
      settingsService.getSetting('email_template_media_available_body_text'),
      settingsService.getSetting('email_template_media_available_body_html'),
      settingsService.getSetting('email_template_media_request_ack_subject'),
      settingsService.getSetting('email_template_media_request_ack_body_text'),
      settingsService.getSetting('email_template_media_request_ack_body_html'),
      settingsService.getSetting('email_template_admin_media_request_subject'),
      settingsService.getSetting('email_template_admin_media_request_body_text'),
      settingsService.getSetting('email_template_admin_media_request_body_html')
    ]);

    // List of available template variables
    const variables = [
      '{{mediaTitle}} - Title of the movie or TV show',
      '{{mediaType}} - "Movie" or "TV Show"',
      '{{mediaTypeLower}} - "movie" or "tv show"',
      '{{mediaYear}} - Release year (formatted with parentheses)',
      '{{mediaEmoji}} - 🎬 for movies, 📺 for TV shows',
      '{{mediaDetails}} - Episode details for TV shows',
      '{{toName}} - Recipient name',
      '{{requesterName}} - Name of the person who made the request',
      '{{requesterEmail}} - Email of the requester',
      '{{adminName}} - Admin name (for admin notifications)',
      '{{mediaRating}} - Content rating (if available)',
      '{{mediaGenres}} - Comma-separated genres',
      '{{mediaContentRating}} - Age rating',
      '{{mediaPoster}} - Poster image URL',
      '{{mediaOverview}} - Plot summary',
      '{{plexUrl}} - Direct link to watch on Plex',
      '{{appUrl}} - Link to the request app',
      '{{requestId}} - Unique request ID'
    ];

    res.json({
      templates: {
        media_available: {
          name: 'Media Available',
          description: 'Sent when a requested movie or TV show becomes available on Plex',
          subject: mediaAvailableSubject?.value || null,
          bodyText: mediaAvailableText?.value || null,
          bodyHtml: mediaAvailableHtml?.value || null
        },
        request_acknowledgment: {
          name: 'Request Acknowledgment',
          description: 'Sent to confirm a user\'s request was received',
          subject: requestAckSubject?.value || null,
          bodyText: requestAckText?.value || null,
          bodyHtml: requestAckHtml?.value || null
        },
        admin_new_request: {
          name: 'Admin New Request',
          description: 'Sent to admins when a new request is submitted',
          subject: adminRequestSubject?.value || null,
          bodyText: adminRequestText?.value || null,
          bodyHtml: adminRequestHtml?.value || null
        }
      },
      variables,
      note: 'Copy these templates to your Resend dashboard. Variables use {{variable}} syntax.'
    });
  } catch (error) {
    logger.error('Error exporting email templates:', error);
    res.status(500).json({ error: 'Failed to export email templates' });
  }
});

// Generate webhook API key (admin only)
router.post('/webhook/generate-key', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    // Generate new API key
    const apiKey = WebhookAuth.generateApiKey();

    // Hash it for storage
    const hashedKey = await WebhookAuth.hashApiKey(apiKey);

    // Store the hashed key in settings
    await settingsService.updateSetting('webhook_api_key', hashedKey);

    // Return the plain API key (only shown once)
    res.json({
      success: true,
      apiKey: apiKey,
      message: 'API key generated. Save it now - it won\'t be shown again.'
    });
  } catch (error) {
    logger.error('Error generating webhook API key:', error);
    res.status(500).json({ error: 'Failed to generate webhook API key' });
  }
});

// Get webhook logs (admin only)
router.get('/webhook/logs', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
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



export default router;
