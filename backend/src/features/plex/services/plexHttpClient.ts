// Shared HTTP client for all local Plex Media Server calls.
//
// Solves two problems:
//   1. Connection pooling — bare fetch() creates a new TCP socket per call,
//      exhausting ephemeral ports under load (batch watch-status).
//   2. Circuit breaker — trips after consecutive failures so callers fail
//      fast instead of amplifying a socket storm with retries.

import http from 'http';
import https from 'https';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('PlexHTTP');

// ─── Connection-pooled agents ────────────────────────────────────────────────

const httpAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 20,
  maxFreeSockets: 5,
  timeout: 60_000,
  scheduling: 'fifo',
});

const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 20,
  maxFreeSockets: 5,
  timeout: 60_000,
  scheduling: 'fifo',
});

// ─── Circuit breaker ─────────────────────────────────────────────────────────

// Trip fast: with a 3s availability-check timeout (see plexSearchService
// isMovieAvailable), two consecutive failures means ~6s of wall time before
// the breaker opens and parallel homepage shelves stop hanging on a dead
// Plex. Bumping this means longer hangs when Plex is unreachable.
const BREAKER_THRESHOLD = 2;
const BREAKER_RESET_MS = 30_000;

type BreakerState = 'closed' | 'open' | 'half-open';

let breakerState: BreakerState = 'closed';
let consecutiveFailures = 0;
let openedAt = 0;

function recordSuccess(): void {
  if (breakerState !== 'closed') {
    logger.info('Circuit breaker CLOSED — Plex connection recovered');
  }
  breakerState = 'closed';
  consecutiveFailures = 0;
}

function recordFailure(): void {
  consecutiveFailures++;
  if (consecutiveFailures >= BREAKER_THRESHOLD && breakerState === 'closed') {
    breakerState = 'open';
    openedAt = Date.now();
    logger.warn(
      `Circuit breaker OPEN after ${consecutiveFailures} consecutive failures — ` +
      `Plex calls will fail fast for ${BREAKER_RESET_MS / 1000}s`,
    );
  }
}

function shouldAllowRequest(): boolean {
  if (breakerState === 'closed') return true;

  if (breakerState === 'open' && Date.now() - openedAt >= BREAKER_RESET_MS) {
    // Transition to half-open and allow exactly one probe. Subsequent calls
    // see half-open and are rejected until the probe resolves.
    breakerState = 'half-open';
    logger.info('Circuit breaker HALF-OPEN — allowing probe request');
    return true;
  }

  // In half-open, only the initial probe (the call that flipped the state
  // above) gets through. Everyone else is rejected until the probe either
  // succeeds (→ closed) or fails (→ open again).
  return false;
}

// ─── plexFetch ───────────────────────────────────────────────────────────────

export class CircuitBreakerOpenError extends Error {
  constructor() {
    super('Plex circuit breaker is open — failing fast');
    this.name = 'CircuitBreakerOpenError';
  }
}

export interface PlexFetchInit {
  method?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  body?: string;
}

export async function plexFetch(
  url: string,
  init?: PlexFetchInit,
): Promise<Response> {
  if (!shouldAllowRequest()) {
    throw new CircuitBreakerOpenError();
  }

  try {
    const agent = url.startsWith('https://') ? httpsAgent : httpAgent;
    const response = await fetchWithAgent(url, agent, init);

    // Any HTTP response (even 4xx/5xx) means the TCP layer is healthy.
    recordSuccess();
    return response;
  } catch (err) {
    recordFailure();
    throw err;
  }
}

// ─── Internal: http.request wrapper returning a standard Response ─────────────

