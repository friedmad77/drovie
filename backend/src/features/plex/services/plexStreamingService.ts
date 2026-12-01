import configHelper from '../../../shared/utils/configHelper';
import plexSearchService from './plexSearchService';
import { createServiceLogger } from '../../../utils/logger';
import { plexFetch } from './plexHttpClient';
import { randomBytes } from 'crypto';

// Plex API response interface (local to this service)
interface PlexApiResponse {
  MediaContainer?: {
    Metadata?: Array<{
      key?: string;
      ratingKey?: string;
      title?: string;
      year?: number;
      duration?: number;
      [key: string]: unknown;
    }>;
    size?: number;
    totalSize?: number;
    [key: string]: unknown;
  };
}

class PlexStreamingService {
  private baseUrl: string | null = null;
  private token: string | null = null;
  private logger = createServiceLogger('PlexStreaming');

  async initialize(): Promise<boolean> {
    try {
      this.baseUrl = await configHelper.getPlexServerUrl();
      this.token = await configHelper.getPlexToken();
      return !!(this.baseUrl && this.token);
    } catch (error) {
      this.logger.error('Failed to initialize PlexStreamingService:', error);
      return false;
    }
  }

  /**
   * Create a streaming session for a media item
   * Returns the transcode URL and stream metadata
   */
  async createStreamSession(ratingKey: string, options?: {
    quality?: 'auto' | '1080' | '720' | '480' | '360';
    maxBitrate?: number;
    userToken?: string; // User's server-scoped Plex token for per-user streaming
  }): Promise<{
    sessionId: string;
    transcodeUrl: string;
    directPlayUrl: string | null;
    title: string;
    year: number | null;
    duration: number;
    resumeOffset: number;
    hasPreviewThumbnails: boolean;
    partId: string | null;
    subtitles: Array<{ id: string; language: string; title: string; codec: string }>;
    audioTracks: Array<{ id: string; language: string; title: string; codec: string }>;
  } | null> {
    if (!await this.initialize()) {
      this.logger.error('Cannot create stream session: Plex service not configured');
      return null;
    }

    try {
      // Generate a unique session ID
      const sessionId = `plex-request-${Date.now()}-${randomBytes(4).toString('hex')}`;

      // Get media details including streams
      const mediaInfo = await this.getMediaInfo(ratingKey);
      if (!mediaInfo) {
        this.logger.error(`Cannot create stream session: Media ${ratingKey} not found`);
        return null;
      }

      // Build transcode decision URL to determine best streaming approach
      const qualityBitrate = this.getQualityBitrate(options?.quality || 'auto', options?.maxBitrate);

      // Use user's server-scoped token if provided, otherwise fall back to server token.
      // The server-scoped token (from shared_servers API) has permission to transcode
      // and is associated with the specific user for proper attribution.
      const streamToken = options?.userToken || this.token!;

      // Build common transcode parameters
      const transcodeParams = new URLSearchParams({
        'path': `/library/metadata/${ratingKey}`,
        'mediaIndex': '0',
        'partIndex': '0',
        'protocol': 'hls',
        'fastSeek': '1',
        'directPlay': '0',
        'directStream': '1',
        'subtitleSize': '100',
        'audioBoost': '100',
        'maxVideoBitrate': qualityBitrate.toString(),
        'session': sessionId,
        'X-Plex-Client-Identifier': 'plex-request-app',
        'X-Plex-Product': 'Drovie',
        'X-Plex-Version': '1.0.0',
        'X-Plex-Platform': 'Web',
        'X-Plex-Token': streamToken
      });

      // First, call the decision endpoint to validate and prepare the transcode
      const decisionUrl = `${this.baseUrl}/video/:/transcode/universal/decision?${transcodeParams.toString()}`;
      this.logger.serviceDebug('plex', `Calling transcode decision for session ${sessionId}`);

      const decisionResponse = await plexFetch(decisionUrl, {
        headers: {
          'Accept': 'application/json',
          'X-Plex-Client-Identifier': 'plex-request-app',
          'X-Plex-Product': 'Drovie',
          'X-Plex-Version': '1.0.0',
          'X-Plex-Platform': 'Web'
        },
        signal: AbortSignal.timeout(15000)
      });

      if (!decisionResponse.ok) {
        const errorText = await decisionResponse.text();
        this.logger.error(`Transcode decision failed (${decisionResponse.status}): ${errorText.slice(0, 500)}`);
        return null;
      }

      this.logger.serviceDebug('plex', `Transcode decision successful for session ${sessionId}`);

      const transcodeUrl = `${this.baseUrl}/video/:/transcode/universal/start.m3u8?${transcodeParams.toString()}`;

      // Direct play URL (original file) - use user's token for proper attribution
      const directPlayUrl = mediaInfo.partKey
        ? `${this.baseUrl}${mediaInfo.partKey}?X-Plex-Token=${streamToken}`
        : null;

      this.logger.serviceDebug('plex', `Created stream session ${sessionId} for rating key ${ratingKey} (hasPreviewThumbnails: ${mediaInfo.hasPreviewThumbnails})`);
      this.logger.info(`[Streaming] Session created: ${sessionId} for "${mediaInfo.title}" (${mediaInfo.year}), bitrate: ${qualityBitrate}`);

      return {
        sessionId,
        transcodeUrl,
        directPlayUrl,
        title: mediaInfo.title,
        year: mediaInfo.year,
        duration: mediaInfo.duration,
        resumeOffset: mediaInfo.viewOffset || 0,
        hasPreviewThumbnails: mediaInfo.hasPreviewThumbnails,
        partId: mediaInfo.partId,
        subtitles: mediaInfo.subtitles,
        audioTracks: mediaInfo.audioTracks
      };
    } catch (error) {
      this.logger.error(`Failed to create stream session for ${ratingKey}:`, error);
      return null;
    }
  }

