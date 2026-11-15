import { Router, Request, Response } from 'express';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';
import putioService, { PutioTransferAlreadyExistsError } from '../services/putioService';
import { releaseTransferIfUnused } from '../services/putioTransferRelease';
import settingsService from '../../admin/services/settingsService';
import { pool } from '../../../shared/database/db';
import pLimit from 'p-limit';
import { createServiceLogger } from '../../../utils/logger';
import { sseManager } from '../../../shared/services/sseManager';
import { normalizeProgress } from '../../../shared/utils/progressNormalization';
import { transferStateTracker } from '../services/transferStateTracker';
import { processorStatusService } from '../services/processorStatusService';
import { correlateTransfer } from '../services/transferCorrelation';
import { landingDetector } from '../services/landingDetector';
import { computeStage } from '../services/transferStage';
import { shouldFlipToAvailable } from '../services/delayedFlip';
import { isSnapshotUsable, MAX_TRUSTED_STALE_SECONDS, PutioTransfer } from '../types/processorStatus';
import tvShowCacheService from '../../tv-shows/services/tvShowCacheService';
import { syncScreenerFlag } from '../../torrents/utils/screenerFlag';

const logger = createServiceLogger('Putio');

const router = Router();

// All put.io routes require admin authentication
router.use(authenticateToken);
router.use(requireAdmin);

/** What the settings page shows for a masked secret; never a real token. */
const MASKED_VALUE = '••••••••';

/**
 * Test put.io connection. GET tests the saved token. POST may carry
 * `{ oauthToken }` the admin typed but hasn't saved yet (the masked
 * placeholder means "use the saved one"). Answers `{ success, username }`,
 * or 400 with a message written for the admin.
 */
const testPutio = async (req: Request, res: Response) => {
  try {
    const typed = typeof req.body?.oauthToken === 'string' ? req.body.oauthToken.trim() : '';
    const token = typed && typed !== MASKED_VALUE ? typed : undefined;

    if (!token && !(await putioService.isConfigured())) {
      return res.status(400).json({
        success: false,
        error: 'not_configured',
        message: 'Add your put.io OAuth token first.'
      });
    }

    const result = await putioService.testConnection(token);
    if (result.success) {
      return res.json({
        success: true,
        status: 'success',
        message: result.username ? `Connected as ${result.username}` : 'Connected to put.io',
        username: result.username ?? null,
        configured: true
      });
    }
    return res.status(400).json({
      success: false,
      error: 'connection_failed',
      message: result.details && result.error ? `${result.error}: ${result.details}` : (result.error ?? 'Could not connect to put.io')
    });
  } catch (error) {
    logger.error('put.io test error:', error);
    res.status(500).json({
      success: false,
      error: 'test_failed',
      message: 'Failed to test put.io connection'
    });
  }
};

router.get('/test', testPutio);
router.post('/test', testPutio);

/** A token the admin typed but hasn't saved; the masked placeholder means "the saved one". */
const typedToken = (body: unknown): string | undefined => {
  const raw = (body as { oauthToken?: unknown } | undefined)?.oauthToken;
  const typed = typeof raw === 'string' ? raw.trim() : '';
  return typed && typed !== MASKED_VALUE ? typed : undefined;
};

const folderIdFrom = (value: unknown): number | null => {
  if (value === undefined || value === null || value === '') return 0;
  const id = Number(value);
  return Number.isInteger(id) && id >= 0 ? id : null;
};

/**
 * POST /api/putio/folders/browse  { parentId?, oauthToken? }
 *
 * The settings page's folder picker. Lists the folders inside `parentId`
 * (0, the default, is the account root) with that folder's name and its
 * path from the root. POST rather than GET so a token typed into the form
 * but not yet saved can be used, the same as Test connection.
 */
router.post('/folders/browse', async (req: Request, res: Response) => {
  const parentId = folderIdFrom(req.body?.parentId);
  if (parentId === null) {
    return res.status(400).json({ success: false, error: 'invalid_folder', message: 'That is not a put.io folder id.' });
  }
  const token = typedToken(req.body);
  try {
    if (!token && !(await putioService.isConfigured())) {
      return res.status(400).json({ success: false, error: 'not_configured', message: 'Add your put.io OAuth token first.' });
    }
    const listing = await putioService.listFolders(parentId, token);
    res.json({ success: true, ...listing });
  } catch (error) {
    logger.error('put.io folder listing error:', error);
    res.status(502).json({
      success: false,
      error: 'browse_failed',
      message: error instanceof Error ? error.message : 'Could not list your put.io folders.'
    });
  }
});

/**
 * POST /api/putio/folders  { name, parentId?, oauthToken? }
 *
 * Creates a folder for the picker and returns it. Saving it as the
 * download folder is left to the settings form, like any other field.
 */
router.post('/folders', async (req: Request, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const parentId = folderIdFrom(req.body?.parentId);
  if (!name || name.length > 255 || name.includes('/')) {
    return res.status(400).json({ success: false, error: 'invalid_name', message: 'Give the folder a name without slashes.' });
  }
  if (parentId === null) {
    return res.status(400).json({ success: false, error: 'invalid_folder', message: 'That is not a put.io folder id.' });
  }
  const token = typedToken(req.body);
  try {
    if (!token && !(await putioService.isConfigured())) {
      return res.status(400).json({ success: false, error: 'not_configured', message: 'Add your put.io OAuth token first.' });
    }
    const folder = await putioService.createFolder(name, parentId, token);
    res.json({ success: true, folder: { id: folder.id, name: folder.name } });
  } catch (error) {
    logger.error('put.io create folder error:', error);
    res.status(502).json({
      success: false,
      error: 'create_failed',
      message: error instanceof Error ? error.message : 'Could not create the folder on put.io.'
    });
  }
});

// Get put.io configuration status
router.get('/status', async (_req, res) => {
  try {
    const config = await settingsService.getPutioConfig();
    const isConfigured = await putioService.isConfigured();
    
    res.json({
      enabled: config.enabled,
      configured: isConfigured,
      downloadFolder: config.downloadFolder,
      autoDeleteAfterDownload: config.autoDeleteAfterDownload
    });
  } catch (error) {
    // Log full error server-side for debugging, send generic message to client
    logger.error('put.io status error:', error);
    res.status(500).json({
      error: 'status_failed',
      message: 'Failed to get put.io status'
    });
  }
});

// Add torrent to put.io
router.post('/add', async (req, res) => {
  try {
    const { url, parentId } = req.body;
    
    if (!url) {
      return res.status(400).json({
        error: 'missing_url',
        message: 'Torrent URL or magnet link is required'
      });
    }

    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        error: 'not_configured',
        message: 'put.io not configured'
      });
    }

    const transfer = await putioService.addTransfer(url, parentId);
    
    res.json({
      status: 'success',
      message: 'Transfer added successfully',
      transfer: {
        id: transfer.id,
        name: transfer.name,
        status: transfer.status,
        size: transfer.size,
        created_at: transfer.created_at
      }
    });
  } catch (error) {
    // Log full error server-side for debugging, send generic message to client
    logger.error('put.io add transfer error:', error);
    res.status(500).json({
      error: 'add_failed',
      message: 'Failed to add transfer to put.io'
    });
  }
});

