/**
 * Cache keys shared between a producer service and the cache layer.
 *
 * Why this module exists: `apiResponseCacheService.generateCacheKey` validates
 * cache types against a hardcoded switch and THROWS on an unknown one — but all
 * three of its callers (`getCachedResponse`, `setCachedResponse`,
 * `invalidateCache`) catch internally. So a key string that is registered in one
 * place and not another fails *silently*, in one of two ways:
 *
 *   - producer bumped, `generateCacheKey` not updated → caching is permanently
 *     disabled for that shelf; every request re-fetches upstream, forever, with
 *     nothing above DEBUG to say so.
 *   - producer bumped, `settings.ts FOREIGN_FILTERED_SHELF_CACHES` not updated →
 *     threshold changes stop invalidating that shelf, so admins see stale
 *     results for a full TTL.
 *
 * A comment can't enforce a three-way string sync. Import the constant.
 */

/**
 * Popular People shelf, page 1. Versioned suffix: bumped on each change to the
 * quality/notability filter (v1 unfiltered → v2 quality → v3 notability →
 * v4 min-2-notable-credits) so the persisted cache from the previous
 * implementation is ignored and the new filter takes effect immediately on
 * deploy rather than after the old entry's TTL expires.
 *
 * Bumping this constant is sufficient — every consumer imports it.
 */
export const POPULAR_PEOPLE_CACHE_KEY = 'popular-people-v4';

/**
 * Discovery shelf caches whose cached top-N slice depends on the notability
 * threshold at fetch time (the backfill/raw-stage filter only enriches titles
 * that pass). When an admin changes a threshold, these are dropped so the next
 * request refetches under the new value instead of serving a slice built for
 * the old one — see `settings.ts invalidateForeignFilteredCaches`.
 *
 * Lives here rather than in the settings route so the invariant "every entry is
 * a key `generateCacheKey` accepts" can be tested without importing a route
 * module (and the scheduler it drags in). Regression test:
 * features/admin/services/__tests__/cacheKeyRegistry.test.ts
 */
export const FOREIGN_FILTERED_SHELF_CACHES = [
  'trending_enriched',
  'in_theaters_enriched',
  'streaming_movies_enriched',
  'streaming_tv_enriched',
  'featured-tv',
  // Popular People applies the same gate to each person's known_for credits,
  // so its cached page 1 is also a threshold-dependent slice.
  POPULAR_PEOPLE_CACHE_KEY,
];
