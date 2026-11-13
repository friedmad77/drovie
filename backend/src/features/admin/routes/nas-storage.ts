import { Router, Request } from 'express';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import nasStorageService, { NASScanInProgressError } from '../services/nasStorageService';
import { createServiceLogger } from '../../../utils/logger';
import { checkStoragePath, detectCapacityGb } from '../../setup/services/storageSetupService';

const router = Router();
const logger = createServiceLogger('NASStorageRoutes');

/**
 * POST /api/nas-storage/check-paths
 * Check that the folders entered on Settings › Storage exist inside the
 * container and can be read, without saving anything.
 *
 * Authentication: Required (Admin only)
 *
 * Body: { moviesPath: string, tvPath: string, otherPath?: string }
 * Response: { checks: StoragePathCheck[], detectedCapacityGb: number | null }
 */
router.post('/check-paths', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body ?? {};
    const otherPath = typeof body.otherPath === 'string' && body.otherPath.trim() ? body.otherPath : null;
    const checks = await Promise.all([
      checkStoragePath('movies', body.moviesPath),
      checkStoragePath('tv', body.tvPath),
      ...(otherPath ? [checkStoragePath('other', otherPath)] : []),
    ]);
    const firstOk = checks.find(c => c.ok);
    res.json({ checks, detectedCapacityGb: firstOk ? await detectCapacityGb(firstOk.path) : null });
  } catch (error) {
    logger.error('Failed to check storage paths:', error);
    res.status(500).json({ error: 'Failed to check the storage folders' });
  }
});

/**
 * GET /api/nas-storage/current
 * Get current NAS storage metrics
 *
 * Authentication: Required (Admin only)
 *
 * Performs a live filesystem walk. Returns 409 Conflict when a scan is already running.
 *
 * Response:
 * [
 *   {
 *     libraryPath: string,
 *     libraryType: 'movies' | 'tv' | 'other',
 *     totalBytes: string,
 *     usedBytes: string,
 *     freeBytes: string,
 *     totalGB: number,
 *     usedGB: number,
 *     freeGB: number,
 *     usedPercentage: number,
 *     fileCount: number
 *   }
 * ]
 */
