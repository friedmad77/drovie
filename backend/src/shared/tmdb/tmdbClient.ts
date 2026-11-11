/**
 * Shared TMDB HTTP client.
 *
 * Every outbound TMDB request in this backend should go through here.
 *
 * ## Why this exists
 *
 * TMDB throttles per-IP. Before this module, ~18 files called `axios.get`
 * against TMDB directly with no shared limiter, no timeout (`timeout: 0`),
 * and no 429 handling. A single homepage render fans out across several
 * shelf endpoints at once, each of which mapped over its items with an
 * unbounded `Promise.all` — hundreds of concurrent requests from one page
 * load. TMDB answered with 429s, which propagated uncaught and surfaced to
 * users as HTTP 500s.
 *
 * Three guarantees, all covered by `__tests__/tmdbClient.test.ts`:
 *
 * 1. **Global concurrency cap.** A process-wide semaphore bounds in-flight
 *    TMDB requests regardless of how many callers fan out. This is the real
 *    gate — per-route concurrency limits are defense in depth, not the
 *    primary control.
 * 2. **429 retry with backoff.** Rate limits are transient by definition, so
 *    they are retried (honoring `Retry-After` when present) rather than
 *    failing the request. Other 4xx are *not* retried — a 404 is an answer.
 * 3. **A real timeout.** Without one, a throttled TMDB accumulates open
 *    sockets and makes the burst worse instead of shedding it.
 *
 * ## Note on queue position
 *
 * The semaphore is acquired once per logical request and held across
 * retries. Releasing it between attempts would let a retrying request lose
 * its place to a fresh one, which under sustained throttling starves the
 * oldest requests first — the opposite of what you want.
 */

import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { createServiceLogger } from '../../utils/logger';
import { applyTmdbAcceptEncodingFix } from '../utils/axiosGzipFix';

const logger = createServiceLogger('TMDBClient');

export const TMDB_BASE_URL = 'https://api.themoviedb.org/3';

/**
 * Parse a positive-integer env knob, falling back on anything unusable.
 *
 * `Number(process.env.X ?? default)` is not safe here: `??` only guards
 * undefined/null, so a blank `TMDB_MAX_CONCURRENCY=` line in .env yields 0 and
 * a typo yields NaN. Either makes the semaphore's `activeRequests < cap` test
 * permanently false, so every caller parks in `waiters` and nothing ever
 * releases a slot — a silent, process-wide, permanent hang of all TMDB
 * traffic. The same slip on the timeout would restore `timeout: 0`, deleting
 * the very guarantee this module exists to add.
 */
