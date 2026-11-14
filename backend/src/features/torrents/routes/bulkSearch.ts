import { Router, Request, Response, NextFunction } from 'express';
import { authenticateToken } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import bulkSearchService from '../services/bulkSearchService';
import putioService from '../../external-services/services/putioService';
import { sseManager } from '../../../shared/services/sseManager';
import { normalizeProgress } from '../../../shared/utils/progressNormalization';
import { syncScreenerFlag } from '../utils/screenerFlag';

const logger = createServiceLogger('BulkSearchAPI');
const router = Router();

interface AuthenticatedRequest extends Request {
  user: {
    id: number;
    username: string;
    isAdmin: boolean;
  };
}

/**
 * Middleware to ensure only admins can access bulk search endpoints
 */
const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
  const user = (req as AuthenticatedRequest).user;

  if (!user || !user.isAdmin) {
    return res.status(403).json({
      error: 'Admin access required for bulk torrent search'
    });
  }

  next();
};

/**
 * POST /api/torrents/bulk/start
 * Start a new bulk torrent search operation
 */
router.post('/start', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const user = (req as AuthenticatedRequest).user;
    const { requestIds } = req.body;

    // Validate requestIds if provided
    if (requestIds && !Array.isArray(requestIds)) {
      return res.status(400).json({
        error: 'requestIds must be an array'
      });
    }

    if (requestIds && requestIds.some((id: unknown) => typeof id !== 'number')) {
      return res.status(400).json({
        error: 'All requestIds must be numbers'
      });
    }

    logger.info(`Starting bulk search for user ${user.username} (${user.id})`);

    // Start the bulk search
    const operationId = await bulkSearchService.initiateBulkSearch(
      user.id,
      requestIds
    );

    // Get initial status
    const operation = await bulkSearchService.getOperationStatus(operationId);

    if (!operation) {
      return res.status(500).json({
        error: 'Failed to create bulk search operation'
      });
    }

    res.status(201).json({
      operationId,
      status: operation.status,
      totalRequests: operation.total_requests,
      message: 'Bulk search initiated successfully'
    });

  } catch (error) {
    logger.error('Failed to start bulk search:', error);
    res.status(500).json({
      error: 'Failed to start bulk search',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/torrents/bulk/:operationId
 * Get the status and results of a bulk search operation
 */
router.get('/:operationId', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { operationId } = req.params;

    if (!operationId) {
      return res.status(400).json({
        error: 'Operation ID is required'
      });
    }

    const operation = await bulkSearchService.getOperationStatus(operationId);

    if (!operation) {
      return res.status(404).json({
        error: 'Operation not found'
      });
    }

    // Debug logging for results
    const resultsCount = Object.keys(operation.results || {}).length;
    logger.info(`[GET /:operationId] Returning operation ${operationId}: ${operation.status}, ${operation.processed_requests}/${operation.total_requests} processed, ${resultsCount} results`);
    if (resultsCount > 0) {
      logger.info(`[GET /:operationId] Result keys: ${Object.keys(operation.results).join(', ')}`);
      logger.info(`[GET /:operationId] First result sample: ${JSON.stringify(Object.values(operation.results)[0]).substring(0, 200)}...`);
    } else {
      logger.warn(`[GET /:operationId] WARNING: No results in operation.results even though ${operation.processed_requests} requests were processed!`);
    }

    // Format response with no-cache headers (operation status changes frequently)
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');

    res.json({
      id: operation.id,
      status: operation.status,
      createdAt: operation.created_at,
      createdBy: operation.created_by,
      totalRequests: operation.total_requests,
      processedRequests: operation.processed_requests,
      successfulTransfers: operation.successful_transfers,
      failedTransfers: operation.failed_transfers,
      results: operation.results,
      tvGroupings: operation.tv_groupings,
      duplicateCheckResults: operation.duplicate_check_results,
      completedTransferIds: operation.completed_transfer_ids,
      executionLog: operation.execution_log,
      stats: operation.stats
    });

  } catch (error) {
    logger.error('Failed to get operation status:', error);
    res.status(500).json({
      error: 'Failed to retrieve operation status',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * PATCH /api/torrents/bulk/:operationId/selection
 * Update the torrent selection for a specific request
 */
router.patch('/:operationId/selection', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { operationId } = req.params;

    // DEBUG: Log the entire request body
    logger.debug(`Full request body:`, JSON.stringify(req.body));
    logger.debug(`Request body keys:`, Object.keys(req.body));

    let { requestId, torrentIndex } = req.body;
    const { reason } = req.body;

    // Parse to numbers if they came as strings (common with JSON serialization)
    if (typeof requestId === 'string') {
      requestId = parseInt(requestId, 10);
    }
    if (typeof torrentIndex === 'string') {
      torrentIndex = parseInt(torrentIndex, 10);
    }

    // Log incoming request for debugging
    logger.debug(`Selection update request - operationId: ${operationId}, requestId: ${requestId} (type: ${typeof requestId}), torrentIndex: ${torrentIndex} (type: ${typeof torrentIndex})`);

    // Validate inputs
    if (!operationId) {
      return res.status(400).json({
        error: 'Operation ID is required'
      });
    }

    if (typeof requestId !== 'number' || isNaN(requestId)) {
      logger.error(`Invalid requestId: ${requestId} (type: ${typeof requestId})`);
      logger.error(`Full req.body was:`, JSON.stringify(req.body));
      return res.status(400).json({
        error: 'Request ID must be a valid number',
        received: { requestId: req.body.requestId, type: typeof req.body.requestId, fullBody: req.body }
      });
    }

    if (typeof torrentIndex !== 'number' || isNaN(torrentIndex)) {
      logger.error(`Invalid torrentIndex: ${torrentIndex} (type: ${typeof torrentIndex})`);
      return res.status(400).json({
        error: 'Torrent index must be a valid number',
        received: { torrentIndex: req.body.torrentIndex, type: typeof req.body.torrentIndex }
      });
    }

    // Check operation exists and is in correct state
    const operation = await bulkSearchService.getOperationStatus(operationId);

    if (!operation) {
      return res.status(404).json({
        error: 'Operation not found'
      });
    }

    if (operation.status !== 'review' && operation.status !== 'searching') {
      return res.status(400).json({
        error: `Cannot update selection in ${operation.status} status`,
        allowedStatuses: ['review', 'searching']
      });
    }

    // Update the selection
    await bulkSearchService.updateSelection(operationId, requestId, torrentIndex);

    logger.info(`Updated selection for request ${requestId} in operation ${operationId}`);

    res.json({
      success: true,
      message: 'Selection updated successfully',
      requestId,
      torrentIndex,
      reason
    });

  } catch (error) {
    logger.error('Failed to update selection:', error);
    res.status(500).json({
      error: 'Failed to update selection',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * Update season pack torrent selection for a TV show grouping
 * PATCH /api/bulk-search/:operationId/season-pack-selection
 */
router.patch('/:operationId/season-pack-selection', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { operationId } = req.params;
    const { groupingKey, torrentIndex } = req.body;

    logger.debug(`Season pack selection update - operationId: ${operationId}, groupingKey: ${groupingKey}, torrentIndex: ${torrentIndex}`);

    // Validate inputs
    if (!operationId || !groupingKey) {
      return res.status(400).json({
        error: 'Operation ID and grouping key are required'
      });
    }

    if (typeof torrentIndex !== 'number' || isNaN(torrentIndex) || torrentIndex < 0) {
      return res.status(400).json({
        error: 'Torrent index must be a valid non-negative number'
      });
    }

    // Check operation exists and is in correct state
    const operation = await bulkSearchService.getOperationStatus(operationId);

    if (!operation) {
      return res.status(404).json({
        error: 'Operation not found'
      });
    }

    if (operation.status !== 'review' && operation.status !== 'searching') {
      return res.status(400).json({
        error: `Cannot update selection in ${operation.status} status`,
        allowedStatuses: ['review', 'searching']
      });
    }

    // Update season pack selection
    await bulkSearchService.updateSeasonPackSelection(operationId, groupingKey, torrentIndex);

    logger.info(`Updated season pack selection for grouping ${groupingKey} in operation ${operationId}`);

    res.json({
      success: true,
      message: 'Season pack selection updated successfully',
      groupingKey,
      torrentIndex
    });

  } catch (error) {
    logger.error('Failed to update season pack selection:', error);
    res.status(500).json({
      error: 'Failed to update season pack selection',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * Toggle execution mode for a TV show grouping (season pack vs individual episodes)
 * PATCH /api/bulk-search/:operationId/grouping-mode
 */
router.patch('/:operationId/grouping-mode', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { operationId } = req.params;
    const { groupingKey, mode } = req.body;

    logger.debug(`Grouping mode toggle - operationId: ${operationId}, groupingKey: ${groupingKey}, mode: ${mode}`);

    // Validate inputs
    if (!operationId || !groupingKey) {
      return res.status(400).json({
        error: 'Operation ID and grouping key are required'
      });
    }

    if (mode !== 'season_pack' && mode !== 'individual') {
      return res.status(400).json({
        error: 'Mode must be either "season_pack" or "individual"'
      });
    }

    // Check operation exists and is in correct state
    const operation = await bulkSearchService.getOperationStatus(operationId);

    if (!operation) {
      return res.status(404).json({
        error: 'Operation not found'
      });
    }

    if (operation.status !== 'review' && operation.status !== 'searching') {
      return res.status(400).json({
        error: `Cannot update mode in ${operation.status} status`,
        allowedStatuses: ['review', 'searching']
      });
    }

    // Update grouping mode
    await bulkSearchService.updateGroupingMode(operationId, groupingKey, mode);

    logger.info(`Updated grouping mode to ${mode} for ${groupingKey} in operation ${operationId}`);

    res.json({
      success: true,
      message: 'Grouping mode updated successfully',
      groupingKey,
      mode
    });

  } catch (error) {
    logger.error('Failed to update grouping mode:', error);
    res.status(500).json({
      error: 'Failed to update grouping mode',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/torrents/bulk/:operationId/execute
 * Execute the bulk operation (send selected torrents to Put.io)
 */
router.post('/:operationId/execute', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { operationId } = req.params;
    const { excludeRequestIds } = req.body;

    if (!operationId) {
      return res.status(400).json({
        error: 'Operation ID is required'
      });
    }

    // Validate excludeRequestIds if provided
    if (excludeRequestIds && !Array.isArray(excludeRequestIds)) {
      return res.status(400).json({
        error: 'excludeRequestIds must be an array'
      });
    }

    // Check operation exists and is in correct state
    const operation = await bulkSearchService.getOperationStatus(operationId);

    if (!operation) {
      return res.status(404).json({
        error: 'Operation not found'
      });
    }

    if (operation.status !== 'review') {
      return res.status(400).json({
        error: `Cannot execute operation in ${operation.status} status`,
        allowedStatus: 'review'
      });
    }

    // Prepare transfers to send to Put.io
    const results = operation.results;
    const transfers: Array<{
      url: string;
      parentId?: string;
      metadata: {
        requestId: number;
        title: string;
        torrentTitle?: string; // Release title, used to auto-detect screener quality
        type: 'movie' | 'episode' | 'season';
        episodeIds?: number[]; // For season packs - all episode IDs in the pack
      };
    }> = [];

    let excludedCount = 0;
    let totalSizeBytes = 0;
    const excludeSet = new Set(excludeRequestIds || []);

    interface BulkSearchResult {
      selected_torrent?: {
        downloadUrl?: string;
        size?: number;
        title?: string;
      };
      title?: string;
      content_type?: string;
    }

    // Process TV show groupings FIRST to handle season packs
    const tvGroupings = operation.tv_groupings || {};
    let seasonPackCount = 0;
    let individualEpisodeGroupingCount = 0;

     
    for (const [, grouping] of Object.entries(tvGroupings)) {
      // Determine which mode is selected (defaults to searchMode if not explicitly set)
      const selectedMode = (grouping as any).selectedMode || (grouping as any).searchMode;

      // If season pack mode is selected AND a season pack is available
      if (selectedMode === 'season_pack' && (grouping as any).seasonPackResult?.selected) {
        const selectedTorrent = (grouping as any).seasonPackResult.selected;

        // Extract all episode IDs for this season pack
        const episodeIds = (grouping as any).episodes.map((ep: any) => ep.id);

        // Add season pack to transfers
        transfers.push({
          url: selectedTorrent.downloadUrl,
          metadata: {
            requestId: (grouping as any).episodes[0].id, // Use first episode's ID for primary tracking
            episodeIds: episodeIds, // Store all episode IDs for season pack updates
            title: `${(grouping as any).show_name} - Season ${(grouping as any).season}`,
            type: 'season'
          }
        });

        totalSizeBytes += selectedTorrent.size || 0;
        seasonPackCount++;

        // Mark ALL episode IDs in this grouping as excluded (they're covered by the season pack)
        for (const episode of (grouping as any).episodes) {
          excludeSet.add(episode.id);
        }

        logger.info(`Added season pack for ${(grouping as any).show_name} S${(grouping as any).season} (${(grouping as any).episodes.length} episodes covered)`);
      } else {
        // Individual episode mode - these will be processed from operation.results below
        individualEpisodeGroupingCount++;
        logger.debug(`Using individual episodes for ${(grouping as any).show_name} S${(grouping as any).season} (${(grouping as any).episodes.length} episodes)`);
      }
    }
     

    if (seasonPackCount > 0) {
      logger.info(`Processing ${seasonPackCount} season pack(s), ${individualEpisodeGroupingCount} grouping(s) using individual episodes`);
    }

    // Now process individual episode results (excluding those covered by season packs)
    for (const [requestKey, result] of Object.entries(results)) {
      const requestId = parseInt(requestKey.replace('request_', ''));
      const typedResult = result as BulkSearchResult;

      if (excludeSet.has(requestId)) {
        excludedCount++;
        continue;
      }

      if (typedResult.selected_torrent && typedResult.selected_torrent.downloadUrl) {
        transfers.push({
          url: typedResult.selected_torrent.downloadUrl,
          metadata: {
            requestId,
            title: typedResult.title || 'Unknown',
            torrentTitle: typedResult.selected_torrent.title,
            type: typedResult.content_type === 'tv_episode' ? 'episode' : 'movie'
          }
        });
        totalSizeBytes += typedResult.selected_torrent.size || 0;
      }
    }

    if (transfers.length === 0) {
      return res.status(400).json({
        error: 'No transfers to execute',
        details: 'All selected torrents were excluded or missing download URLs'
      });
    }

    logger.info(`Starting Put.io batch transfer: ${transfers.length} torrents`);

    // Update operation status to 'executing'
    const { pool } = await import('../../../shared/database/db');
    await pool.query(`
      UPDATE bulk_torrent_operations
      SET status = 'executing',
          stats = COALESCE(stats, '{}'::jsonb) || jsonb_build_object(
            'transfer_started_at', NOW()
          )
      WHERE id = $1
    `, [operationId]);

    // Sync a request's screener flag to whatever the downloaded torrent's title
    // indicates (see syncScreenerFlag: two-way, and a no-op when no title is
    // available so a manual admin flag is preserved).

    // Execute batch transfer asynchronously and update status when complete
    // Don't await - return immediately to avoid timeout
    (async () => {
      try {
        const transferResults = await putioService.addTransfersBatch(transfers, {
          concurrency: 3,
          delayMs: 500,
          onProgress: (completed, total, current) => {
            logger.debug(`Transfer progress: ${completed}/${total} (current: ${current})`);

            // Broadcast progress via SSE
            sseManager.broadcast('bulk-transfer:progress', {
              operationId,
              completed,
              total,
              current
            });
          }
        });

        // Update individual request statuses and broadcast SSE events
        for (const result of transferResults) {
          if (result.success && result.transfer && result.metadata?.requestId) {
            const requestId = result.metadata.requestId;
            const contentType = result.metadata.type || 'movie';
            const title = result.metadata.title || 'Unknown';
            const episodeIds = result.metadata.episodeIds as number[] | undefined; // For season packs

            try {
              // For season packs, update ALL episodes in the pack with the same transfer ID
              if (contentType === 'season' && episodeIds && episodeIds.length > 0) {
                // Update all episodes in the season pack. Every episode in the pack shares
                // this one transfer, and therefore this one name — intended, not a bug (it
                // does mean the name alone can't disambiguate which episode a correlation
                // pass matches; see task-5b-report.md's season-pack note).
                const seasonPackTransferName = typeof result.transfer.name === 'string' && result.transfer.name.trim().length > 0
                  ? result.transfer.name
                  : null;
                await pool.query(`
                  UPDATE requests
                  SET
                    status = 'acquiring',
                    acquisition_provider = 'putio',
                    putio_transfer_id = $1,
                    putio_transfer_status = $2,
                    putio_transfer_progress = $3,
                    putio_transfer_name = COALESCE($5, putio_transfer_name),
                    putio_transfer_added_at = CURRENT_TIMESTAMP
                  WHERE id = ANY($4::int[])
                `, [
                  result.transfer.id,
                  result.transfer.status,
                  normalizeProgress(result.transfer.percent_done) || 0,
                  episodeIds,
                  seasonPackTransferName
                ]);

                logger.info(`Updated ${episodeIds.length} episode requests for season pack "${title}" to acquiring (Transfer ID: ${result.transfer.id})`);

                // Broadcast events for ALL episodes in the pack
                for (const episodeId of episodeIds) {
                  // Broadcast request:changed SSE event for each episode
                  sseManager.broadcast('request:changed', {
                    changeType: 'update',
                    requestId: episodeId,
                    previousStatus: 'wanted',
                    newStatus: 'acquiring',
                    title,
                    contentType: 'episode',
                    source: 'BulkTransfer',
                    timestamp: Date.now(),
                    transferInfo: {
                      id: result.transfer.id,
                      status: result.transfer.status,
                      progress: normalizeProgress(result.transfer.percent_done) || 0
                    }
                  });

                  // Broadcast transfer:progress SSE event for each episode
                  sseManager.broadcast('transfer:progress', {
                    requestId: episodeId.toString(),
                    title,
                    transferId: result.transfer.id,
                    status: result.transfer.status,
                    progress: normalizeProgress(result.transfer.percent_done) || 0,
                    speed: result.transfer.down_speed || 0,
                    eta: null, // ETA not available on initial transfer
                    timestamp: Date.now()
                  });
                }
              } else {
                // Single request update (movie or individual episode)
                const singleTransferName = typeof result.transfer.name === 'string' && result.transfer.name.trim().length > 0
                  ? result.transfer.name
                  : null;
                await pool.query(`
                  UPDATE requests
                  SET
                    status = 'acquiring',
                    acquisition_provider = 'putio',
                    putio_transfer_id = $2,
                    putio_transfer_status = $3,
                    putio_transfer_progress = $4,
                    putio_transfer_name = COALESCE($5, putio_transfer_name),
                    putio_transfer_added_at = CURRENT_TIMESTAMP
                  WHERE id = $1
                `, [requestId, result.transfer.id, result.transfer.status, normalizeProgress(result.transfer.percent_done) || 0, singleTransferName]);

                await syncScreenerFlag(pool, Number(requestId), result.metadata?.torrentTitle as string | undefined);

                logger.info(`Updated request ${requestId} (${contentType}): "${title}" to acquiring (Transfer ID: ${result.transfer.id})`);

                // Broadcast request:changed SSE event
                sseManager.broadcast('request:changed', {
                  changeType: 'update',
                  requestId,
                  previousStatus: 'wanted',
                  newStatus: 'acquiring',
                  title,
                  contentType,
                  source: 'BulkTransfer',
                  timestamp: Date.now(),
                  transferInfo: {
                    id: result.transfer.id,
                    status: result.transfer.status,
                    progress: normalizeProgress(result.transfer.percent_done) || 0
                  }
                });

                // Broadcast transfer:progress SSE event for download progress tracking
                sseManager.broadcast('transfer:progress', {
                  requestId: requestId.toString(),
                  title,
                  transferId: result.transfer.id,
                  status: result.transfer.status,
                  progress: normalizeProgress(result.transfer.percent_done) || 0,
                  speed: result.transfer.down_speed || 0,
                  eta: null, // ETA not available on initial transfer
                  timestamp: Date.now()
                });
              }

            } catch (updateError) {
              logger.error(`Failed to update request ${requestId} status:`, updateError);
            }
          } else if (result.errorType === 'already_exists' && result.existingTransferId && result.metadata?.requestId) {
            // Handle duplicate transfers - update with existing transfer ID
            const requestId = result.metadata.requestId;
            const contentType = result.metadata.type || 'movie';
            const title = result.metadata.title || 'Unknown';
            const episodeIds = result.metadata.episodeIds as number[] | undefined; // For season packs

            try {
              // Try to get existing transfer info
              const existingTransfer = await putioService.getTransfer(result.existingTransferId);

              if (existingTransfer) {
                // For season packs, update ALL episodes in the pack with the same transfer ID
                if (contentType === 'season' && episodeIds && episodeIds.length > 0) {
                  // Update all episodes in the season pack. Same shared-name caveat as the
                  // success-path season branch above.
                  const seasonPackExistingTransferName = typeof existingTransfer.name === 'string' && existingTransfer.name.trim().length > 0
                    ? existingTransfer.name
                    : null;
                  await pool.query(`
                    UPDATE requests
                    SET
                      status = 'acquiring',
                      acquisition_provider = 'putio',
                      putio_transfer_id = $1,
                      putio_transfer_status = $2,
                      putio_transfer_progress = $3,
                      putio_transfer_name = COALESCE($5, putio_transfer_name),
                      putio_transfer_added_at = CURRENT_TIMESTAMP
                    WHERE id = ANY($4::int[])
                  `, [
                    existingTransfer.id,
                    existingTransfer.status,
                    normalizeProgress(existingTransfer.percent_done) || 0,
                    episodeIds,
                    seasonPackExistingTransferName
                  ]);

                  logger.info(`Updated ${episodeIds.length} episode requests for season pack "${title}" with existing transfer (Transfer ID: ${existingTransfer.id})`);

                  // Broadcast events for ALL episodes in the pack
                  for (const episodeId of episodeIds) {
                    // Broadcast request:changed SSE event for each episode
                    sseManager.broadcast('request:changed', {
                      changeType: 'update',
                      requestId: episodeId,
                      previousStatus: 'wanted',
                      newStatus: 'acquiring',
                      title,
                      contentType: 'episode',
                      source: 'BulkTransfer',
                      timestamp: Date.now(),
                      transferInfo: {
                        id: existingTransfer.id,
                        status: existingTransfer.status,
                        progress: normalizeProgress(existingTransfer.percent_done) || 0
                      }
                    });

                    // Broadcast transfer:progress SSE event for each episode
                    sseManager.broadcast('transfer:progress', {
                      requestId: episodeId.toString(),
                      title,
                      transferId: existingTransfer.id,
                      status: existingTransfer.status,
                      progress: normalizeProgress(existingTransfer.percent_done) || 0,
                      speed: existingTransfer.down_speed || 0,
                      eta: null, // ETA not available on initial transfer
                      timestamp: Date.now()
                    });
                  }
                } else {
                  // Single request update (movie or individual episode)
                  const singleExistingTransferName = typeof existingTransfer.name === 'string' && existingTransfer.name.trim().length > 0
                    ? existingTransfer.name
                    : null;
                  await pool.query(`
                    UPDATE requests
                    SET
                      status = 'acquiring',
                      acquisition_provider = 'putio',
                      putio_transfer_id = $2,
                      putio_transfer_status = $3,
                      putio_transfer_progress = $4,
                      putio_transfer_name = COALESCE($5, putio_transfer_name),
                      putio_transfer_added_at = CURRENT_TIMESTAMP
                    WHERE id = $1
                  `, [requestId, existingTransfer.id, existingTransfer.status, normalizeProgress(existingTransfer.percent_done) || 0, singleExistingTransferName]);

                  await syncScreenerFlag(pool, Number(requestId), result.metadata?.torrentTitle as string | undefined);

                  logger.info(`Updated request ${requestId} (${contentType}): "${title}" with existing transfer (Transfer ID: ${existingTransfer.id})`);

                  // Broadcast request:changed SSE event
                  sseManager.broadcast('request:changed', {
                    changeType: 'update',
                    requestId,
                    previousStatus: 'wanted',
                    newStatus: 'acquiring',
                    title,
                    contentType,
                    source: 'BulkTransfer',
                    timestamp: Date.now(),
                    transferInfo: {
                      id: existingTransfer.id,
                      status: existingTransfer.status,
                      progress: normalizeProgress(existingTransfer.percent_done) || 0
                    }
                  });

                  // Broadcast transfer:progress SSE event for download progress tracking
                  sseManager.broadcast('transfer:progress', {
                    requestId: requestId.toString(),
                    title,
                    transferId: existingTransfer.id,
                    status: existingTransfer.status,
                    progress: normalizeProgress(existingTransfer.percent_done) || 0,
                    speed: existingTransfer.down_speed || 0,
                    eta: null, // ETA not available on initial transfer
                    timestamp: Date.now()
                  });
                }
              }
            } catch (updateError) {
              logger.error(`Failed to update request ${requestId} with existing transfer:`, updateError);
            }
          }
        }

        // Count results
        const successCount = transferResults.filter(r => r.success).length;
        const duplicateCount = transferResults.filter(r => r.errorType === 'already_exists').length;
        const errorCount = transferResults.filter(r => !r.success && r.errorType !== 'already_exists').length;

        // Update operation with results
        await pool.query(`
          UPDATE bulk_torrent_operations
          SET
            status = CASE
              WHEN $2 > 0 THEN 'completed'
              ELSE 'failed'
            END,
            successful_transfers = $2,
            failed_transfers = $3,
            stats = COALESCE(stats, '{}'::jsonb) || jsonb_build_object(
              'transfer_completed_at', NOW(),
              'duplicate_count', $4,
              'transfer_results', $5::jsonb
            )
          WHERE id = $1
        `, [
          operationId,
          successCount,
          errorCount,
          duplicateCount,
          JSON.stringify(transferResults)
        ]);

        logger.info(`Batch transfer complete for operation ${operationId}: ${successCount} successful, ${duplicateCount} duplicates, ${errorCount} errors`);

        // Broadcast completion via SSE
        sseManager.broadcast('bulk-transfer:complete', {
          operationId,
          successful: successCount,
          duplicates: duplicateCount,
          errors: errorCount
        });

      } catch (error) {
        logger.error(`Batch transfer failed for operation ${operationId}:`, error);

        // Update operation to failed state
        await pool.query(`
          UPDATE bulk_torrent_operations
          SET
            status = 'failed',
            stats = COALESCE(stats, '{}'::jsonb) || jsonb_build_object(
              'transfer_error', $2,
              'transfer_failed_at', NOW()
            )
          WHERE id = $1
        `, [operationId, error instanceof Error ? error.message : 'Unknown error']);

        // Broadcast error via SSE
        sseManager.broadcast('bulk-transfer:error', {
          operationId,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    })();

    // Return immediately with initiation confirmation
    res.json({
      success: true,
      message: 'Bulk transfer execution initiated',
      queued: transfers.length,
      excluded: excludedCount,
      seasonPacks: seasonPackCount,
      individualEpisodeGroupings: individualEpisodeGroupingCount,
      totalSize: formatBytes(totalSizeBytes),
      totalSizeBytes,
      operationId
    });

  } catch (error) {
    logger.error('Failed to execute bulk operation:', error);
    res.status(500).json({
      error: 'Failed to execute bulk operation',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/torrents/bulk/history
 * Get history of bulk search operations with pagination
 */
router.get('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
    const status = req.query.status as string | undefined;
    const offset = (page - 1) * limit;

    // Build query
    let query = `
      SELECT
        id,
        status,
        created_at,
        created_by,
        total_requests,
        processed_requests,
        successful_transfers,
        failed_transfers,
        stats
      FROM bulk_torrent_operations
    `;

    const params: (string | number)[] = [];
    let paramIndex = 1;

    if (status) {
      query += ` WHERE status = $${paramIndex++}`;
      params.push(status);
    }

    query += ` ORDER BY created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(limit, offset);

    // Get operations
    const { pool } = await import('../../../shared/database/db');
    const result = await pool.query(query, params);

    // Get total count
    let countQuery = 'SELECT COUNT(*) FROM bulk_torrent_operations';
    const countParams: string[] = [];

    if (status) {
      countQuery += ' WHERE status = $1';
      countParams.push(status);
    }

    const countResult = await pool.query(countQuery, countParams);
    const total = parseInt(countResult.rows[0].count);

    // Prevent caching of operation list (statuses change frequently)
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');

    res.json({
      operations: result.rows.map(row => ({
        id: row.id,
        status: row.status,
        createdAt: row.created_at,
        createdBy: row.created_by,
        totalRequests: row.total_requests,
        processedRequests: row.processed_requests,
        successfulTransfers: row.successful_transfers,
        failedTransfers: row.failed_transfers,
        stats: row.stats || {}
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: offset + result.rows.length < total
      }
    });

  } catch (error) {
    logger.error('Failed to get bulk search history:', error);
    res.status(500).json({
      error: 'Failed to retrieve history',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/torrents/bulk/:operationId/logs
 * Get detailed filtering and scoring logs for an operation
 */
router.get('/:operationId/logs', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { operationId } = req.params;
    const { requestId } = req.query;

    if (!operationId) {
      return res.status(400).json({
        error: 'Operation ID is required'
      });
    }

    const operation = await bulkSearchService.getOperationStatus(operationId);

    if (!operation) {
      return res.status(404).json({
        error: 'Operation not found'
      });
    }

    const detailedLogs = (operation.results?.detailedLogs || {}) as Record<string | number, unknown>;

    // If specific requestId requested, return just that one
    if (requestId) {
      const reqId = parseInt(requestId as string);
      const log = detailedLogs[reqId];

      if (!log) {
        return res.status(404).json({
          error: `No logs found for request ${reqId}`
        });
      }

      return res.json({
        requestId: reqId,
        ...log
      });
    }

    // Otherwise return all logs
    res.json({
      operationId,
      totalRequests: Object.keys(detailedLogs).length,
      logs: detailedLogs
    });

  } catch (error) {
    logger.error('Failed to get detailed logs:', error);
    res.status(500).json({
      error: 'Failed to retrieve detailed logs',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * DELETE /api/torrents/bulk/:operationId
 * Cancel or delete a bulk search operation
 */
router.delete('/:operationId', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { operationId } = req.params;

    if (!operationId) {
      return res.status(400).json({
        error: 'Operation ID is required'
      });
    }

    // Check operation exists
    const operation = await bulkSearchService.getOperationStatus(operationId);

    if (!operation) {
      return res.status(404).json({
        error: 'Operation not found'
      });
    }

    // Only allow cancellation of active operations
    if (!['initializing', 'searching', 'review'].includes(operation.status)) {
      return res.status(400).json({
        error: `Cannot cancel operation in ${operation.status} status`
      });
    }

    // Update status to cancelled
    const { pool } = await import('../../../shared/database/db');
    await pool.query(`
      UPDATE bulk_torrent_operations
      SET status = 'cancelled'
      WHERE id = $1
    `, [operationId]);

    logger.info(`Cancelled bulk operation ${operationId}`);

    res.json({
      success: true,
      message: 'Operation cancelled successfully',
      operationId
    });

  } catch (error) {
    logger.error('Failed to cancel operation:', error);
    res.status(500).json({
      error: 'Failed to cancel operation',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * Helper function to format bytes to human-readable string
 */
function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';

  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export default router;