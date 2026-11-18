import express, { Response } from 'express';
import plexSearchService from '../services/plexSearchService';
import plexStreamingService from '../services/plexStreamingService';
import settingsService from '../../admin/services/settingsService';
import auditLogService from '../../admin/services/auditLogService';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import { isSafeStreamProxyPath } from '../services/plexProxySafety';

const logger = createServiceLogger('Streaming');
const router = express.Router();

// Store active sessions for cleanup
const activeSessions = new Map<string, {
  ratingKey: string;
  userId: number;
  username: string;
  userPlexToken?: string; // User's Plex token for per-user streaming attribution
  title: string;
  year: number | null;
  duration: number;
  createdAt: Date;
  partId: string | null;
  hasPreviewThumbnails: boolean;
}>();

type ActiveSession = typeof activeSessions extends Map<string, infer S> ? S : never;

/**
 * The caller's own session, or null. Sessions hold the user's Plex token, so
 * one user must never drive another's (PLX-395).
 */
function getOwnedSession(sessionId: unknown, req: AuthenticatedRequest): ActiveSession | null {
  if (typeof sessionId !== 'string') return null;
  const session = activeSessions.get(sessionId);
  if (!session || session.userId !== req.user?.id) return null;
  return session;
}

// Session cleanup interval (clean up sessions older than 1 hour)
setInterval(() => {
  const now = Date.now();
  const oneHour = 60 * 60 * 1000;

  for (const [sessionId, session] of activeSessions.entries()) {
    if (now - session.createdAt.getTime() > oneHour) {
      logger.serviceDebug('streaming', `Cleaning up stale session ${sessionId}`);
      plexStreamingService.stopStreamSession(sessionId, session.userPlexToken);
      activeSessions.delete(sessionId);
    }
  }
}, 5 * 60 * 1000); // Check every 5 minutes

/**
 * Stop any existing sessions for a specific user
 * This prevents a user from having multiple concurrent streams
 * Returns the number of sessions stopped
 */
async function stopUserSessions(userId: number): Promise<number> {
  let stoppedCount = 0;
  for (const [sessionId, session] of activeSessions.entries()) {
    if (session.userId === userId) {
      logger.info(`[Streaming] Stopping existing session ${sessionId} for user ${userId} before creating new one`);
      await plexStreamingService.stopStreamSession(sessionId, session.userPlexToken);
      activeSessions.delete(sessionId);
      stoppedCount++;
    }
  }
  // If we stopped any sessions, wait a moment for Plex to release resources
  if (stoppedCount > 0) {
    logger.serviceDebug('streaming', `Stopped ${stoppedCount} session(s), waiting for Plex cleanup...`);
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  return stoppedCount;
}

/**
 * Check if in-app streaming is enabled
 */
router.get('/enabled', authenticateToken, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const enabledSetting = await settingsService.getSetting('enable_in_app_streaming');
    res.json({ enabled: enabledSetting?.value === 'true' });
  } catch (error) {
    logger.error('Error checking streaming enabled status:', error);
    res.status(500).json({ error: 'Failed to check streaming status' });
  }
});

/**
 * Create a streaming session for a media item
 */