  /**
   * Get detailed media info for streaming (streams, subtitles, etc.)
   */
  private async getMediaInfo(ratingKey: string): Promise<{
    title: string;
    year: number | null;
    duration: number;
    viewOffset: number;
    partKey: string | null;
    partId: string | null;
    hasPreviewThumbnails: boolean;
    subtitles: Array<{ id: string; language: string; title: string; codec: string }>;
    audioTracks: Array<{ id: string; language: string; title: string; codec: string }>;
  } | null> {
    try {
      const response = await plexFetch(
        `${this.baseUrl}/library/metadata/${ratingKey}?X-Plex-Token=${this.token}`,
        {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(10000)
        }
      );

      if (!response.ok) {
        throw new Error(`Plex API error: ${response.status}`);
      }

      const data = await response.json() as PlexApiResponse;
      const metadata = data.MediaContainer?.Metadata?.[0];

      if (!metadata) {
        return null;
      }

      // Extract media streams
      const media = (metadata as Record<string, unknown>).Media as Array<{
        Part?: Array<{
          id?: number;
          key?: string;
          indexes?: string; // "sd" if BIF thumbnails are available
          Stream?: Array<{
            id?: number;
            streamType?: number; // 1=video, 2=audio, 3=subtitle
            language?: string;
            languageCode?: string;
            title?: string;
            codec?: string;
            displayTitle?: string;
          }>;
        }>;
      }> | undefined;

      const part = media?.[0]?.Part?.[0];
      const streams = part?.Stream || [];

      // Debug logging for BIF thumbnails
      this.logger.info(`[BIF Debug] Media info for ${ratingKey}: indexes=${part?.indexes}, partId=${part?.id}`);

      const subtitles = streams
        .filter(s => s.streamType === 3)
        .map(s => ({
          id: String(s.id || 0),
          language: s.languageCode || s.language || 'unknown',
          title: s.displayTitle || s.title || s.language || 'Unknown',
          codec: s.codec || 'unknown'
        }));

      const audioTracks = streams
        .filter(s => s.streamType === 2)
        .map(s => ({
          id: String(s.id || 0),
          language: s.languageCode || s.language || 'unknown',
          title: s.displayTitle || s.title || s.language || 'Unknown',
          codec: s.codec || 'unknown'
        }));

      // Check if BIF preview thumbnails are available
      // Plex returns indexes as "sd" for standard definition thumbnails
      // It could also be a comma-separated list like "sd,hd" in some cases
      const indexes = part?.indexes;
      const hasPreviewThumbnails = typeof indexes === 'string' && indexes.includes('sd');

      return {
        title: (metadata.title as string) || 'Unknown',
        year: (metadata.year as number) || null,
        duration: (metadata.duration as number) || 0,
        viewOffset: ((metadata as Record<string, unknown>).viewOffset as number) || 0,
        partKey: part?.key || null,
        partId: part?.id ? String(part.id) : null,
        hasPreviewThumbnails,
        subtitles,
        audioTracks
      };
    } catch (error) {
      this.logger.error(`Failed to get media info for ${ratingKey}:`, error);
      return null;
    }
  }

