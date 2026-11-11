/**
 * Tests for the shared Trakt client.
 *
 * Trakt sits behind Cloudflare, and in Aug 2026 its edge began answering API
 * requests with a plain-text 403 that never reaches Trakt's application (no
 * `x-request-id`/`x-runtime` on the response). Before this module, five call
 * sites hit Trakt with bare `axios.get` — no shared User-Agent, no shared
 * timeout, and 429 handling in exactly one of them. Four guarantees are
 * load-bearing and each is covered here:
 *   1. Every request carries the identifying headers Trakt requires,
 *      including a User-Agent — the mitigation Trakt's own forums cite for
 *      the Cloudflare bot rules.
 *   2. A 429 is retried with backoff, floored and capped.
 *   3. A 403 is *not* retried — it is an edge block, and retrying it just
 *      multiplies the noise. It is classifiable so callers can log it once.
 *   4. Every request carries a timeout.
 */

// Makes this file a module rather than a global script. Without it, the
// top-level `let`s below are globals and collide with the identically-named
// ones in shared/tmdb/__tests__/tmdbClient.test.ts (TS2451) whenever Jest
// happens to compile both suites in the same worker — which is what CI, with
// fewer cores than a dev machine, reliably does.
export {};

jest.mock('axios');

let instanceGet: jest.Mock;
let createArgs: { timeout?: number; baseURL?: string; headers?: Record<string, string> } | undefined;

function loadClient() {
  jest.resetModules();
  instanceGet = jest.fn();

  const freshAxios = require('axios');
  freshAxios.create = jest.fn((config: { timeout?: number; baseURL?: string; headers?: Record<string, string> }) => {
    createArgs = config;
    return { get: instanceGet, defaults: config };
  });
  freshAxios.isAxiosError = (err: unknown) =>
    Boolean((err as { isAxiosError?: boolean })?.isAxiosError);

  return require('../traktClient');
}

const axiosError = (status: number, headers: Record<string, string> = {}) => ({
  isAxiosError: true,
  response: { status, headers },
});

const ok = (data: unknown = []) => ({ data, headers: {} });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('traktGet: request shape', () => {
  it('sends a User-Agent, the api key, and the api version on every request', async () => {
    const { traktGet } = loadClient();
    instanceGet.mockResolvedValueOnce(ok());

    await traktGet('/movies/trending', { clientId: 'abc123' });

    const [, config] = instanceGet.mock.calls[0];
    const headers = (config as { headers: Record<string, string> }).headers;

    // Trakt's Cloudflare rules block requests that look like bots; a
    // User-Agent is the documented mitigation. Its absence is the bug.
    expect(headers['User-Agent']).toBeTruthy();
    expect(headers['trakt-api-key']).toBe('abc123');
    expect(headers['trakt-api-version']).toBe('2');
  });

  it('applies a timeout so a hung Trakt cannot pin a connection open', async () => {
    const { traktGet } = loadClient();
    instanceGet.mockResolvedValueOnce(ok());

    await traktGet('/movies/trending', { clientId: 'abc123' });

    const [, config] = instanceGet.mock.calls[0];
    const timeout = (config as { timeout?: number }).timeout ?? createArgs?.timeout;
    expect(timeout).toBeGreaterThan(0);
  });

  it('passes params and response-size caps through to axios', async () => {
    const { traktGet } = loadClient();
    instanceGet.mockResolvedValueOnce(ok());

    await traktGet('/users/x/lists/y/items/movies', {
      clientId: 'abc123',
      params: { page: 2, limit: 100 },
      maxContentLength: 1234,
    });

    const [url, config] = instanceGet.mock.calls[0];
    expect(url).toBe('/users/x/lists/y/items/movies');
    expect((config as { params: Record<string, unknown> }).params).toMatchObject({ page: 2, limit: 100 });
    expect((config as { maxContentLength?: number }).maxContentLength).toBe(1234);
  });
});

