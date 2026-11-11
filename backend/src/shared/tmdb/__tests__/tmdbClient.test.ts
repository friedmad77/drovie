/**
 * Tests for the shared TMDB client.
 *
 * The client exists to stop the backend from self-inflicting HTTP 429s on
 * TMDB. Three guarantees are load-bearing and each is covered here:
 *   1. Total in-flight TMDB requests never exceed the configured cap, no
 *      matter how many callers fan out at once.
 *   2. A 429 is retried with backoff rather than surfacing as a 500.
 *   3. Every request carries a timeout, so a throttled TMDB sheds load
 *      instead of accumulating open sockets.
 */

jest.mock('axios');

// The client builds its own axios instance at import time, and each
// loadClient() call resets the module registry so the semaphore starts
// clean. That means axios must be re-required and re-stubbed *after* the
// reset — a stub captured before it would belong to a stale module copy.
let instanceGet: jest.Mock;
let createArgs: { timeout?: number } | undefined;
let registeredInterceptors: Array<(c: unknown) => unknown>;

function loadClient() {
  jest.resetModules();
  instanceGet = jest.fn();
  registeredInterceptors = [];

   
  const freshAxios = require('axios');
  freshAxios.create = jest.fn((config: { timeout?: number }) => {
    createArgs = config;
    return {
      get: instanceGet,
      defaults: config,
      interceptors: {
        request: {
          use: (fn: (c: unknown) => unknown) => registeredInterceptors.push(fn),
        },
      },
    };
  });
  freshAxios.isAxiosError = (err: unknown) =>
    Boolean((err as { isAxiosError?: boolean })?.isAxiosError);

   
  return require('../tmdbClient');
}

function axiosError(status: number, headers: Record<string, string> = {}) {
  return {
    isAxiosError: true,
    response: { status, headers },
    message: `Request failed with status code ${status}`,
  };
}

