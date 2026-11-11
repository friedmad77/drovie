/// <reference types="jest" />

/**
 * Guards the three-way cache-key sync that `shared/cache/cacheKeys.ts` exists
 * to protect.
 *
 * `ApiResponseCacheService.generateCacheKey` validates cache types against a
 * hardcoded switch and THROWS on an unknown one — but all three of its callers
 * (`getCachedResponse`, `setCachedResponse`, `invalidateCache`) catch
 * internally. A key registered in one place and not the other therefore fails
 * SILENTLY: either caching is permanently disabled for that shelf, or threshold
 * changes stop invalidating it and admins see stale results for a full TTL.
 * Nothing above DEBUG reports either.
 *
 * These tests are black-box on purpose: they drive the public methods and
 * assert the query was reached, because "generateCacheKey threw" and "the key
 * was fine" are indistinguishable from the return value alone.
 */

import { Pool } from 'pg';
import ApiResponseCacheService from '../apiResponseCacheService';
import {
  FOREIGN_FILTERED_SHELF_CACHES,
  POPULAR_PEOPLE_CACHE_KEY,
} from '../../../../shared/cache/cacheKeys';

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn().mockResolvedValue({ value: '24' }) },
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

const query = jest.fn();
const service = new ApiResponseCacheService({ query } as unknown as Pool);

beforeEach(() => {
  query.mockReset();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

describe('cache-key registry ↔ generateCacheKey', () => {
  it.each(FOREIGN_FILTERED_SHELF_CACHES)(
    'accepts %s for invalidation (admin threshold change reaches the DELETE)',
    async (cacheKey) => {
      await service.invalidateCache(cacheKey);

      // generateCacheKey throwing would be swallowed and the DELETE never issued,
      // leaving that shelf stale for a full TTL after every threshold change.
      expect(query).toHaveBeenCalledTimes(1);
      expect(query.mock.calls[0][1]).toEqual([cacheKey]);
    }
  );

  it.each(FOREIGN_FILTERED_SHELF_CACHES)('accepts %s for reads', async (cacheKey) => {
    await service.getCachedResponse(cacheKey);

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1]).toEqual([cacheKey]);
  });

  it('accepts the Popular People key for writes', async () => {
    await service.setCachedResponse(POPULAR_PEOPLE_CACHE_KEY, [{ id: 1 }]);

    expect(query).toHaveBeenCalled();
    const wrote = query.mock.calls.some((c) =>
      JSON.stringify(c[1] ?? []).includes(POPULAR_PEOPLE_CACHE_KEY)
    );
    expect(wrote).toBe(true);
  });

  it('still rejects a genuinely unknown key (the guard is real)', async () => {
    // Proves the assertions above are load-bearing rather than vacuous: an
    // unregistered key reaches no query at all.
    await service.invalidateCache('popular-people-v3-typo');

    expect(query).not.toHaveBeenCalled();
  });
});
