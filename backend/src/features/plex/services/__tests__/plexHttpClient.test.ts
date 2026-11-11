/// <reference types="jest" />

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    status: jest.fn(),
    success: jest.fn(),
    batch: jest.fn(),
    serviceDebug: jest.fn(),
  }),
}));

import http from 'http';
import net from 'net';

// Reproduction of the user-reported bug: when the Plex host is unreachable
// (e.g. dev backend disconnected from Plex's network), the homepage's
// parallel isMovieAvailable calls all hit AbortSignal.timeout simultaneously
// and Node emits:
//   MaxListenersExceededWarning: 11 error listeners added to [Socket]
//
// Root cause (verified by tracing _http_agent.js):
//   1. 50 parallel plexFetch calls → 20 take stub sockets, 30 queue in
//      agent.requests[name].
//   2. All 50 fire onAbort → req.destroy().
//   3. req.destroy() does NOT remove a queued ClientRequest from
//      agent.requests[name]. The destroyed requests stay queued.
//   4. As live sockets fail/teardown, agent.removeSocket creates fresh
//      sockets to drain the queue. Each new socket emits 'free' which
//      triggers agent.on('free') → shift queue → setRequestSocket →
//      req.onSocket(socket), attaching an internal 'error' listener.
//   5. The same socket receives multiple onSocket() calls in the cascade,
//      pushing its 'error' listener count past 10.
//
// Fix: in the onAbort handler, splice the request out of
// agent.requests[name] BEFORE calling req.destroy(). With nothing in the
// queue, the post-destroy cascade has no zombies to assign.
//
// We use a stub createConnection that returns a Socket which never resolves
// the TCP connect — exactly simulating an unreachable host. We assert on
// listener counts directly because Jest swallows process 'warning' events.
let peakSocketErrorListeners = 0;
let socketsCreated = 0;
const origCreateConnection = http.Agent.prototype.createConnection;

http.Agent.prototype.createConnection = function (
  this: http.Agent,
  options: net.NetConnectOpts,
  cb?: (err: Error | null, sock?: net.Socket) => void,
): net.Socket {
  socketsCreated++;
  // Build a real net.Socket initiating a real connect, but to an unroutable
  // address so it never resolves. This keeps the agent's machinery
  // realistic (the socket emits 'free', 'close' etc. via Node internals,
  // not our shim). When req.destroy() fires the socket is properly closed.
  // 10.255.255.1 is RFC 1918 private space; unless the test host has a
  // route there, TCP SYN packets get no response and the socket stays in
  // SYN_SENT until our AbortSignal fires. This exactly mirrors the user's
  // reported scenario (backend can't reach Plex host).
  const sock = net.connect({ ...options, host: '10.255.255.1', port: 32400 });
  // Suppress ECONNREFUSED so the test process doesn't bail.
  sock.on('error', () => {});
  sock.on('newListener', (event: string | symbol) => {
    if (event === 'error') {
      const count = sock.listenerCount('error') + 1;
      if (count > peakSocketErrorListeners) peakSocketErrorListeners = count;
    }
  });
  if (cb) cb(null, sock);
  return sock;
} as typeof http.Agent.prototype.createConnection;

// Import AFTER patching so the module's agents see the stubbed connection.
import { plexFetch } from '../plexHttpClient';

afterAll(() => {
  http.Agent.prototype.createConnection = origCreateConnection;
});

describe('plexFetch — listener bound under burst aborts (unreachable host)', () => {
  it('does not accumulate >10 error listeners on any socket when many parallel requests abort', async () => {
    peakSocketErrorListeners = 0;
    socketsCreated = 0;

    const N = 50;
    const results = await Promise.allSettled(
      Array.from({ length: N }, (_, i) =>
        plexFetch(`http://stub-unreachable.invalid/${i}`, {
          signal: AbortSignal.timeout(200),
        }),
      ),
    );

    const settled = results.filter((r) => r.status === 'rejected');
    expect(settled).toHaveLength(N);

    // Allow the post-abort zombie-reassignment cascade to flush. Without
    // the fix, the agent keeps draining its queue across multiple ticks,
    // stacking listeners on a single connecting socket.
    await new Promise((r) => setTimeout(r, 500));

    // Sanity: our patched createConnection ran for the module's agent.
    expect(socketsCreated).toBeGreaterThan(0);

    // EventEmitter.defaultMaxListeners is 10. With the bug present the
    // peak typically lands at 11–20; with the fix it stays at 1–2.
    expect(peakSocketErrorListeners).toBeLessThanOrEqual(10);
  }, 10_000);
});