describe('tmdbGet', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('creates its axios instance with a non-zero timeout', () => {
    loadClient();
    expect(createArgs?.timeout).toBeGreaterThan(0);
  });

  // Regression guard: `Number('')` is 0 and `Number('eight')` is NaN. Either
  // would make the semaphore's cap check permanently false and hang every
  // TMDB request in the process, forever, with no error. A blank line in
  // .env.prod is enough to trigger it.
  describe.each([
    ['blank', ''],
    ['non-numeric', 'eight'],
    ['zero', '0'],
    ['negative', '-4'],
  ])('with a %s TMDB_MAX_CONCURRENCY', (_label, value) => {
    const original = process.env.TMDB_MAX_CONCURRENCY;
    afterEach(() => {
      if (original === undefined) delete process.env.TMDB_MAX_CONCURRENCY;
      else process.env.TMDB_MAX_CONCURRENCY = original;
    });

    it('falls back to a usable positive cap and still serves requests', async () => {
      process.env.TMDB_MAX_CONCURRENCY = value;
      const { tmdbGet, TMDB_MAX_CONCURRENCY } = loadClient();
      expect(TMDB_MAX_CONCURRENCY).toBeGreaterThan(0);

      instanceGet.mockResolvedValue({ data: { ok: true } });
      await expect(tmdbGet('/movie/238')).resolves.toEqual({ data: { ok: true } });
    });
  });

  it('falls back to a non-zero timeout when TMDB_TIMEOUT_MS is unusable', () => {
    const original = process.env.TMDB_TIMEOUT_MS;
    process.env.TMDB_TIMEOUT_MS = '';
    try {
      loadClient();
      expect(createArgs?.timeout).toBeGreaterThan(0);
    } finally {
      if (original === undefined) delete process.env.TMDB_TIMEOUT_MS;
      else process.env.TMDB_TIMEOUT_MS = original;
    }
  });

  // Regression guard: the CloudFront truncated-gzip workaround is installed on
  // the *default* axios instance, which this client does not inherit from.
  // Losing it here would silently corrupt TMDB response bodies.
  it('installs the TMDB Accept-Encoding fix on its own instance', () => {
    loadClient();
    expect(registeredInterceptors).toHaveLength(1);

    const config = {
      url: 'https://api.themoviedb.org/3/tv/1399',
      headers: {} as Record<string, unknown>,
    };
    registeredInterceptors[0](config);
    expect(config.headers['Accept-Encoding']).toBe('identity');
  });

  // Regression guard: a call site that puts api_key in the URL string rather
  // than `params` must not leak it through the 429 log line, which is
  // forwarded to Sentry.
  it('strips the query string from the URL it logs on a 429', async () => {
    const warn = jest.fn();
    jest.doMock('../../../utils/logger', () => ({
      createServiceLogger: () => ({
        info: jest.fn(), warn, error: jest.fn(), debug: jest.fn(),
      }),
    }));
    const { tmdbGet } = loadClient();
    instanceGet
      .mockRejectedValueOnce(axiosError(429))
      .mockResolvedValueOnce({ data: {} });

    const promise = tmdbGet('/tv/1399/content_ratings?api_key=SUPERSECRET');
    await jest.runAllTimersAsync();
    await promise;

    expect(warn).toHaveBeenCalledTimes(1);
    const logged = warn.mock.calls[0][0] as string;
    expect(logged).not.toContain('SUPERSECRET');
    expect(logged).toContain('/tv/1399/content_ratings');
    jest.dontMock('../../../utils/logger');
  });

  it('returns the response on success', async () => {
    const { tmdbGet } = loadClient();
    instanceGet.mockResolvedValue({ data: { id: 238 } });

    await expect(tmdbGet('/movie/238')).resolves.toEqual({ data: { id: 238 } });
    expect(instanceGet).toHaveBeenCalledTimes(1);
  });

  it('retries a 429 and succeeds on the retry', async () => {
    const { tmdbGet } = loadClient();
    instanceGet
      .mockRejectedValueOnce(axiosError(429))
      .mockResolvedValueOnce({ data: { id: 238 } });

    const promise = tmdbGet('/movie/238');
    await jest.runAllTimersAsync();

    await expect(promise).resolves.toEqual({ data: { id: 238 } });
    expect(instanceGet).toHaveBeenCalledTimes(2);
  });

  it('honors Retry-After when TMDB supplies it', async () => {
    const { tmdbGet } = loadClient();
    instanceGet
      .mockRejectedValueOnce(axiosError(429, { 'retry-after': '2' }))
      .mockResolvedValueOnce({ data: {} });

    const promise = tmdbGet('/movie/238');

    // Should still be waiting well before the 2s Retry-After elapses.
    await jest.advanceTimersByTimeAsync(500);
    expect(instanceGet).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(2000);
    await promise;
    expect(instanceGet).toHaveBeenCalledTimes(2);
  });

  it('gives up after the retry budget and throws the original error', async () => {
    const { tmdbGet } = loadClient();
    instanceGet.mockRejectedValue(axiosError(429));

    const promise = tmdbGet('/movie/238');
    const assertion = expect(promise).rejects.toMatchObject({
      response: { status: 429 },
    });
    await jest.runAllTimersAsync();
    await assertion;

    // Initial attempt + bounded retries, not unbounded.
    expect(instanceGet.mock.calls.length).toBeGreaterThan(1);
    expect(instanceGet.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it('does not retry a 404', async () => {
    const { tmdbGet } = loadClient();
    instanceGet.mockRejectedValue(axiosError(404));

    const promise = tmdbGet('/movie/999999999');
    const assertion = expect(promise).rejects.toMatchObject({
      response: { status: 404 },
    });
    await jest.runAllTimersAsync();
    await assertion;

    expect(instanceGet).toHaveBeenCalledTimes(1);
  });

  it('never exceeds the concurrency cap even under a large fan-out', async () => {
    const { tmdbGet, TMDB_MAX_CONCURRENCY } = loadClient();

    let inFlight = 0;
    let peak = 0;
    const resolvers: Array<() => void> = [];

    instanceGet.mockImplementation(() => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      return new Promise((resolve) => {
        resolvers.push(() => {
          inFlight--;
          resolve({ data: {} });
        });
      });
    });

    // Fan out far more requests than the cap, like a homepage render does.
    const all = Promise.all(
      Array.from({ length: 50 }, (_, i) => tmdbGet(`/movie/${i}`))
    );

    // Drain: repeatedly release whatever is in flight.
    for (let i = 0; i < 60; i++) {
      await Promise.resolve();
      while (resolvers.length > 0) {
        resolvers.shift()!();
        await Promise.resolve();
      }
    }

    await all;

    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(TMDB_MAX_CONCURRENCY);
  });

  it('releases its concurrency slot when a request fails', async () => {
    const { tmdbGet, TMDB_MAX_CONCURRENCY } = loadClient();
    instanceGet.mockRejectedValue(axiosError(404));

    // More failures than the cap; if slots leaked, this would deadlock.
    const promises = Array.from({ length: TMDB_MAX_CONCURRENCY * 3 }, (_, i) =>
      tmdbGet(`/movie/${i}`).catch(() => 'failed')
    );
    await jest.runAllTimersAsync();

    await expect(Promise.all(promises)).resolves.toEqual(
      Array(TMDB_MAX_CONCURRENCY * 3).fill('failed')
    );
  });
});

describe('isRateLimitError', () => {
  it('identifies a 429 axios error', () => {
    const { isRateLimitError } = loadClient();
    expect(isRateLimitError(axiosError(429))).toBe(true);
  });

  it('rejects other statuses and non-axios errors', () => {
    const { isRateLimitError } = loadClient();
    expect(isRateLimitError(axiosError(500))).toBe(false);
    expect(isRateLimitError(new Error('boom'))).toBe(false);
  });
});
