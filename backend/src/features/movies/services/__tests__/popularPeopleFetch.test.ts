/**
 * Orchestration tests for `getQualityPopularPeople`.
 *
 * The pure predicates are covered in popularPeopleQuality.test.ts. This file
 * covers what that one cannot: the parallel TMDB window, the partial- vs
 * total-failure split, and — the reason it exists — the cache-write gate. A
 * partially-failed window used to be written to the page-1 cache, pinning a
 * short shelf for the full TTL after a single transient TMDB hiccup.
 */

import { getQualityPopularPeople, PopularPersonTMDB } from '../popularPeopleService';
import { POPULAR_PEOPLE_CACHE_KEY } from '../../../../shared/cache/cacheKeys';
import { tmdbGet } from '../../../../shared/tmdb/tmdbClient';
import configHelper from '../../../../shared/utils/configHelper';
import movieCacheService from '../movieCacheService';

jest.mock('../../../../shared/tmdb/tmdbClient');
// Capture what this service hands the logger. See the "never hands the logger a
// raw error" test for why this is asserted here rather than on the Sentry sink.
//
// createServiceLogger is a plain arrow returning a STABLE object, not a jest.fn:
// the service binds its logger at module load (before any beforeEach), so a
// mockReturnValue would be wiped by jest.config's resetMocks and the service
// would be left holding undefined. The inner jest.fn()s still get their calls
// cleared per test, which is all we need.
jest.mock('../../../../utils/logger', () => {
  const fake = {
    warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  };
  // Exposed so the test can reach the same instance the service holds —
  // jest.mock is hoisted above any `const`, so the spy cannot be declared
  // outside and referenced in here.
  return { __esModule: true, createServiceLogger: () => fake, __fake: fake };
});
jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: {
    getTmdbApiKey: jest.fn(),
    getMinForeignVoteCount: jest.fn(),
    getMinForeignTvVoteCount: jest.fn(),
  },
  DEFAULT_MIN_FOREIGN_VOTE_COUNT: 1000,
  DEFAULT_MIN_FOREIGN_TV_VOTE_COUNT: 200,
}));

const mockTmdbGet = tmdbGet as jest.MockedFunction<typeof tmdbGet>;
const mockConfig = configHelper as jest.Mocked<typeof configHelper>;
const mockLoggerWarn = (
  jest.requireMock('../../../../utils/logger') as { __fake: { warn: jest.Mock } }
).__fake.warn;


// apiCacheService is a live singleton (not a module mock), so spy on the
// instance. The service under test holds the same object reference.
let getCachedResponse: jest.SpyInstance;
let setCachedResponse: jest.SpyInstance;

/**
 * A person who passes every arm of the quality + notability filter. Carries
 * POPULAR_PEOPLE_MIN_NOTABLE_CREDITS qualifying credits — the gate requires
 * more than one, so a single-credit fixture would be filtered out and these
 * orchestration tests would be asserting on an empty shelf.
 */
const person = (id: number): PopularPersonTMDB => ({
  id,
  name: `Person ${id}`,
  profile_path: `/p${id}.jpg`,
  known_for_department: 'Acting',
  known_for: [
    {
      id: id * 100,
      title: `Film ${id}`,
      media_type: 'movie',
      original_language: 'en',
      vote_count: 5000,
    },
    {
      id: id * 100 + 1,
      title: `Film ${id} II`,
      media_type: 'movie',
      original_language: 'en',
      vote_count: 4000,
    },
  ],
});