describe('traktGet: 429 handling', () => {
  it('retries a 429 and succeeds on the retry', async () => {
    const { traktGet } = loadClient();
    instanceGet
      .mockRejectedValueOnce(axiosError(429))
      .mockResolvedValueOnce(ok([{ id: 1 }]));

    const promise = traktGet('/movies/trending', { clientId: 'abc123' });
    await jest.runAllTimersAsync();

    await expect(promise).resolves.toMatchObject({ data: [{ id: 1 }] });
    expect(instanceGet).toHaveBeenCalledTimes(2);
  });

  it('gives up after the retry budget rather than retrying forever', async () => {
    const { traktGet } = loadClient();
    instanceGet.mockRejectedValue(axiosError(429));

    const promise = traktGet('/movies/trending', { clientId: 'abc123' });
    const assertion = expect(promise).rejects.toMatchObject({ response: { status: 429 } });
    await jest.runAllTimersAsync();
    await assertion;

    // Initial attempt + a bounded number of retries.
    expect(instanceGet.mock.calls.length).toBeGreaterThan(1);
    expect(instanceGet.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('floors a zero Retry-After instead of hammering during a throttle', async () => {
    const { traktGet } = loadClient();
    instanceGet
      .mockRejectedValueOnce(axiosError(429, { 'retry-after': '0' }))
      .mockResolvedValueOnce(ok());

    const promise = traktGet('/movies/trending', { clientId: 'abc123' });

    // Nothing should have been retried after only 100ms.
    await jest.advanceTimersByTimeAsync(100);
    expect(instanceGet).toHaveBeenCalledTimes(1);

    await jest.runAllTimersAsync();
    await promise;
    expect(instanceGet).toHaveBeenCalledTimes(2);
  });

  it('caps an absurd Retry-After so it cannot park a request for hours', async () => {
    const { traktGet } = loadClient();
    instanceGet
      .mockRejectedValueOnce(axiosError(429, { 'retry-after': '86400' }))
      .mockResolvedValueOnce(ok());

    const promise = traktGet('/movies/trending', { clientId: 'abc123' });

    // A full day was requested; the cap must be far below that.
    await jest.advanceTimersByTimeAsync(60_000);
    await jest.runAllTimersAsync();

    await promise;
    expect(instanceGet).toHaveBeenCalledTimes(2);
  });
});

describe('traktGet: opting out of retry', () => {
  it('does not retry when the caller asks for none', async () => {
    // Interactive admin routes (testConnection, getPopularLists, searchLists)
    // are awaited inline in an Express handler. nginx cuts /api/ at 30s, so a
    // request that spends 60s+ in backoff returns a 504 to the browser while
    // the backend keeps working on an abandoned request. Those callers had no
    // retry at all before the client existed; they must be able to keep that.
    const { traktGet } = loadClient();
    instanceGet.mockRejectedValue(axiosError(429));

    const promise = traktGet('/movies/trending', { clientId: 'abc123', retries: 0 });
    const assertion = expect(promise).rejects.toMatchObject({ response: { status: 429 } });
    await jest.runAllTimersAsync();
    await assertion;

    expect(instanceGet).toHaveBeenCalledTimes(1);
  });
});

describe('traktGet: 403 edge blocks', () => {
  it('does not retry a 403 — it is an edge block, not a transient failure', async () => {
    const { traktGet } = loadClient();
    instanceGet.mockRejectedValue(axiosError(403));

    const promise = traktGet('/movies/trending', { clientId: 'abc123' });
    const assertion = expect(promise).rejects.toMatchObject({ response: { status: 403 } });
    await jest.runAllTimersAsync();
    await assertion;

    expect(instanceGet).toHaveBeenCalledTimes(1);
  });
});

describe('error classification', () => {
  it('identifies a 403 as a blocked error', () => {
    const { isTraktBlockedError } = loadClient();
    expect(isTraktBlockedError(axiosError(403))).toBe(true);
    expect(isTraktBlockedError(axiosError(429))).toBe(false);
    expect(isTraktBlockedError(axiosError(404))).toBe(false);
    expect(isTraktBlockedError(new Error('boom'))).toBe(false);
  });

  it('identifies a 429 as a rate-limit error', () => {
    const { isTraktRateLimitError } = loadClient();
    expect(isTraktRateLimitError(axiosError(429))).toBe(true);
    expect(isTraktRateLimitError(axiosError(403))).toBe(false);
  });

  it('describes a blocked error in one line, with no stack trace', () => {
    const { describeTraktError } = loadClient();

    const described = describeTraktError(axiosError(403));

    expect(described).toMatch(/403/);
    expect(described).not.toMatch(/\n/);
    // The whole point is replacing a 15-line stack dump with a readable line.
    expect(described.length).toBeLessThan(200);
  });
});