function fetchWithAgent(
  url: string,
  agent: http.Agent | https.Agent,
  init?: PlexFetchInit,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const requestFn = parsedUrl.protocol === 'https:' ? https.request : http.request;

    const options: http.RequestOptions = {
      // Set both `host` and `hostname` so agent.getName() (which only reads
      // `host`) returns the same key Node uses internally. Node mutates a
      // clone of these options inside ClientRequest, leaving our local copy
      // unchanged — without `host` here, our removeFromAgentQueue lookup
      // would resolve to "localhost:..." and miss the real queue.
      host: parsedUrl.hostname,
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
      path: parsedUrl.pathname + parsedUrl.search,
      method: init?.method ?? 'GET',
      headers: init?.headers,
      agent,
    };

    const req = requestFn(options, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        const headers = new Headers();
        for (const [key, value] of Object.entries(res.headers)) {
          if (value !== undefined) {
            const values = Array.isArray(value) ? value : [value];
            for (const v of values) headers.append(key, v);
          }
        }
        resolve(new Response(body, {
          status: res.statusCode ?? 500,
          statusText: res.statusMessage ?? '',
          headers,
        }));
      });
      res.on('error', reject);
    });

    req.on('error', reject);

    if (init?.signal) {
      if (init.signal.aborted) {
        removeFromAgentQueue(agent, options, req);
        req.destroy();
        reject(new DOMException('The operation was aborted.', 'AbortError'));
        return;
      }
      const onAbort = () => {
        // req.destroy() doesn't remove a still-queued ClientRequest from
        // agent.requests[name]. Under burst aborts (e.g. unreachable Plex
        // host → many parallel 12s timeouts), destroyed requests linger in
        // the queue; as the agent later creates fresh sockets to drain it,
        // each zombie is handed to a socket via setRequestSocket →
        // req.onSocket(socket), attaching an internal 'error' listener per
        // assignment. With ≥11 zombies hitting the same connecting socket
        // Node emits MaxListenersExceededWarning. Splice ourselves out
        // before destroying.
        removeFromAgentQueue(agent, options, req);
        req.destroy();
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      };
      init.signal.addEventListener('abort', onAbort, { once: true });
      req.on('close', () => init.signal!.removeEventListener('abort', onAbort));
    }

    if (init?.body) {
      req.write(init.body);
    }
    req.end();
  });
}

// ─── Agent queue cleanup ─────────────────────────────────────────────────────

// http.Agent doesn't unregister a ClientRequest from agent.requests[name] when
// req.destroy() is called while the request is still queued (no socket
// assigned yet). The zombie request stays in the queue and is later handed to
// a fresh socket via setRequestSocket → req.onSocket(socket), which attaches
// an 'error' listener per assignment. We splice the request out manually
// using the agent's own keying scheme.
function removeFromAgentQueue(
  agent: http.Agent | https.Agent,
  options: http.RequestOptions,
  req: http.ClientRequest,
): void {
  const queues = (agent as unknown as { requests: Record<string, http.ClientRequest[]> }).requests;
  if (!queues) return;
  const name = (agent as unknown as { getName(opts: http.RequestOptions): string }).getName(options);
  const queue = queues[name];
  if (!queue) return;
  const idx = queue.indexOf(req);
  if (idx >= 0) queue.splice(idx, 1);
  if (queue.length === 0) delete queues[name];
}

// ─── Diagnostics ─────────────────────────────────────────────────────────────

function sumQueueLengths(map: Record<string, unknown[]>): number {
  let total = 0;
  for (const arr of Object.values(map)) total += arr.length;
  return total;
}

export function getPlexHttpStats() {
  return {
    circuitBreaker: {
      state: breakerState,
      consecutiveFailures,
      openedAt: openedAt ? new Date(openedAt).toISOString() : null,
    },
    httpAgent: {
      freeSockets: Object.keys(httpAgent.freeSockets).length,
      sockets: Object.keys(httpAgent.sockets).length,
      requests: Object.keys(httpAgent.requests).length,
      pendingRequests: sumQueueLengths(
        httpAgent.requests as unknown as Record<string, unknown[]>,
      ),
    },
  };
}

function destroyAgents() {
  httpAgent.destroy();
  httpsAgent.destroy();
}

process.on('SIGTERM', destroyAgents);
process.on('SIGINT', destroyAgents);