/** A TMDB /person/popular page carrying `count` qualifying people. */
const page = (start: number, count: number) => ({
  data: { results: Array.from({ length: count }, (_, i) => person(start + i)) },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockConfig.getTmdbApiKey.mockResolvedValue('test-key');
  mockConfig.getMinForeignVoteCount.mockResolvedValue(1000);
  mockConfig.getMinForeignTvVoteCount.mockResolvedValue(200);
  getCachedResponse = jest
    .spyOn(movieCacheService.apiCacheService, 'getCachedResponse')
    .mockResolvedValue(null);
  setCachedResponse = jest
    .spyOn(movieCacheService.apiCacheService, 'setCachedResponse')
    .mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('getQualityPopularPeople — window fetch', () => {
  it('fetches the whole 5-page window in one round and dedupes across pages', async () => {
    // Pages 1 and 2 overlap on ids 1-3; the shelf must not repeat them.
    mockTmdbGet
      .mockResolvedValueOnce(page(1, 3) as never)
      .mockResolvedValueOnce(page(1, 3) as never)
      .mockResolvedValueOnce(page(4, 2) as never)
      .mockResolvedValueOnce({ data: { results: [] } } as never)
      .mockResolvedValueOnce({ data: { results: [] } } as never);

    const people = await getQualityPopularPeople();

    expect(mockTmdbGet).toHaveBeenCalledTimes(5);
    expect(people.map((p) => p.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it('maps logical page N to its own non-overlapping TMDB window', async () => {
    mockTmdbGet.mockResolvedValue({ data: { results: [] } } as never);

    await getQualityPopularPeople({ page: 3 });

    const requestedPages = mockTmdbGet.mock.calls.map((c) => (c[1] as never as {
      params: { page: number };
    }).params.page);
    expect(requestedPages).toEqual([11, 12, 13, 14, 15]);
  });

  it('never sends the api_key in the request path', async () => {
    mockTmdbGet.mockResolvedValue({ data: { results: [] } } as never);

    await getQualityPopularPeople();

    for (const call of mockTmdbGet.mock.calls) {
      expect(call[0]).toBe('/person/popular');
      expect(String(call[0])).not.toContain('api_key');
    }
  });
});

describe('getQualityPopularPeople — failure handling', () => {
  it('rethrows when every page in the window fails', async () => {
    // The route maps this onto handleExternalAPIError, which is what turns a
    // TMDB 429 into a 429 with Retry-After instead of a blank 200 shelf.
    const boom = Object.assign(new Error('rate limited'), {
      isAxiosError: true,
      response: { status: 429 },
    });
    mockTmdbGet.mockRejectedValue(boom);

    await expect(getQualityPopularPeople()).rejects.toBe(boom);
    expect(setCachedResponse).not.toHaveBeenCalled();
  });

  it('prefers a response-bearing error over a bare transport failure', async () => {
    // The middle arm of the rethrow preference, and the one that decides
    // 503-vs-500 for the client: no 429 anywhere, but a 503 sitting behind a
    // timeout at index 0. handleExternalAPIError maps a response-bearing 5xx to
    // 503 and a bare ECONNABORTED to 500.
    const timeout = Object.assign(new Error('timeout of 10000ms exceeded'), {
      isAxiosError: true,
      code: 'ECONNABORTED',
    });
    const upstream503 = Object.assign(new Error('Request failed with status code 503'), {
      isAxiosError: true,
      response: { status: 503 },
    });
    mockTmdbGet
      .mockRejectedValueOnce(timeout)
      .mockRejectedValueOnce(timeout)
      .mockRejectedValueOnce(upstream503)
      .mockRejectedValueOnce(timeout)
      .mockRejectedValueOnce(timeout);

    await expect(getQualityPopularPeople()).rejects.toBe(upstream503);
  });

  it('rethrows the 429 when the window fails heterogeneously', async () => {
    // The window does not fail uniformly: under throttling one page can time
    // out while its siblings return 429. A timeout matches no branch in
    // handleExternalAPIError and degrades to a bare 500 with no Retry-After, so
    // rethrowing whichever rejection sits at index 0 would strip the backoff
    // signal exactly when the client most needs it.
    const timeout = Object.assign(new Error('timeout of 10000ms exceeded'), {
      isAxiosError: true,
      code: 'ECONNABORTED',
    });
    const throttled = Object.assign(new Error('Request failed with status code 429'), {
      isAxiosError: true,
      response: { status: 429, headers: { 'retry-after': '9' } },
    });
    mockTmdbGet
      .mockRejectedValueOnce(timeout)
      .mockRejectedValueOnce(throttled)
      .mockRejectedValueOnce(timeout)
      .mockRejectedValueOnce(timeout)
      .mockRejectedValueOnce(timeout);

    await expect(getQualityPopularPeople()).rejects.toBe(throttled);
  });

  it('falls back to the first rejection when none carry a response', async () => {
    // Nothing to prefer: no 429, no response-bearing error. The first reason is
    // as good as any, and must still surface rather than being swallowed.
    const first = new Error('socket hang up');
    mockTmdbGet.mockRejectedValueOnce(first).mockRejectedValue(new Error('later'));

    await expect(getQualityPopularPeople()).rejects.toBe(first);
  });

  it('degrades to a short shelf when only some pages fail', async () => {
    mockTmdbGet
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(page(1, 4) as never)
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'));

    const people = await getQualityPopularPeople();

    expect(people).toHaveLength(4);
  });

  it('does NOT cache a partially-failed window', async () => {
    // Regression guard: caching a degraded result pinned a short shelf for the
    // whole TTL (24h) after one transient TMDB hiccup.
    mockTmdbGet
      .mockResolvedValueOnce(page(1, 4) as never)
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'));

    const people = await getQualityPopularPeople();

    expect(people).toHaveLength(4);
    expect(setCachedResponse).not.toHaveBeenCalled();
  });

  it('never hands the logger a raw error object', async () => {
    // Defense in depth, asserted LOCALLY on purpose.
    //
    // The leak this guards (an AxiosError's `request._header` carries the full
    // request line including api_key, and the Sentry copy of a log arg used to
    // be built from the raw args) is now fixed centrally in utils/logger.ts,
    // with its own regression test at utils/__tests__/loggerSentryLeak.test.ts.
    // That means asserting on the Sentry payload from HERE is vacuous — it
    // passes even if this service goes back to `logger.warn(msg, err)`,
    // because the logger sanitizes it. Verified, not assumed.
    //
    // So this asserts the thing that is still this file's job: it logs a
    // DESCRIPTION of the failure. That keeps the call site safe on its own
    // terms rather than depending on a sanitizer two modules away.
    const axiosLike = Object.assign(new Error('Request failed with status code 503'), {
      isAxiosError: true,
      code: 'ERR_BAD_RESPONSE',
      response: { status: 503 },
      request: { _header: 'GET /3/person/popular?api_key=SUPERSECRETKEY HTTP/1.1\r\n' },
    });
    mockTmdbGet.mockRejectedValueOnce(axiosLike).mockResolvedValue(page(1, 2) as never);

    await getQualityPopularPeople();

    const pageFailure = mockLoggerWarn.mock.calls.find((c) => c[0] === 'TMDB /person/popular page failed');
    expect(pageFailure).toBeDefined();
    expect(pageFailure![1]).toEqual({
      page: 1,
      status: 503,
      code: 'ERR_BAD_RESPONSE',
      message: 'Request failed with status code 503',
    });
    // No argument may be an Error — that is the property that keeps the
    // credential out of every sink, present and future.
    for (const call of mockLoggerWarn.mock.calls) {
      for (const arg of call) expect(arg).not.toBeInstanceOf(Error);
    }
  });
});

describe('getQualityPopularPeople — concurrent cold fetches', () => {
  it('collapses a burst onto one TMDB window instead of one per caller', async () => {
    // The amplification this closes: only page 1 is cached, so a burst on an
    // empty cache (deploy, TTL rollover, threshold change) previously had every
    // request fan out its own 5 pages into the shared 8-slot TMDB semaphore.
    mockTmdbGet.mockResolvedValue(page(1, 20) as never);

    const results = await Promise.all([
      getQualityPopularPeople(),
      getQualityPopularPeople(),
      getQualityPopularPeople(),
      getQualityPopularPeople(),
    ]);

    expect(mockTmdbGet).toHaveBeenCalledTimes(5); // one window, not four
    for (const shelf of results) expect(shelf).toHaveLength(20);
    // The shared result is written to the cache once, not once per waiter.
    expect(setCachedResponse).toHaveBeenCalledTimes(1);
  });

  it('does not collapse different pages onto each other', async () => {
    mockTmdbGet.mockResolvedValue({ data: { results: [] } } as never);

    await Promise.all([getQualityPopularPeople({ page: 1 }), getQualityPopularPeople({ page: 2 })]);

    const requested = mockTmdbGet.mock.calls.map(
      (c) => (c[1] as never as { params: { page: number } }).params.page
    );
    expect(requested.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('does not let a forceRefresh join an in-flight window', async () => {
    // A running window may have resolved its notability thresholds before
    // whatever change prompted the refresh. Joining it would return pre-change
    // results AND write them into the cache the settings save just invalidated,
    // pinning stale data for the full TTL.
    const gate = (() => {
      let release!: () => void;
      const promise = new Promise<void>((r) => (release = r));
      return { promise, release };
    })();
    mockTmdbGet.mockImplementation(async () => {
      await gate.promise;
      return page(1, 20) as never;
    });

    const normal = getQualityPopularPeople();
    // Let `normal` get all the way to its in-flight registration before the
    // refresh starts. Without this the two are still suspended on
    // getTmdbApiKey() when the gate opens, no window is ever genuinely held
    // open, and the test would pass for an ordering coincidence rather than
    // for the property it names.
    await new Promise((resolve) => setImmediate(resolve));
    expect(mockTmdbGet).toHaveBeenCalledTimes(5);

    const refresh = getQualityPopularPeople({ forceRefresh: true });
    gate.release();
    await Promise.all([normal, refresh]);

    // Two independent windows, not one shared one.
    expect(mockTmdbGet).toHaveBeenCalledTimes(10);
  });

  it('shares a failure with the whole burst without memoizing it', async () => {
    const boom = Object.assign(new Error('rate limited'), { response: { status: 429 } });
    mockTmdbGet.mockRejectedValue(boom);

    const settled = await Promise.allSettled([getQualityPopularPeople(), getQualityPopularPeople()]);
    expect(settled.every((r) => r.status === 'rejected')).toBe(true);

    // The next caller must do real work rather than inherit the failure.
    mockTmdbGet.mockReset();
    mockTmdbGet.mockResolvedValue(page(1, 20) as never);
    await expect(getQualityPopularPeople()).resolves.toHaveLength(20);
  });
});

describe('getQualityPopularPeople — caching', () => {
  it('caches page 1 when the whole window succeeded', async () => {
    mockTmdbGet.mockResolvedValue(page(1, 20) as never);

    const people = await getQualityPopularPeople();

    expect(people).toHaveLength(20);
    expect(setCachedResponse).toHaveBeenCalledWith(POPULAR_PEOPLE_CACHE_KEY, people);
  });

  it('does not cache an empty result even when every page succeeded', async () => {
    mockTmdbGet.mockResolvedValue({ data: { results: [] } } as never);

    await getQualityPopularPeople();

    expect(setCachedResponse).not.toHaveBeenCalled();
  });

  it('serves the cache on page 1 without touching TMDB', async () => {
    getCachedResponse.mockResolvedValue([{ id: 9, name: 'Cached' }]);

    const people = await getQualityPopularPeople();

    expect(people).toEqual([{ id: 9, name: 'Cached' }]);
    expect(mockTmdbGet).not.toHaveBeenCalled();
  });

  it('bypasses the cache read but still refuses to cache a dirty window on refresh', async () => {
    getCachedResponse.mockResolvedValue([{ id: 9, name: 'Cached' }]);
    mockTmdbGet
      .mockResolvedValueOnce(page(1, 3) as never)
      .mockRejectedValue(new Error('timeout'));

    const people = await getQualityPopularPeople({ forceRefresh: true });

    expect(mockTmdbGet).toHaveBeenCalledTimes(5);
    expect(people.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(setCachedResponse).not.toHaveBeenCalled();
  });

  it('does not cache pages other than 1', async () => {
    mockTmdbGet.mockResolvedValue(page(1, 20) as never);

    await getQualityPopularPeople({ page: 2 });

    expect(getCachedResponse).not.toHaveBeenCalled();
    expect(setCachedResponse).not.toHaveBeenCalled();
  });
});
