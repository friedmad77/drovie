/**
 * CORS origin resolution — the single source of truth for which origins the
 * API answers. `index.ts`, the GraphQL middleware, and the image proxy all
 * resolve through here; do not inline another copy.
 *
 * Split out of index.ts so the dev/production branch is testable — the
 * development branch used to hardcode `http://localhost:3000`, which silently
 * broke every browser API call whenever Vite bound a different port (it picks
 * the next free one when 3000 is taken). A blocked preflight means the request
 * is never sent, so the symptom was missing data, not a network error. The
 * image proxy had the same bug via `Referer`, since `<img>` sends no `Origin`.
 */

import type { CorsOptions } from 'cors';

/** Any localhost/127.0.0.1 origin, on any port, over http or https. */
const LOCALHOST_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/** Fallback when no allowlist is configured. */
const DEFAULT_PRODUCTION_ORIGIN = 'http://localhost';

/** Fallback origin echoed in development when nothing else matches. */
const DEFAULT_DEVELOPMENT_ORIGIN = 'http://localhost:3000';

/**
 * Environments that get the permissive any-localhost-port rule. Everything
 * else — including an unset or misspelled NODE_ENV — takes the strict
 * allowlist, so a container that loses its NODE_ENV fails closed rather than
 * opening up a deployed listener. Do not reintroduce `NODE_ENV !== 'production'`
 * as the test anywhere on this path: it inverts the default.
 */
const PERMISSIVE_ENVS = new Set(['development', 'test']);

const isPermissiveEnv = (env: NodeJS.ProcessEnv): boolean =>
  PERMISSIVE_ENVS.has(env.NODE_ENV ?? '');

/**
 * The configured production allowlist. A set-but-empty `CORS_ORIGINS` is
 * treated as unset: `?.` short-circuits only on nullish, so `''.split(',')`
 * would otherwise yield `['']` — an allowlist matching no origin at all. CI
 * writes `CORS_ORIGINS=$CORS_ORIGINS` unconditionally, so a blank secret
 * produces exactly that.
 */
const configuredOrigins = (env: NodeJS.ProcessEnv): string[] =>
  env.CORS_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean) ?? [];

const allowlist = (env: NodeJS.ProcessEnv): string[] => {
  const parsed = configuredOrigins(env);
  return parsed.length > 0 ? parsed : [DEFAULT_PRODUCTION_ORIGIN];
};

/**
 * True when a non-permissive environment is running on the built-in fallback
 * instead of a configured allowlist. Startup warns on this: the fallback
 * matches no real deployment origin, so cross-origin browser calls are refused
 * — and because the production frontend is served same-origin through nginx,
 * nothing visibly breaks until some other consumer shows up. Silent is worse
 * than wrong here.
 */
export function isUsingDefaultAllowlist(env: NodeJS.ProcessEnv = process.env): boolean {
  return !isPermissiveEnv(env) && configuredOrigins(env).length === 0;
}

/**
 * Whether this exact origin may be echoed back in `Access-Control-Allow-Origin`.
 *
 * Deliberately NOT exported: it reads like an authorization predicate but is
 * not one. It returns false for a *missing* origin, and same-origin requests,
 * health checks, curl, and every PlexDrop native client send no `Origin` header
 * — rejecting a request on this would deny all of them. Callers that need a
 * header value use {@link corsOriginForResponse} instead.
 */
const canEchoOrigin = (origin: string | undefined, env: NodeJS.ProcessEnv): boolean => {
  if (!origin) return false;
  return isPermissiveEnv(env) ? LOCALHOST_ORIGIN.test(origin) : allowlist(env).includes(origin);
};

export type CorsOrigin = CorsOptions['origin'];

/**
 * Pick the `Access-Control-Allow-Origin` value for handlers that write the
 * header themselves rather than going through `cors()` (the image proxy).
 *
 * Returns the first allowed candidate — callers pass them in priority order,
 * e.g. `[originHeader, refererDerivedOrigin]` — or the environment's default
 * when none match. Never returns a caller-supplied value that failed the check,
 * so it cannot become a reflection primitive.
 */
export function corsOriginForResponse(
  candidates: Array<string | undefined>,
  env: NodeJS.ProcessEnv = process.env
): string {
  for (const candidate of candidates) {
    if (canEchoOrigin(candidate, env)) return candidate as string;
  }
  return isPermissiveEnv(env) ? DEFAULT_DEVELOPMENT_ORIGIN : allowlist(env)[0];
}

/**
 * Resolve the allowed CORS origin(s) for the current environment.
 *
 * Development/test accept any localhost port, because the dev server's port is
 * not stable. Everything else reads the explicit `CORS_ORIGINS` allowlist.
 */
export function resolveCorsOrigin(env: NodeJS.ProcessEnv = process.env): CorsOrigin {
  if (!isPermissiveEnv(env)) {
    return allowlist(env);
  }

  return (origin, callback) => {
    // No Origin header: same-origin navigations, curl, health checks, and the
    // native PlexDrop client. `cors` reflects `req.headers.origin`, which is
    // absent here, so this grants no cross-origin access either way.
    if (!origin || LOCALHOST_ORIGIN.test(origin)) {
      return callback(null, true);
    }
    callback(null, false);
  };
}
