/**
 * Shared Trakt HTTP client.
 *
 * Every outbound Trakt request in this backend should go through here.
 *
 * ## Why this exists
 *
 * Trakt sits behind Cloudflare. In Aug 2026 its edge started answering API
 * requests with a plain-text `403 Forbidden` that never reaches Trakt's
 * application at all — the 403 carries only Cloudflare headers (`cf-ray`,
 * `server: cloudflare`), while a request Trakt's app actually handles comes
 * back with `x-request-id`/`x-runtime`. The API key is never evaluated, so no
 * amount of key rotation helps. Trakt's forums cite sending a `User-Agent` as
 * the mitigation for these bot rules.
 *
 * Before this module, Trakt was called from six places with bare `axios.get`:
 * `traktService` (list items, `testConnection`, `searchLists`,
 * `getPopularLists`), `movies/routes/discovery.ts` and
 * `tv-shows/routes/tvDetails.ts`. None sent a User-Agent, and only the
 * list-items path had 429 handling. The backend guide (Trakt rules now in
 * `backend/src/shared/trakt/CLAUDE.md`) flagged building this client with
 * "the first cluster of Trakt 429s" as the trigger; a
 * sustained cluster of edge 403s is the same argument.
 *
 * Four guarantees, all covered by `__tests__/traktClient.test.ts`:
 *
 * 1. **Identifying headers on every request** — `User-Agent`,
 *    `trakt-api-key`, `trakt-api-version`. One place to change when Trakt's
 *    edge rules move again.
 * 2. **429 retry with backoff**, honoring `Retry-After` both floored and
 *    capped. This is the *only* Trakt retry layer — same rule `tmdbGet`
 *    documents. Do not stack a second one at a call site.
 * 3. **403 is never retried.** An edge block is not transient; retrying it
 *    multiplies log noise during exactly the outage it can't fix. It is
 *    classifiable via `isTraktBlockedError` so callers log it once, concisely,
 *    instead of dumping three stack traces per attempt.
 * 4. **A real timeout** on every request.
 *
 * Like `shared/tmdb/`, this module deliberately imports nothing from
 * `features/` — that is what keeps it a leaf transport module. The caller
 * supplies `clientId`; resolving it from settings stays in the feature layer.
 */

import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('TraktClient');

export const TRAKT_BASE_URL = 'https://api.trakt.tv';

/**
 * Sent on every request. Trakt's Cloudflare rules block clients that look
 * like bots, and a missing User-Agent is the strongest such signal — axios
 * sends none by default. Keep this identifying and stable.
 */
export const TRAKT_USER_AGENT = 'plex-request/1.0 (+https://github.com/friedmad77/drovie)';

/** Per-request timeout. List-item pages are the slowest call; 30s matches the prior inline value. */
const TRAKT_TIMEOUT_MS = 30_000;

/** 429 retries per logical request. The only retry layer for Trakt. */
const RATE_LIMIT_MAX_RETRIES = 2;
const RATE_LIMIT_BASE_BACKOFF_MS = 2_000;
/** Cap so an absurd Retry-After can't park a request (and a pooled connection) for hours. */
const RATE_LIMIT_MAX_BACKOFF_MS = 30_000;

