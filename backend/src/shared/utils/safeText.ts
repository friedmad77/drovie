/**
 * Small string helpers that replace regexes and substring checks CodeQL flags
 * (PLX code scanning backlog, Dec 2026). Each one is linear-time and does not
 * depend on a regex engine's backtracking behaviour.
 */

/**
 * Drop every trailing `/`. Replaces `s.replace(/\/+$/, '')`, which backtracks
 * polynomially on input with many slashes that are not at the end.
 */
export function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47 /* '/' */) end--;
  return end === value.length ? value : value.slice(0, end);
}

/**
 * Same acceptance set as `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` (exactly one `@`, no
 * whitespace, a dot in the domain with something either side of it) without
 * that regex's polynomial backtracking.
 */
export function isPlausibleEmail(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (/\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@')) return false;
  const domain = value.slice(at + 1);
  // The regex needs some dot in the domain with at least one character on
  // each side of it, i.e. a dot that is neither first nor last.
  const dot = domain.indexOf('.', 1);
  return dot !== -1 && dot < domain.length - 1;
}

/**
 * Is `url`'s host `domain` itself or a subdomain of it? Replaces
 * `url.includes('example.com')`, which also matches
 * `https://evil.test/?example.com` and `https://example.com.evil.test`.
 * Unparseable input is never a match.
 */
export function urlHostMatches(url: string | undefined | null, domains: readonly string[]): boolean {
  if (!url) return false;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return domains.some(d => {
    const domain = d.toLowerCase();
    return host === domain || host.endsWith(`.${domain}`);
  });
}

/** Image hosts whose URLs emails route through `/api/plex/proxy-image`. */
export const PROXIED_IMAGE_HOSTS = ['fanart.tv', 'image.tmdb.org', 'themoviedb.org'] as const;

/**
 * Does `url` sit under `base`: same origin, and a path inside base's path?
 * Replaces `url.startsWith(base)`, which accepts a different host that merely
 * begins with base's text (`http://jackett:9117.evil.test`).
 */
export function isUnderBaseUrl(url: string, base: string): boolean {
  let target: URL;
  let root: URL;
  try {
    target = new URL(url);
    root = new URL(base);
  } catch {
    return false;
  }
  if (target.origin !== root.origin) return false;
  const rootPath = stripTrailingSlashes(root.pathname);
  return rootPath === '' || target.pathname === rootPath || target.pathname.startsWith(`${rootPath}/`);
}
