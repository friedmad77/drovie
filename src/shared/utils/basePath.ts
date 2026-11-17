/**
 * App base path helpers.
 *
 * The app can be served from the domain root (`/`, the default) or from a
 * sub-path such as `/drovie/`. Two builds set it two ways:
 * - An absolute `VITE_BASE_PATH` (dev, Dave's nginx production build) fixes
 *   the base at build time; Vite exposes it as `import.meta.env.BASE_URL`.
 * - The single app image builds with `VITE_BASE_PATH=./` (relative assets)
 *   and the backend writes `<base href="/drovie/">` into index.html from its
 *   `BASE_PATH` env var at runtime (PLX-364). The `<base>` tag is then the
 *   source of truth, so one image serves any base path.
 *
 * Never hardcode a base-path prefix in a URL. Use:
 * - `appUrl('static/images/foo.png')` for public assets, the service worker,
 *   `version.json`, and full-page links (`<a href>`, `window.location`).
 * - React Router `<Link to="/movie/1">` / `navigate('/movie/1')` for in-app
 *   routes: the router already has `ROUTER_BASENAME` and adds the base itself.
 *
 * API calls are not affected: they go to `/api/...` on the origin.
 */

const normalizeBase = (raw: string | undefined): string => {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === '/' || trimmed === './') return '/';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
};

/**
 * The base the server wrote into index.html, if any. Only consulted for a
 * relative build: an absolute build's base is already known, and a `<base>`
 * tag nobody wrote must not override it.
 */
const runtimeBase = (): string | undefined => {
  if (typeof document === 'undefined') return undefined;
  const href = document.querySelector('base')?.getAttribute('href');
  if (!href) return undefined;
  try {
    // Resolve against the origin so `/drovie/` and an absolute URL both work.
    return new URL(href, window.location.origin).pathname;
  } catch {
    return undefined;
  }
};

const resolveBase = (buildBase: string | undefined): string => {
  const trimmed = (buildBase ?? '').trim();
  const isRelative = trimmed === '' || trimmed === './' || trimmed === '.';
  return normalizeBase(isRelative ? runtimeBase() : trimmed);
};

/** Base path with leading and trailing slash: `/` or `/drovie/`. */
export const BASE_PATH: string = resolveBase(import.meta.env.BASE_URL);

/** Base path in React Router's `basename` form: `/` or `/plex`. */
export const ROUTER_BASENAME: string = BASE_PATH === '/' ? '/' : BASE_PATH.slice(0, -1);

/**
 * Prefix an app-relative path with the base path.
 * `appUrl('static/x.png')` and `appUrl('/static/x.png')` both give
 * `/plex/static/x.png` under `/plex/` and `/static/x.png` at the root.
 */
export function appUrl(path = ''): string {
  return `${BASE_PATH}${path.replace(/^\/+/, '')}`;
}

/**
 * Before the base path was configurable, every stored notification URL and
 * icon path was written with a literal `/plex` prefix (see the push template
 * settings seeded by migrations 069/123/158/159). Those values still sit in
 * existing databases, so they are read as base-relative.
 */
const LEGACY_BASE = '/plex';

const stripPrefixSegment = (value: string, prefix: string): string | null => {
  if (prefix === '' || prefix === '/') return null;
  if (!value.startsWith(prefix)) return null;
  const next = value.charAt(prefix.length);
  if (next && next !== '/' && next !== '?' && next !== '#') return null;
  return value.slice(prefix.length);
};

/**
 * Turn a stored or user-entered app URL into one under the current base path.
 * Absolute `http(s)://` URLs pass through. Paths already carrying the base
 * path, or the legacy `/plex` prefix, are not prefixed twice. Empty input
 * gives the app root.
 */
export function toAppUrl(url: string | null | undefined): string {
  if (typeof url !== 'string') return BASE_PATH;
  const trimmed = url.trim();
  if (!trimmed) return BASE_PATH;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const rooted = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const withoutBase =
    stripPrefixSegment(rooted, ROUTER_BASENAME) ??
    stripPrefixSegment(rooted, LEGACY_BASE) ??
    rooted;
  return appUrl(withoutBase);
}