// Get all transfers
router.get('/transfers', async (_req, res) => {
  try {
    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        error: 'not_configured',
        message: 'put.io not configured'
      });
    }

    const transfers = await putioService.getTransfers();
    
    res.json({
      status: 'success',
      transfers: transfers.map(transfer => ({
        id: transfer.id,
        name: transfer.name,
        status: transfer.status,
        size: transfer.size,
        percentDone: normalizeProgress(transfer.percent_done),
        completionProgress: transfer.completion_percent == null
          ? null
          : normalizeProgress(transfer.completion_percent),
        downloadSpeed: transfer.down_speed,
        downloaded: transfer.downloaded,
        created_at: transfer.created_at,
        statusMessage: transfer.status_message
      }))
    });
  } catch (error) {
    // Log full error server-side for debugging, send generic message to client
    logger.error('put.io get transfers error:', error);
    res.status(500).json({
      error: 'get_transfers_failed',
      message: 'Failed to get transfers from put.io'
    });
  }
});

// Get specific transfer details
router.get('/transfers/:id', async (req, res) => {
  try {
    const transferId = parseInt(req.params.id);
    
    if (isNaN(transferId)) {
      return res.status(400).json({
        error: 'invalid_id',
        message: 'Invalid transfer ID'
      });
    }

    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        error: 'not_configured',
        message: 'put.io not configured'
      });
    }

    const progress = await putioService.getTransferProgress(transferId);
    
    if (progress === null) {
      return res.json({
        status: 'not_found',
        message: 'Transfer not found (completed, cancelled, or removed)',
        transfer: null
      });
    }
    
    res.json({
      status: 'success',
      transfer: progress
    });
  } catch (error) {
    logger.error('put.io get transfer error:', error);
    res.status(500).json({
      error: 'get_transfer_failed',
      message: error instanceof Error ? error.message : 'Failed to get transfer'
    });
  }
});

// Delete transfer
router.delete('/transfers/:id', async (req, res) => {
  try {
    const transferId = parseInt(req.params.id);
    
    if (isNaN(transferId)) {
      return res.status(400).json({
        error: 'invalid_id',
        message: 'Invalid transfer ID'
      });
    }

    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        error: 'not_configured',
        message: 'put.io not configured'
      });
    }

    await putioService.deleteTransfer(transferId);
    
    res.json({
      status: 'success',
      message: 'Transfer deleted successfully'
    });
  } catch (error) {
    logger.error('put.io delete transfer error:', error);
    res.status(500).json({
      error: 'delete_failed',
      message: error instanceof Error ? error.message : 'Failed to delete transfer'
    });
  }
});

// Get files in put.io
router.get('/files', async (req, res) => {
  try {
    const parentId = parseInt(req.query.parent_id as string) || 0;
    
    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        error: 'not_configured',
        message: 'put.io not configured'
      });
    }

    const files = await putioService.getFiles(parentId);
    
    res.json({
      status: 'success',
      files: files.map(file => ({
        id: file.id,
        name: file.name,
        size: file.size,
        content_type: file.content_type,
        file_type: file.file_type,
        created_at: file.created_at,
        parent_id: file.parent_id,
        is_mp4_available: file.is_mp4_available,
        screenshot: file.screenshot
      }))
    });
  } catch (error) {
    logger.error('put.io get files error:', error);
    res.status(500).json({
      error: 'get_files_failed',
      message: error instanceof Error ? error.message : 'Failed to get files'
    });
  }
});

// Get download URL for a file
router.get('/files/:id/download', async (req, res) => {
  try {
    const fileId = parseInt(req.params.id);
    
    if (isNaN(fileId)) {
      return res.status(400).json({
        error: 'invalid_id',
        message: 'Invalid file ID'
      });
    }

    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        error: 'not_configured',
        message: 'put.io not configured'
      });
    }

    const downloadUrl = await putioService.getDownloadUrl(fileId);
    
    res.json({
      status: 'success',
      download_url: downloadUrl
    });
  } catch (error) {
    logger.error('put.io get download URL error:', error);
    res.status(500).json({
      error: 'get_download_url_failed',
      message: error instanceof Error ? error.message : 'Failed to get download URL'
    });
  }
});

// Delete file
router.delete('/files/:id', async (req, res) => {
  try {
    const fileId = parseInt(req.params.id);
    
    if (isNaN(fileId)) {
      return res.status(400).json({
        error: 'invalid_id',
        message: 'Invalid file ID'
      });
    }

    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        error: 'not_configured',
        message: 'put.io not configured'
      });
    }

    await putioService.deleteFile(fileId);
    
    res.json({
      status: 'success',
      message: 'File deleted successfully'
    });
  } catch (error) {
    logger.error('put.io delete file error:', error);
    res.status(500).json({
      error: 'delete_failed',
      message: error instanceof Error ? error.message : 'Failed to delete file'
    });
  }
});