router.get('/current', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const metrics = await nasStorageService.scanCurrentMetrics();

    // Convert BigInt to string for JSON serialization and add GB values
    const serializedMetrics = metrics.map(m => ({
      libraryPath: m.libraryPath,
      libraryType: m.libraryType,
      totalBytes: m.totalBytes.toString(),
      usedBytes: m.usedBytes.toString(),
      freeBytes: m.freeBytes.toString(),
      totalGB: Number(m.totalBytes) / (1024 ** 3),
      usedGB: Number(m.usedBytes) / (1024 ** 3),
      freeGB: Number(m.freeBytes) / (1024 ** 3),
      usedPercentage: Number((m.usedBytes * BigInt(100)) / m.totalBytes),
      fileCount: m.fileCount
    }));

    res.json(serializedMetrics);
  } catch (error) {
    // A live walk takes the single scan slot, same as POST /snapshot.
    if (error instanceof NASScanInProgressError) {
      return res.status(409).json({
        error: 'A NAS storage scan is already running',
        scan: error.status
      });
    }

    logger.error('Error fetching current NAS storage:', error);
    res.status(500).json({
      error: 'Failed to fetch NAS storage metrics',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/nas-storage/overview
 * Get combined NAS overview with filesystem stats and library breakdowns
 *
 * Authentication: Required (Admin only)
 *
 * Query Parameters:
 * - refresh: boolean (optional) - If true, forces a live filesystem scan instead of using cached data
 *
 * Response:
 * {
 *   filesystem: {
 *     totalBytes: string,
 *     usedBytes: string,
 *     freeBytes: string,
 *     totalGB: number,
 *     usedGB: number,
 *     freeGB: number,
 *     usedPercentage: number
 *   },
 *   libraries: [
 *     {
 *       libraryType: 'movies' | 'tv' | 'other',
 *       libraryPath: string,
 *       directoryBytes: string,
 *       directoryGB: number,
 *       fileCount: number
 *     }
 *   ],
 *   lastUpdated: string | null,
 *   fromCache: boolean
 * }
 */
router.get('/overview', authenticateToken, requireAdmin, async (req: Request, res) => {
  try {
    const refresh = req.query.refresh === 'true';
    const useCached = !refresh;

    logger.debug(`Fetching NAS overview (cached: ${useCached})`);

    const overview = await nasStorageService.getNASOverview(useCached);

    // Convert BigInt to string for JSON serialization and add GB values
    const serializedOverview = {
      filesystem: {
        totalBytes: overview.filesystem.totalBytes.toString(),
        usedBytes: overview.filesystem.usedBytes.toString(),
        freeBytes: overview.filesystem.freeBytes.toString(),
        totalGB: Number(overview.filesystem.totalBytes) / (1024 ** 3),
        usedGB: Number(overview.filesystem.usedBytes) / (1024 ** 3),
        freeGB: Number(overview.filesystem.freeBytes) / (1024 ** 3),
        usedPercentage: Number((overview.filesystem.usedBytes * BigInt(100)) / overview.filesystem.totalBytes)
      },
      libraries: overview.libraries.map(lib => ({
        libraryType: lib.libraryType,
        libraryPath: lib.libraryPath,
        directoryBytes: lib.directoryBytes.toString(),
        directoryGB: Number(lib.directoryBytes) / (1024 ** 3),
        fileCount: lib.fileCount
      })),
      lastUpdated: overview.lastUpdated?.toISOString() || null,
      fromCache: useCached && overview.lastUpdated !== undefined
    };

    res.json(serializedOverview);
  } catch (error) {
    // `?refresh=true` is a filesystem walk and takes the same single scan slot as
    // POST /snapshot, so it reports a busy slot the same way.
    if (error instanceof NASScanInProgressError) {
      return res.status(409).json({
        error: 'A NAS storage scan is already running',
        scan: error.status
      });
    }

    logger.error('Error fetching NAS overview:', error);
    res.status(500).json({
      error: 'Failed to fetch NAS overview',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/nas-storage/status
 * Report whether a storage scan is currently running
 *
 * Authentication: Required (Admin only)
 *
 * Lets a client that connects or reconnects mid-scan resume deterministically
 * instead of inferring scan state from whichever SSE event arrives next.
 *
 * Response:
 * {
 *   running: boolean,
 *   startedAt: string | null,        // ISO 8601
 *   libraryType: 'movies' | 'tv' | 'other' | null,  // library being walked right now
 *   trigger: 'manual' | 'scheduler' | null
 * }
 */
router.get('/status', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    res.json(nasStorageService.getScanStatus());
  } catch (error) {
    logger.error('Error fetching NAS scan status:', error);
    res.status(500).json({
      error: 'Failed to fetch scan status',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/nas-storage/snapshots
 * Get historical storage snapshots
 *
 * Authentication: Required (Admin only)
 *
 * Query Parameters:
 * - days: number (optional, default: 30) - Number of days of history to retrieve
 *
 * Response:
 * {
 *   "/nas/movies": [ ...snapshots ],
 *   "/nas/tv": [ ...snapshots ]
 * }
 */
router.get('/snapshots', authenticateToken, requireAdmin, async (req: Request, res) => {
  try {
    const days = parseInt(req.query.days as string) || 30;
    const snapshots = await nasStorageService.getSnapshots(days);

    res.json(snapshots);
  } catch (error) {
    logger.error('Error fetching NAS storage snapshots:', error);
    res.status(500).json({
      error: 'Failed to fetch storage snapshots',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/nas-storage/trends
 * Get storage trend data for a specific library
 *
 * Authentication: Required (Admin only)
 *
 * Query Parameters:
 * - libraryPath: string (required) - Path to library (e.g., "/nas/movies")
 * - days: number (optional, default: 90) - Number of days of trend data
 *
 * Response:
 * [
 *   {
 *     date: string,
 *     used_bytes: string,
 *     free_bytes: string,
 *     file_count: number
 *   }
 * ]
 */
router.get('/trends', authenticateToken, requireAdmin, async (req: Request, res) => {
  try {
    const libraryPath = req.query.libraryPath as string;
    const days = parseInt(req.query.days as string) || 90;

    if (!libraryPath) {
      return res.status(400).json({ error: 'libraryPath query parameter required' });
    }

    const trends = await nasStorageService.getTrends(libraryPath, days);
    res.json(trends);
  } catch (error) {
    logger.error('Error fetching storage trends:', error);
    res.status(500).json({
      error: 'Failed to fetch storage trends',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/nas-storage/snapshot
 * Manually trigger a storage snapshot (async operation)
 *
 * Authentication: Required (Admin only)
 *
 * Returns 202 Accepted immediately, or 409 Conflict when a scan is already running.
 * Only one scan runs at a time: concurrent walks interleave their nas:scan-progress
 * events on the same SSE connection, which no client can disentangle.
 *
 * Progress updates are sent via SSE events, in this order:
 * - nas:scan-start - Scan initiated, naming the libraries it will cover
 * - nas:scan-progress - Progress updates with file counts and sizes
 * - nas:scan-complete - Individual library scan completed (final totals, no currentPath)
 * - nas:scan-finished - All scans completed
 *
 * Response (202):
 * {
 *   message: string,
 *   timestamp: string,
 *   status: 'started'
 * }
 *
 * Response (409):
 * {
 *   error: string,
 *   scan: { running, startedAt, libraryType, trigger }   // same shape as GET /status
 * }
 */
router.post('/snapshot', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    // Pass userId to enable SSE progress broadcasting
    const userId = req.user?.id;

    // Claims the scan slot synchronously and runs the scan in the background, so two
    // overlapping requests can never both be told the scan started. Progress arrives
    // over SSE, not through this response.
    const conflict = nasStorageService.startSnapshot(userId);

    if (conflict) {
      logger.info(`Snapshot request rejected - a ${conflict.trigger} scan started at ${conflict.startedAt} is still running`);
      return res.status(409).json({
        error: 'A NAS storage scan is already running',
        scan: conflict
      });
    }

    // Return immediately with 202 Accepted
    res.status(202).json({
      message: 'Storage snapshot scan initiated',
      timestamp: new Date().toISOString(),
      status: 'started'
    });
  } catch (error) {
    logger.error('Error initiating snapshot:', error);
    res.status(500).json({
      error: 'Failed to initiate storage snapshot',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/nas-storage/cancel
 * Cancel any running NAS storage scan
 *
 * Authentication: Required (Admin only)
 *
 * Emits nas:scan-cancelled to the admin who owns the running scan and to the admin who
 * cancelled it — not to every connected admin.
 *
 * Response:
 * {
 *   success: true,
 *   message: string
 * }
 */
router.post('/cancel', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    logger.info('Cancel scan requested by admin');
    nasStorageService.cancelScan(req.user?.id);

    res.json({
      success: true,
      message: 'Scan cancelled successfully'
    });
  } catch (error) {
    logger.error('Error cancelling scan:', error);
    res.status(500).json({
      error: 'Failed to cancel scan',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

export default router;
