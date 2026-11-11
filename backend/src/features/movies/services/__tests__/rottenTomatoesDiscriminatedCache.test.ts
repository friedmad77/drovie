/// <reference types="jest" />

/**
 * The RT cache stored a bare `null` for two different outcomes — "OMDb answered
 * and this film has no RT rating" and "the lookup failed" — which is the root
 * cause of the whole blank-badge class of bugs. A shortened TTL for failures
 * was a stopgap: it used *time* as a proxy for *provenance*, so nothing could
 * actually tell the two apart, the purge tooling could not target failures
 * safely, and the failure rate was not queryable.
 *
 * Storage now discriminates:
 *   positive  -> { critics_score, audience_score }   (unchanged)
 *   absent    -> null                                 (unchanged)
 *   failed    -> { __lookupFailed: true }             (new, short TTL)
 *
 * `null` keeps its meaning deliberately: ~11k rows already hold it, and every
 * existing reader treats it as "no rating". Only the new marker is new, so no
 * migration is needed and legacy rows degrade to "absent" — the safe reading,
 * since treating them as failures would re-fetch the entire backlog and blow
 * OMDb's daily quota.
 *
 * Externally `fetchRatings`/`fetchRatingsCacheOnly` are unchanged: both
 * negatives still surface as `undefined`.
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
  isLookupFailureMarker,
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

afterEach(() => jest.useRealTimers());

async function withTimers<T>(work: Promise<T>): Promise<T> {
  await jest.runAllTimersAsync();
  return work;
}

describe('RT cache stores failures distinguishably from absences', () => {
  it('writes the failure marker (not bare null) when OMDb fails', async () => {
    mockAxios.get.mockRejectedValue(new Error('socket hang up'));

    await withTimers(rottenTomatoesService.fetchRatings(IMDB_ID));

    expect(cache.setCachedResponse).toHaveBeenCalledWith(
      'rotten_tomatoes',
      RT_LOOKUP_FAILED_MARKER,
      IMDB_ID,
      undefined,
      FAILED_LOOKUP_TTL_SECONDS
    );
  });

  it('still writes bare null for a genuine absence', async () => {
    mockAxios.get.mockResolvedValue({
      data: { Response: 'True', Ratings: [{ Source: 'Internet Movie Database', Value: '7.2/10' }] },
    });

    await rottenTomatoesService.fetchRatings(IMDB_ID);

    expect(cache.setCachedResponse).toHaveBeenCalledWith('rotten_tomatoes', null, IMDB_ID);
  });
});

describe('reading the discriminated values', () => {
  it('surfaces a cached failure marker as undefined, not as a rating object', async () => {
    // The marker must never leak out as if it were a score.
    cache.getCachedResponseWithStatus.mockResolvedValue({
      exists: true,
      data: RT_LOOKUP_FAILED_MARKER,
    });

    await expect(rottenTomatoesService.fetchRatingsCacheOnly(IMDB_ID)).resolves.toBeUndefined();
    await expect(rottenTomatoesService.fetchRatings(IMDB_ID)).resolves.toBeUndefined();
    // A fresh failure marker is still authoritative for its (short) TTL —
    // no OMDb call.
    expect(mockAxios.get).not.toHaveBeenCalled();
  });

  it('treats a legacy bare null as an absence', async () => {
    cache.getCachedResponseWithStatus.mockResolvedValue({ exists: true, data: null });

    await expect(rottenTomatoesService.fetchRatingsCacheOnly(IMDB_ID)).resolves.toBeUndefined();
    expect(mockAxios.get).not.toHaveBeenCalled();
  });

  it('still returns a real cached score', async () => {
    cache.getCachedResponseWithStatus.mockResolvedValue({
      exists: true,
      data: { critics_score: 98, audience_score: undefined },
    });

    await expect(rottenTomatoesService.fetchRatingsCacheOnly(IMDB_ID)).resolves.toEqual({
      critics_score: 98,
      audience_score: undefined,
    });
  });
});

describe('isLookupFailureMarker', () => {
  it('identifies the marker and nothing else', () => {
    expect(isLookupFailureMarker(RT_LOOKUP_FAILED_MARKER)).toBe(true);
    expect(isLookupFailureMarker(null)).toBe(false);
    expect(isLookupFailureMarker(undefined)).toBe(false);
    expect(isLookupFailureMarker({ critics_score: 98 })).toBe(false);
    expect(isLookupFailureMarker('__lookupFailed')).toBe(false);
  });
});
