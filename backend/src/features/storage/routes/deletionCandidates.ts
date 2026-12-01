import { Router, Request } from 'express';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import deletionScoringService from '../services/deletionScoringService';
import scoringJobService from '../services/scoringJobService';
import plexService from '../../plex/services/plexService';
import mediaDataAggregationService from '../services/mediaDataAggregationService';

const router = Router();
const logger = createServiceLogger('DeletionCandidatesRoutes');

/**
 * GET /api/storage/media/:plexRatingKey
 * Get media details by Plex rating key (for items without TMDB ID)
 * Query param: mediaType: 'movie' | 'tv' (required)
 */
router.get('/media/:plexRatingKey', authenticateToken, requireAdmin, async (req: Request, res) => {
  try {
    const { plexRatingKey } = req.params;
    const mediaType = req.query.mediaType as string;

    if (!plexRatingKey || !mediaType || !['movie', 'tv'].includes(mediaType)) {
      return res.status(400).json({
        error: 'Invalid request',
        details: 'plexRatingKey and mediaType (movie|tv) are required'
      });
    }

    // Get aggregated data (Plex metadata, watch data, quality, etc.)
    const aggregatedData = await mediaDataAggregationService.aggregateMediaData(
      plexRatingKey,
      mediaType as 'movie' | 'tv'
    );

    if (!aggregatedData) {
      return res.status(404).json({
        error: 'Media not found',
        details: `No data found for ${mediaType} ${plexRatingKey}`
      });
    }

    // Get score from media_deletion_scores if it exists
    const scoreResult = await pool.query(`
      SELECT id, final_score, score_breakdown, is_upgrade_candidate,
        marked_for_deletion, marked_for_upgrade, marked_at, last_calculated, file_size
      FROM media_deletion_scores
      WHERE plex_rating_key = $1 AND media_type = $2
      LIMIT 1
    `, [plexRatingKey, mediaType]);

    const scoreRow = scoreResult.rows[0];

    return res.json({
      plexRatingKey,
      mediaType: mediaType as 'movie' | 'tv',
      tmdbId: aggregatedData.tmdbId,
      title: aggregatedData.title,
      year: aggregatedData.year,
      fileSize: scoreRow?.file_size ? parseInt(scoreRow.file_size, 10) : aggregatedData.fileSize,
      finalScore: scoreRow ? parseFloat(scoreRow.final_score) : null,
      scoreBreakdown: scoreRow?.score_breakdown ?? null,
      isUpgradeCandidate: scoreRow?.is_upgrade_candidate ?? false,
      markedForDeletion: scoreRow?.marked_for_deletion ?? false,
      markedForUpgrade: scoreRow?.marked_for_upgrade ?? false,
      markedAt: scoreRow?.marked_at ?? null,
      lastCalculated: scoreRow?.last_calculated ?? null,
      scoreId: scoreRow?.id ?? null,
      viewCount: aggregatedData.viewCount,
      lastViewedAt: aggregatedData.lastViewedAt,
      videoQuality: aggregatedData.videoQuality,
      rottenTomatoesCritics: aggregatedData.rottenTomatoesCritics,
      rottenTomatoesAudience: aggregatedData.rottenTomatoesAudience,
      tmdbRating: aggregatedData.tmdbRating
    });
  } catch (error) {
    logger.error('Error fetching media details:', error);
    return res.status(500).json({
      error: 'Failed to fetch media details',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/storage/deletion-candidates
 * Get scored media items with filters
 *
 * Query Parameters:
 * - mediaType: 'movie' | 'tv' | 'all' (default: 'all')
 * - category: 'all' | 'deletion' | 'upgrade' | 'marked-deletion' | 'marked-upgrade' | 'neither' (default: 'deletion')
 * - minScore: number (0-10, default: 0)
 * - maxScore: number (0-10, default: 10)
 * - quality: string (e.g., '4K', '1080p', '720p', '<1080p')
 * - sortBy: 'score' | 'title' | 'year' | 'fileSize' | 'lastWatched' (default: 'score')
 * - sortOrder: 'asc' | 'desc' (default: 'asc')
 * - page: number (default: 1)
 * - limit: number (default: 50, max: 250)
 */
router.get('/deletion-candidates', authenticateToken, requireAdmin, async (req: Request, res) => {
  try {
    const mediaType = (req.query.mediaType as string) || 'all';
    const category = (req.query.category as string) || 'deletion';
    const minScore = req.query.minScore ? parseFloat(req.query.minScore as string) : 0;
    const maxScore = req.query.maxScore ? parseFloat(req.query.maxScore as string) : 10;
    const quality = req.query.quality as string | undefined;
    const sortBy = (req.query.sortBy as string) || 'score';
    const sortOrder = (req.query.sortOrder as string) || 'asc';
    const page = parseInt(req.query.page as string, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 50, 250);
    const offset = (page - 1) * limit;
    const recalculationStartTime = req.query.recalculationStartTime as string | undefined;

    // Build WHERE clause
    const conditions: string[] = [];
     
    const params: any[] = [];
    let paramIndex = 1;

    if (mediaType !== 'all') {
      conditions.push(`media_type = $${paramIndex++}`);
      params.push(mediaType);
    }

    // Category-based filtering
    switch (category) {
      case 'deletion':
        // Auto-detected deletion candidates: low score, not upgrade candidate
        conditions.push(`is_upgrade_candidate = false`);
        conditions.push(`final_score >= $${paramIndex++}`);
        params.push(minScore);
        conditions.push(`final_score <= $${paramIndex++}`);
        params.push(maxScore);
        break;
      case 'upgrade':
        // Auto-detected upgrade candidates
        conditions.push(`is_upgrade_candidate = true`);
        break;
      case 'marked-deletion':
        // User-marked for deletion
        conditions.push(`marked_for_deletion = true`);
        break;
      case 'marked-upgrade':
        // User-marked for upgrade
        conditions.push(`marked_for_upgrade = true`);
        break;
      case 'neither':
        // Not flagged as deletion or upgrade candidate
        conditions.push(`is_upgrade_candidate = false`);
        conditions.push(`final_score > 5`);
        break;
      case 'all':
      default:
        // No category filter - show everything
        // Still apply score range filters for 'all'
        conditions.push(`final_score >= $${paramIndex++}`);
        params.push(minScore);
        conditions.push(`final_score <= $${paramIndex++}`);
        params.push(maxScore);
        break;
    }

    // Quality filter (from score_breakdown JSONB)
    if (quality) {
      if (quality === '<1080p') {
        conditions.push(`(score_breakdown->'factors'->>'video_quality' IS NULL OR score_breakdown->'factors'->>'video_quality' NOT LIKE '%1080%' AND score_breakdown->'factors'->>'video_quality' NOT LIKE '%4k%' AND score_breakdown->'factors'->>'video_quality' NOT LIKE '%2160%')`);
      } else {
        conditions.push(`score_breakdown->'factors'->>'video_quality' ILIKE $${paramIndex++}`);
        params.push(`%${quality}%`);
      }
    }

    // Filter by recalculation start time (only show items calculated after this time)
    if (recalculationStartTime) {
      conditions.push(`last_calculated >= $${paramIndex++}`);
      params.push(recalculationStartTime);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Build ORDER BY clause
    // Note: For columns with NULLS LAST, we build the full ORDER BY expression
    // because SQL syntax requires: ORDER BY column ASC|DESC NULLS LAST
    const orderDirection = sortOrder.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
    let orderByClause = 'final_score';

    if (sortBy === 'title') {
      orderByClause = `title ${orderDirection}`;
    } else if (sortBy === 'year') {
      orderByClause = `year ${orderDirection} NULLS LAST`;
    } else if (sortBy === 'score') {
      orderByClause = `final_score ${orderDirection}`;
    } else if (sortBy === 'fileSize') {
      orderByClause = `file_size ${orderDirection} NULLS LAST`;
    } else if (sortBy === 'lastWatched') {
      orderByClause = `(score_breakdown->'factors'->>'last_watched')::bigint ${orderDirection} NULLS LAST`;
    } else {
      orderByClause = `final_score ${orderDirection}`; // Default
    }

    // Get total count
    const countResult = await pool.query(`
      SELECT COUNT(*) as total
      FROM media_deletion_scores
      ${whereClause}
    `, params);

    const total = parseInt(countResult.rows[0].total, 10);

    // Get paginated results
    const result = await pool.query(`
      SELECT
        id,
        media_type,
        plex_rating_key,
        tmdb_id,
        title,
        year,
        final_score,
        score_breakdown,
        is_upgrade_candidate,
        marked_for_deletion,
        marked_for_upgrade,
        marked_at,
        last_calculated,
        file_size
      FROM media_deletion_scores
      ${whereClause}
      ORDER BY ${orderByClause}
      LIMIT $${paramIndex++} OFFSET $${paramIndex++}
    `, [...params, limit, offset]);

    res.json({
      items: result.rows.map(row => ({
        id: row.id,
        mediaType: row.media_type,
        plexRatingKey: row.plex_rating_key,
        tmdbId: row.tmdb_id,
        title: row.title,
        year: row.year,
        finalScore: parseFloat(row.final_score),
        scoreBreakdown: row.score_breakdown,
        isUpgradeCandidate: row.is_upgrade_candidate,
        markedForDeletion: row.marked_for_deletion || false,
        markedForUpgrade: row.marked_for_upgrade || false,
        markedAt: row.marked_at,
        lastCalculated: row.last_calculated,
        fileSize: row.file_size ? parseInt(row.file_size, 10) : null
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    logger.error('Error fetching deletion candidates:', error);
    res.status(500).json({
      error: 'Failed to fetch deletion candidates',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/storage/upgrade-candidates
 * Get upgrade candidates (high ratings, low quality)
 */
router.get('/upgrade-candidates', authenticateToken, requireAdmin, async (req: Request, res) => {
  try {
    const page = parseInt(req.query.page as string, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 50, 250);
    const offset = (page - 1) * limit;
    const recalculationStartTime = req.query.recalculationStartTime as string | undefined;

    // Build WHERE clause
    const conditions: string[] = ['is_upgrade_candidate = true'];
     
    const params: any[] = [];
    let paramIndex = 1;

    // Filter by recalculation start time (only show items calculated after this time)
    if (recalculationStartTime) {
      conditions.push(`last_calculated >= $${paramIndex++}`);
      params.push(recalculationStartTime);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    // Get total count
    const countResult = await pool.query(`
      SELECT COUNT(*) as total
      FROM media_deletion_scores
      ${whereClause}
    `, params);

    const total = parseInt(countResult.rows[0].total, 10);

    // Get paginated results
    const result = await pool.query(`
      SELECT 
        id,
        media_type,
        plex_rating_key,
        tmdb_id,
        title,
        year,
        final_score,
        score_breakdown,
        last_calculated
      FROM media_deletion_scores
      ${whereClause}
      ORDER BY final_score DESC, title ASC
      LIMIT $${paramIndex++} OFFSET $${paramIndex++}
    `, [...params, limit, offset]);

    res.json({
      items: result.rows.map(row => ({
        id: row.id,
        mediaType: row.media_type,
        plexRatingKey: row.plex_rating_key,
        tmdbId: row.tmdb_id,
        title: row.title,
        year: row.year,
        finalScore: parseFloat(row.final_score),
        scoreBreakdown: row.score_breakdown,
        lastCalculated: row.last_calculated
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    logger.error('Error fetching upgrade candidates:', error);
    res.status(500).json({
      error: 'Failed to fetch upgrade candidates',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/storage/scores/:ratingKey
 * Get detailed score breakdown for a specific media item
 */
router.get('/scores/:ratingKey', authenticateToken, requireAdmin, async (req: Request, res) => {
  try {
    const { ratingKey } = req.params;
    const mediaType = (req.query.mediaType as string) || 'movie';

    const result = await pool.query(`
      SELECT
        id,
        media_type,
        plex_rating_key,
        tmdb_id,
        title,
        year,
        final_score,
        score_breakdown,
        is_upgrade_candidate,
        marked_for_deletion,
        last_calculated
      FROM media_deletion_scores
      WHERE plex_rating_key = $1 AND media_type = $2
      LIMIT 1
    `, [ratingKey, mediaType]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Score not found' });
    }

    const row = result.rows[0];
    res.json({
      id: row.id,
      mediaType: row.media_type,
      plexRatingKey: row.plex_rating_key,
      tmdbId: row.tmdb_id,
      title: row.title,
      year: row.year,
      finalScore: parseFloat(row.final_score),
      scoreBreakdown: row.score_breakdown,
      isUpgradeCandidate: row.is_upgrade_candidate,
      markedForDeletion: row.marked_for_deletion || false,
      lastCalculated: row.last_calculated
    });
  } catch (error) {
    logger.error('Error fetching score breakdown:', error);
    res.status(500).json({
      error: 'Failed to fetch score breakdown',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/storage/scores/by-tmdb/:tmdbId
 * Get deletion score info by TMDB ID
 */
router.get('/scores/by-tmdb/:tmdbId', authenticateToken, requireAdmin, async (req: Request, res) => {
  try {
    const tmdbId = parseInt(req.params.tmdbId);
    const mediaType = (req.query.mediaType as string) || 'movie';

    if (isNaN(tmdbId)) {
      return res.status(400).json({ error: 'Invalid TMDB ID' });
    }

    const result = await pool.query(`
      SELECT
        id,
        media_type,
        plex_rating_key,
        tmdb_id,
        title,
        year,
        final_score,
        score_breakdown,
        is_upgrade_candidate,
        marked_for_deletion,
        last_calculated
      FROM media_deletion_scores
      WHERE tmdb_id = $1 AND media_type = $2
      LIMIT 1
    `, [tmdbId, mediaType]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Score not found' });
    }

    const row = result.rows[0];
    res.json({
      id: row.id,
      mediaType: row.media_type,
      plexRatingKey: row.plex_rating_key,
      tmdbId: row.tmdb_id,
      title: row.title,
      year: row.year,
      finalScore: parseFloat(row.final_score),
      scoreBreakdown: row.score_breakdown,
      isUpgradeCandidate: row.is_upgrade_candidate,
      markedForDeletion: row.marked_for_deletion || false,
      lastCalculated: row.last_calculated
    });
  } catch (error) {
    logger.error('Error fetching score by TMDB ID:', error);
    res.status(500).json({
      error: 'Failed to fetch score',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/storage/recalculate-scores
 * Manually trigger score recalculation
 */
router.post('/recalculate-scores', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    logger.info('Manual score recalculation triggered by admin');
    
    // Trigger in background (don't wait for completion)
    scoringJobService.triggerManualRecalculation().catch(error => {
      logger.error('Background score recalculation failed:', error);
    });

    res.json({
      message: 'Score recalculation started',
      status: 'processing'
    });
  } catch (error) {
    logger.error('Error triggering score recalculation:', error);
    res.status(500).json({
      error: 'Failed to trigger score recalculation',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/storage/recalculation-progress
 * Get current recalculation progress
 */
router.get('/recalculation-progress', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const progress = scoringJobService.getProgress();
    res.json(progress);
  } catch (error) {
    logger.error('Error fetching recalculation progress:', error);
    res.status(500).json({
      error: 'Failed to fetch recalculation progress',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/storage/cancel-recalculation
 * Cancel the current recalculation
 */
router.post('/cancel-recalculation', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    scoringJobService.cancelRecalculation();
    logger.info('Recalculation cancellation requested by admin');
    res.json({
      message: 'Recalculation cancellation requested',
      status: 'cancelling'
    });
  } catch (error) {
    logger.error('Error cancelling recalculation:', error);
    res.status(500).json({
      error: 'Failed to cancel recalculation',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/storage/delete-media
 * Delete media via Plex API (batch operation)
 * 
 * Body: {
 *   items: Array<{ plexRatingKey: string, mediaType: 'movie' | 'tv', title: string }>
 * }
 */
router.post('/delete-media', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { items } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Items array is required' });
    }

    // Check for large batches (extra confirmation should be done on frontend)
    if (items.length > 50) {
      return res.status(400).json({ error: 'Batch size too large (max 50 items)' });
    }

    await plexService.initialize();
    const baseUrl = await plexService.getPlexServerUrl();
    const hasToken = await plexService.hasPlexToken();

    if (!baseUrl || !hasToken) {
      return res.status(500).json({ error: 'Plex service not configured' });
    }

    // Get the actual token (accessing private property via type assertion)
     
    const token = (plexService as any).token;
    if (!token) {
      return res.status(500).json({ error: 'Plex token not available' });
    }

    const results: Array<{
      plexRatingKey: string;
      title: string;
      success: boolean;
      error?: string;
    }> = [];

    // Process deletions
    for (const item of items) {
      // A Plex rating key is a number. Anything else would be spliced into the
      // path of an authenticated DELETE to the Plex server (`../` and friends).
      if (typeof item?.plexRatingKey !== 'string' && typeof item?.plexRatingKey !== 'number'
        || !/^\d{1,12}$/.test(String(item.plexRatingKey))) {
        results.push({
          plexRatingKey: String(item?.plexRatingKey ?? ''),
          title: String(item?.title ?? ''),
          success: false,
          error: 'Invalid Plex rating key',
        });
        continue;
      }
      try {
        const deleteUrl = `${baseUrl}/library/metadata/${item.plexRatingKey}?X-Plex-Token=${token}`;
        const response = await fetch(deleteUrl, {
          method: 'DELETE',
          signal: AbortSignal.timeout(30000)
        });

        if (response.ok || response.status === 404) {
          // 404 means item is already gone - treat as successful deletion
          if (response.status === 404) {
            logger.info(`Item ${item.plexRatingKey} already removed from Plex, treating as successful deletion`);
          } else {
            // Verify deletion succeeded by checking Plex again
            const verifyResponse = await fetch(
              `${baseUrl}/library/metadata/${item.plexRatingKey}?X-Plex-Token=${token}`,
              {
                headers: { 'Accept': 'application/json' },
                signal: AbortSignal.timeout(10000)
              }
            );

            if (verifyResponse.status !== 404) {
              throw new Error('Deletion verification failed');
            }
          }

          // Successfully deleted (or already gone)
          results.push({
            plexRatingKey: item.plexRatingKey,
            title: item.title,
            success: true
          });

          // Remove from scores table
          await pool.query(`
            DELETE FROM media_deletion_scores
            WHERE plex_rating_key = $1 AND media_type = $2
          `, [item.plexRatingKey, item.mediaType]);

          // Remove from Plex cache tables
          if (item.mediaType === 'movie') {
            await pool.query(`
              DELETE FROM plex_movies WHERE plex_rating_key = $1
            `, [item.plexRatingKey]);
          } else if (item.mediaType === 'tv') {
            await pool.query(`
              DELETE FROM plex_tv_shows WHERE plex_rating_key = $1
            `, [item.plexRatingKey]);
          }
        } else {
          throw new Error(`Plex API returned ${response.status}`);
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        logger.error(`Failed to delete ${item.plexRatingKey}:`, error);

        // Mark as failed for retry
        await pool.query(`
          INSERT INTO deletion_failed_items (
            media_type, plex_rating_key, title, error_message, retry_count
          ) VALUES ($1, $2, $3, $4, 0)
          ON CONFLICT DO NOTHING
        `, [item.mediaType, item.plexRatingKey, item.title, errorMessage]);

        results.push({
          plexRatingKey: item.plexRatingKey,
          title: item.title,
          success: false,
          error: errorMessage
        });
      }
    }

    const successCount = results.filter(r => r.success).length;
    const failureCount = results.filter(r => !r.success).length;

    res.json({
      message: `Deleted ${successCount} items, ${failureCount} failed`,
      results,
      summary: {
        total: items.length,
        success: successCount,
        failed: failureCount
      }
    });
  } catch (error) {
    logger.error('Error deleting media:', error);
    res.status(500).json({
      error: 'Failed to delete media',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/storage/failed-deletions
 * Get failed deletion items for manual retry
 */
router.get('/failed-deletions', authenticateToken, requireAdmin, async (_req: Request, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        id,
        media_type,
        plex_rating_key,
        title,
        error_message,
        failed_at,
        retry_count,
        last_retry_at
      FROM deletion_failed_items
      WHERE resolved_at IS NULL
      ORDER BY failed_at DESC
    `);

    res.json(result.rows.map(row => ({
      id: row.id,
      mediaType: row.media_type,
      plexRatingKey: row.plex_rating_key,
      title: row.title,
      errorMessage: row.error_message,
      failedAt: row.failed_at,
      retryCount: row.retry_count,
      lastRetryAt: row.last_retry_at
    })));
  } catch (error) {
    logger.error('Error fetching failed deletions:', error);
    res.status(500).json({
      error: 'Failed to fetch failed deletions',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/storage/retry-deletion/:id
 * Retry a failed deletion
 */
router.post('/retry-deletion/:id', authenticateToken, requireAdmin, async (req: Request, res) => {
  try {
    const { id } = req.params;

    // Get failed item
    const itemResult = await pool.query(`
      SELECT media_type, plex_rating_key, title, retry_count
      FROM deletion_failed_items
      WHERE id = $1 AND resolved_at IS NULL
      LIMIT 1
    `, [id]);

    if (itemResult.rows.length === 0) {
      return res.status(404).json({ error: 'Failed deletion item not found' });
    }

    const item = itemResult.rows[0];

    await plexService.initialize();
    const baseUrl = await plexService.getPlexServerUrl();
    const hasToken = await plexService.hasPlexToken();

    if (!baseUrl || !hasToken) {
      return res.status(500).json({ error: 'Plex service not configured' });
    }

    // Get the actual token (accessing private property via type assertion)
     
    const token = (plexService as any).token;
    if (!token) {
      return res.status(500).json({ error: 'Plex token not available' });
    }

    try {
      const deleteUrl = `${baseUrl}/library/metadata/${item.plex_rating_key}?X-Plex-Token=${token}`;
      const response = await fetch(deleteUrl, {
        method: 'DELETE',
        signal: AbortSignal.timeout(30000)
      });

      if (response.ok || response.status === 404) {
        // 404 means item is already gone - treat as successful deletion
        if (response.status === 404) {
          logger.info(`Item ${item.plex_rating_key} already removed from Plex, treating as successful deletion`);
        } else {
          // Verify deletion
          const verifyResponse = await fetch(
            `${baseUrl}/library/metadata/${item.plex_rating_key}?X-Plex-Token=${token}`,
            {
              headers: { 'Accept': 'application/json' },
              signal: AbortSignal.timeout(10000)
            }
          );

          if (verifyResponse.status !== 404) {
            throw new Error('Deletion verification failed');
          }
        }

        // Mark as resolved
        await pool.query(`
          UPDATE deletion_failed_items
          SET resolved_at = CURRENT_TIMESTAMP
          WHERE id = $1
        `, [id]);

        // Remove from scores table
        await pool.query(`
          DELETE FROM media_deletion_scores
          WHERE plex_rating_key = $1 AND media_type = $2
        `, [item.plex_rating_key, item.media_type]);

        res.json({
          message: 'Deletion retry successful',
          success: true
        });
      } else {
        throw new Error(`Plex API returned ${response.status}`);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      
      // Update retry count
      await pool.query(`
        UPDATE deletion_failed_items
        SET retry_count = retry_count + 1,
            last_retry_at = CURRENT_TIMESTAMP,
            error_message = $1
        WHERE id = $2
      `, [errorMessage, id]);

      res.status(500).json({
        error: 'Deletion retry failed',
        details: errorMessage
      });
    }
  } catch (error) {
    logger.error('Error retrying deletion:', error);
    res.status(500).json({
      error: 'Failed to retry deletion',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/storage/scoring-config
 * Get current scoring weights configuration
 */
router.get('/scoring-config', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const weights = await deletionScoringService.getWeights();
    res.json(weights);
  } catch (error) {
    logger.error('Error fetching scoring config:', error);
    res.status(500).json({
      error: 'Failed to fetch scoring config',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * PUT /api/storage/scoring-config
 * Update scoring weights configuration
 * 
 * Body: {
 *   ratingWeight: number,
 *   watchWeight: number,
 *   qualityWeight: number,
 *   listWeight: number,
 *   requestDecayDays: number
 * }
 */
router.put('/scoring-config', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { ratingWeight, watchWeight, qualityWeight, listWeight, requestDecayDays } = req.body;

    // Validate weights sum to ~1.0 (allow small floating point differences)
    const totalWeight = (ratingWeight || 0) + (watchWeight || 0) + (qualityWeight || 0) + (listWeight || 0);
    if (Math.abs(totalWeight - 1.0) > 0.01) {
      return res.status(400).json({
        error: 'Weights must sum to 1.0',
        currentSum: totalWeight
      });
    }

    // Update settings (will be implemented in settings service)
    const settingsService = (await import('../../admin/services/settingsService')).default;
    
    await Promise.all([
      settingsService.updateSetting('deletion_rating_weight', ratingWeight.toString()),
      settingsService.updateSetting('deletion_watch_weight', watchWeight.toString()),
      settingsService.updateSetting('deletion_quality_weight', qualityWeight.toString()),
      settingsService.updateSetting('deletion_list_weight', listWeight.toString()),
      settingsService.updateSetting('deletion_request_decay_days', requestDecayDays.toString())
    ]);

    // Restart scoring job to apply new weights
    await scoringJobService.restart({ force: true });

    res.json({
      message: 'Scoring configuration updated',
      weights: {
        ratingWeight,
        watchWeight,
        qualityWeight,
        listWeight,
        requestDecayDays
      }
    });
  } catch (error) {
    logger.error('Error updating scoring config:', error);
    res.status(500).json({
      error: 'Failed to update scoring config',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/storage/mark-media
 * Mark or unmark media items for deletion or upgrade
 *
 * Body: {
 *   items: Array<{ id: number, action: 'mark-deletion' | 'unmark-deletion' | 'mark-upgrade' | 'unmark-upgrade' }>
 * }
 */
router.post('/mark-media', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { items } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Items array is required' });
    }

    if (items.length > 100) {
      return res.status(400).json({ error: 'Batch size too large (max 100 items)' });
    }

    const results: Array<{ id: number; success: boolean; error?: string }> = [];

    for (const item of items) {
      try {
        const { id, action } = item;

        if (!id || !action) {
          results.push({ id, success: false, error: 'Missing id or action' });
          continue;
        }

        let updateQuery = '';
        switch (action) {
          case 'mark-deletion':
            updateQuery = `
              UPDATE media_deletion_scores
              SET marked_for_deletion = true, marked_at = CURRENT_TIMESTAMP
              WHERE id = $1
            `;
            break;
          case 'unmark-deletion':
            updateQuery = `
              UPDATE media_deletion_scores
              SET marked_for_deletion = false, marked_at = CURRENT_TIMESTAMP
              WHERE id = $1
            `;
            break;
          case 'mark-upgrade':
            updateQuery = `
              UPDATE media_deletion_scores
              SET marked_for_upgrade = true, marked_at = CURRENT_TIMESTAMP
              WHERE id = $1
            `;
            break;
          case 'unmark-upgrade':
            updateQuery = `
              UPDATE media_deletion_scores
              SET marked_for_upgrade = false, marked_at = CURRENT_TIMESTAMP
              WHERE id = $1
            `;
            break;
          default:
            results.push({ id, success: false, error: `Invalid action: ${action}` });
            continue;
        }

        const result = await pool.query(updateQuery, [id]);

        if (result.rowCount === 0) {
          results.push({ id, success: false, error: 'Item not found' });
        } else {
          results.push({ id, success: true });
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        results.push({ id: item.id, success: false, error: errorMessage });
      }
    }

    const successCount = results.filter(r => r.success).length;
    const failedCount = results.filter(r => !r.success).length;

    res.json({
      results,
      summary: {
        total: items.length,
        success: successCount,
        failed: failedCount
      }
    });
  } catch (error) {
    logger.error('Error marking media:', error);
    res.status(500).json({
      error: 'Failed to mark media',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/storage/flag-by-ratingkey
 * Flag or unflag a media item for deletion by Plex rating key
 * Creates a minimal score record if one doesn't exist
 *
 * Body: {
 *   plexRatingKey: string,
 *   mediaType: 'movie' | 'tv',
 *   title: string,
 *   action: 'mark' | 'unmark'
 * }
 */
router.post('/flag-by-ratingkey', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { plexRatingKey, mediaType, title, action } = req.body;

    if (!plexRatingKey || !mediaType || !title || !action) {
      return res.status(400).json({ error: 'plexRatingKey, mediaType, title, and action are required' });
    }

    if (!['movie', 'tv'].includes(mediaType)) {
      return res.status(400).json({ error: 'mediaType must be "movie" or "tv"' });
    }

    if (!['mark', 'unmark'].includes(action)) {
      return res.status(400).json({ error: 'action must be "mark" or "unmark"' });
    }

    // Try to find existing record
    const existingResult = await pool.query(`
      SELECT id FROM media_deletion_scores
      WHERE plex_rating_key = $1 AND media_type = $2
    `, [plexRatingKey, mediaType]);

    let recordId: number;

    if (existingResult.rows.length > 0) {
      // Record exists, just update it
      recordId = existingResult.rows[0].id;
    } else {
      // Create a minimal record for flagging
      const insertResult = await pool.query(`
        INSERT INTO media_deletion_scores (
          plex_rating_key, media_type, title, final_score,
          is_upgrade_candidate, marked_for_deletion, marked_at, last_scored_at
        ) VALUES (
          $1, $2, $3, 0, false, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        )
        RETURNING id
      `, [plexRatingKey, mediaType, title, action === 'mark']);

      recordId = insertResult.rows[0].id;

      logger.info(`Created minimal deletion score record for ${mediaType} "${title}" (${plexRatingKey})`);

      return res.json({
        success: true,
        id: recordId,
        created: true,
        markedForDeletion: action === 'mark'
      });
    }

    // Update existing record
    const updateResult = await pool.query(`
      UPDATE media_deletion_scores
      SET marked_for_deletion = $1, marked_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING marked_for_deletion
    `, [action === 'mark', recordId]);

    res.json({
      success: true,
      id: recordId,
      created: false,
      markedForDeletion: updateResult.rows[0].marked_for_deletion
    });
  } catch (error) {
    logger.error('Error flagging media by rating key:', error);
    res.status(500).json({
      error: 'Failed to flag media',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/storage/flag-by-tmdb
 * Flag or unflag a media item for deletion by TMDB ID
 * Looks up the Plex rating key from the database and creates a score record if needed
 *
 * Body: {
 *   tmdbId: number,
 *   mediaType: 'movie' | 'tv',
 *   title: string,
 *   action: 'mark' | 'unmark'
 * }
 */
router.post('/flag-by-tmdb', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { tmdbId, mediaType, title, action } = req.body;

    if (!tmdbId || !mediaType || !title || !action) {
      return res.status(400).json({ error: 'tmdbId, mediaType, title, and action are required' });
    }

    if (!['movie', 'tv'].includes(mediaType)) {
      return res.status(400).json({ error: 'mediaType must be "movie" or "tv"' });
    }

    if (!['mark', 'unmark'].includes(action)) {
      return res.status(400).json({ error: 'action must be "mark" or "unmark"' });
    }

    // Look up Plex rating key from database based on TMDB ID
    let plexRatingKey: string | null = null;

    if (mediaType === 'movie') {
      // Try plex_movies table first
      const plexMovieResult = await pool.query(`
        SELECT plex_rating_key FROM plex_movies WHERE tmdb_id = $1
      `, [tmdbId]);

      if (plexMovieResult.rows.length > 0) {
        plexRatingKey = plexMovieResult.rows[0].plex_rating_key;
      } else {
        // Try movie_requests table
        const requestResult = await pool.query(`
          SELECT plex_movie_key FROM movie_requests WHERE tmdb_id = $1 AND plex_movie_key IS NOT NULL
        `, [tmdbId]);

        if (requestResult.rows.length > 0) {
          plexRatingKey = requestResult.rows[0].plex_movie_key;
        }
      }
    } else {
      // For TV shows, check plex_tv_shows table
      const plexTVResult = await pool.query(`
        SELECT plex_rating_key FROM plex_tv_shows WHERE tmdb_id = $1
      `, [tmdbId]);

      if (plexTVResult.rows.length > 0) {
        plexRatingKey = plexTVResult.rows[0].plex_rating_key;
      }
    }

    if (!plexRatingKey) {
      return res.status(404).json({
        error: 'Could not find Plex rating key for this item',
        details: 'The item may not be available on Plex yet'
      });
    }

    // Now flag using the rating key (reuse existing logic)
    const existingResult = await pool.query(`
      SELECT id FROM media_deletion_scores
      WHERE plex_rating_key = $1 AND media_type = $2
    `, [plexRatingKey, mediaType]);

    let recordId: number;

    if (existingResult.rows.length > 0) {
      recordId = existingResult.rows[0].id;
    } else {
      // Create a minimal record for flagging
      const insertResult = await pool.query(`
        INSERT INTO media_deletion_scores (
          plex_rating_key, media_type, title, tmdb_id, final_score,
          is_upgrade_candidate, marked_for_deletion, marked_at, last_scored_at
        ) VALUES (
          $1, $2, $3, $4, 0, false, $5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        )
        RETURNING id
      `, [plexRatingKey, mediaType, title, tmdbId, action === 'mark']);

      recordId = insertResult.rows[0].id;

      logger.info(`Created minimal deletion score record for ${mediaType} "${title}" (TMDB: ${tmdbId}, Plex: ${plexRatingKey})`);

      return res.json({
        success: true,
        id: recordId,
        plexRatingKey,
        created: true,
        markedForDeletion: action === 'mark'
      });
    }

    // Update existing record
    const updateResult = await pool.query(`
      UPDATE media_deletion_scores
      SET marked_for_deletion = $1, marked_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING marked_for_deletion
    `, [action === 'mark', recordId]);

    res.json({
      success: true,
      id: recordId,
      plexRatingKey,
      created: false,
      markedForDeletion: updateResult.rows[0].marked_for_deletion
    });
  } catch (error) {
    logger.error('Error flagging media by TMDB ID:', error);
    res.status(500).json({
      error: 'Failed to flag media',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/storage/media-scores/summary
 * Get counts for each category (for filter badges)
 */
router.get('/media-scores/summary', authenticateToken, requireAdmin, async (_req: Request, res) => {
  try {
    const result = await pool.query(`
      SELECT
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE is_upgrade_candidate = false AND final_score <= 5) as deletion_candidates,
        COUNT(*) FILTER (WHERE is_upgrade_candidate = true) as upgrade_candidates,
        COUNT(*) FILTER (WHERE marked_for_deletion = true) as marked_for_deletion,
        COUNT(*) FILTER (WHERE marked_for_upgrade = true) as marked_for_upgrade,
        COUNT(*) FILTER (WHERE is_upgrade_candidate = false AND final_score > 5) as neither
      FROM media_deletion_scores
    `);

    const row = result.rows[0];
    res.json({
      total: parseInt(row.total, 10),
      deletionCandidates: parseInt(row.deletion_candidates, 10),
      upgradeCandidates: parseInt(row.upgrade_candidates, 10),
      markedForDeletion: parseInt(row.marked_for_deletion, 10),
      markedForUpgrade: parseInt(row.marked_for_upgrade, 10),
      neither: parseInt(row.neither, 10)
    });
  } catch (error) {
    logger.error('Error fetching media scores summary:', error);
    res.status(500).json({
      error: 'Failed to fetch media scores summary',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

export default router;
