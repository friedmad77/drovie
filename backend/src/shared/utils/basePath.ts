import { stripTrailingSlashes } from './safeText';
/**
 * App base path for URLs the backend hands to browsers: push notification
 * links and icons, newsletter links, and the `APP_URL` fallback.
 *
 * Set with the `BASE_PATH` env var: `/` (the default) or a sub-path such as
 * `/plex`. It must match the frontend's `VITE_BASE_PATH`. The API itself is
 * always mounted at `/api`; this only shapes links into the web app.
 */

/** Paths stored before the base path was configurable carry this prefix. */
export const LEGACY_BASE_PATH = '/plex';

/** Normalized base without trailing slash: '' at the root, or '/plex'. */
export function getBasePath(raw: string | undefined = process.env.BASE_PATH): string {
  const trimmed = stripTrailingSlashes((raw ?? '').trim());
  if (!trimmed) return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** `appPath('movie/1')` → '/plex/movie/1' (or '/movie/1' at the root). */
export function appPath(path = '', base: string = getBasePath()): string {
  return `${base}/${path.replace(/^\/+/, '')}`;
}

const stripPrefixSegment = (value: string, prefix: string): string | null => {
  if (!prefix || !value.startsWith(prefix)) return null;
  const next = value.charAt(prefix.length);
  if (next && next !== '/' && next !== '?' && next !== '#') return null;
  return value.slice(prefix.length);
};

/**
 * Turn a stored or admin-entered app URL into one under the current base
 * path. Absolute http(s) URLs pass through; a path already carrying the base
 * or the legacy `/plex` prefix is not prefixed twice; empty input gives the
 * app root. Mirrors `toAppUrl` in src/shared/utils/basePath.ts and
 * `normalizeNotificationUrl` in public/sw.js.
 */
export function toAppUrl(url: string | null | undefined, base: string = getBasePath()): string {
  if (typeof url !== 'string') return appPath('', base);
  const trimmed = url.trim();
  if (!trimmed) return appPath('', base);
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const rooted = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const rest =
    stripPrefixSegment(rooted, base) ??
    stripPrefixSegment(rooted, LEGACY_BASE_PATH) ??
    rooted;
  return appPath(rest, base);
}

/** Fallback public URL when neither `email_app_url` nor `APP_URL` is set. */
export function defaultAppUrl(base: string = getBasePath()): string {
  return `http://localhost:3000${base}`;
}
