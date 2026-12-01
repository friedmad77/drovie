import express from 'express';
import axios from 'axios';
import https from 'https';
import http from 'http';
import plexService from '../services/plexService';
import plexSearchService from '../services/plexSearchService';
import plexAuthService from '../services/plexAuthService';
import { getMediaInfo } from '../services/plexMediaInfo';
import { getAvailabilityService } from '../../requests/services/availabilityService';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { pool } from '../../../shared/database/db';
import { createAvailabilityCheckService } from '../../requests/services/availabilityCheckService';
import { createServiceLogger } from '../../../utils/logger';
import { corsOriginForResponse } from '../../../shared/utils/corsOrigin';
import {
  isImageContentType,
  isSafePlexThumbPath,
  matchProxyImageSource,
  MAX_PROXY_IMAGE_BYTES,
  resolvesToAllowedAddress,
} from '../services/plexProxySafety';

const logger = createServiceLogger('Plex');

const router = express.Router();

// Get direct movie URL for Plex
router.get('/movie-url', authenticateToken, async (req, res) => {
  try {
    const { title, year } = req.query;
    
    if (!title || typeof title !== 'string') {
      return res.status(400).json({ error: 'Movie title is required' });
    }
    
    const movieYear = year && typeof year === 'string' ? year : undefined;
    const directUrl = await plexSearchService.getMovieDirectUrl(title, movieYear);
    
    if (directUrl) {
      res.json({ url: directUrl });
    } else {
      res.status(404).json({ error: 'Movie not found on Plex server' });
    }
  } catch (error) {
    logger.error('Error getting Plex movie URL:', error);
    res.status(500).json({ error: 'Failed to get movie URL' });
  }
});

// Get direct TV show URL for Plex
router.get('/tvshow-url', authenticateToken, async (req, res) => {
  try {
    const { title, year } = req.query;

    if (!title || typeof title !== 'string') {
      return res.status(400).json({ error: 'TV show title is required' });
    }

    const showYear = year && typeof year === 'string' ? year : undefined;
    const directUrl = await plexSearchService.getTVShowDirectUrl(title, showYear);

    if (directUrl) {
      res.json({ url: directUrl });
    } else {
      res.status(404).json({ error: 'TV show not found on Plex server' });
    }
  } catch (error) {
    logger.error('Error getting Plex TV show URL:', error);
    res.status(500).json({ error: 'Failed to get TV show URL' });
  }
});

// Get direct TV season URL for Plex
router.get('/tvseason-url', authenticateToken, async (req, res) => {
  try {
    const { title, year, season } = req.query;

    if (!title || typeof title !== 'string') {
      return res.status(400).json({ error: 'TV show title is required' });
    }

    if (!season || typeof season !== 'string') {
      return res.status(400).json({ error: 'Season number is required' });
    }

    const seasonNumber = parseInt(season, 10);
    if (isNaN(seasonNumber) || seasonNumber < 0) {
      return res.status(400).json({ error: 'Valid season number is required' });
    }

    const showYear = year && typeof year === 'string' ? year : undefined;
    const directUrl = await plexSearchService.getTVSeasonDirectUrl(title, seasonNumber, showYear);

    if (directUrl) {
      res.json({ url: directUrl });
    } else {
      res.status(404).json({ error: 'TV season not found on Plex server' });
    }
  } catch (error) {
    logger.error('Error getting Plex TV season URL:', error);
    res.status(500).json({ error: 'Failed to get TV season URL' });
  }
});

// Test Plex connection (admin only)
router.post('/test', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    logger.info('🧪 Testing Plex connection...');
    
    // Test Plex connection using the existing method
    const isConnected = await plexService.testConnection();
    
    if (isConnected) {
      logger.info('✅ Plex connection test successful');
      res.json({
        success: true,
        message: 'Plex connection successful!'
      });
    } else {
      logger.info('❌ Plex connection test failed');
      res.status(500).json({
        success: false,
        error: 'Failed to connect to Plex server'
      });
    }
  } catch (error) {
    logger.error('❌ Error testing Plex connection:', error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to test Plex connection'
    });
  }
});

// Get Plex connection status (admin only)
router.get('/status', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    // Test Plex connection to get current status
    const isConnected = await plexService.testConnection();

    // Get availability service status for last availability check time
    let lastAvailabilityCheck = null;
    try {
      const availabilityService = getAvailabilityService();
      if (availabilityService) {
        const availabilityStatus = await availabilityService.getStatus();
        lastAvailabilityCheck = availabilityStatus.lastCheckTime;
      }
    } catch (availabilityError) {
      logger.warn('Could not get availability service status:', availabilityError);
    }

    const status = {
      enabled: true, // Plex is enabled if configured
      url: null, // Could add Plex URL here if needed
      status: isConnected ? 'connected' : 'disconnected',
      lastChecked: lastAvailabilityCheck ? lastAvailabilityCheck.toISOString() : null,
      errorMessage: isConnected ? null : 'Unable to connect to Plex server'
    };

    res.json(status);
  } catch (error) {
    logger.error('❌ Error getting Plex status:', error);
    const errorStatus = {
      enabled: true,
      url: null,
      status: 'error',
      lastChecked: null,
      errorMessage: error instanceof Error ? error.message : 'Failed to check Plex connection'
    };
    res.json(errorStatus);
  }
});