function positiveIntFromEnv(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/**
 * Maximum simultaneous in-flight requests to TMDB across the whole process.
 *
 * TMDB's documented guidance is ~50 requests/second. At a typical ~200ms
 * response time, 8 slots is roughly 40 req/s — close to that ceiling, not
 * comfortably under it. The headroom in practice comes from this change also
 * halving request volume (`append_to_response`) and from per-route caps, not
 * from this number. Raise it only with evidence, not on the assumption that
 * there is slack here.
 */
export const TMDB_MAX_CONCURRENCY = positiveIntFromEnv(
  process.env.TMDB_MAX_CONCURRENCY,
  8
);

/** Per-request timeout. TMDB is normally sub-second; 10s is generous. */
const TMDB_TIMEOUT_MS = positiveIntFromEnv(process.env.TMDB_TIMEOUT_MS, 10_000);

/** Backoff schedule for 429 responses. Length = number of retries. */
const RETRY_DELAYS_MS = [500, 1_000, 2_000];

/** Cap on how long a `Retry-After` header may park a request. */
const MAX_RETRY_AFTER_MS = 10_000;

const client: AxiosInstance = axios.create({
  baseURL: TMDB_BASE_URL,
  timeout: TMDB_TIMEOUT_MS,
});

// `installTmdbAcceptEncodingFix` registers on the *default* axios instance,
// which this one does not inherit from. Without re-registering here, every
// call migrated onto this client would silently lose the CloudFront
// truncated-gzip workaround and start seeing corrupted response bodies
// (undefined `show.name` / `show.seasons`). See axiosGzipFix.ts.
client.interceptors.request.use(applyTmdbAcceptEncodingFix);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Strip any query string before a URL reaches a log line. TMDB paths carry no
 * secrets; query strings may carry `api_key`.
 */
function redactUrl(url: string): string {
  const q = url.indexOf('?');
  return q === -1 ? url : `${url.slice(0, q)}?[REDACTED]`;
}

/** True when the error is a TMDB rate-limit (HTTP 429) response. */
export function isRateLimitError(error: unknown): boolean {
  return (
    axios.isAxiosError(error) && error.response?.status === 429
  );
}

/**
 * Parse `Retry-After` (delta-seconds form) into milliseconds.
 * Returns null when absent or unparseable, so the caller falls back to the
 * fixed backoff schedule.
 */
function parseRetryAfter(error: unknown): number | null {
  if (!axios.isAxiosError(error)) return null;
  const raw = error.response?.headers?.['retry-after'];
  if (raw == null) return null;

  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return null;

  return Math.min(seconds * 1_000, MAX_RETRY_AFTER_MS);
}

// --- Global concurrency semaphore -----------------------------------------

let activeRequests = 0;
const waiters: Array<() => void> = [];

async function acquireSlot(): Promise<void> {
  if (activeRequests < TMDB_MAX_CONCURRENCY) {
    activeRequests++;
    return;
  }
  // The slot is handed over already-counted by releaseSlot, so a woken waiter
  // must NOT increment again.
  await new Promise<void>((resolve) => waiters.push(resolve));
}

function releaseSlot(): void {
  // Hand the slot directly to the next waiter rather than decrementing and
  // letting it re-increment. Decrement-then-wake leaves a window in which a
  // fresh caller sees the lowered count, passes the cap check, and takes a
  // slot the waiter was already promised — so both run and in-flight
  // concurrency exceeds the cap. Handing off keeps `activeRequests` a true
  // ceiling, which is this module's primary guarantee.
  const next = waiters.shift();
  if (next) {
    next();
    return;
  }
  activeRequests--;
}

/** Current limiter state. Exposed for health/debug endpoints and tests. */
export function getTMDBClientStats(): {
  activeRequests: number;
  queuedRequests: number;
  maxConcurrency: number;
} {
  return {
    activeRequests,
    queuedRequests: waiters.length,
    maxConcurrency: TMDB_MAX_CONCURRENCY,
  };
}

// --- Public API ------------------------------------------------------------

/**
 * GET a TMDB endpoint through the shared limiter, with timeout and 429 retry.
 *
 * `url` may be a path (`/movie/238`) or an absolute TMDB URL — both work,
 * since the instance carries `baseURL`. Prefer paths in new code.
 *
 * Throws the underlying `AxiosError` on failure, exactly as a raw
 * `axios.get` would, so existing `catch` blocks and `axios.isAxiosError`
 * checks at call sites keep working unchanged.
 */
// Defaults to `any` rather than `unknown` to match `axios.get`'s own default.
// Call sites were migrated mechanically from raw axios; a stricter default
// would have forced a type annotation onto every one of them, turning a
// transport change into a sweeping and risky typing change. Prefer passing
// an explicit type parameter in new code.
 
export async function tmdbGet<T = any>(
  url: string,
  config?: AxiosRequestConfig
): Promise<AxiosResponse<T>> {
  await acquireSlot();
  try {
    let lastError: unknown;

    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      try {
        return await client.get<T>(url, config);
      } catch (error) {
        lastError = error;

        // Only rate limits are worth retrying. A 404 is a real answer, and
        // retrying 5xx here would multiply load during a TMDB outage.
        if (!isRateLimitError(error) || attempt === RETRY_DELAYS_MS.length) {
          throw error;
        }

        const waitMs = parseRetryAfter(error) ?? RETRY_DELAYS_MS[attempt];
        // Log the path only. A caller that puts `api_key` in the URL string
        // instead of `params` would otherwise leak the key to stdout and to
        // Sentry (logger.warn forwards there) on exactly the throttle this
        // module exists to handle — which is how it happened once already.
        logger.warn(
          `TMDB 429 for ${redactUrl(url)} — retrying in ${waitMs}ms (attempt ${attempt + 1}/${RETRY_DELAYS_MS.length})`
        );
        await sleep(waitMs);
      }
    }

    throw lastError;
  } finally {
    releaseSlot();
  }
}
