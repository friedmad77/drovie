/// <reference types="jest" />

/**
 * Pins the distinction between "OMDb says this film has no RT rating" and
 * "the OMDb call failed", which this service used to collapse into the same
 * cached `null`.
 *
 * Both outcomes write a negative cache entry, and every reader — including
 * `fetchRatingsCacheOnly`, which the recently-added / pending-approvals /
 * user-requests shelves depend on — treats a *fresh* negative entry as an
 * authoritative "no rating" and skips OMDb entirely. So a transient 429 or
 * timeout blanked the RT badge for the full 24h TTL.
 *
 * Production evidence for the collapse: negative writes arrive in bursts whose
 * failure rate is nothing like the baseline — 85 negatives against 10 positives
 * in one minute, 42:4 in another, versus ~40% negative in ordinary batches.
 * Genuine absences cannot cluster like that.
 *
 * The fix keeps caching failures (that's what stops a retry storm against a
 * rate-limited OMDb) but with a short TTL, so the blank self-heals in minutes
 * instead of a day. Genuine absences keep the default long TTL.
 */

jest.mock('axios');
jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: { getOmdbApiKey: jest.fn() },
}));
jest.mock('../movieCacheService', () => ({
  __esModule: true,
  default: {
    apiCacheService: {
      getCachedResponseWithStatus: jest.fn(),
      setCachedResponse: jest.fn(),
    },
  },
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

import axios from 'axios';
import configHelper from '../../../../shared/utils/configHelper';
import movieCacheService from '../movieCacheService';
import rottenTomatoesService, {
  FAILED_LOOKUP_TTL_SECONDS,
  RT_LOOKUP_FAILED_MARKER,
} from '../rottenTomatoesService';

const mockAxios = axios as jest.Mocked<typeof axios>;
const mockConfig = configHelper as jest.Mocked<typeof configHelper>;
const cache = movieCacheService.apiCacheService as unknown as {
  getCachedResponseWithStatus: jest.Mock;
  setCachedResponse: jest.Mock;
};

const IMDB_ID = 'tt6878820';

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick'] });
  mockConfig.getOmdbApiKey.mockResolvedValue('omdb-key');
  cache.getCachedResponseWithStatus.mockResolvedValue({ exists: false, data: null });
  cache.setCachedResponse.mockResolvedValue(undefined);
});

afterEach(() => {
  jest.useRealTimers();
});

/**
 * The service sleeps between its 3 retries. Drive those timers while the
 * promise is in flight so the test doesn't wait on real backoff.
 */
async function runWithTimers<T>(work: Promise<T>): Promise<T> {
  await jest.runAllTimersAsync();
  return work;
}

describe('fetchRatings — failed lookups are cached briefly, not for a day', () => {
  it('caches a short TTL when every OMDb attempt fails', async () => {
    mockAxios.get.mockRejectedValue(new Error('socket hang up'));

    const result = await runWithTimers(rottenTomatoesService.fetchRatings(IMDB_ID));

    expect(result).toBeUndefined();
    // The value's provenance is asserted in rottenTomatoesDiscriminatedCache.test.ts;
    // what matters here is the TTL it is written with.
    expect(cache.setCachedResponse).toHaveBeenCalledWith(
      'rotten_tomatoes',
      RT_LOOKUP_FAILED_MARKER,
      IMDB_ID,
      undefined,
      FAILED_LOOKUP_TTL_SECONDS
    );
  });

  it('uses a materially shorter TTL than the default 24h cache duration', () => {
    expect(FAILED_LOOKUP_TTL_SECONDS).toBeGreaterThan(0);
    expect(FAILED_LOOKUP_TTL_SECONDS).toBeLessThanOrEqual(60 * 60);
  });

  it('caches a genuine "no RT rating" with the default long TTL', async () => {
    // OMDb answered successfully; this film simply has no RT entry.
    mockAxios.get.mockResolvedValue({
      data: { Response: 'True', Ratings: [{ Source: 'Internet Movie Database', Value: '7.2/10' }] },
    });

    const result = await rottenTomatoesService.fetchRatings(IMDB_ID);

    expect(result).toBeUndefined();
    // No custom TTL argument => falls back to the global cache duration.
    expect(cache.setCachedResponse).toHaveBeenCalledWith('rotten_tomatoes', null, IMDB_ID);
  });

  it('still returns and caches a real score on success', async () => {
    mockAxios.get.mockResolvedValue({
      data: { Response: 'True', Ratings: [{ Source: 'Rotten Tomatoes', Value: '98%' }] },
    });

    const result = await rottenTomatoesService.fetchRatings(IMDB_ID);

    expect(result).toEqual({ critics_score: 98, audience_score: undefined });
    expect(cache.setCachedResponse).toHaveBeenCalledWith(
      'rotten_tomatoes',
      { critics_score: 98, audience_score: undefined },
      IMDB_ID
    );
  });
});