// Get this backend's configured Plex server identifier — used by clients
// (iOS/tvOS) to restrict the user's Plex server selection to the one this
// backend actually talks to.
router.get('/server-info', authenticateToken, async (_req, res) => {
  try {
    const info = await plexAuthService.getServerInfo();
    if (!info) {
      return res.status(503).json({ error: 'Plex server unavailable' });
    }
    return res.json(info);
  } catch (error) {
    logger.error('Error in /server-info:', error);
    return res.status(503).json({ error: 'Plex server unavailable' });
  }
});

// Quality badges for a title's file (4K, Dolby Vision, Dolby Atmos, CC).
// A show or season reports its first episode. Unknowns come back null/false.
router.get('/media-info/:ratingKey', authenticateToken, async (req, res) => {
  const { ratingKey } = req.params;
  if (!/^\d+$/.test(ratingKey)) {
    return res.status(400).json({ error: 'Invalid rating key' });
  }
  const info = await getMediaInfo(ratingKey);
  res.set('Cache-Control', 'private, max-age=600');
  return res.json(info);
});

// Check Plex availability for all pending/wanted/acquiring requests (admin only)
router.post('/check-availability', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    logger.info('🔍 Starting manual Plex availability check for all pending/wanted/acquiring requests (movies and TV shows)...');
    
    const availabilityService = createAvailabilityCheckService(pool);
    const result = await availabilityService.checkAndUpdateAllRequestsWithDetails(
      ['pending', 'wanted', 'acquiring'], 
      'Manual Plex Check'
    );
    
    res.json({
      message: `Plex availability check completed. Checked ${result.summary.checkedCount} requests (${result.summary.movies.total} movies, ${result.summary.tvShows.total} TV shows), updated ${result.summary.updatedCount} to available.`,
      checkedCount: result.summary.checkedCount,
      updatedCount: result.summary.updatedCount,
      results: result.results
    });
    
  } catch (error) {
    logger.error('❌ Error during Plex availability check:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to check Plex availability'
    });
  }
});

// Get list of requests that will be checked for Plex availability (admin only)
router.get('/check-availability/preview', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    logger.info('📋 Getting preview of movie and TV show requests to be checked for Plex availability...');
    
    const availabilityService = createAvailabilityCheckService(pool);
    const preview = await availabilityService.getAvailabilityCheckPreview(['pending', 'wanted', 'acquiring']);
    
    logger.info(`📋 Found ${preview.summary.total} requests to be checked: ${preview.summary.movies.total} movies, ${preview.summary.tvShows.total} TV shows`);
    
    res.json({
      requests: preview.requests.map(request => ({
        id: request.id,
        title: request.title,
        year: request.year,
        posterPath: request.posterPath,
        status: 'pending', // Preview status for consistency with frontend expectations
        requestedBy: 'system', // Placeholder for now
        tmdbId: undefined, // Not needed for preview
        type: request.type,
        requestedSeasons: request.requestedSeasons,
        requestedEpisodes: request.requestedEpisodes
      })),
      total: preview.summary.total
    });
    
  } catch (error) {
    logger.error('❌ Error getting Plex availability check preview:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to get check preview'
    });
  }
});

