import { Router, Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { pool } from '../../../shared/database/db';
import { sseManager } from '../../../shared/services/sseManager';
import { transferStateTracker } from '../../external-services/services/transferStateTracker';
import { radarrQueueMonitor } from '../../acquisition/radarrQueueMonitor';
import { sonarrQueueMonitor } from '../../acquisition/sonarrQueueMonitor';
import { authenticateToken } from '../../../shared/middleware/auth';
import { logStreamError } from '../../../shared/utils/clientDisconnect';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('SSERoute');
const router = Router();

interface AuthenticatedRequest extends Request {
  user?: {
    id: number;
    username: string;
    isAdmin: boolean;
  };
}

/**
 * SSE-specific auth middleware
 *
 * EventSource API cannot send custom headers, so we accept token via query parameter
 * Format: /api/sse/events?token=JWT_TOKEN
 */
const authenticateSSE = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    // Try to get token from query parameter (for EventSource)
    const token = req.query.token as string;

    if (!token) {
      logger.warn('SSE connection attempted without token');
      return res.status(401).json({ error: 'Access token required in query parameter' });
    }

    // Verify JWT token
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { userId: number };

    // Fetch user from database
    const userResult = await pool.query('SELECT * FROM users WHERE id = $1', [decoded.userId]);

    if (userResult.rows.length === 0) {
      logger.warn(`SSE connection attempted with invalid user ID: ${decoded.userId}`);
      return res.status(401).json({ error: 'User not found' });
    }

    const user = userResult.rows[0];
    req.user = {
      id: user.id,
      username: user.username,
      isAdmin: user.is_admin
    };

    logger.debug(`SSE authentication successful for user: ${user.username} (ID: ${user.id})`);
    next();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Authentication failed';
    logger.error('SSE authentication error:', errorMessage);

    if (errorMessage.includes('jwt expired')) {
      return res.status(401).json({ error: 'Token expired' });
    } else if (errorMessage.includes('jwt malformed')) {
      return res.status(401).json({ error: 'Invalid token' });
    } else {
      return res.status(401).json({ error: 'Authentication failed' });
    }
  }
};

/**
 * SSE endpoint for real-time request updates
 *
 * GET /api/sse/events
 *
 * Establishes a Server-Sent Events connection that pushes real-time updates
 * to the client when request statuses change (e.g., scheduler detects availability)
 *
 * Authentication: Required (JWT token)
 *
 * Events emitted:
 * - connected: Initial connection confirmation
 * - request:changed: When a request status changes
 * - heartbeat: Keep-alive signal (every 15s for Cloudflare compatibility)
 */
router.get('/events', authenticateSSE, (req: AuthenticatedRequest, res: Response) => {
  const clientId = randomUUID();
  const userId = req.user?.id;
  const username = req.user?.username || 'anonymous';

  logger.info(`New SSE connection request from user ${username} (ID: ${userId})`);

  // Add client to SSE manager
  sseManager.addClient(clientId, res, userId);

  // Send a one-shot snapshot of every actively-tracked transfer to this client.
  // Lets a (re)connecting client catch up to current state — including stalled
  // transfers that wouldn't otherwise emit again until they resume.
  try {
    const snapshots = [
      ...transferStateTracker.getActiveSnapshots(),
      ...radarrQueueMonitor.getActiveSnapshots(),
      ...sonarrQueueMonitor.getActiveSnapshots(),
    ];
    for (const snapshot of snapshots) {
      sseManager.sendToClient(clientId, 'transfer:progress', snapshot);
    }
    if (snapshots.length > 0) {
      logger.debug(`Sent ${snapshots.length} transfer snapshot(s) to new SSE client ${clientId}`);
    }
  } catch (snapshotError) {
    logger.warn(`Failed to send transfer snapshots to client ${clientId}:`, snapshotError);
  }

  // Keep connection alive with periodic heartbeat
  // 15 seconds is optimal for Cloudflare proxy compatibility
  // An aborted connection is *destroyed*, never *ended*, so `writableEnded` alone
  // stays false forever on the disconnect path this interval most needs to notice.
  const heartbeatInterval = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(heartbeatInterval);
      return;
    }
    sseManager.sendHeartbeat();
  }, 15000); // Every 15 seconds (Cloudflare-friendly)

  // Cleanup on disconnect.
  //
  // `close` and `error` can BOTH fire for a single disconnect (Node destroys the
  // IncomingMessage with `Error: aborted`, which emits `error` and then `close`),
  // so every cleanup step here must be idempotent — `clearInterval` and
  // `sseManager.removeClient` both are.
  req.on('close', () => {
    clearInterval(heartbeatInterval);
    sseManager.removeClient(clientId);
    logger.info(`SSE connection closed for user ${username} (ID: ${userId})`);
  });

  // Handle errors.
  //
  // Every SSE connection eventually dies, and in production almost all of them die
  // by ordinary client disconnect (tab close, reload, navigation). Those are not
  // faults: `logStreamError` drops them to DEBUG so they stop reaching Sentry, and
  // keeps ERROR for the genuinely unexpected — which is what you need visible when
  // SSE actually breaks (see the Cloudflare/HTTP-3 fragility in backend/src/shared/services/CLAUDE.md).
  req.on('error', (error) => {
    clearInterval(heartbeatInterval);
    sseManager.removeClient(clientId);
    logStreamError(logger, `SSE connection for user ${username} (ID: ${userId})`, error);
  });
});

/**
 * Get SSE connection statistics
 *
 * GET /api/sse/stats
 *
 * Returns information about currently connected SSE clients
 *
 * Authentication: Required (Admin only)
 *
 * Response:
 * {
 *   totalClients: number,
 *   authenticatedClients: number,
 *   anonymousClients: number,
 *   clients: Array<{
 *     id: string,
 *     userId?: number,
 *     connectedAt: string,
 *     connectedForMs: number,
 *     connectedForSeconds: number
 *   }>
 * }
 */
router.get('/stats', authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user?.isAdmin) {
    logger.warn(`Non-admin user ${req.user?.username} attempted to access SSE stats`);
    return res.status(403).json({ error: 'Admin access required' });
  }

  const stats = sseManager.getStats();
  logger.info(`SSE stats requested by admin ${req.user.username}: ${stats.totalClients} clients connected`);

  res.json(stats);
});

/**
 * Test endpoint to manually trigger an SSE broadcast
 *
 * POST /api/sse/test-broadcast
 *
 * Sends a test event to all connected clients (admin only, for testing)
 *
 * Authentication: Required (Admin only)
 *
 * Body:
 * {
 *   event: string (event name),
 *   data: any (event payload)
 * }
 */
router.post('/test-broadcast', authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user?.isAdmin) {
    logger.warn(`Non-admin user ${req.user?.username} attempted to trigger test broadcast`);
    return res.status(403).json({ error: 'Admin access required' });
  }

  const { event, data } = req.body;

  if (!event) {
    return res.status(400).json({ error: 'Event name is required' });
  }

  logger.info(`Admin ${req.user.username} triggering test broadcast: ${event}`);

  sseManager.broadcast(event, data || { test: true, timestamp: Date.now() });

  res.json({
    success: true,
    message: `Test broadcast sent to ${sseManager.getStats().totalClients} clients`,
    event,
    data
  });
});

export default router;