  /**
   * Convert quality preset to bitrate in kbps
   */
  private getQualityBitrate(quality: string, maxBitrate?: number): number {
    const defaults: Record<string, number> = {
      'auto': maxBitrate || 20000,
      '1080': 12000,
      '720': 4000,
      '480': 2000,
      '360': 1000
    };
    return defaults[quality] || defaults['auto'];
  }

  /**
   * Get a BIF preview thumbnail at a specific time offset
   * BIF thumbnails are typically generated at 5-second intervals
   * @param partId - The media part ID
   * @param timeSeconds - The time offset in seconds
   * @returns The thumbnail image buffer or null if not available
   */
  async getBifThumbnail(partId: string, timeSeconds: number): Promise<Buffer | null> {
    if (!await this.initialize()) {
      return null;
    }

    try {
      // BIF thumbnails are accessed via the indexes endpoint
      // Format: /library/parts/{partId}/indexes/sd/{time}
      // Time should be in milliseconds (though Plex is flexible)
      const timeMs = Math.floor(timeSeconds * 1000);

      const url = `${this.baseUrl}/library/parts/${partId}/indexes/sd/${timeMs}?X-Plex-Token=${this.token}`;
      this.logger.serviceDebug('plex', `Fetching BIF thumbnail: partId=${partId}, time=${timeSeconds}s (${timeMs}ms)`);

      const response = await plexFetch(
        url,
        {
          headers: { 'Accept': 'image/*' },
          signal: AbortSignal.timeout(5000)
        }
      );

      if (!response.ok) {
        this.logger.serviceDebug('plex', `BIF thumbnail request failed: ${response.status} for partId=${partId}`);
        return null;
      }

      this.logger.serviceDebug('plex', `BIF thumbnail fetched successfully: ${response.headers.get('content-type')}, size=${response.headers.get('content-length')}`);


      const arrayBuffer = await response.arrayBuffer();
      return Buffer.from(arrayBuffer);
    } catch (error) {
      this.logger.error(`Failed to get BIF thumbnail for part ${partId} at ${timeSeconds}s:`, error);
      return null;
    }
  }

  /**
   * Stop a transcode session on the Plex server
   * @param sessionId - The transcode session ID to stop
   * @param userToken - Optional user's server-scoped Plex token
   */
  async stopStreamSession(sessionId: string, userToken?: string): Promise<boolean> {
    if (!await this.initialize()) {
      this.logger.warn(`[Plex] Cannot stop session ${sessionId}: Plex not initialized`);
      return false;
    }

    const clientIdentifier = 'plex-request-app';
    // Use user's server-scoped token if provided
    const stopToken = userToken || this.token!;

    try {
      // Plex uses the session ID in the transcode stop endpoint
      const params = new URLSearchParams({
        'session': sessionId,
        'X-Plex-Client-Identifier': clientIdentifier,
        'X-Plex-Product': 'Drovie',
        'X-Plex-Version': '1.0.0',
        'X-Plex-Platform': 'Web',
        'X-Plex-Token': stopToken
      });

      const stopUrl = `${this.baseUrl}/video/:/transcode/universal/stop?${params.toString()}`;
      this.logger.info(`[Plex] Calling transcode stop for session ${sessionId}`);

      const response = await plexFetch(
        stopUrl,
        {
          method: 'GET',
          headers: {
            'X-Plex-Client-Identifier': clientIdentifier,
            'X-Plex-Product': 'Drovie',
            'X-Plex-Version': '1.0.0',
            'X-Plex-Platform': 'Web'
          },
          signal: AbortSignal.timeout(5000)
        }
      );

      if (response.ok) {
        this.logger.info(`[Plex] Successfully stopped transcode session ${sessionId}`);
        return true;
      }

      // 404 is expected if the session was already cleaned up by Plex
      // (e.g., after receiving 'stopped' timeline update)
      if (response.status === 404) {
        this.logger.info(`[Plex] Transcode session ${sessionId} already stopped (404 - expected)`);
        return true;
      }

      this.logger.warn(`[Plex] Stop session returned ${response.status} ${response.statusText} for ${sessionId}`);
      return false;
    } catch (error) {
      this.logger.error(`[Plex] Failed to stop stream session ${sessionId}:`, error);
      return false;
    }
  }