// Add torrent to put.io and link to movie request
router.post('/requests/:requestId/add', async (req, res) => {
  try {
    const requestId = parseInt(req.params.requestId);
    const { url, torrentTitle } = req.body;

    if (isNaN(requestId)) {
      return res.status(400).json({
        error: 'invalid_request_id',
        message: 'Invalid request ID'
      });
    }

    if (!url) {
      return res.status(400).json({
        error: 'missing_url',
        message: 'Torrent URL or magnet link is required'
      });
    }

    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        error: 'not_configured',
        message: 'put.io not configured'
      });
    }

    // Check if request exists and get title
    const requestResult = await pool.query(
      'SELECT id, title, status FROM requests WHERE id = $1',
      [requestId]
    );

    if (requestResult.rows.length === 0) {
      return res.status(404).json({
        error: 'request_not_found',
        message: 'Movie request not found'
      });
    }

    const previousStatus = requestResult.rows[0].status;
    const title = requestResult.rows[0].title;

    // Add transfer to put.io
    let transfer;
    let transferAlreadyExisted = false;
    // True when we fell back to a synthetic placeholder transfer (real details
    // unavailable) — its `name` is not a release title and must not be used for
    // screener detection.
    let transferDetailsUnavailable = false;

    try {
      transfer = await putioService.addTransfer(url);
    } catch (err) {
      if (err instanceof PutioTransferAlreadyExistsError) {
        // Transfer already exists, use the existing transfer ID
        const existingTransferId = err.existingTransferId;
        transferAlreadyExisted = true;
        logger.info(`Transfer already exists with ID: ${existingTransferId}, linking to request ${requestId}`);
        
        // Get the existing transfer details
        try {
          transfer = await putioService.getTransfer(existingTransferId);
          if (!transfer) {
            logger.warn('Existing transfer not found, using fallback data');
            transferDetailsUnavailable = true;
            // Continue with minimal transfer data - this is okay since we're just linking
            transfer = {
              id: existingTransferId,
              name: 'Existing Transfer (Details Unavailable)',
              status: 'DOWNLOADING' as const,
              size: 0,
              down_speed: 0,
              up_speed: 0,
              downloaded: 0,
              uploaded: 0,
              percent_done: 0,
              created_at: new Date().toISOString(),
              current_ratio: 0,
              availability: 0,
              source: url,
              status_message: 'Transfer already existed, details unavailable'
            };
          }
        } catch (getError) {
          logger.warn('Failed to get existing transfer details, using fallback data:', getError);
          transferDetailsUnavailable = true;
          // Continue with minimal transfer data - this is okay since we're just linking
          transfer = {
            id: existingTransferId,
            name: 'Existing Transfer (Details Unavailable)',
            status: 'DOWNLOADING' as const,
            size: 0,
            down_speed: 0,
            up_speed: 0,
            downloaded: 0,
            uploaded: 0,
            percent_done: 0,
            created_at: new Date().toISOString(),
            current_ratio: 0,
            availability: 0,
            source: url,
            status_message: 'Transfer already existed, details unavailable'
          };
        }
      } else {
        throw err; // Re-throw other errors
      }
    }
    
    // Guard against persisting put.io's synthetic placeholder name (set above
    // when transfer details couldn't be fetched) — correlating a future
    // processor-status match against "Existing Transfer (Details Unavailable)"
    // would be meaningless and could false-match another request. Computed
    // here, above the UPDATE, so it can be persisted to putio_transfer_name
    // as well as used below for the screener-flag sync.
    const transferName = !transferDetailsUnavailable
      && typeof transfer.name === 'string' && transfer.name.trim().length > 0
      ? transfer.name
      : undefined;

    // Update request with put.io transfer information and set status to downloading
    const updateResult = await pool.query(`
      UPDATE requests
      SET acquisition_provider = 'putio',
          putio_transfer_id = $1,
          putio_transfer_status = $2,
          putio_transfer_progress = $3,
          putio_transfer_speed = $4,
          putio_transfer_name = COALESCE($5, putio_transfer_name),
          putio_transfer_added_at = CURRENT_TIMESTAMP,
          status = CASE
            WHEN status IN ('pending', 'approved', 'wanted') THEN 'acquiring'
            ELSE status
          END
      WHERE id = $6
      RETURNING status
    `, [transfer.id, transfer.status, normalizeProgress(transfer.percent_done), transfer.down_speed, transferName ?? null, requestId]);

    const newStatus = updateResult.rows[0].status;

    // Auto-sync the screener flag from the release title so downloads started
    // from any client — including PlexDrop, which posts only { url } — flag
    // screeners consistently with the /api/movie-requests/:id/download and
    // bulk-execute paths. Prefer an explicit torrentTitle from the body; fall
    // back to put.io's resolved transfer name when it's a real name (not the
    // synthetic "details unavailable" placeholder). Two-way (sets true for
    // screeners, clears for non-screeners), and a no-op when no usable title is
    // available so a manual admin flag is preserved.
    const bodyTitle = typeof torrentTitle === 'string' && torrentTitle.trim().length > 0
      ? torrentTitle
      : undefined;
    await syncScreenerFlag(pool, requestId, bodyTitle ?? transferName);

    // Broadcast SSE events if status changed to acquiring
    if (newStatus === 'acquiring') {
      // Broadcast request:changed SSE event
      sseManager.broadcast('request:changed', {
        changeType: 'update',
        requestId: requestId.toString(),
        previousStatus,
        newStatus: 'acquiring',
        title,
        contentType: 'movie',
        source: 'IndividualTransfer',
        timestamp: Date.now(),
        transferInfo: {
          id: transfer.id,
          status: transfer.status,
          progress: normalizeProgress(transfer.percent_done) || 0
        }
      });

      // Broadcast transfer:progress SSE event for download progress tracking
      sseManager.broadcast('transfer:progress', {
        requestId: requestId.toString(),
        title,
        transferId: transfer.id,
        status: transfer.status,
        progress: normalizeProgress(transfer.percent_done) || 0,
        speed: transfer.down_speed || 0,
        eta: null, // ETA not available on initial transfer
        timestamp: Date.now()
      });

      logger.info(`Added transfer to put.io for request ${requestId}: "${title}" (Transfer ID: ${transfer.id}, Already Existed: ${transferAlreadyExisted})`);
    }

    res.json({
      status: 'success',
      message: transferAlreadyExisted 
        ? 'Existing transfer linked to request' 
        : 'Transfer added and linked to request',
      transfer: {
        id: transfer.id,
        name: transfer.name,
        status: transfer.status,
        size: transfer.size,
        requestId: requestId,
        alreadyExisted: transferAlreadyExisted
      }
    });
  } catch (error) {
    logger.error('put.io add transfer to request error:', error);
    res.status(500).json({
      error: 'add_failed',
      message: error instanceof Error ? error.message : 'Failed to add transfer'
    });
  }
});

