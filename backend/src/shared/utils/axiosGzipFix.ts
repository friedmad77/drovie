import axios, { InternalAxiosRequestConfig } from 'axios';
import { urlHostMatches } from './safeText';

/**
 * Some TMDB CloudFront cache entries (notably anything keyed off
 * `?language=en-US`) are silently corrupted: CloudFront returns a body
 * stamped `Content-Encoding: gzip` whose gzip stream is truncated and
 * can't be decompressed. axios and even Node's native fetch both fail to
 * parse the response — symptoms are `response.data` arriving as a string
 * full of replacement characters, with `show.name` and `show.seasons`
 * undefined.
 *
 * Verified per-show with direct probes:
 *   curl ?api_key=X                     -> works, plain JSON
 *   curl ?api_key=X&language=en-US      -> truncated gzip, broken
 *
 * Adding `Accept-Encoding: identity` to the request reliably makes
 * CloudFront serve a working cache entry (even though it still returns
 * the body gzip-encoded, the *served* gzip stream is valid). We don't
 * fully understand the upstream pathology; we just route around it.
 *
 * This request interceptor scopes the workaround to TMDB hosts so we
 * don't disable gzip on every outbound axios call in the app.
 */
export function installTmdbAcceptEncodingFix(): void {
  axios.interceptors.request.use(applyTmdbAcceptEncodingFix);
}

/**
 * Exported for unit tests. Mutates and returns the config so the
 * interceptor can chain it directly.
 */
const TMDB_API_HOST = ['api.themoviedb.org'] as const;

export function applyTmdbAcceptEncodingFix(config: InternalAxiosRequestConfig): InternalAxiosRequestConfig {
  const url = config.url || '';
  const baseURL = config.baseURL || '';
  const isTmdb =
    urlHostMatches(url, TMDB_API_HOST) || urlHostMatches(baseURL, TMDB_API_HOST);
  if (!isTmdb) return config;

  if (!config.headers) return config;
  // Only set when the caller hasn't explicitly chosen an encoding. AxiosHeaders
  // is case-insensitive, so a single lookup covers both casings.
  const existing =
    typeof (config.headers as { get?: unknown }).get === 'function'
      ? (config.headers as { get: (k: string) => unknown }).get('Accept-Encoding')
      : (config.headers as Record<string, unknown>)['Accept-Encoding'] ??
        (config.headers as Record<string, unknown>)['accept-encoding'];
  if (existing == null) {
    config.headers['Accept-Encoding'] = 'identity';
  }
  return config;
}