  /**
   * Stop all active transcode sessions for our client identifier
   * This cleans up any orphaned sessions before starting a new one
   */
  async stopAllClientSessions(): Promise<void> {
    if (!await this.initialize()) {
      return;
    }

    const clientIdentifier = 'plex-request-app';

    try {
      // Get active sessions from Plex
      const sessionsUrl = `${this.baseUrl}/status/sessions?X-Plex-Token=${this.token}`;
      const response = await plexFetch(sessionsUrl, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(5000)
      });

      if (!response.ok) {
        this.logger.serviceDebug('plex', `Failed to get active sessions: ${response.status}`);
        return;
      }

      const data = await response.json() as {
        MediaContainer?: {
          Metadata?: Array<{
            Session?: {
              id?: string;
            };
            Player?: {
              machineIdentifier?: string;
            };
          }>;
        };
      };

      const sessions = data?.MediaContainer?.Metadata || [];

      this.logger.info(`[Streaming] Found ${sessions.length} active Plex sessions`);

      // Find sessions from our client and stop them
      let stoppedCount = 0;
      for (const session of sessions) {
        const playerIdentifier = session.Player?.machineIdentifier;
        const sessionId = session.Session?.id;

        this.logger.serviceDebug('plex', `Session: playerIdentifier=${playerIdentifier}, sessionId=${sessionId}`);

        if (playerIdentifier === clientIdentifier && sessionId) {
          this.logger.info(`[Streaming] Stopping orphaned session: ${sessionId}`);
          await this.stopStreamSession(sessionId);
          stoppedCount++;
        }
      }

      // If we stopped any sessions, wait a moment for Plex to clean up
      if (stoppedCount > 0) {
        this.logger.info(`[Streaming] Stopped ${stoppedCount} orphaned sessions, waiting for cleanup...`);
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    } catch (error) {
      this.logger.error('Failed to stop client sessions:', error);
    }
  }

  /**
   * Update playback progress on Plex
   * Uses PUT /:/progress endpoint to set the resume position
   *
   * Note: According to Plex API docs, time must be at least 60001ms (1 min + 1ms)
   * to be saved as a resume point.
   */
  async updatePlaybackProgress(ratingKey: string, timeMs: number, state: 'playing' | 'paused' | 'stopped', userToken?: string): Promise<boolean> {
    if (!await this.initialize()) {
      return false;
    }

    try {
      // Save progress on stop or paused - this sets the resume point
      // 'paused' is used when user seeks/jogs the video
      if (state !== 'stopped' && state !== 'paused') {
        return true;
      }

      // Round to integer - Plex doesn't accept decimals
      const timeInt = Math.round(timeMs);

      // Plex requires minimum 60001ms to save as resume point
      // If less than 1 minute, don't bother updating
      if (timeInt < 60001) {
        this.logger.serviceDebug('plex', `Skipping progress update - time ${timeInt}ms is below minimum threshold`);
        return true;
      }

      // Use user's server-scoped token if provided for per-user progress tracking
      const progressToken = userToken || this.token!;

      // Use PUT /:/progress endpoint
      // The key parameter should be the rating key (numeric ID), not a path
      const params = new URLSearchParams({
        'key': ratingKey,
        'identifier': 'com.plexapp.plugins.library',
        'time': timeInt.toString(),
        'state': state,
        'X-Plex-Token': progressToken
      });

      const url = `${this.baseUrl}/:/progress?${params.toString()}`;
      this.logger.info(`[Plex] Updating progress: ratingKey=${ratingKey}, time=${timeInt}ms (${Math.round(timeInt/60000)}min), state=${state}`);

      const response = await plexFetch(url, {
        method: 'PUT',
        signal: AbortSignal.timeout(5000)
      });

      if (!response.ok) {
        // Try alternate approach - use scrobble endpoint to mark as partially watched
        this.logger.serviceDebug('plex', `Progress endpoint failed, trying scrobble approach`);

        // First unscrobble (mark as unwatched) then set viewOffset directly
        const unscrobbleUrl = `${this.baseUrl}/:/unscrobble?key=${ratingKey}&identifier=com.plexapp.plugins.library&X-Plex-Token=${progressToken}`;
        await plexFetch(unscrobbleUrl, { method: 'GET', signal: AbortSignal.timeout(5000) }).catch(() => {});

        // The viewOffset should be set automatically by the transcode session
        // Just log that progress update wasn't needed
        this.logger.info(`[Plex] Progress update via scrobble - viewOffset should be maintained by transcode session`);
        return true;
      }

      this.logger.info(`[Plex] Progress update successful for ratingKey ${ratingKey}`);
      return true;
    } catch (error) {
      this.logger.error(`Failed to update playback progress for ${ratingKey}:`, error);
      return false;
    }
  }