// Cancel an active download for a request (movie or episode)
router.post('/requests/:requestId/cancel', async (req, res) => {
  try {
    const requestId = parseInt(req.params.requestId);

    if (isNaN(requestId)) {
      return res.status(400).json({
        error: 'invalid_request_id',
        message: 'Invalid request ID'
      });
    }

    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        error: 'not_configured',
        message: 'put.io not configured'
      });
    }

    const requestResult = await pool.query(`
      SELECT 
        id,
        title,
        status,
        content_type,
        putio_transfer_id
      FROM requests
      WHERE id = $1
    `, [requestId]);

    if (requestResult.rows.length === 0) {
      return res.status(404).json({
        error: 'request_not_found',
        message: 'Request not found'
      });
    }

    const request = requestResult.rows[0];

    if (request.status !== 'acquiring') {
      return res.status(400).json({
        error: 'not_downloading',
        message: `Cannot cancel download. Request status is '${request.status}'`
      });
    }

    // Whether the put.io transfer is still there to release. The release
    // itself waits until this row is unlinked below: a season pack is one
    // transfer shared by every episode, so deleting it here would cancel the
    // siblings' download too.
    let releaseAfterReset = false;
    if (request.putio_transfer_id) {
      const currentTransferStatus = await pool.query(
        'SELECT putio_transfer_status FROM requests WHERE id = $1',
        [requestId]
      );
      const transferStatus = currentTransferStatus.rows[0]?.putio_transfer_status;

      if (transferStatus && !['NOT_FOUND', 'ERROR', 'CANCELLED'].includes(transferStatus)) {
        releaseAfterReset = true;
      } else {
        logger.info(`Skipping Put.io delete for transfer ${request.putio_transfer_id} - already in ${transferStatus} state`);
      }
    } else {
      logger.warn(`Request ${requestId} is in 'acquiring' state with no put.io transfer ID — resetting orphaned state`);
    }

    await pool.query(`
      UPDATE requests
      SET status = 'wanted',
          acquisition_provider = NULL,
          putio_transfer_id = NULL,
          putio_transfer_status = NULL,
          putio_transfer_progress = NULL,
          putio_transfer_speed = NULL,
          putio_transfer_eta = NULL,
          putio_transfer_added_at = NULL,
          putio_transfer_completed_at = NULL
      WHERE id = $1
    `, [requestId]);

    if (releaseAfterReset) {
      await releaseTransferIfUnused(request.putio_transfer_id);
    }

    sseManager.broadcast('request:changed', {
      changeType: 'update',
      requestId: requestId.toString(),
      previousStatus: request.status,
      newStatus: 'wanted',
      title: request.title,
      contentType: request.content_type || 'movie',
      source: 'Admin Cancel Download',
      timestamp: Date.now()
    });

    res.json({
      status: 'success',
      message: 'Download cancelled successfully'
    });
  } catch (error) {
    logger.error('put.io cancel download error:', error);
    res.status(500).json({
      error: 'cancel_failed',
      message: error instanceof Error ? error.message : 'Failed to cancel download'
    });
  }
});

// Get all requests with put.io transfer status
router.get('/requests', async (_req, res) => {
  try {
    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      return res.status(400).json({
        error: 'not_configured',
        message: 'put.io not configured'
      });
    }

    const result = await pool.query(`
      SELECT 
        r.id,
        r.title,
        r.status,
        r.putio_transfer_id,
        r.putio_transfer_status,
        r.putio_transfer_progress,
        r.putio_transfer_speed,
        r.putio_transfer_eta,
        r.putio_transfer_added_at,
        r.putio_transfer_completed_at,
        r.poster_path,
        r.release_date
      FROM requests r
      WHERE r.putio_transfer_id IS NOT NULL
      ORDER BY r.putio_transfer_added_at DESC
    `);

    res.json({
      status: 'success',
      requests: result.rows
    });
  } catch (error) {
    logger.error('put.io get requests error:', error);
    res.status(500).json({
      error: 'get_requests_failed',
      message: error instanceof Error ? error.message : 'Failed to get requests'
    });
  }
});

/**
 * Which rows the transfer poller considers in flight.
 *
 * Arm 1 is the historical definition: put.io is still working on it.
 *
 * Arm 2 is new and load-bearing for the delayed availability flip. put.io
 * completion and `status = 'available'` used to be written by the SAME UPDATE,
 * so dropping a row the instant `putio_transfer_status` became 'COMPLETED' was
 * harmless. Now that the flip can be deferred until the processor confirms the
 * file landed, a row can sit COMPLETED-but-not-yet-available for minutes — and
 * if the poller stopped selecting it there, it would never get another tick,
 * the safety valve would never fire, and the request would be stranded in
 * 'acquiring' forever. Membership here is bounded: every such row flips within
 * `processor_landing_timeout_minutes` at the latest and then falls out.
 *
 * Arm 2 covers SEEDING as well as COMPLETED, and must. put.io does not always
 * land on COMPLETED — a torrent it has finished is parked in SEEDING and stays
 * there while it seeds — so a SEEDING row is put.io-done in exactly the sense
 * this arm cares about. Covering only COMPLETED excluded every seeding torrent
 * from the moment put.io finished: no tick, no stage, no SSE, and a card frozen
 * on put.io's own "done" rendering until Plex indexed the file. Note this does
 * NOT widen the flip — `shouldFlipToAvailable` still requires 'COMPLETED', so
 * these rows continue to be flipped by the Plex-side detector, unchanged.
 *
 * That exemption is exactly why the seeding arm needs its own time bound, and
 * why `status IN ('acquiring', 'approved')` is NOT sufficient on its own. A
 * COMPLETED row is self-limiting: it flips within
 * `processor_landing_timeout_minutes` and falls out. A seeding row has no such
 * guarantee — no poller path can flip it, so if the processor never lands the
 * file and Plex never indexes it, the request stays 'acquiring' forever and
 * would be polled every 5 seconds forever with it. The 24-hour backstop on the
 * completion stamp bounds that. It is deliberately far longer than any sane
 * landing timeout (default 30 minutes) so it can never pre-empt the real valve;
 * it exists only so a stuck seeding row cannot pin `hasActiveTransfers()` and
 * the put.io sync open indefinitely.
 *
 * Both callers must use this predicate. `hasActiveTransfers()` gates whether
 * the scheduler runs the 5-second sync at all, so a narrower predicate there
 * would strand awaiting-flip rows just as effectively.
 */
const IN_FLIGHT_TRANSFER_PREDICATE = `
      putio_transfer_id IS NOT NULL
      AND (
        putio_transfer_status NOT IN ('COMPLETED', 'ERROR', 'NOT_FOUND', 'SEEDING')
        OR (putio_transfer_status = 'COMPLETED' AND status IN ('acquiring', 'approved'))
        OR (
          putio_transfer_status = 'SEEDING'
          AND status IN ('acquiring', 'approved')
          AND putio_transfer_completed_at IS NOT NULL
          AND putio_transfer_completed_at > CURRENT_TIMESTAMP - INTERVAL '24 hours'
        )
      )
`;

/**
 * Landing-detector keys currently in play, so terminal rows can be swept.
 *
 * The key is `requestId:putioTransferId`, NOT the request id alone. A request
 * that is re-downloaded gets a NEW put.io transfer, and with a request-only key
 * it would inherit the previous transfer's `everSeen: true` — two empty
 * processor readings would then report a bogus "landed" for a download that has
 * barely started. The sweep cannot save us there: it runs after the poll loop
 * and the re-downloading row is still in flight, so its entry is never evicted.
 * Keying by transfer makes that inheritance structurally impossible.
 *
 * The sweep is still needed, for a different leak. `landingDetector.record()`
 * creates its map entry before the usability guard runs and `forget()` is its
 * ONLY eviction path, so anything that stops being polled without a terminal
 * verdict leaks an entry for the lifetime of the process. Per-call-site forgets
 * cannot be complete: a request leaves the in-flight set by being deleted,
 * rejected, archived, erroring at put.io, or seeding, and those writes live
 * across four route modules plus the GraphQL resolvers. The sweep covers every
 * one of them by construction — if a key is no longer in flight, it goes.
 */
const landingTrackedKeys = new Set<string>();