// Proxy endpoint for Plex thumbnail images (used by newsletter emails)
// This endpoint takes a Plex thumb path and fetches it with authentication
router.get('/proxy-thumb', async (req, res) => {
  try {
    const { path: thumbPath } = req.query;

    if (!thumbPath || typeof thumbPath !== 'string') {
      return res.status(400).json({ error: 'Plex thumb path is required' });
    }

    // SECURITY (PLX-391): this route is public (email clients load it) and
    // appends the owner's Plex token, so the path must be exactly a thumb
    // path. A prefix check let `/library/metadata/1/thumb/../../../../accounts`
    // through, which URL parsing resolves to `/accounts`.
    if (!isSafePlexThumbPath(thumbPath)) {
      logger.warn(`Rejected invalid Plex thumb path: ${String(thumbPath).substring(0, 50)}...`);
      return res.status(400).json({ error: 'Invalid Plex thumb path' });
    }

    // Get Plex server URL and token
    const plexConfig = await plexService.getPlexConfig();
    if (!plexConfig.serverUrl || !plexConfig.token) {
      logger.warn('Plex server not configured for thumb proxy');
      return res.status(500).json({ error: 'Plex server not configured' });
    }

    // Construct the full Plex URL
    const fullUrl = `${plexConfig.serverUrl}${thumbPath}?X-Plex-Token=${plexConfig.token}`;

    // Fetch the image from Plex
    const response = await axios.get(fullUrl, {
      responseType: 'stream',
      timeout: 10000,
      httpsAgent: new https.Agent({
        rejectUnauthorized: false // Allow self-signed certificates
      }),
      httpAgent: new http.Agent({
        timeout: 10000
      })
    });

    // Relay images only: whatever Plex answers here, it is served under our origin.
    const rawContentType = response.headers['content-type'];
    if (!isImageContentType(rawContentType)) {
      response.data.destroy();
      return res.status(502).json({ error: 'Plex did not return an image' });
    }
    const contentType = rawContentType;

    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000'
    });

    // Stream the image to the client
    response.data.on('error', (streamError: Error) => {
      logger.warn('Stream error during Plex thumb proxy:', streamError.message);
      res.destroy();
    });

    response.data.pipe(res);
  } catch (error) {
    logger.error('Error proxying Plex thumb:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to proxy Plex thumbnail' });
    }
  }
});

// Handle OPTIONS preflight for CORS
router.options('/proxy-image', (req, res) => {
  // SECURITY: Validate origin against allowed origins list
  // Production CORS origins can be set via CORS_ORIGINS env var (comma-separated list)
  const allowedOrigin = corsOriginForResponse([req.headers.origin]);

  res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  // The echoed origin varies per request, so a shared cache must key on it.
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  // Note: Don't set Access-Control-Allow-Credentials for image loads
  res.setHeader('Access-Control-Max-Age', '86400'); // 24 hours
  res.sendStatus(204);
});

// The proxy-image allowlist lives in plexProxySafety (PLX-393); re-exported
// for the existing tests and callers.
export { matchProxyImageSource };