  /**
   * Send a timeline/ping update to keep the transcode session active and visible in Plex dashboard
   * This pings the transcode session to keep it alive and updates the playback position
   * Must be called periodically (every 10-30 seconds) while playing
   * @param userToken - Optional user's Plex token for per-user streaming attribution
   */
  async sendTimelineUpdate(
    ratingKey: string,
    timeMs: number,
    duration: number,
    state: 'playing' | 'paused' | 'stopped',
    sessionId: string,
    userToken?: string
  ): Promise<boolean> {
    if (!await this.initialize()) {
      return false;
    }

    try {
      // Use the same client identifier as the transcode session
      const clientIdentifier = 'plex-request-app';
      // Use user's token if provided for per-user streaming attribution
      const streamToken = userToken || this.token!;

      // Ping the transcode session to keep it alive and update position
      // This is what keeps the session visible in Plex's "Now Playing"
      const pingParams = new URLSearchParams({
        'session': sessionId,
        'X-Plex-Client-Identifier': clientIdentifier,
        'X-Plex-Product': 'Drovie',
        'X-Plex-Version': '1.0.0',
        'X-Plex-Platform': 'Web',
        'X-Plex-Token': streamToken
      });

      const pingUrl = `${this.baseUrl}/video/:/transcode/universal/ping?${pingParams.toString()}`;
      this.logger.serviceDebug('plex', `Pinging transcode session: sessionId=${sessionId}, state=${state}, time=${Math.round(timeMs)}ms`);

      const pingResponse = await plexFetch(pingUrl, {
        method: 'GET',
        headers: {
          'X-Plex-Client-Identifier': clientIdentifier,
          'X-Plex-Product': 'Drovie',
          'X-Plex-Version': '1.0.0',
          'X-Plex-Platform': 'Web'
        },
        signal: AbortSignal.timeout(5000)
      });

      if (!pingResponse.ok) {
        this.logger.serviceDebug('plex', `Transcode ping failed: ${pingResponse.status} ${pingResponse.statusText}`);
      }

      // Also send a timeline update to register playback state
      const timelineParams = new URLSearchParams({
        'ratingKey': ratingKey,
        'key': `/library/metadata/${ratingKey}`,
        'state': state,
        'time': Math.round(timeMs).toString(),
        'duration': Math.round(duration).toString(),
        'X-Plex-Client-Identifier': clientIdentifier,
        'X-Plex-Product': 'Drovie',
        'X-Plex-Version': '1.0.0',
        'X-Plex-Platform': 'Web',
        'X-Plex-Device': 'Web Browser',
        'X-Plex-Device-Name': 'Drovie',
        'X-Plex-Token': streamToken
      });

      const timelineUrl = `${this.baseUrl}/:/timeline?${timelineParams.toString()}`;

      const timelineResponse = await plexFetch(timelineUrl, {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'X-Plex-Client-Identifier': clientIdentifier,
          'X-Plex-Product': 'Drovie',
          'X-Plex-Version': '1.0.0',
          'X-Plex-Platform': 'Web',
          'X-Plex-Device': 'Web Browser',
          'X-Plex-Device-Name': 'Drovie'
        },
        signal: AbortSignal.timeout(5000)
      });

      if (!timelineResponse.ok) {
        const responseText = await timelineResponse.text().catch(() => 'Unable to read response');
        this.logger.serviceDebug('plex', `Timeline update failed: ${timelineResponse.status} ${timelineResponse.statusText} - ${responseText}`);
      }

      // Return true as long as we attempted the updates - ping may fail early in the session
      // but that's not critical. The important thing is keeping the transcode session alive
      // through regular segment requests.
      return true;
    } catch (error) {
      this.logger.error(`Failed to send timeline update for ${ratingKey}:`, error);
      return false;
    }
  }

  /**
   * Mark a media item as watched (scrobble) or unwatched (unscrobble) in Plex
   * @param ratingKey - The Plex rating key of the media item
   * @param isWatched - true to mark as watched, false to mark as unwatched
   * @param userToken - Optional user-specific Plex token for user-scoped watch status
   * @returns true if successful, false otherwise
   */
  async setWatchedStatus(ratingKey: string, isWatched: boolean, userToken?: string): Promise<boolean> {
    if (!await this.initialize()) {
      return false;
    }

    try {
      const token = userToken || this.token;
      const action = isWatched ? 'scrobble' : 'unscrobble';
      const url = `${this.baseUrl}/:/${action}?key=${ratingKey}&identifier=com.plexapp.plugins.library&X-Plex-Token=${token}`;

      this.logger.info(`[Plex] Setting watched status: ratingKey=${ratingKey}, watched=${isWatched}`);

      const response = await plexFetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        this.logger.error(`[Plex] Failed to ${action} ratingKey ${ratingKey}: ${response.status} ${response.statusText}`);
        return false;
      }

      // Invalidate watch status cache in the core plexSearchService
      plexSearchService.invalidateWatchStatusCache(ratingKey);

      this.logger.info(`[Plex] Successfully ${isWatched ? 'marked as watched' : 'marked as unwatched'}: ratingKey=${ratingKey}`);
      return true;
    } catch (error) {
      this.logger.error(`[Plex] Error setting watched status for ${ratingKey}:`, error);
      return false;
    }
  }

  /**
   * Proxy a request to the Plex server
   * Used for HLS segments, manifests, and other streaming resources
   * @param path - The Plex API path to proxy
   * @param userToken - Optional user's server-scoped Plex token for per-user streaming
   */
  async proxyStreamRequest(path: string, userToken?: string): Promise<{
    body: Buffer | null;
    contentType: string;
    status: number;
  }> {
    if (!await this.initialize()) {
      return { body: null, contentType: 'text/plain', status: 503 };
    }

    // Never fall back to the owner's token here: the path comes from a client
    // request, and the owner's token reads everything on the server (PLX-395).
    if (!userToken) {
      return { body: null, contentType: 'text/plain', status: 403 };
    }

    try {
      const streamToken = userToken;
      // Ensure path starts with /
      const normalizedPath = path.startsWith('/') ? path : `/${path}`;
      const url = `${this.baseUrl}${normalizedPath}${normalizedPath.includes('?') ? '&' : '?'}X-Plex-Token=${streamToken}`;

      const response = await plexFetch(url, {
        headers: {
          'X-Plex-Client-Identifier': 'plex-request-app',
          'X-Plex-Product': 'Drovie',
          'X-Plex-Version': '1.0.0',
          'X-Plex-Platform': 'Web'
        },
        signal: AbortSignal.timeout(30000)
      });

      const body = Buffer.from(await response.arrayBuffer());
      const contentType = response.headers.get('content-type') || 'application/octet-stream';

      // Log error responses for debugging
      if (response.status >= 400) {
        const errorBody = body.toString('utf-8').slice(0, 500);
        this.logger.serviceDebug('plex', `Proxy error ${response.status} for ${path.split('?')[0]}: ${errorBody}`);
      }

      return {
        body,
        contentType,
        status: response.status
      };
    } catch (error) {
      this.logger.error(`Failed to proxy stream request ${path}:`, error);
      return { body: null, contentType: 'text/plain', status: 500 };
    }
  }
}

export default new PlexStreamingService();
