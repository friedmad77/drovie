# TMDB cache and OMDb

Loaded when you work in `features/movies/`. Two related rules live elsewhere: Trakt list fetching in `services/traktService.ts` (including the rule that `getTraktListItems` must paginate) is in `shared/trakt/CLAUDE.md`, and the `requests` TMDB snapshot columns are in `features/requests/CLAUDE.md`.

## TMDB Cache Service
- **Purpose**: Cache individual TMDB movie/TV show API responses for performance
- **Pattern**: Follows `tvShowCacheService` architecture (singleton, typed methods)
- **Storage**: `tmdb_cache` database table with JSONB response storage
- **Key feature**: Batch operations for efficient list items loading
  - `getCachedItems(queries[])` - Single query for multiple items
  - `cacheItems(items[])` - Bulk upsert in one query
  - `getOrFetchItems(queries[], options)` - Auto-fetch missing items with parallel TMDB calls
- **TTL**: Configurable via `cache_movie_data_hours` setting (default 24 hours)
- **Shared cache**: Same movie/TV show cached once, reused by lists, enrichment, search, etc.
- **Concurrency control**: `processWithConcurrencyLimit` (default: 5) *inside* the process-wide cap enforced by `tmdbGet`. Its own retry loop breaks immediately on a 429 — `tmdbGet` has already spent the backoff budget (see the `tmdbGet` invariant in `shared/tmdb/CLAUDE.md`).
- **Service location**: `backend/src/features/movies/services/tmdbCacheService.ts`

**⚠️ Schema trap: `tmdb_cache` has flattened columns, not a `response` JSONB.**
Real columns (migration `140_create_tmdb_cache.sql`): `tmdb_id` (INTEGER),
`media_type`, `title`, `original_title`, `overview`, `poster_path`,
`backdrop_path`, `release_date`, `vote_average`, `vote_count`, `popularity`,
and the full payload in **`tmdb_response`**. There is no `query` column and no
`response` column. `newsletterService` queried
`SELECT response->>'poster_path' … WHERE query = $1` for a long time: all five
queries threw `column "query" does not exist` on *every* send, each inside a
`catch { logger.debug(...) }`, so the newsletter quietly shipped with no TMDB
posters and no TMDB ratings and nothing above DEBUG said so.

**Prefer `tmdbCacheService.getCachedItem` / `getCachedItems` over raw SQL** — it
owns this schema, batches, and applies the `expires_at` TTL that hand-written
queries forget. If raw SQL is unavoidable, log the catch at `warn` with the
error attached, never `debug`. Regression test:
`newsletterService.tvShowIds.test.ts`.

**Performance Impact**:
| Scenario | Before (Sequential) | After (Cached) |
|----------|---------------------|----------------|
| 20 list items | 10-20 seconds | 50-200ms (warm cache) |
| Cold cache | N/A | 2-4 seconds (parallel fetch) |

### ⚠️ OMDb: three stored shapes, and a legacy `null` that means "absent **or** failed"

`rottenTomatoesService` records provenance in the cached *value*:

| Stored value | Meaning | TTL |
|---|---|---|
| `{ critics_score, audience_score }` | a real score | default |
| `null` | OMDb answered; this film has no RT rating | default |
| `{ "__lookupFailed": true }` | the lookup failed; retry soon | `FAILED_LOOKUP_TTL_SECONDS` (15 min) |

It used to cache bare `null` for *both* negatives, which is what turned one rate-limited
minute into a day of blank RT badges (production showed negative-write bursts of 85:10 and
42:4 against a ~40% baseline, and 4,554 of 11,048 cached rows negative — measured
2026-08-14). `null` deliberately kept its old meaning so those ~11k rows need no migration;
**pre-marker rows are therefore still ambiguous and degrade to "absent"**, which is the safe
reading — treating them as failures would re-fetch the whole backlog and exhaust the daily
quota.

Both negatives surface as `undefined`, so callers are unaffected; use
`isLookupFailureMarker` if you need the distinction. **Read through the service, never
`api_response_cache` directly** — `newsletterService` did, and would have rendered the
marker object as a rating.

**A shortened TTL does not heal a cache-only reader.** `fetchRatingsCacheOnly` never calls
OMDb, so expiring a negative yields "no row", which is just as badge-less. Its 10 call
sites (`movies/routes/search.ts`, `discovery.ts`, `plex.ts`, `details.ts`) drop
`rotten_tomatoes` from the response entirely, and six of them then cache that badge-less
payload as an `*_enriched` entry for the full `cache_movie_data_hours`. What actually
repopulates is the client: a card missing `rotten_tomatoes` fails `isFullyEnriched`, so
`MovieCacheContext.enrichMovie` reaches its unconditional
`/enrich/:movieId/rotten-tomatoes` → `fetchRatings` call. **But that same function returns
early on a fresh in-memory entry (`ENRICHED_MOVIE_TTL_MS`, 24h)** — so a card enriched
*during* an outage stays badge-less in that tab for a day regardless of the server TTL.
Reload to retest.

**`rottenTomatoesService` is the only place that may talk to OMDb** — same rule as
`tmdbGet` and `traktGet`, and enforced by
`features/movies/services/__tests__/omdbSingleClient.test.ts` rather than by prose. Three
paths used to bypass it with no cache, no dedup and no retry, each burning the shared
daily quota: `movies/routes/discovery.ts` and
`storage/services/mediaDataAggregationService.ts` — **both over plaintext `http://`, i.e.
the API key in the clear**, the latter once per movie across a whole-library scoring run —
and `shared/graphql/resolvers/movie.ts`, which additionally mapped OMDb's `Metascore`
(Metacritic, 0-100) into `audienceScore`, so GraphQL and REST disagreed on the same film.
All three now delegate. OMDb exposes no audience score — leave it `undefined`.
