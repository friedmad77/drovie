/**
 * HTTP URL conversion utilities
 * Extracted from movies.ts, graphql/resolvers/movie.ts, graphql/resolvers/tvshow.ts
 */

/**
 * Convert HTTP URLs to HTTPS or proxy Plex URLs to avoid mixed content errors
 * Accepts optional requestHost to auto-detect the correct host when accessed from mobile devices
 */
export function convertHttpToHttps(url: string | null, requestHost?: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  // Check if this is a Plex URL that needs proxying to avoid SSL certificate errors
  const isPlexUrl = trimmed.includes('plex') || trimmed.includes('22620') || trimmed.includes('32400');

  if (isPlexUrl) {
    // Proxy Plex images through the backend to avoid SSL certificate errors
    // In development, use absolute URL (frontend and backend are on different ports)
    // In production, use relative URL (same origin)
    const isDevelopment = process.env.NODE_ENV !== 'production';

    if (isDevelopment) {
      // Auto-detect host from request, or fall back to DEV_HOST env var or localhost
      // This allows mobile devices on local network to load images correctly
      let backendHost = 'localhost';
      const backendPort = process.env.PORT || '3001';

      if (requestHost) {
        // Extract hostname from request host header (may include port)
        const hostParts = requestHost.split(':');
        backendHost = hostParts[0];
      } else if (process.env.DEV_HOST) {
        backendHost = process.env.DEV_HOST;
      }

      // Loopback hosts come from internal axios calls (e.g. forYouAggregator
      // pulling /api/movies/plex/recently-added via internalGet, which always
      // hits 127.0.0.1). The cached response then gets served back to LAN
      // clients (real iOS device on 192.168.x), where 127.0.0.1 is the
      // device's own loopback — connection refused. Fall back to DEV_HOST
      // so cache entries are reachable from any LAN client.
      const isLoopback = backendHost === 'localhost' || backendHost === '127.0.0.1' || backendHost === '::1';
      if (isLoopback && process.env.DEV_HOST) {
        backendHost = process.env.DEV_HOST;
      }

      return `http://${backendHost}:${backendPort}/api/plex/proxy-image?url=${encodeURIComponent(trimmed)}`;
    }

    // Production: relative URL anchored on the caller's origin. The web
    // frontend resolves these against its own origin; non-browser clients
    // (iOS) need to handle the leading `/api/...` themselves by prepending
    // the backend base URL — TMDBImageSize.url is NOT the right helper for
    // these (it prepends TMDB's CDN root and mangles the path).
    return `/api/plex/proxy-image?url=${encodeURIComponent(trimmed)}`;
  }

  // Convert http:// to https:// for other URLs to prevent mixed content errors
  if (trimmed.startsWith('http://')) {
    return trimmed.replace('http://', 'https://');
  }
  return trimmed;
}