const client: AxiosInstance = axios.create({
  baseURL: TRAKT_BASE_URL,
  timeout: TRAKT_TIMEOUT_MS,
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function statusOf(error: unknown): number | undefined {
  return (error as { response?: { status?: number } })?.response?.status;
}

/**
 * True when Trakt's Cloudflare edge refused the request (HTTP 403).
 *
 * Distinct from a rate limit: a 403 here means the request never reached
 * Trakt, so it is not transient and must not be retried.
 */
export function isTraktBlockedError(error: unknown): boolean {
  return statusOf(error) === 403;
}

/** True when the error is a Trakt rate-limit (HTTP 429) response. */
export function isTraktRateLimitError(error: unknown): boolean {
  return statusOf(error) === 429;
}

/**
 * One-line, stack-free description of a Trakt failure.
 *
 * A blocked list sync used to emit three full `AxiosError` dumps per attempt,
 * per list, per scheduler tick. Callers use this to log the same information
 * in a single readable line.
 */
export function describeTraktError(error: unknown): string {
  const status = statusOf(error);

  if (status === 403) {
    return 'HTTP 403 — blocked by Trakt\'s Cloudflare edge (request never reached the Trakt API)';
  }
  if (status === 429) {
    return 'HTTP 429 — rate limited by Trakt';
  }
  if (status !== undefined) {
    return `HTTP ${status} from Trakt`;
  }

  const message = (error as { message?: string })?.message ?? String(error);
  return message.split('\n')[0].slice(0, 180);
}

/**
 * Case-insensitive numeric header read; null when absent or unparseable.
 *
 * `Number('')` is 0, which would read as a real value — an empty `Retry-After`
 * would then mean "retry immediately", removing all pacing during a throttle.
 */
function readNumericHeader(headers: unknown, name: string): number | null {
  if (!headers || typeof headers !== 'object') return null;

  const entry = Object.entries(headers as Record<string, unknown>)
    .find(([key]) => key.toLowerCase() === name);
  if (!entry) return null;

  const raw = Array.isArray(entry[1]) ? entry[1][0] : entry[1];
  if (raw === '' || raw === null || raw === undefined) return null;

  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export interface TraktGetOptions {
  /** Trakt client id (API key). Resolved by the caller from settings. */
  clientId: string | null;
  params?: Record<string, unknown>;
  timeout?: number;
  maxContentLength?: number;
  maxBodyLength?: number;
  /**
   * 429 retries for this request. Defaults to `RATE_LIMIT_MAX_RETRIES` (2).
   *
   * Pass 0 from handlers that await Trakt inline in an Express response: nginx
   * cuts /api/ requests at 30s, and a full retry budget can spend ~60s in
   * backoff, so the client gets a 504 while the backend keeps working on an
   * abandoned request. Background/scheduled work should keep the default.
   */
  retries?: number;
}

/**
 * GET a Trakt endpoint with identifying headers, timeout, and 429 retry.
 *
 * `url` may be a path (`/movies/trending`) or an absolute Trakt URL — both
 * work, since the instance carries `baseURL`. Prefer paths in new code.
 *
 * Throws the underlying `AxiosError` on failure, exactly as a raw `axios.get`
 * would, so existing `catch` blocks at call sites keep working unchanged.
 */
// Defaults to `any` rather than `unknown` to match `axios.get`'s own default,
// so call sites migrated mechanically from raw axios don't each need a type
// annotation. Prefer an explicit type parameter in new code.

export async function traktGet<T = any>(
  url: string,
  options: TraktGetOptions
): Promise<AxiosResponse<T>> {
  const { clientId, params, timeout, maxContentLength, maxBodyLength, retries } = options;
  const maxRetries = Math.max(0, retries ?? RATE_LIMIT_MAX_RETRIES);

  const config: AxiosRequestConfig = {
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': TRAKT_USER_AGENT,
      'trakt-api-version': '2',
      'trakt-api-key': clientId as string,
    },
    timeout: timeout ?? TRAKT_TIMEOUT_MS,
    ...(params !== undefined ? { params } : {}),
    ...(maxContentLength !== undefined ? { maxContentLength } : {}),
    ...(maxBodyLength !== undefined ? { maxBodyLength } : {}),
  };

  for (let attempt = 0; ; attempt++) {
    try {
      return await client.get<T>(url, config);
    } catch (error) {
      // Only rate limits are worth retrying. A 403 is an edge block and a 404
      // is an answer; retrying either just multiplies noise.
      if (!isTraktRateLimitError(error) || attempt >= maxRetries) {
        throw error;
      }

      const retryAfterSeconds = readNumericHeader(
        (error as { response?: { headers?: unknown } })?.response?.headers,
        'retry-after'
      );
      const requested = retryAfterSeconds !== null
        ? retryAfterSeconds * 1_000
        : RATE_LIMIT_BASE_BACKOFF_MS * Math.pow(2, attempt);

      // Floor as well as cap: a `Retry-After: 0` would otherwise fire
      // back-to-back requests during exactly the throttle this survives.
      const backoffMs = Math.min(
        Math.max(requested, RATE_LIMIT_BASE_BACKOFF_MS),
        RATE_LIMIT_MAX_BACKOFF_MS
      );

      logger.warn(
        `Trakt rate limited (429), retrying in ${backoffMs}ms ` +
        `(attempt ${attempt + 1}/${maxRetries})`
      );
      await sleep(backoffMs);
    }
  }
}