/** The landing-detector key for a request/transfer pair. */
const landingKeyFor = (requestId: unknown, transferId: unknown): string =>
  `${String(requestId)}:${String(transferId)}`;

/** Fallback for `processor_landing_timeout_minutes` (30 minutes). */
const DEFAULT_LANDING_TIMEOUT_MS = 30 * 60_000;

const forgetLanding = (landingKey: string): void => {
  landingDetector.forget(landingKey);
  landingTrackedKeys.delete(landingKey);
};

/** Evict detector state for every request/transfer pair no longer in flight. */
const sweepLandingDetector = (inFlightLandingKeys: Set<string>): void => {
  for (const landingKey of Array.from(landingTrackedKeys)) {
    if (!inFlightLandingKeys.has(landingKey)) forgetLanding(landingKey);
  }
};

/**
 * Check if there are any active transfers in the database
 */
export const hasActiveTransfers = async (): Promise<boolean> => {
  try {
    const activeTransfers = await pool.query(`
      SELECT COUNT(*) as count
      FROM requests
      WHERE ${IN_FLIGHT_TRANSFER_PREDICATE}
    `);
    
    return parseInt(activeTransfers.rows[0]?.count || '0', 10) > 0;
  } catch (error) {
    logger.error('Error checking for active transfers:', error);
    return false;
  }
};

/**
 * Sync transfer progress for all active transfers (movies and episodes)
 * This function can be called directly or via the /sync endpoint
 * Returns the number of active transfers synced
 */