router.post('/session', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { ratingKey, quality } = req.body;

    if (!ratingKey) {
      return res.status(400).json({ error: 'ratingKey is required' });
    }

    // Check if in-app streaming is enabled
    const enabledSetting = await settingsService.getSetting('enable_in_app_streaming');
    if (enabledSetting?.value !== 'true') {
      return res.status(403).json({ error: 'In-app streaming is not enabled' });
    }

    // Get default quality and max bitrate from settings
    const qualitySetting = await settingsService.getSetting('streaming_default_quality');
    const defaultQuality = qualitySetting?.value || 'auto';
    const bitrateSetting = await settingsService.getSetting('streaming_max_bitrate');
    const maxBitrate = parseInt(bitrateSetting?.value || '20000', 10);

    // Streams run on the user's own server-scoped Plex token. Without one the
    // service would fall back to the owner's token (PLX-395), so refuse.
    if (!req.user!.plexToken) {
      return res.status(403).json({ error: 'Sign out and sign back in with Plex to stream in the app.' });
    }

    // Clean up any existing sessions for this user before creating a new one
    // This prevents a user from having multiple concurrent streams
    // Note: We don't stop ALL client sessions because other users might be watching
    await stopUserSessions(req.user!.id);

    // Create streaming session using user's server-scoped Plex token
    // This ensures the stream is attributed to the correct user
    const session = await plexStreamingService.createStreamSession(ratingKey, {
      quality: quality || defaultQuality,
      maxBitrate,
      userToken: req.user!.plexToken
    });

    if (!session) {
      return res.status(404).json({ error: 'Failed to create streaming session - media not found' });
    }

    // Store session for cleanup (including user's Plex token for per-user attribution)
    activeSessions.set(session.sessionId, {
      ratingKey,
      userId: req.user!.id,
      username: req.user!.username,
      userPlexToken: req.user!.plexToken,
      title: session.title,
      year: session.year,
      duration: session.duration,
      createdAt: new Date(),
      partId: session.partId,
      hasPreviewThumbnails: session.hasPreviewThumbnails
    });

    logger.serviceDebug('streaming', `Created stream session ${session.sessionId} for user ${req.user!.id} (hasPreviewThumbnails: ${session.hasPreviewThumbnails})`);

    // Log streaming start event to console
    logger.info(`[Streaming] START: "${session.title}" (${session.year}) - User: ${req.user!.username}, Session: ${session.sessionId}`);

    // Log audit event for streaming session start
    try {
      const requestContext = auditLogService.extractRequestContext(req);
      await auditLogService.logEventDirect({
        user_id: req.user!.id,
        username: req.user!.username,
        event_type: 'streaming_start',
        event_category: 'streaming',
        event_data: {
          ratingKey,
          sessionId: session.sessionId,
          title: session.title,
          year: session.year,
          duration: session.duration,
          resumeOffset: session.resumeOffset
        },
        ...requestContext
      });
    } catch (auditError) {
      logger.error('Failed to log streaming start audit event:', auditError);
    }

    // Return session info - the frontend will use these URLs through our proxy
    res.json({
      sessionId: session.sessionId,
      // Don't expose the direct Plex URLs - use our proxy endpoints
      streamUrl: `/api/plex/stream/proxy/${session.sessionId}/master.m3u8`,
      duration: session.duration,
      resumeOffset: session.resumeOffset,
      hasPreviewThumbnails: session.hasPreviewThumbnails,
      subtitles: session.subtitles,
      audioTracks: session.audioTracks
    });
  } catch (error) {
    logger.error('Error creating streaming session:', error);
    res.status(500).json({ error: 'Failed to create streaming session' });
  }
});

/**
 * Rewrite URLs in HLS manifests to use our proxy
 * Plex returns relative URLs that need to be converted to absolute proxy URLs
 *
 * @param content - The manifest content
 * @param currentPath - The path of the current manifest (e.g., "session/{id}/base/index.m3u8")
 * @param proxyBasePath - The proxy base path (e.g., "/api/plex/stream/proxy/{sessionId}")
 */
function rewriteManifestUrls(content: string, currentPath: string, proxyBasePath: string): string {
  // Get the directory of the current manifest for resolving relative URLs
  // e.g., "session/abc/base/index.m3u8" -> "session/abc/base"
  const currentDir = currentPath.includes('/')
    ? currentPath.substring(0, currentPath.lastIndexOf('/'))
    : '';

  const lines = content.split('\n');
  const rewrittenLines = lines.map(line => {
    // Skip comments and empty lines
    if (line.startsWith('#') || line.trim() === '') {
      return line;
    }

    // This is a URL line - rewrite it to use our proxy
    // If it's already an absolute URL starting with http, leave it
    if (line.startsWith('http://') || line.startsWith('https://')) {
      return line;
    }

    let fullPath: string;
    if (line.startsWith('/')) {
      // Absolute path from Plex root
      fullPath = line.slice(1);
    } else if (line.startsWith('session/')) {
      // Already a full path from session root
      fullPath = line;
    } else {
      // Relative path - resolve against current directory
      // e.g., "00000.ts" in "session/abc/base/" -> "session/abc/base/00000.ts"
      fullPath = currentDir ? `${currentDir}/${line}` : line;
    }

    return `${proxyBasePath}/${fullPath}`;
  });

  return rewrittenLines.join('\n');
}

/**
 * Proxy streaming requests to Plex server
 * This handles HLS manifests and segments
 */
