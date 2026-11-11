-- Unblock items that were wrongly added to blocked_media due to transient
-- TMDB failures (rate limits, timeouts, 5xx, network errors).
--
-- Background: the read-path code at lists.ts and the GraphQL list resolver
-- previously inserted rows into blocked_media whenever tmdbCacheService.getOrFetchItems
-- returned no entry for a TMDB ID. That happened for every fetch failure mode
-- because fetchFromTMDB swallowed all errors and returned null — there was no
-- way to distinguish "TMDB confirmed 404" from "TMDB was rate-limiting us".
-- Result: legitimate, mainstream TMDB IDs (Anora, The Substance, Deadpool & Wolverine,
-- etc.) accumulated in blocked_media whenever a list refresh hit transient errors,
-- and curated lists ended up showing only 20-45% of their items.
--
-- The accompanying code change distinguishes 404 from transient failures and
-- only blocks on the former. This migration removes the historic bad rows so
-- the corrected code path can re-evaluate them. Genuine 404s (with a more
-- specific reason string) and admin-added blocks are preserved.

-- Two reason-string variants exist from historical versions of the same
-- buggy code path:
--   1. 'TMDB API returned no data or item not found' (recent static literal)
--   2. 'TMDB API returned <status>: <message>' (older dynamic template,
--      e.g. 'TMDB API returned 404: Request failed with status code 404',
--      'TMDB API returned 500: timeout', etc.)
-- The LIKE pattern `TMDB API returned %:%` matches the dynamic variants
-- while excluding the new corrected-code reason
-- 'TMDB API returned 404 (confirmed missing)' which has no colon after
-- the status code — so genuine 404 blocks written by the fixed code are
-- preserved.
DELETE FROM blocked_media
WHERE blocked_by IN ('api-serving', 'graphql-serving')
  AND (
    reason = 'TMDB API returned no data or item not found'
    OR reason LIKE 'TMDB API returned %:%'
  );