// Proxy endpoint for images to avoid SSL certificate errors and hotlink blocking
// This endpoint fetches images from allowed sources and streams them to the frontend/emails
router.get('/proxy-image', async (req, res) => {
  try {
    const { url } = req.query;

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: 'URL parameter is required' });
    }

    // SECURITY (SSRF): validate the *parsed hostname* against an allowlist.
    // The previous implementation used url.includes(<substring>) against the whole
    // URL string, so an attacker could bypass it by putting an allowed token in the
    // query (e.g. http://internal-host/?plex) and reach arbitrary internal hosts.
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      logger.warn(`Rejected unparseable URL in proxy request: ${url.substring(0, 50)}...`);
      return res.status(400).json({ error: 'Invalid URL' });
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return res.status(400).json({ error: 'Only http(s) URLs are allowed' });
    }

    // Resolve the configured Plex server host so we can allow it explicitly
    // (it may legitimately be a LAN host/IP — that's fine, it's operator-configured).
    let plexHost: string | null = null;
    try {
      const plexConfig = await plexService.getPlexConfig();
      if (plexConfig?.serverUrl) plexHost = new URL(plexConfig.serverUrl).hostname.toLowerCase();
    } catch {
      // Plex not configured / unreadable — public CDNs still allowed below.
    }

    const matchedSource = matchProxyImageSource(parsedUrl.hostname, plexHost);
    if (!matchedSource) {
      logger.warn(`Rejected non-allowed host in proxy request: ${parsedUrl.hostname}`);
      return res.status(400).json({ error: 'Only Plex, Fanart.tv, and TMDB URLs are allowed' });
    }

    // SECURITY (PLX-393): the hostname alone doesn't say where the request
    // goes. Refuse anything that resolves to a loopback, private or link-local
    // address, unless it is where the configured Plex server itself lives.
    if (!(await resolvesToAllowedAddress(parsedUrl.hostname, plexHost))) {
      logger.warn(`Rejected proxy request resolving to a non-public address: ${parsedUrl.hostname}`);
      return res.status(400).json({ error: 'Only Plex, Fanart.tv, and TMDB URLs are allowed' });
    }

    // Set CORS headers BEFORE fetching to ensure they're sent
    // For images loaded via <img> tags, browsers don't send Origin header
    // We need to set CORS headers explicitly
    // SECURITY: Validate origin against allowed origins list to prevent CORS bypass
    const origin = req.headers.origin;
    const referer = req.headers.referer;

    // <img> tags send no Origin header, so fall back to the Referer-derived
    // origin. Rebuilding it from a parsed URL (rather than string-matching the
    // raw header) is what stops userinfo/path smuggling such as
    // https://allowed.example@evil.com/ from passing the check.
    let refererOrigin: string | undefined;
    if (referer) {
      try {
        const refererUrl = new URL(referer);
        refererOrigin = `${refererUrl.protocol}//${refererUrl.host}`;
      } catch {
        // Unparseable Referer: fall through to the default.
      }
    }

    // CRITICAL: only an allowed candidate is ever echoed back; anything else
    // falls back to the environment default, never to caller-supplied input.
    const allowedOrigin = corsOriginForResponse([origin, refererOrigin]);

    // Fetch the image from the source
    // Use browser-like headers to avoid being blocked by hotlink protection
    const isFanartTv = matchedSource === 'Fanart.tv';
    const isTMDB = matchedSource === 'TMDB';

    const response = await axios.get(url, {
      responseType: 'stream',
      timeout: 10000,
      // SECURITY (SSRF): never follow redirects — an allowlisted host must not be
      // able to bounce the request to an internal target.
      maxRedirects: 0,
      headers: {
        // Full set of modern Chrome headers to pass bot detection
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': isFanartTv ? 'https://fanart.tv/' : isTMDB ? 'https://www.themoviedb.org/' : '',
        // Modern Chrome security headers that CDNs check for
        'sec-ch-ua': '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"macOS"',
        'sec-fetch-dest': 'image',
        'sec-fetch-mode': 'no-cors',
        'sec-fetch-site': 'cross-site',
      },
      // Disable automatic decompression - let us handle the raw stream
      decompress: false,
      // Only the operator's own Plex server may present a self-signed
      // certificate. Fanart.tv and TMDB are public CDNs with real certificates,
      // so they keep Node's default validation.
      httpsAgent: matchedSource === 'Plex'
        ? new https.Agent({ rejectUnauthorized: false })
        : undefined,
      httpAgent: new http.Agent({
        timeout: 10000
      })
    });

    // Set all headers together using writeHead to ensure they're sent correctly
    // This ensures headers are written atomically before streaming
    // SECURITY (PLX-393): relay images only, and only up to a sane size.
    const rawContentType = response.headers['content-type'];
    const declaredLength = Number(response.headers['content-length']);
    if (!isImageContentType(rawContentType) || (Number.isFinite(declaredLength) && declaredLength > MAX_PROXY_IMAGE_BYTES)) {
      response.data.destroy();
      logger.warn(`Rejected non-image or oversized proxy response from ${parsedUrl.hostname}`);
      return res.status(502).json({ error: 'Upstream did not return an image' });
    }
    const contentType = rawContentType;
    let relayedBytes = 0;
    response.data.on('data', (chunk: Buffer) => {
      relayedBytes += chunk.length;
      if (relayedBytes > MAX_PROXY_IMAGE_BYTES) {
        logger.warn(`Proxy image from ${parsedUrl.hostname} exceeded ${MAX_PROXY_IMAGE_BYTES} bytes; aborting`);
        response.data.destroy();
        res.destroy();
      }
    });

    // CRITICAL: Remove any credentials header that might have been set by CORS middleware
    // Images loaded via <img> tags don't send credentials, and this header causes CORS failures
    // Check if credentials header exists before removing
    const hadCredentialsBefore = res.getHeader('Access-Control-Allow-Credentials');
    if (hadCredentialsBefore) {
      res.removeHeader('Access-Control-Allow-Credentials');
    }
    
    // Write headers explicitly using writeHead to ensure they're sent before streaming
    // This prevents any conflicts with the CORS middleware
    // NOTE: We explicitly DO NOT include Access-Control-Allow-Credentials
    res.writeHead(200, {
      'Access-Control-Allow-Origin': allowedOrigin,
      // The echoed origin varies per request and this response is cacheable for
      // a year — without Vary a shared cache would serve one origin's ACAO to
      // another.
      'Vary': 'Origin',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cross-Origin-Resource-Policy': 'cross-origin', // Allow embedding in cross-origin contexts
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000'
      // Intentionally NOT including Access-Control-Allow-Credentials
    });

    // Stream the image to the client
    // Note: Headers must be set before piping or they won't be sent
    // Handle stream errors to ensure proper error responses
    response.data.on('error', (streamError: Error) => {
      logger.error('Stream error during image proxy:', streamError);
      if (!res.headersSent) {
        // SECURITY: Don't expose internal error details to clients
        res.status(500).json({ error: 'Stream error' });
      }
    });
    
    res.on('error', (resError) => {
      // Response stream error - log but don't crash
      logger.error('Response stream error during image proxy:', resError);
    });
    
    response.data.pipe(res);
  } catch (error) {
    logger.error('Error proxying Plex image:', error);
    // SECURITY: Don't expose internal error details to clients
    res.status(500).json({
      error: 'Failed to proxy image'
    });
  }
});

export default router;