router.get('/proxy/:sessionId/*', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { sessionId } = req.params;
    const path = req.params[0]; // Everything after sessionId

    // The session must exist and belong to the caller
    const session = getOwnedSession(sessionId, req);
    if (!session) {
      return res.status(404).json({ error: 'Session not found or expired' });
    }

    // SECURITY (PLX-395): Express decodes the wildcard, so `..%2F` would climb
    // out of the transcode path to any Plex endpoint. Pin it to HLS segment shapes.
    if (!isSafeStreamProxyPath(path)) {
      logger.warn(`Rejected stream proxy path for session ${sessionId}`);
      return res.status(400).json({ error: 'Invalid stream path' });
    }

    // Build the Plex path
    // For the initial manifest, we need to call the transcode endpoint
    let plexPath: string;

    if (path === 'master.m3u8') {
      // Initial HLS manifest - redirect to transcode endpoint
      const qualitySetting = await settingsService.getSetting('streaming_default_quality');
      const defaultQuality = qualitySetting?.value || 'auto';
      const bitrateSetting = await settingsService.getSetting('streaming_max_bitrate');
      const maxBitrate = parseInt(bitrateSetting?.value || '20000', 10);

      const qualityBitrate = getQualityBitrate(defaultQuality, maxBitrate);

      plexPath = `/video/:/transcode/universal/start.m3u8?path=/library/metadata/${session.ratingKey}&mediaIndex=0&partIndex=0&protocol=hls&fastSeek=1&directPlay=0&directStream=1&subtitleSize=100&audioBoost=100&maxVideoBitrate=${qualityBitrate}&session=${sessionId}&X-Plex-Client-Identifier=plex-request-app&X-Plex-Product=Plex%20Request&X-Plex-Version=1.0.0&X-Plex-Platform=Web`;
    } else if (path.startsWith('session/')) {
      // Plex HLS manifests use relative URLs starting with "session/"
      // These are already full paths from the Plex transcode endpoint
      plexPath = `/video/:/transcode/universal/${path}`;
    } else {
      // For other segment requests, pass through relative to the session
      plexPath = `/video/:/transcode/universal/session/${sessionId}/${path}`;
    }

    // Proxy HLS segments using user's server-scoped token
    const result = await plexStreamingService.proxyStreamRequest(plexPath, session.userPlexToken);

    if (result.status !== 200 || !result.body) {
      logger.serviceDebug('streaming', `Proxy request failed: ${path} -> ${result.status} (sessionId: ${sessionId}, ratingKey: ${session.ratingKey})`);
      return res.status(result.status).send('Streaming error');
    }

    // Set appropriate headers
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache');

    // If this is a manifest file (m3u8), rewrite URLs to use our proxy
    if (result.contentType.includes('mpegurl') || path.endsWith('.m3u8')) {
      const manifestContent = result.body.toString('utf-8');

      // Build the base path for proxy URLs
      const proxyBasePath = `/api/plex/stream/proxy/${sessionId}`;
      // Pass the current path so relative URLs can be resolved correctly
      const rewrittenManifest = rewriteManifestUrls(manifestContent, path, proxyBasePath);

      res.send(rewrittenManifest);
    } else {
      res.send(result.body);
    }
  } catch (error) {
    logger.error('Error proxying stream request:', error);
    res.status(500).json({ error: 'Failed to proxy stream request' });
  }
});

/**
 * Get a BIF preview thumbnail for timeline scrubbing
 * Returns a JPEG thumbnail at the specified time offset
 */
router.get('/thumbnail/:sessionId/:timeSeconds', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { sessionId, timeSeconds } = req.params;

    // Verify session exists
    const session = getOwnedSession(sessionId, req);
    if (!session) {
      return res.status(404).json({ error: 'Session not found or expired' });
    }

    // Check if thumbnails are available for this session
    if (!session.hasPreviewThumbnails || !session.partId) {
      return res.status(404).json({ error: 'Preview thumbnails not available for this media' });
    }

    const time = parseFloat(timeSeconds);
    if (isNaN(time) || time < 0) {
      return res.status(400).json({ error: 'Invalid time parameter' });
    }

    const thumbnail = await plexStreamingService.getBifThumbnail(session.partId, time);

    if (!thumbnail) {
      return res.status(404).json({ error: 'Thumbnail not found' });
    }
    // Set appropriate headers for image response
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600'); // Cache for 1 hour
    res.send(thumbnail);
  } catch (error) {
    logger.error('Error fetching BIF thumbnail:', error);
    res.status(500).json({ error: 'Failed to fetch thumbnail' });
  }
});

/**
 * Update playback progress (for saving resume position)
 */