export const syncTransferProgress = async (): Promise<{ status: string; message: string; results: unknown[]; activeCount: number }> => {
  // Applied in the finally, so every exit parks the processor's poll cadence.
  // Each early return here is potentially the last tick the scheduler runs:
  // schedulerService stops the 5-second interval whenever activeCount is 0,
  // which includes the catch below. Miss one and `active` latches true, and
  // putio-statusd is polled at ACTIVE_POLL_MS (3s) indefinitely with nothing
  // left in flight to reset it.
  //
  // This covers every RETURN, not literally every outcome: a throw after the
  // assignment below would park the cadence as `true` while the catch reports
  // activeCount 0. Nothing between the assignment and the return currently
  // throws past the per-row handlers, and the 30s idle poll would resume on the
  // next transfer, so it is a latch we accept rather than one we prevent.
  let cadenceActive = false;
  try {
    const isConfigured = await putioService.isConfigured();
    if (!isConfigured) {
      logger.info('Put.io sync request failed: service not configured');
      return {
        status: 'error',
        message: 'Put.io service not configured. Please configure OAuth token in settings.',
        results: [],
        activeCount: 0
      };
    }

    // Get all active transfers from database (both movies and episodes)
    // All transfers are stored in the requests table (episodes use content_type = 'episode')
    const activeTransfers = await pool.query(`
      SELECT
        id::text as id,
        putio_transfer_id,
        COALESCE(content_type, 'movie') as content_type,
        COALESCE(title, 'Unknown') as title,
        status,
        putio_transfer_status,
        putio_transfer_name,
        -- putio_transfer_completed_at is a naive timestamp (legacy
        -- migration 006) and this repo installs no pg type parser, so
        -- node-postgres would build a Date from LOCAL-time components and shift
        -- the value by the process/DB offset. Difference it against
        -- LOCALTIMESTAMP instead: both sides share whatever basis the session
        -- uses, so the age is exact regardless of timezone, and it crosses the
        -- wire as a plain number of milliseconds.
        --
        -- Known edge, considered and accepted: this is frame-consistent but not
        -- MONOTONIC across a DST transition in a DST-observing session
        -- timezone. Spring forward jumps the wall clock ahead and can expire a
        -- 30-minute valve up to an hour EARLY; fall back moves it backward, so
        -- the difference can go negative and DELAY the valve by up to an hour.
        -- Twice a year, one hour wide, in both directions. The early direction
        -- is harmless (an early flip is the pre-integration behaviour); the
        -- late direction is a bounded delay, not a block, because every other
        -- degraded path still flips. The real cure is migrating the column to
        -- timestamptz, not changing this expression.
        EXTRACT(EPOCH FROM (LOCALTIMESTAMP - putio_transfer_completed_at)) * 1000
          AS putio_transfer_completed_age_ms,
        -- Selected alongside so the caller can tell whether the completion
        -- stamp belongs to THIS transfer or to a previous download. Kept as a
        -- plain projection rather than folding the comparison into a CASE here,
        -- so the judgement lives in one readable place in TypeScript instead of
        -- being duplicated between this SELECT and the UPDATE's stamping CASE.
        EXTRACT(EPOCH FROM (LOCALTIMESTAMP - putio_transfer_added_at)) * 1000
          AS putio_transfer_added_age_ms,
        'requests' as source_table
      FROM requests
      WHERE ${IN_FLIGHT_TRANSFER_PREDICATE}
    `);

    if (activeTransfers.rows.length === 0) {
      logger.debug('No active transfers to sync');
      return {
        status: 'success',
        message: 'No active transfers to sync',
        results: [],
        activeCount: 0
      };
    }

    const now = Date.now();
    const dueRows = activeTransfers.rows.filter(row =>
      transferStateTracker.shouldPoll(Number(row.putio_transfer_id), now)
    );

    // Keep the processor daemon's poll cadence aligned with our own. Recorded
    // here, applied in the finally below -- see cadenceActive.
    cadenceActive = dueRows.length > 0;

    const inFlightLandingKeys = new Set<string>(
      activeTransfers.rows.map(r => landingKeyFor(r.id, r.putio_transfer_id))
    );

    if (dueRows.length === 0) {
      logger.debug(`All ${activeTransfers.rows.length} active transfer(s) backed off; nothing due this cycle`);
      const activeIds = new Set<number>(activeTransfers.rows.map(r => Number(r.putio_transfer_id)));
      transferStateTracker.forgetAllExcept(activeIds);
      sweepLandingDetector(inFlightLandingKeys);
      return {
        status: 'success',
        message: 'No transfers due this cycle (all backed off)',
        results: [],
        activeCount: activeTransfers.rows.length,
      };
    }

    logger.debug(`Syncing ${dueRows.length}/${activeTransfers.rows.length} due transfer(s)...`);

    // ---- Final-mile (putio-plex-processor) context, read ONCE per tick ----
    const snapshot = processorStatusService.getSnapshot();

    let featureEnabled = true;
    let timeoutMs = DEFAULT_LANDING_TIMEOUT_MS;
    try {
      featureEnabled = (await settingsService.getSetting('processor_status_enabled'))?.value !== 'false';
      const timeoutMinutes = Number(
        (await settingsService.getSetting('processor_landing_timeout_minutes'))?.value ?? 30
      );
      timeoutMs = (Number.isFinite(timeoutMinutes) && timeoutMinutes > 0 ? timeoutMinutes : 30) * 60_000;
    } catch (settingsError) {
      // A settings read must never be able to hold a request in 'acquiring'.
      // Degrade to the pre-integration behaviour: flip on put.io COMPLETED.
      logger.warn('Failed to read processor settings; falling back to immediate availability flip:', settingsError);
      featureEnabled = false;
    }

    const processorTransfers = featureEnabled ? (snapshot.status?.transfers ?? []) : [];
    // isSnapshotUsable() checks the DAEMON's own staleness. It cannot see how
    // long ago WE fetched the reading: in idle mode we poll every 30s, so a
    // 30-second-old snapshot can still report stale_seconds: 2 and look fresh.
    // A stale reading is exactly what manufactures a false disappearance and
    // therefore a premature 'landed', so age our copy too.
    const snapshotUsable = snapshot.reachable
      && snapshot.status !== null
      && isSnapshotUsable(snapshot.status)
      && (snapshot.snapshotAgeMs ?? Infinity) <= MAX_TRUSTED_STALE_SECONDS * 1000;

    // correlateTransfer rejects ambiguous matches (2+ candidates), and that
    // rejection is the ONLY thing standing between a loose filename containment
    // match and a confident WRONG correlation that flips the wrong row's status.
    // It can only fire if the colliding candidates are actually IN the pool — so
    // the pool must span every in-flight request, not just the ones due to poll
    // this tick, and certainly not just the current row. Passing a single-element
    // array makes the whole safety mechanism dead code.
    //
    // A season pack writes one shared putio_transfer_name across many episode
    // rows, so those rows legitimately collide here and are rejected as
    // ambiguous. That is correct: they fall through to the safety valve and
    // behave exactly as they do today.
    const transferByRequestId = new Map<string, PutioTransfer>();
    if (featureEnabled && processorTransfers.length > 0) {
      try {
        const poolResult = await pool.query(`
          SELECT id::text AS id, putio_transfer_name
          FROM requests
          WHERE putio_transfer_id IS NOT NULL
            AND putio_transfer_name IS NOT NULL
            AND status IN ('acquiring', 'approved')
            AND archived_at IS NULL
        `);
        const candidatePool = poolResult.rows.map((r) => ({
          requestId: String(r.id),
          transferName: r.putio_transfer_name as string | null,
        }));

        // Resolve each processor transfer to at most one request, once per tick.
        for (const t of processorTransfers) {
          const requestId = correlateTransfer(t.name, candidatePool);
          if (requestId) transferByRequestId.set(requestId, t);
        }
      } catch (poolError) {
        // No pool means nothing correlates, which means every row takes the
        // uncorrelated fallback and flips immediately. Degraded, never blocked.
        logger.warn('Failed to build the transfer correlation pool; treating all transfers as uncorrelated:', poolError);
        transferByRequestId.clear();
      }
    }

    // Rate limit to 3 concurrent Put.io API calls to avoid hitting rate limits
    const limit = pLimit(3);

    const updatePromises = dueRows.map((row) => limit(async () => {
      try {
        const progress = await putioService.getTransferProgress(row.putio_transfer_id);
        
        const idValue = row.id;
        
        if (!progress) {
          // Transfer not found (completed, cancelled, or removed).
          //
          // If this row was sitting in the delayed-flip window — put.io had
          // already reported COMPLETED and we were waiting on the processor —
          // losing the transfer removes our last source of signal. That is a
          // degraded path, and every degraded path returns to the
          // pre-integration behaviour, which had already flipped this row at
          // the COMPLETED tick. Flip it now rather than strand it.
          const awaitingDelayedFlip = row.putio_transfer_status === 'COMPLETED';
          const notFoundResult = await pool.query(`
            UPDATE requests
            SET putio_transfer_status = 'NOT_FOUND',
                putio_transfer_completed_at = CASE
                  WHEN putio_transfer_completed_at IS NULL THEN CURRENT_TIMESTAMP
                  ELSE putio_transfer_completed_at
                END,
                status = CASE
                  WHEN $2::boolean AND status IN ('acquiring', 'approved')
                  THEN 'available'
                  ELSE status
                END,
                available_at = CASE
                  WHEN $2::boolean AND status IN ('acquiring', 'approved') AND available_at IS NULL
                  THEN CURRENT_TIMESTAMP
                  ELSE available_at
                END
            WHERE id = $1
            RETURNING id::text, title, status, COALESCE(content_type, 'movie') as content_type, tmdb_id
          `, [idValue, awaitingDelayedFlip]);

          transferStateTracker.forget(Number(row.putio_transfer_id));
          // Terminal path: the transfer is gone, so its detector entry must go.
          forgetLanding(landingKeyFor(row.id, row.putio_transfer_id));

          const notFoundRow = notFoundResult.rows[0];
          if (awaitingDelayedFlip && notFoundRow && notFoundRow.status === 'available') {
            sseManager.broadcast('request:changed', {
              changeType: 'update',
              requestId: notFoundRow.id.toString(),
              tmdbId: notFoundRow.tmdb_id,
              previousStatus: 'acquiring',
              newStatus: 'available',
              title: notFoundRow.title,
              contentType: notFoundRow.content_type || 'movie',
              source: 'Put.io Transfer Completion',
              timestamp: Date.now()
            });
          }

          return { requestId: row.id, transferId: row.putio_transfer_id, updated: true, status: 'not_found' };
        }
        
        // Use explicit casting and separate the CASE logic to avoid parameter type conflicts
        const statusValue = String(progress.status);
        const progressValue = isNaN(progress.percentDone) ? 0 : Number(progress.percentDone.toFixed(2));
        const completionProgressValue = progress.completionProgress == null
          ? null
          : Number(progress.completionProgress.toFixed(2));
        const speedValue = isNaN(progress.downloadSpeed) ? 0 : Math.floor(Number(progress.downloadSpeed));
        // Put.io occasionally returns a nonsense ETA (e.g. multi-billion seconds
        // for a stalled transfer). putio_transfer_eta is an int4 column, so
        // anything outside its range overflows the insert. Drop to null — a
        // 60+ year ETA isn't useful to the UI anyway.
        const PG_INT4_MAX = 2147483647;
        const etaRaw = progress.eta && !isNaN(progress.eta) ? Math.floor(Number(progress.eta)) : null;
        const etaValue = etaRaw !== null && etaRaw >= 0 && etaRaw <= PG_INT4_MAX ? etaRaw : null;

        // Record the poll with the tracker BEFORE the DB UPDATE. This ensures:
        // (1) nextPollAt advances even if the UPDATE returns no rows (deleted-mid-poll race),
        // (2) the tracker doesn't miss the poll if the UPDATE throws,
        // so we don't hammer put.io on persistent failure. The SSE emission still waits
        // for a confirmed updated row below.
        const trackResult = transferStateTracker.recordPoll({
          transferId: Number(row.putio_transfer_id),
          requestId: row.id,
          title: row.title || 'Unknown',
          progress: {
            status: statusValue,
            percentDone: progressValue,
            completionProgress: completionProgressValue,
            downloadSpeed: speedValue,
            eta: etaValue,
          },
          now: Date.now(),
        });

        // ---------------- Final-mile evaluation for this row ----------------
        const matchedTransfer = transferByRequestId.get(String(row.id)) ?? null;

        // Was put.io already COMPLETED as of the PERSISTED row, i.e. is this a
        // later tick rather than the transition into COMPLETED? Distinct from
        // putioDone below, and the distinction is what keeps the safety valve
        // honest across a re-download.
        const alreadyCompleted = row.putio_transfer_status === 'COMPLETED';

        // "put.io is done" must survive the instantaneous poll status: a row can
        // be selected via the awaiting-flip arm of IN_FLIGHT_TRANSFER_PREDICATE
        // after put.io has already reported COMPLETED.
        const putioDone = statusValue === 'COMPLETED' || alreadyCompleted;

        // The persisted completion age is only about THIS transfer once THIS
        // transfer has itself reported COMPLETED. `putio_transfer_completed_at`
        // survives a re-download (nothing clears it outside the admin cancel
        // route), so on the transition INTO COMPLETED it still describes the
        // PREVIOUS download — using it there would start the valve months in
        // the past and expire it on the very first tick, silently disabling the
        // feature for every re-downloaded request. On the transition, `now` is
        // the correct start; the UPDATE below stamps it on that same tick, so
        // every later tick reads a value written for this transfer.
        const toAgeMs = (raw: unknown): number | null => {
          if (raw == null) return null;
          const value = Number(raw);
          return Number.isFinite(value) ? value : null;
        };
        const completedAgeMs = toAgeMs(row.putio_transfer_completed_age_ms);
        const addedAgeMs = toAgeMs(row.putio_transfer_added_age_ms);

        // Older means a LARGER age. A completion stamp older than the add is
        // from a previous download: nothing clears the column outside the admin
        // cancel route, so a request that completed once, went back to wanted,
        // and was re-added with an already-'COMPLETED' transfer would otherwise
        // start this valve months in the past and expire it on the first tick.
        // The UPDATE's third stamping arm repairs the column for later ticks;
        // this guard is what protects the tick that does the repairing.
        const stampBelongsToThisTransfer = completedAgeMs !== null
          && (addedAgeMs === null || completedAgeMs <= addedAgeMs);

        const completedAtMs = alreadyCompleted && stampBelongsToThisTransfer
          ? Date.now() - (completedAgeMs as number)
          : Date.now();

        // Keyed by request AND transfer so a re-download cannot inherit the
        // previous transfer's everSeen. Registered BEFORE record() so the sweep
        // can always find the entry record() is about to create.
        const landingKey = landingKeyFor(row.id, row.putio_transfer_id);
        landingTrackedKeys.add(landingKey);
        const verdict = landingDetector.record({
          requestId: landingKey,
          seenInTransfers: matchedTransfer !== null,
          snapshotUsable,
          completedAtMs,
          now: Date.now(),
          timeoutMs,
        });

        // "Correlated" must mean "have we EVER matched this transfer on a
        // reading we trust", not "did this tick match". The per-tick form
        // silently killed the two-poll debounce: on the FIRST absent poll
        // matchedTransfer is null and the verdict is still 'waiting', so
        // `correlated` collapsed to false and shouldFlipToAvailable returned
        // true through its uncorrelated degraded arm — flipping one tick BEFORE
        // record() ever reaches 'landed'. REQUIRED_ABSENT_POLLS then affected
        // only the reported stage, and the dropped-refresh it exists to absorb
        // flipped the request anyway.
        //
        // everSeen is only set from a usable snapshot, so a transfer we have
        // never trustworthily seen — season-pack ambiguity, a daemon that is
        // down, a processor that has not started yet — still reports
        // uncorrelated and still flips immediately. The degraded path is intact;
        // it just no longer swallows the debounce.
        const correlated = landingDetector.hasSeen(landingKey);
        const stage = computeStage(statusValue, matchedTransfer?.phase ?? null, verdict === 'landed');

        // put.io does not move back out of COMPLETED, but if it ever did, the
        // UPDATE below would overwrite putio_transfer_status and
        // IN_FLIGHT_TRANSFER_PREDICATE would never select this row again. That
        // makes this our last tick on it, so treat the safety valve as expired
        // rather than leave the request stranded in 'acquiring'.
        const lastTickForRow = putioDone
          && ['ERROR', 'NOT_FOUND', 'SEEDING'].includes(statusValue);

        const flip = shouldFlipToAvailable({
          putioStatus: putioDone ? 'COMPLETED' : statusValue,
          currentStatus: row.status,
          verdict: lastTickForRow ? 'timed_out' : verdict,
          featureEnabled,
          processorReachable: snapshot.reachable,
          correlated,
        });

        // A terminal verdict ends this request's final mile; drop its state so a
        // later re-download starts from a clean everSeen: false.
        if (verdict === 'landed' || verdict === 'timed_out' || lastTickForRow) {
          forgetLanding(landingKey);
        }

        // Update the requests table (handles both movies and episodes)
        const updateResult = await pool.query(`
          UPDATE requests
          SET putio_transfer_status = $1::varchar,
              putio_transfer_progress = $2::numeric,
              putio_transfer_completion_progress = $3::numeric,
              putio_transfer_speed = $4::bigint,
              putio_transfer_eta = $5::integer,
              -- Stamp on the TRANSITION into COMPLETED, OR whenever the column
              -- is still null. Both arms are needed and neither is a superset.
              --
              -- Transition arm: the old "IS NULL only" form never
              -- self-corrected, so a request that completed once, was moved
              -- back to wanted and re-downloaded kept the original stamp
              -- forever, starting the safety valve in the past.
              --
              -- IS NULL arm: every transfer-add site writes put.io's real
              -- status verbatim, and put.io can hand back an existing or
              -- instantly-cached transfer that is ALREADY 'COMPLETED'. Such a
              -- row is polled (arm 2 of IN_FLIGHT_TRANSFER_PREDICATE) but never
              -- transitions, so the transition arm alone would leave
              -- completed_at null forever and the valve could never arm -- a
              -- hard block, not a delay, whenever the daemon stays reachable
              -- while its readings are unusable.
              --
              -- Predates-the-add arm: a request can carry a stale stamp from a
              -- PREVIOUS download AND be re-added with an already-'COMPLETED'
              -- transfer, in which case neither arm above fires and the row
              -- keeps a months-old completion time -- the valve expires on the
              -- first tick and the feature silently never engages. Every one of
              -- the thirteen transfer-add sites writes
              -- putio_transfer_added_at = CURRENT_TIMESTAMP in the same UPDATE
              -- that writes putio_transfer_id, and both columns are naive
              -- TIMESTAMP on the requests table (legacy migration 006), so they
              -- share a frame and a stamp older than the add is by definition from a
              -- previous episode. This keeps the fix in one place instead of
              -- depending on all thirteen sites to clear a column.
              --
              -- SEEDING stamps too, and must: put.io parks a finished torrent
              -- there without ever passing through COMPLETED, so a
              -- COMPLETED-only guard left the column NULL forever for those
              -- rows. completedAtMs then fell back to the current time on EVERY
              -- tick, restarting the landing timeout each time, so the valve
              -- could never expire and the row could never leave the in-flight
              -- set -- an unbounded 5-second poll for as long as the request
              -- stayed 'acquiring'. Stamping does NOT widen the flip:
              -- alreadyCompleted still keys on the persisted status being
              -- 'COMPLETED', so putioDone stays false for a seeding row and
              -- shouldFlipToAvailable still returns false for it.
              --
              -- (No backticks anywhere in this comment: the whole statement is
              -- a JS template literal, so one would end the string.)
              --
              -- The transition arm tests membership of the done-set rather than
              -- equality, so a COMPLETED -> SEEDING move does not re-stamp and
              -- restart the clock.
              --
              -- Postgres evaluates SET expressions against the OLD row, so this
              -- compares the persisted status, not the one being written. Still
              -- at most one stamp per completion episode.
              putio_transfer_completed_at = CASE
                WHEN $1::varchar IN ('COMPLETED', 'SEEDING')
                  AND (putio_transfer_status IS NULL
                       OR putio_transfer_status NOT IN ('COMPLETED', 'SEEDING')
                       OR putio_transfer_completed_at IS NULL
                       OR putio_transfer_completed_at < putio_transfer_added_at)
                THEN CURRENT_TIMESTAMP
                ELSE putio_transfer_completed_at
              END,
              status = CASE
                WHEN $7::boolean AND status IN ('acquiring', 'approved')
                THEN 'available'
                ELSE status
              END,
              available_at = CASE
                WHEN $7::boolean AND status IN ('acquiring', 'approved') AND available_at IS NULL
                THEN CURRENT_TIMESTAMP
                ELSE available_at
              END
          WHERE id = $6
          RETURNING id::text, title, status, putio_transfer_status, putio_transfer_progress, COALESCE(content_type, 'movie') as content_type, tmdb_id
        `, [statusValue, progressValue, completionProgressValue, speedValue, etaValue, idValue, flip]);

        // Only broadcast SSE events when the UPDATE confirmed an existing row.
        // This avoids sending stale events for requests deleted between SELECT and UPDATE.
        if (updateResult.rows[0]) {
          const updatedRequest = updateResult.rows[0];
          const contentType = updatedRequest.content_type || 'movie';

          // Emit on the usual triggers, plus whenever the final mile is under
          // way: put.io's own numbers are frozen at 100% by then, so
          // shouldEmit stops firing exactly when the processor has the only
          // moving progress left to report.
          //
          // `processorDataAvailable` is the degradation gate. With the kill
          // switch off, or with the daemon unreachable (including never
          // installed), we emit trackResult.payload UNCHANGED — no `stage`, no
          // `processorStale`. The web client branches on `stage` being present,
          // so attaching it unconditionally would switch every download to the
          // stepper and pin a permanent "Possibly out of date" banner on a
          // deployment that has no processor at all. It also gates the extra
          // emission trigger: without a processor there is no final-mile
          // progress to report, so the cadence returns to shouldEmit alone.
          const processorDataAvailable = featureEnabled && snapshot.reachable;
          if (trackResult.shouldEmit || (processorDataAvailable && stage !== 'putio_download')) {
            const eventName =
              trackResult.transitioned === 'stalled' ? 'transfer:stalled' :
              trackResult.transitioned === 'resumed' ? 'transfer:resumed' :
              'transfer:progress';
            sseManager.broadcast(eventName, processorDataAvailable
              ? transferStateTracker.withProcessorData(
                  trackResult.payload,
                  { stage, transfer: matchedTransfer, processorStale: !snapshotUsable }
                )
              : trackResult.payload
            );
          }

          // Also broadcast request:changed if status changed to available
          if (updatedRequest.status === 'available') {
            sseManager.broadcast('request:changed', {
              changeType: 'update',
              requestId: updatedRequest.id.toString(),
              tmdbId: updatedRequest.tmdb_id,
              previousStatus: 'acquiring',
              newStatus: 'available',
              title: updatedRequest.title,
              contentType: contentType,
              source: 'Put.io Transfer Completion',
              timestamp: Date.now()
            });

            // For TV episodes, bust the show's tv_show_cache row so the
            // enrich endpoint refetches with the new availability.
            if (contentType === 'episode' && updatedRequest.tmdb_id) {
              try {
                await tvShowCacheService.invalidateTVShow(updatedRequest.tmdb_id);
              } catch (cacheError) {
                logger.warn(`Failed to invalidate tv_show_cache for tmdb_id ${updatedRequest.tmdb_id}:`, cacheError);
              }
            }
          }
        }

        return { requestId: row.id, transferId: row.putio_transfer_id, updated: true };
      } catch (error) {
        logger.error(`Failed to update transfer ${row.putio_transfer_id}:`, error);
        return { requestId: row.id, transferId: row.putio_transfer_id, updated: false, error: error instanceof Error ? error.message : 'Unknown error' };
      }
    }));

    const results = await Promise.all(updatePromises);

    const updatedCount = results.filter(r => r.updated).length;
    logger.debug(`Transfer sync completed: ${updatedCount}/${results.length} transfers updated`);

    const activeIds = new Set<number>(activeTransfers.rows.map(r => Number(r.putio_transfer_id)));
    transferStateTracker.forgetAllExcept(activeIds);
    // Covers every terminal path that does not run through this loop at all:
    // deleted, rejected, archived, errored or seeding requests are simply no
    // longer in flight, so their detector entries go here.
    sweepLandingDetector(inFlightLandingKeys);

    return {
      status: 'success',
      message: 'Transfer sync completed',
      results: results,
      activeCount: activeTransfers.rows.length
    };
  } catch (error) {
    logger.error('put.io sync error:', error);
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Failed to sync transfers',
      results: [],
      activeCount: 0
    };
  } finally {
    processorStatusService.setActive(cadenceActive);
  }
};

// Update transfer progress for all active transfers
router.post('/sync', async (_req, res) => {
  const result = await syncTransferProgress();
  
  if (result.status === 'error') {
    return res.status(500).json({
      error: 'sync_failed',
      message: result.message
    });
  }
  
  res.json(result);
});

export default router;