router.put('/progress', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { sessionId, timeMs, state } = req.body;

    if (!sessionId || timeMs === undefined || !state) {
      return res.status(400).json({ error: 'sessionId, timeMs, and state are required' });
    }

    const session = getOwnedSession(sessionId, req);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    // Log pause/resume events to console
    if (state === 'paused') {
      const currentMinutes = Math.round(timeMs / 60000);
      logger.info(`[Streaming] PAUSE: "${session.title}" (${session.year}) - User: ${session.username}, At: ${currentMinutes}min`);
    } else if (state === 'playing') {
      const currentMinutes = Math.round(timeMs / 60000);
      logger.info(`[Streaming] RESUME: "${session.title}" (${session.year}) - User: ${session.username}, At: ${currentMinutes}min`);
    }

    // Pass user's Plex token for per-user progress tracking
    const success = await plexStreamingService.updatePlaybackProgress(session.ratingKey, timeMs, state, session.userPlexToken);

    // Invalidate watch status cache when progress is saved (stopped or paused states)
    // This ensures fresh data is returned when the frontend fetches watch status
    if (success && (state === 'stopped' || state === 'paused')) {
      plexSearchService.invalidateWatchStatusCache(session.ratingKey);
    }

    if (success) {
      res.json({ success: true });
    } else {
      res.status(500).json({ error: 'Failed to update progress' });
    }
  } catch (error) {
    logger.error('Error updating playback progress:', error);
    res.status(500).json({ error: 'Failed to update progress' });
  }
});

/**
 * Send timeline update for Plex dashboard "Now Playing" visibility
 * Should be called periodically (every 10-30 seconds) while playing
 */
router.post('/timeline', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { sessionId, timeMs, state } = req.body;

    if (!sessionId || timeMs === undefined || !state) {
      return res.status(400).json({ error: 'sessionId, timeMs, and state are required' });
    }

    const session = getOwnedSession(sessionId, req);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    // Pass user's Plex token for per-user dashboard visibility
    const success = await plexStreamingService.sendTimelineUpdate(
      session.ratingKey,
      timeMs,
      session.duration,
      state,
      sessionId,
      session.userPlexToken
    );

    if (success) {
      res.json({ success: true });
    } else {
      res.status(500).json({ error: 'Failed to send timeline update' });
    }
  } catch (error) {
    logger.error('Error sending timeline update:', error);
    res.status(500).json({ error: 'Failed to send timeline update' });
  }
});

/**
 * End a streaming session
 */
router.delete('/session/:sessionId', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { sessionId } = req.params;

    const session = getOwnedSession(sessionId, req);
    if (!session) {
      // Session already gone, that's fine
      return res.json({ success: true });
    }

    // Calculate watch duration
    const watchDurationMs = Date.now() - session.createdAt.getTime();
    const watchMinutes = Math.round(watchDurationMs / 60000);

    // Note: We don't send a "stopped" timeline update here because:
    // 1. The frontend already sends it before calling this endpoint
    // 2. Stopping the transcode session is what actually removes it from "Now Playing"
    // Sending timeline updates after the transcode is stopped can cause the session
    // to briefly reappear on the dashboard.

    // Stop the transcode session on Plex - this removes it from "Now Playing"
    logger.info(`[Streaming] Stopping transcode session ${sessionId} on Plex server`);
    const stopped = await plexStreamingService.stopStreamSession(sessionId, session.userPlexToken);
    logger.info(`[Streaming] Transcode stop result for ${sessionId}: ${stopped ? 'success' : 'failed'}`);
    activeSessions.delete(sessionId);

    // Log streaming end event to console
    logger.info(`[Streaming] END: "${session.title}" (${session.year}) - User: ${session.username}, Watched: ${watchMinutes}min, Session: ${sessionId}`);

    // Log audit event for streaming session end
    try {
      const requestContext = auditLogService.extractRequestContext(req);
      await auditLogService.logEventDirect({
        user_id: session.userId,
        username: session.username,
        event_type: 'streaming_end',
        event_category: 'streaming',
        event_data: {
          ratingKey: session.ratingKey,
          sessionId,
          title: session.title,
          year: session.year,
          duration: session.duration,
          watchDurationMs
        },
        ...requestContext
      });
    } catch (auditError) {
      logger.error('Failed to log streaming end audit event:', auditError);
    }

    res.json({ success: true });
  } catch (error) {
    logger.error('Error ending streaming session:', error);
    res.status(500).json({ error: 'Failed to end session' });
  }
});

/**
 * Convert quality preset to bitrate
 */
function getQualityBitrate(quality: string, maxBitrate: number): number {
  const defaults: Record<string, number> = {
    'auto': maxBitrate,
    '1080': 12000,
    '720': 4000,
    '480': 2000,
    '360': 1000
  };
  return defaults[quality] || defaults['auto'];
}

export default router;
