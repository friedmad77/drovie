# Backend Architecture & Context

## Overview
Express.js + TypeScript backend providing REST API for Plex request management. Built with scalability, security, and maintainability in mind.

## Architecture Pattern
- **Feature modules**: Each domain has routes, services, and types co-located
- **Service layer**: Business logic abstraction and orchestration
- **Repository pattern**: Data access abstraction (implemented for bulk operations)
- **Middleware**: Cross-cutting concerns like authentication and logging
- **Event-driven**: Background services for automation and notifications
- **Separation of concerns**: Services broken into focused, single-responsibility units

## Key Technologies
- **Express.js** with TypeScript for type-safe API development
- **PostgreSQL** with raw SQL queries for optimal performance
- **JWT** for stateless authentication with refresh tokens
- **Docker** for containerized deployment and development
- **Jest** for comprehensive testing coverage

## Service Architecture
### Routes Layer (`/routes/`)
- HTTP endpoints and request/response handling
- Input validation and sanitization
- Authentication and authorization checks
- Error handling and response formatting

### Services Layer (`/services/`)
- Business logic and domain operations
- External API integrations (TMDB, Jackett, Plex, Fanart.tv)
- Background processing and scheduling
- Email and push notification services

### Middleware Layer (`/middleware/`)
- Authentication and JWT validation
- Request logging and audit trails
- Rate limiting and security headers
- Error handling and response normalization

### Utils Layer (`/utils/`)
- Shared utility functions
- Data transformation helpers
- Configuration management
- Logging and debugging tools

## Database Strategy
- **Migration-first**: All schema changes via versioned migrations
- **Raw SQL queries**: Direct SQL for performance and control
- **Connection pooling**: PostgreSQL connection management
- **Transaction support**: ACID compliance for critical operations
- **Audit logging**: Comprehensive user activity tracking

## Current Directory Structure
```
backend/src/
├── CLAUDE.md (this file)
├── index.ts             # Express app entry point
├── features/            # Feature modules (routes/services/types co-located)
│   ├── admin/           # Settings, audit logs, SSE routes, scheduler
│   ├── authentication/  # JWT, login, passwordAuth
│   ├── external-services/  # TMDB, Trakt, Fanart, OMDb, etc.
│   ├── login/           # Plex OAuth login flow
│   ├── movies/          # Movie search/details + TMDB cache service
│   ├── notifications/   # Email + push notifications
│   ├── personalization/ # Taste profile, recommendations
│   ├── plex/            # Plex Media Server integration
│   ├── requests/        # Movie + TV request management
│   ├── search/
│   ├── storage/         # Put.io etc.
│   ├── torrents/        # Jackett + bulk torrent search services
│   ├── tv-shows/        # TV show data, episodes, season packs
│   └── webhooks/        # Plex webhook receivers
├── shared/              # Cross-feature infrastructure
│   ├── database/        # Connection pool + db/migrations/ + db/init.sql
│   ├── graphql/         # Apollo schema, resolvers, types
│   ├── middleware/      # Auth, error handling, rate limiting
│   ├── services/        # SSE manager, shared singletons
│   ├── tmdb/            # tmdbClient.ts (THE TMDB client — see "TMDB" below),
│   │                    #   movieDetails.ts, imageUrls.ts
│   ├── types/
│   └── utils/           # logger, secureLogging, dateUtils, etc.
├── routes/              # Legacy top-level routes (being migrated to features/)
├── services/            # Legacy top-level services (being migrated to features/)
├── middleware/          # Legacy middleware (prefer shared/middleware/)
├── utils/               # Legacy utils (prefer shared/utils/)
├── types/               # Legacy types
└── __tests__/           # Cross-cutting integration tests (most tests sit beside source in feature/shared dirs)
```

**Migrations live at**: `backend/src/shared/database/db/migrations/` (sequential `###_description.sql` files).

## API Design Principles
- **RESTful conventions**: Standard HTTP methods and status codes
- **Consistent responses**: Standardized error and success formats
- **Versioning strategy**: URL-based versioning when needed
- **Pagination**: Consistent pagination for list endpoints
- **Filtering**: Query parameter filtering for data retrieval

## Authentication & Authorization
- **JWT tokens**: Access tokens with short expiration
- **Refresh tokens**: Long-lived tokens for session management
- **Role-based access**: Admin and user permission levels
- **Secure storage**: HTTP-only cookies for refresh tokens
- **Token rotation**: Automatic token refresh and invalidation

### ⚠️ Owner detection and the first-run claim (PLX-212)

`resolveServerOwner` (`features/setup/services/ownerService.ts`) is the **only**
owner check. All three login branches (`passwordAuth` credentials and
`plexToken`, `oauthAuth`) call it; don't re-derive owner logic in a route.
Order: the `PLEX_SERVER_OWNER_EMAIL`/`_USERNAME` override, then the recorded
`plex_owner_id` setting, then, on a fresh install only, a claim.

- **The claim makes a stranger admin, so it is one guarded UPDATE.** It writes
  `plex_owner_id` only while it is empty, `setup_completed` is not `'true'`, and
  no admin user exists. Don't split that into read-then-write: two first sign-ins
  racing would both win.
- **Migration 195 marks any install with users as set up**, so production never
  offers the claim. A new path that clears `setup_completed` or `plex_owner_id`
  re-opens it.
- **The owner skips the server-membership check.** Before the wizard picks a
  server there is no server token, so membership cannot be checked at all.
- **`upsertUserWithToken` never changes `is_admin` on an existing row**, so the
  routes call `ensureAdmin` for an owner whose row predates the claim.

## Settings API Endpoints

**IMPORTANT**: The settings system has two separate endpoints with different access levels:

### 1. `/api/settings` - Admin-Only Full Access
- **Authentication**: `authenticateToken` + `requireAdmin`
- **Returns**: ALL settings including sensitive data (API keys, tokens, passwords)
- **Values**: Unmasked actual values for admin configuration
- **Use case**: Admin settings page in frontend
- **Security**: Double-gated (must be authenticated AND admin)

### 2. `/api/settings/public` - Authenticated User Access
- **Authentication**: `authenticateToken` (regular users)
- **Returns**: Filtered subset of non-sensitive UI feature toggles only
- **Values**: Boolean flags like `enable_trending_movies`, `enable_torrent_search`
- **Use case**: Frontend SettingsContext for conditional UI rendering
- **Security**: Backend filters response to exclude sensitive settings (lines 54-96 in settings.ts)
- **Important**: Despite the name "public", this endpoint REQUIRES authentication

### Why "public" requires authentication
- **Naming context**: "Public" means "public to authenticated users" not "public to internet"
- **Security by design**: Even non-sensitive settings should not be exposed to unauthenticated users
- **Defense in depth**: Prevents information disclosure about system configuration
- **Frontend integration**: SettingsContext checks `isAuthenticated` before fetching to avoid 401 errors on login page

### Settings Service Integration
- `settingsService.getAllSettings()` - Returns everything (admin endpoint)
- `settingsService.getPublicSettings()` - Returns filtered UI settings (public endpoint)
- Both use the same database table but different filtering logic

## External Integrations
### TMDB (The Movie Database)
- **Movie search**: Real-time movie data retrieval
- **Metadata enrichment**: Cast, crew, ratings, and images
- **Caching strategy**: Response caching for performance

#### ⚠️ Invariant: every outbound TMDB request goes through `tmdbGet`

`backend/src/shared/tmdb/tmdbClient.ts` is the **only** place that may talk to
TMDB. No `axios.get`, no `fetch`, no `https://api.themoviedb.org` string
anywhere else in `src/`.

TMDB throttles per-IP. Before this rule, ~18 files called TMDB directly with no
shared limiter, no timeout (`timeout: 0`), and no 429 handling; a single
homepage render fanned out hundreds of concurrent requests through unbounded
`Promise.all`s, and TMDB's 429s surfaced to users as HTTP 500s. `tmdbGet`
provides the three things that stopped it: a **process-wide concurrency
semaphore**, a **real timeout**, and **429 retry with backoff**.

Rules when adding or changing a TMDB call:

1. **Import `tmdbGet`, pass a path** (`/movie/238`), not an absolute URL.
2. **Never put `api_key` in the URL string** — always `params`. `tmdbGet` logs
   the URL on a 429 and `logger.warn` forwards to Sentry. The client redacts
   query strings as a backstop, but don't rely on it. This has happened once.
3. **Do not add your own 429 retry.** `tmdbGet` already retries with backoff.
   A second layer multiplies attempts during exactly the throttle it's meant to
   survive. Both `tasteProfileBuilder.fetchCreditsWithRetry` and
   `tmdbCacheService.getOrFetchItems` had their 429 branches removed for this
   reason — don't reintroduce them.
4. **Bound every fan-out.** Use `processWithConcurrencyLimit` with
   `{ concurrency: 5, retries: 0 }`. `retries: 0` is **required, not optional**:
   the helper's default is 2 and would stack with rule 3.
5. **Prefer `append_to_response` over a second request.** `/movie/{id}` returns
   `release_dates`, `credits`, etc. inline. `fetchMovieWithContentRating`
   (`shared/tmdb/movieDetails.ts`) is the shared helper for the
   movie-details + US-content-rating pair; 12 call sites used to make two
   requests for it.
6. **Let 429s stay 429s.** Route error handlers must use
   `handleExternalAPIError`, never a bare `res.status(500)`. A 429 answered
   with 500 is what made throttling look like an outage to the web client and
   to PlexDrop. The handler also sets a real `Retry-After` **header** — PlexDrop
   reads the header, not the JSON body field.

Tuning knobs (env, optional): `TMDB_MAX_CONCURRENCY` (default 8),
`TMDB_TIMEOUT_MS` (default 10000). Both are validated as positive integers —
a blank or malformed value would otherwise make the semaphore's cap check
permanently false and hang all TMDB traffic in the process. Deliberately **not**
DB-backed settings: they are read synchronously on the request path and must
work before settings load and during a DB outage.

Known gap (not a defect, but don't be surprised): the waiter queue is unbounded
and has no wait deadline, so under **sustained** throttling the client queues
rather than sheds. With 8 slots each held up to ~30s across retries, throughput
collapses toward zero rather than degrading gracefully, and since nginx's API
locations time out at 30s the client gets a 504 while the backend keeps working
on the abandoned request. Background jobs (`tasteProfileBuilder`,
`tmdbCacheService`, `newsletterService`, `popularPeopleService`) draw from the
same 8 slots as user requests, with no priority between them. The trigger for
building a bounded queue with fast-fail: sustained clusters of
`[TMDBClient] TMDB 429` rather than isolated retries. Interim lever is lowering
`TMDB_MAX_CONCURRENCY`.

`shared/tmdb/` deliberately imports nothing from `features/` — that is what
keeps it a leaf transport module. `extractUSContentRating` lives in
`shared/tmdb/contentRating.ts` for this reason; it used to sit on
`movieEnrichmentService`, which put a `shared/` → `features/` edge one obvious
edit away from a require cycle. Keep new code in `shared/tmdb/` dependency-free.
(The wider codebase does have `shared/` → `features/` edges — the GraphQL
resolvers, `configHelper`, `plexAvailabilityRefresh` — so this is a rule for
this directory, not a claim about the whole tree.)

### Jackett (Torrent Indexers)
- **Torrent search**: Real-time torrent availability
- **Multiple indexers**: Support for private and public trackers
- **Quality filtering**: Seeder count and quality requirements
- **Background checking**: Automated availability updates

### Plex Media Server
- **Library scanning**: Real-time availability checking
- **Content matching**: GUID-based content identification
- **User watching**: Watch status synchronization
- **Library management**: Content organization and metadata

#### ⚠️ Section listings need `includeGuids=1` — omitting it fails silently

Plex omits the nested `Guid` array from `/library/sections/:key/all` and
`/recentlyAdded` unless `includeGuids=1` is on the query string. The per-item
`/library/metadata/:ratingKey` endpoint **always** includes it — that asymmetry
is why sync-written `plex_movies` / `plex_tv_shows` rows hold correct ids while
a shelf reading the same library did not.

Without the param, `extractIdFromGuid(item.Guid, 'tmdb')`
(`features/plex/services/plexUtils.ts`) returns `undefined` for *every* item, so
any "trusted TMDB id" fast path becomes dead code and the caller degrades to
fuzzy TMDB title search — which still returns a full, believable shelf. That is
how "Recently Added to Plex" served tmdb 472876 (a 2016 "Zombies") in place of
483980 (the 2018 one), with nothing in the logs.

**All five listing URLs in `plexLibraryService.ts` carry it. Add it to any new
one.** Regression test: `plexLibraryService.recentlyAdded.test.ts`.

Sizing note: on a whole-section `/all` enumeration the param makes Plex resolve
and serialize an external-id array per item, so those two call sites use
`FULL_SECTION_LISTING_TIMEOUT_MS` (120s) rather than the bounded 30s. 120s is an
**unmeasured ceiling**, not a derived one — a library that outgrows it wedges the
full scan (the throw skips deactivation and never stamps
`plex_sync_last_full_run`, so every tick retries the same timeout). The real fix
is a paginated walk; `X-Plex-Container-Start` is not used anywhere yet.

#### ⚠️ A TV section listing returns episodes and seasons, not just shows

An episode's Guid points at the *episode's* TMDB entry and a season's at the
season's — never the show's. TMDB's episode and show id spaces overlap in the low
range (Breaking Bad S1E1 is episode 62085; `GET /tv/62085` is the unrelated show
"Shades of Guilt"), so an episode id used as a show id resolves to a real but
wrong show instead of 404ing.

`plexLibraryService` therefore **withholds `imdbId`/`tmdbId` on episode and
season items** and carries a `type: 'show' | 'season' | 'episode'` discriminant
so consumers can tell what they're holding. `PlexTVShow` is one shape covering
all three, so the compiler cannot catch this for you.

To get a show id from an episode, resolve the grandparent rating key against
`plex_tv_shows` — see `/plex/continue-watching` (`features/movies/routes/plex.ts`)
and `newsletterService`. Three call sites do this today (those two plus
`resolveShowTmdbIdFromRatingKey` in `features/webhooks/services/tvRequestReconciler.ts`)
and they already disagree on whether to filter `is_active`. **Collapse them into
one helper before adding a fourth.**

Related trap: show items list with `key=/library/metadata/<rk>/children` — the
*seasons* list. `showKey` is therefore built as `/library/metadata/<rk>`;
fetching `key` as "show metadata" returns the first season instead.

#### ⚠️ Shared-user emails come from `plex.tv/api/users` — `/api/v2/friends` is retired

`plexAuthService.fetchServerUsers()` assembles the user list from four sources:
the owner (`plex.tv/api/v2/user`), **shared users (`plex.tv/api/users`)**, local
play history, and the PMS `/accounts` endpoint. Only the second carries **email
addresses** for people who share the server, and it is the one that broke.

`https://plex.tv/api/v2/friends` now answers **410 Gone with an empty body** —
on `plex.tv` and `clients.plex.tv`, for JSON and XML alike (verified
2026-08-10; it last worked in production on 2026-07-31). 410 is permanent.
`https://plex.tv/api/users` replaces it: XML, `<User id username title email
thumb>`, and what Tautulli reads today (`plexpy/plextv.py`). There is no JSON
equivalent — `/api/v2/users` does not exist and `/api/v2/home/users` covers only
Plex Home members, a strict subset of shared users.

**Failure here is invisible from the outside.** `newsletterRecipientService`
`continue`s past any user it cannot email (`newsletter_recipients.email` is
`NOT NULL`, so a broken email source produces **missing rows, never NULL ones**
— don't go looking for NULLs to size the damage; compare `last_synced_at`
against the sync run instead). The sync still reports a healthy-looking total,
because that total counts users *discovered*, not users *written*. During the
outage it logged `0 added, 9 updated, 27 total` every run while 10 of 19
recipient rows silently went stale. Availability notifications were unaffected —
those read `users.email`, not this table.

Parsing is regex-based on purpose: `fast-xml-parser` is only an `overrides` pin
in `backend/package.json`, not a dependency, and `getSharedUserServerToken` in
the same file already parses `<SharedServer>` this way. `parsePlexUsersXml`
matches only the **opening** `<User …>` tag — each one wraps `<Server id=… name=…>`
children that a looser attribute sweep turns into phantom users.

A 410 from this path is logged at **error** with explicit "permanently retired"
wording via `isRetiredPlexEndpointStatus`, deliberately unlike the `warn` used
for transient 5xx — same reasoning as `isTraktBlockedError` (see Trakt below).
Retrying a 410 can never succeed, so it is a code change waiting to happen, not
noise. Regression test:
`plexAuthService.sharedUserEmails.test.ts`.

### Email Services
- **SMTP integration**: Email notification delivery
- **Template system**: HTML email templates
- **Notification types**: New requests, availability, downloads
- **User preferences**: Configurable notification settings

### Fanart.tv (Artwork Service)
- **High-quality artwork**: ClearLogos and background images for movies and TV shows
- **Movie support**: Direct lookup via TMDB ID
- **TV show support**: TVDB ID lookup via TMDB external_ids endpoint
- **Database caching**: Results cached in `media_image_cache` table to avoid repeated API calls
- **Fallback strategy**: Used when Plex doesn't have clearLogo or backgroundSquare images
- **Image selection**: Prefers English images, sorted by community likes
- **Service location**: `backend/src/features/external-services/services/fanartService.ts`

### Trakt (curated lists)

`getTraktListItems` (`features/movies/services/traktService.ts`) **must paginate**.
Trakt caps `/users/:user/lists/:slug/items` at 100 per page and reports the real
total only in headers, so an unpaginated request returns the first 100 items with a
`200` and no error — which is how "IMDB: Top Rated Movies" shipped as a Top 100.
Walk pages with `X-Pagination-Page-Count`. Two bounds stop the walk, and in practice
`LIST_ITEMS_TOTAL_BUDGET_MS` binds first: at 400ms pacing the 50-page cap would
already cost ~20s of pacing alone, so the time budget trips before the page cap on
any list large enough to approach it.

**Never call `getTraktListItems` just to count.** `getTraktListMeta` answers
exists-and-how-big in one request off `X-Pagination-Item-Count` (exact only for
`mediaType: 'all'` — the filtered endpoints report the unfiltered total).
`POST /api/lists/parse-trakt` uses it for exactly that reason; it used to walk the
whole list inline, which could outlive nginx's 30s API read timeout.

Four things to know before touching this path:

1. **On the type-filtered endpoints (`/items/movies`, `/items/shows`) the pagination
   headers describe the *unfiltered* list**, so page-count over-reports. Trakt
   filters *before* slicing (verified: a 330-item list returned all 15 of its movies
   on page 1 with ranks 5–331), so the filtered result set is contiguous and an empty
   page is terminal. The loop stops there rather than burning the advertised pages.
2. **A truncated walk must throw, never return what it has.** `syncCuratedList`
   DELETEs every `list_items` row before reinserting, so a short-but-successful fetch
   *commits* the truncation, and it stands until the next scheduled sync — hours, or
   forever for a list with no `sync_interval_hours`. Both bounds (page cap, time
   budget) throw for this reason; the caller's catch then leaves the previous sync
   intact.
3. **`assertNoMaterialShrink` is the backstop** for everything the walk can't detect
   (a degraded upstream returning a plausible short list). A sync carrying under 70%
   of the list's current row count is refused before the transaction opens. First
   syncs and growth pass. Escape hatch for a list that genuinely shrank:
   `POST /api/lists/:id/sync?force=true`.
   It lives in `services/curatedListShrinkGuard.ts` rather than on either service
   because `traktService` already imports `tmdbListService` — putting it on the
   former would make the dependency circular. **Both** sync paths call it, and
   `syncCuratedList` must keep forwarding `options` to `syncTMDBList`: TMDB-sourced
   lists have the same DELETE-then-reinsert exposure, and dropping `options` there
   makes `?force=true` a silent no-op for them.
4. **`username`/`slug` are percent-encoded per path segment**, not whole-string —
   slugs may legitimately contain `/` (`parseTraktInput` preserves it), while a `..`
   segment could otherwise retarget the request at another api.trakt.tv path and a
   `?` could mangle the pagination params.

#### ⚠️ Invariant: every outbound Trakt request goes through `traktGet`

`backend/src/shared/trakt/traktClient.ts` is the **only** place that may talk to
Trakt. All six former call sites (`traktService`'s list-items path,
`testConnection`, `searchLists`, `getPopularLists`, plus
`features/movies/routes/discovery.ts` and `features/tv-shows/routes/tvDetails.ts`)
now go through it. Like `shared/tmdb/`, it imports nothing from `features/` — the
caller passes `clientId`, so settings resolution stays in the feature layer.

It provides three things the scattered `axios.get` calls didn't:

1. **A `User-Agent` on every request.** Trakt sits behind Cloudflare, and axios
   sends no UA by default — the strongest bot signal there is. Trakt's forums
   cite setting one as the mitigation for their edge rules.
2. **429 retry with `Retry-After`**, floored *and* capped. This is the **only**
   retry layer for Trakt — same rule as `tmdbGet`, don't stack a second.
3. **A real timeout** on every request.

**403 is never retried, and is not a transient failure.** Trakt's Cloudflare edge
answers blocked API requests with a plain-text `403` that never reaches Trakt's
application — the response carries only `cf-ray`/`server: cloudflare`, whereas a
request Trakt actually handled comes back with `x-request-id`/`x-runtime`. The API
key is never evaluated, so rotating it changes nothing. Use `isTraktBlockedError`
to detect it and `describeTraktError` to log it in one line.

**Failing list syncs back off; they no longer retry every tick.** `syncDueLists`
used to deliberately leave `next_sync_at` untouched on failure so the list retried
on the next scheduler run. When Trakt's edge began 403ing (Aug 2026) that turned
into five production lists retrying hourly for days, each failure emitting three
full `AxiosError` dumps (`getTraktListItems` → `syncCuratedList` → `syncDueLists`)
— ~15 stack traces per tick, none of them new information. Now
`curated_lists.sync_failure_count` drives `syncRetryBackoffHours` (1h, 2h, 4h, 8h,
16h, capped at 24h), a success resets it along with `last_sync_error`, and the two
inner log lines drop to `debug` for a blocked/throttled Trakt so the operator sees
one actionable warning. A genuinely unexpected error still logs at `error` with the
full object attached — don't "simplify" that branch away.

The 24h cap is a flat ceiling, not a fraction of the list's own
`sync_interval_hours` — a list configured for `Monthly (30 days)` (720h, a real
option in the admin UI) still gets probed at most daily while failing, not
monthly. That's intentional (fast, cheap recovery detection beats honoring a
cadence the list currently can't meet), but it does mean every list converges to
the same ~24h floor during an outage regardless of how infrequently it's meant to
sync.

**The failure counter only resets on a *scheduled* success.** `POST
/api/lists/:id/sync` (manual sync, `features/external-services/routes/lists.ts`)
calls `syncCuratedList` directly and never touches `sync_failure_count` /
`last_sync_error` — those are only written and cleared inside `syncDueLists`. A
list can be backed off, fixed and synced manually, and still resume its next
scheduled failure at the *inflated* backoff its stale counter implies, since the
manual success never reset it.

**`sync_failure_count`, `last_sync_error`, and `last_sync_error_at` are not
surfaced anywhere yet** — not in the GraphQL `CuratedList` type, not in
`CuratedListsSettings.tsx`, despite `list.ts`'s resolvers already selecting
`cl.*`. Until that's wired up, the "operator sees one actionable warning" above
means the log stream only; there is no in-product way to see why a list stopped
syncing.

### TMDB Cache Service
- **Purpose**: Cache individual TMDB movie/TV show API responses for performance
- **Pattern**: Follows `tvShowCacheService` architecture (singleton, typed methods)
- **Storage**: `tmdb_cache` database table with JSONB response storage
- **Key feature**: Batch operations for efficient list items loading
  - `getCachedItems(queries[])` - Single query for multiple items
  - `cacheItems(items[])` - Bulk upsert in one query
  - `getOrFetchItems(queries[], options)` - Auto-fetch missing items with parallel TMDB calls
- **TTL**: Configurable via `cache_movie_data_hours` setting (default 24 hours)
- **Shared cache**: Same movie/TV show cached once, reused by lists, enrichment, search, etc.
- **Concurrency control**: `processWithConcurrencyLimit` (default: 5) *inside* the process-wide cap enforced by `tmdbGet`. Its own retry loop breaks immediately on a 429 — `tmdbGet` has already spent the backoff budget (see the TMDB invariant above).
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

#### ⚠️ `requests` TMDB columns are snapshots — only `imdb_id` self-heals

`POST /api/requests` (`features/requests/routes/requests.ts`) writes 11 TMDB fields —
`title, overview, poster_path, backdrop_path, year, release_date, vote_average,
genre_ids, content_rating, imdb_id, popularity` — off the **client-supplied
`req.body.movie`** (`year` is derived from it, the rest are copied). Nothing re-fetches them
at write time, and until Aug 2026 **exactly one was ever rewritten afterwards**: `imdb_id`,
once, only when NULL (`torrents/services/torrentSearchService.ts`). Five more are now
repaired by the scheduled refresh described below; the rest still never change.

**There are two write paths, not one.** `shared/graphql/resolvers/request.ts` has its own
INSERT over the same columns. The web client uses REST today, so the GraphQL one is
latent — but anyone "fixing the write path" will fix only half of it.

This has shipped as a user-visible bug three times: `release_date` synthesized as
`<year>-01-01`, episode air dates, and `vote_average` frozen at the genuine pre-release
`0` for 29 of 258 production movie requests (measured 2026-08-14). Each was repaired the
same way — fix the write path, then a one-shot `backend/backfill-*.js`.

**Before assuming a `requests` column is current, check whether anything updates it.**
Two consequences that surprise people:

- **Enrichment repairs the browser only.** `GET /api/movies/enrich/:movieId` returns live
  TMDB values and the client's `{...movie, ...enrichmentData}` spread
  (`src/shared/contexts/MovieCacheContext.tsx`) lets them win — but that merge carries a
  hand-maintained per-field override list, and it is lazy (IntersectionObserver), so the
  stale value renders until the card scrolls into view.
- **Server-side consumers never see that repair.** Approval/rejection emails and put.io
  deletion scoring (`storage/services/mediaDataAggregationService.ts`, which consults
  `requests` *ahead of* the caches) read the stored column.

**The standing fix is `requests/services/requestMetadataRefreshService.ts`**, run at the top
of the scheduler tick (so anything composed later in the same tick reads repaired values).
It copies `vote_average`, `popularity`, `release_date` from `tmdb_cache` and the two
`rotten_tomatoes_*` scores from `api_response_cache` — pure SQL over caches the app already
maintains, no external calls, and a no-op once converged. **Extend that service rather than
writing a fourth one-shot `backfill-*.js`.** It deliberately leaves
`poster_path`/`backdrop_path` alone (those may hold Plex-sourced or proxy-rewritten URLs, so
copying a bare TMDB path would break images) and guards `vote_average` on `<> 0`, since a
cache entry predating release would otherwise reintroduce the frozen zero.

Three limits on it:

- **It only runs while the scheduler is enabled.** `plex_auto_detection = false` silently
  stops snapshot repair along with everything else on that tick.
- **It cannot repair a request with no `tmdb_cache` row** — locally that was 45% of movie
  requests, since the cache only warms for titles something has actually fetched. The
  `backfill-*.js` scripts have a second, API-backed phase for exactly that population, so
  **keep them**; they are the way to force a full repair, not dead weight the service
  replaced.
- **Scales must match.** `requests.vote_average` is `NUMERIC(3,1)` while
  `tmdb_cache.vote_average` is `NUMERIC(4,2)`, so the statement rounds on *both* the
  assignment and the comparison. Without that, storing `7.23` as `7.2` leaves the row
  permanently unequal to the cache and it is rewritten every tick forever — ~72% of cached
  ratings carry a hundredths digit. Check the two scales before adding a column here.

`runtime`, `genres`, `background_url` and `clear_logo_url` are never written. `genres` and
the two URL columns used to be *read* anyway, by the "Torrents now available — Admin Action
Required" email — so that email's genre line, background and clearLogo were always blank.
Fixed Aug 2026: it now derives genres from `genre_ids` and joins `media_image_cache` for
artwork. The columns remain unwritten; **don't start reading them again.**

TV is unaffected: `requests` never stores a TV `vote_average`, and `tv_shows` re-upserts
it on every new episode request.

**The backfill scripts resolve the TMDB key from the `settings` table FIRST, env second.**
The deployed env file carries `TMDB_API_KEY=configured_in_database` — a 22-character
*placeholder* written by `.github/workflows/ci.yml`, because
`deployment/scripts/deploy-*.sh` refuse to deploy without a non-empty `TMDB_API_KEY=`
line. The real 32-character v3 key lives in the settings table. An env-first script
therefore 401s on every row while the app works fine (observed 2026-08-14).
`backfill-movie-release-dates.js` and `backfill-episode-air-dates.js` both had this
backwards; `backfill-request-vote-averages.js` was written settings-first.

`configHelper` now nulls out that placeholder (and the `your_*_api_key_here` forms) via
`PLACEHOLDER_API_KEYS`, so an empty settings row surfaces "API key not configured" instead
of a wave of 401s that reads like a TMDB outage. Add any new sentinel to that set rather
than to a caller.

#### ⚠️ OMDb: three stored shapes, and a legacy `null` that means "absent **or** failed"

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

## Background Services
### Availability Checker
- **Scheduled checking**: Periodic torrent availability scans
- **Smart queuing**: Priority-based request checking
- **Health monitoring**: Service status and error tracking
- **Rate limiting**: Respectful external API usage

### Plex Sync Service
- **Library monitoring**: Real-time Plex content updates
- **Status updates**: Automatic request status changes
- **User watching**: Watch status synchronization
- **Content matching**: Accurate content identification

### Scheduler Service
- **Background tasks**: Automated system maintenance
- **Configurable intervals**: Flexible scheduling options
- **Health monitoring**: Service health and performance tracking
- **Error recovery**: Automatic restart and error handling

### Server-Sent Events (SSE) System
- **Real-time updates**: Push notifications from server to connected clients
- **Connection management**: Singleton SSEManager tracks all active connections
- **Event broadcasting**: Notify all clients or specific users of changes
- **Automatic reconnection**: Frontend handles reconnection with exponential backoff
- **Heartbeat mechanism**: Keep connections alive with periodic pings (30s intervals)
- **Event types**: `connected`, `request:changed`, `heartbeat`

### NAS storage snapshots
- **Scheduled + manual**: the scheduler snapshots on `nas_storage_check_interval_hours`; admins trigger one from the NAS Storage page
- **Shell-based walk**: `find … -exec stat` per library (movies, tv, and an "other" bucket that prunes the first two)
- **Progress over SSE**: per-user `nas:*` events, never a global broadcast
- **Service location**: `backend/src/features/admin/services/nasStorageService.ts`

#### ⚠️ Invariant: every filesystem walk claims the one scan slot

`claimScanOrConflict` is the **only** way to start a NAS walk, and there is exactly
one slot. Two concurrent walks interleave their `nas:scan-progress` events on the
same SSE connection with nothing to tell them apart, and no client can disentangle
that. It was reachable by ordinary use — one admin on the web client and one on the
phone, or one admin on two devices.

Four entry points claim it. **Any new walk must too**, or the guarantee stops being
one:

| Entry point | Claims via | On conflict |
|---|---|---|
| `POST /snapshot` | `startSnapshot` | returns the status object → route answers **409** |
| `GET /overview?refresh=true` | `getNASOverview(false)` | throws `NASScanInProgressError` → **409** |
| `GET /current` | `scanCurrentMetrics` | throws `NASScanInProgressError` → **409** |
| scheduler tick | `takeSnapshot` | logs and **skips** — a busy slot is normal for a timer, not exceptional |

Rules when touching this path:

1. **The claim is synchronous, and must stay that way.** The check and the write
   happen in one turn of the event loop, which is the whole reason two overlapping
   requests cannot both observe an idle slot. Putting an `await` between them
   reintroduces the race in a form that no test with deterministic timing will catch.
2. **Release in a `finally`.** A walk that throws — or is cancelled — must free the
   slot, or the feature wedges until the process restarts. `runClaimedSnapshot` and
   both live-scan wrappers do this.
3. **`isCancelled` resets on claim, not on a timer.** It used to be cleared by a 1s
   `setTimeout` in `cancelScan`, which could still be pending when the next scan
   started and would abort it before its first directory.
4. **`getCurrentMetrics` does *not* claim** — it is the shared inner walk, called by
   `runSnapshot` while the slot is already held. Call `scanCurrentMetrics` from a
   route; call `getCurrentMetrics` only from something that already owns the slot.

#### ⚠️ The NAS SSE event contract

Ordering is a promise clients are allowed to rely on, and `docs/API.md` states it:

```
nas:scan-start → nas:scan-progress × N → nas:scan-complete (per library) → nas:scan-finished
```

- **`nas:scan-start` is broadcast before the walk**, off `resolveLibraryTargets()`.
  It used to be sent *after* `getCurrentMetrics` — which is what walks the filesystem
  and emits every progress event — so the real wire order was `progress × N → start`,
  and both clients carried an idempotent-reset guard purely to survive it.
- **`nas:scan-complete` carries final totals and deliberately omits `currentPath`.**
  That absence is the signal a library is done; the web client's per-library "Done"
  marker keys off exactly it. The event was documented and subscribed to for months
  but never emitted, so that marker was dead UI.
- **`nas:scan-finished` also fires on failure** (in a `finally`), because a client
  that saw `scan-start` is showing a scan and would otherwise sit there forever. It
  is suppressed after a cancellation, which sends `nas:scan-cancelled` instead.
- **Every NAS event uses `broadcastToUser`.** `nas:scan-cancelled` used
  `sseManager.broadcast`, so one admin cancelling cleared every other admin's scan
  card; it now goes to the scan's owner and the canceller only.
- **A scheduler scan has no `userId` and therefore emits nothing.** Anything relying
  on NAS events to observe a scan will silently miss every scheduled one — use
  `GET /api/nas-storage/status`.
- **Progress events take their `libraryType` from the caller**, not from
  `dirPath.includes('Movies')`, which mislabelled a movies path as `tv` and put
  progress on a different library than its own completion event.

#### ⚠️ Cached NAS overview stats are derived, not measured

`getLatestSnapshot` reports `filesystem.usedBytes` as **configured capacity
(`nas_total_capacity_gb`) minus the sum of every library's `directory_bytes`** — the
same arithmetic the live path uses, because Docker cannot read the NAS via `df` on
the deployment host. Do not "fix" this to `statvfs`: the live path already discards
statfs for this reason, and making only the cached path use it would put the two
permanently at odds.

Two consequences:

- **It cannot see anything on the volume outside the configured library paths.**
- **The query must cover every configured path, "other" included.** It filtered to
  movies and TV while `takeSnapshot` writes an `other` row and `GET /snapshots`
  returns it unfiltered, so "Other" appeared during a scan and vanished after it, and
  the timeline chart disagreed with the overview card on total used. It filters to the
  *currently configured* paths rather than dropping the `WHERE`, so a renamed path
  cannot linger as a phantom library.

`used_bytes` and `directory_bytes` are written to the **same value** per library row,
so any query treating a single row's `used_bytes` as whole-filesystem usage is reading
one library's size. That is what made the overview able to render "storage healthy"
with the volume nearly full.

Known gap: `getSnapshots` (`GET /snapshots`) is unfiltered, so it still returns rows
for retired library paths that the overview correctly ignores.

Regression test: `features/admin/services/__tests__/nasStorageService.scan.test.ts`,
which covers the guard, event ordering, cancel targeting, and the derived totals.

## Security Practices
- **Input validation**: Comprehensive request validation
- **SQL injection prevention**: Parameterized queries only
- **XSS protection**: Output sanitization and encoding
- **Rate limiting**: API abuse prevention
- **Secure headers**: Security headers for all responses
- **Audit logging**: Comprehensive activity tracking

### CORS origin resolution (single source of truth)

All CORS origin decisions resolve through **`shared/utils/corsOrigin.ts`**. Three
consumers call it: the global `cors()` in `index.ts`, the GraphQL middleware in
`shared/graphql/server.ts`, and the image proxy in `features/plex/routes/plex.ts`.
Do not inline another copy — the four copies drifting apart is the bug this
module exists to prevent.

**Invariants:**

- **Permissive environments are an allowlist, not a negation.** `development` and
  `test` get the any-localhost-port rule; everything else — unset, misspelled,
  `staging` — takes the strict `CORS_ORIGINS` allowlist, so a container that
  loses its `NODE_ENV` fails closed. **Never reintroduce
  `NODE_ENV !== 'production'` on this path**: it inverts the default, and it is
  the original bug.
- **Development must accept any localhost port.** In dev the frontend talks
  *directly* to `http://localhost:3001` (`src/shared/utils/apiClient.ts`,
  `src/shared/graphql/client.ts` both bypass the Vite proxy), and Vite has no
  `strictPort`, so its port drifts off 3000. A rejected preflight is silent — the
  request is never sent, so the symptom is missing data, not a network error.
  This is how TV show seasons vanished from the show details page with nothing in
  the console.
- **`canEchoOrigin` is private on purpose.** It reads like an authorization
  predicate but is not one: it returns false for a *missing* Origin, and
  same-origin requests, health checks, curl, and every PlexDrop native client
  send no Origin header. Never export it or reach for it in auth middleware — it
  would reject all of them.
- **Handlers that write the header themselves use `corsOriginForResponse`**, which
  returns the first *allowed* candidate or the environment default, never
  caller-supplied input. Pass candidates in priority order
  (`[originHeader, refererDerivedOrigin]`). It always returns a non-empty string,
  so `res.setHeader` cannot throw `ERR_HTTP_INVALID_HEADER_VALUE`.
- **Referer-derived origins are rebuilt from a parsed `URL`**, never string-matched
  against the raw header. That is what makes
  `http://localhost:3004@evil.com/` resolve to `evil.com` and fail the check.
- **Echoing a per-request origin requires `Vary: Origin`.** `/api/plex/proxy-image`
  is served `Cache-Control: public, max-age=31536000`; without `Vary` a shared
  cache can hand one origin's `Access-Control-Allow-Origin` to another.

**A blank `CORS_ORIGINS` falls back to the built-in default and warns at startup.**
CI writes `CORS_ORIGINS=$CORS_ORIGINS` unconditionally, so a missing GitHub secret
reaches production as an empty value. `isUsingDefaultAllowlist()` detects it and
`index.ts` logs a warning, because the fallback matches no real deployment origin
and the production frontend is same-origin behind nginx — nothing visibly breaks
until some other consumer appears.

**Deliberately outside this module:** `/api/plex/proxy-thumb` and the HLS streaming
proxy (`features/plex/routes/streaming.ts`) send a constant
`Access-Control-Allow-Origin: *` with no credentials. A constant does not vary by
request, so it needs no `Vary` — and do not "consolidate" them onto the allowlist,
it would break streaming.

**Gotcha — a route-level `router.options(...)` runs only for *rejected* origins.**
The global `app.use(cors(...))` in `index.ts` precedes every router with the `cors`
package's default `preflightContinue: false`. When the origin is *allowed* it
answers the preflight and never calls `next()`, so the route handler is skipped —
and in production, where `origin` is an array (always truthy), that is every
preflight, making `router.options('/proxy-image')` dead code there. But when the
dev origin callback returns `false`, `cors` does `next(err2)` with a null error and
the request falls through to the route. Don't assume either "always runs" or "never
runs"; check which branch you're reasoning about.

## Error Handling
- **Structured errors**: Consistent error response format
- **Error classification**: Client vs server error handling
- **Logging strategy**: Comprehensive error logging
- **User-friendly messages**: Clear error communication
- **Retry logic**: Automatic retry for transient failures

## Performance Optimization
- **Connection pooling**: Efficient database connections
- **Query optimization**: Indexed queries and performance monitoring
- **Caching strategy**: Response caching for expensive operations
- **Compression**: Response compression for large payloads
- **Monitoring**: Performance metrics and alerting

## Testing Strategy
- **`*.db.test.ts` run real SQL against a real Postgres.** `jest.globalSetup.js` probes
  `DB_*` → `DATABASE_URL` → the docker-compose.local defaults (`plex_user`/`plex_requests`)
  and publishes the first that answers as `TEST_PG_CONFIG`; the suites `describe.skip`
  themselves when it's absent, so `npm test` is green without Docker. **In CI an
  unreachable database throws instead of skipping.** Don't reintroduce a hardcoded
  `test_user` — that role only exists in CI. See
  [docs/testing/TESTING.md](../../docs/testing/TESTING.md).
- **Unit tests**: Service and utility function testing
- **Integration tests**: API endpoint testing with database
- **External service mocking**: Reliable testing without dependencies
- **Database testing**: Transaction-based test isolation
- **Performance testing**: Load testing for critical endpoints

### ⚠️ `tsc` does not type-check test files — `npm test` is the only type gate

`backend/tsconfig.json` carries `"exclude": [..., "**/*.test.ts", ...]`, so
`npx tsc --noEmit` (and `npm run build`, which is bare `tsc`) **skips every test
file and exits 0 on type errors inside them**. Type errors in tests surface only
when ts-jest compiles them, i.e. when you actually run `npm test`.

This reads as a clean typecheck on a change whose tests don't compile. A review
pass reported "tsc clean" on exactly such a change; `npm test` then failed the
whole suite with `TS2345` before running a single assertion.

**The exclusion keys off the `.test.ts` filename, not the `__tests__` directory**
(verified with probe files in both shapes):

| File | `tsc` | ts-jest |
|---|---|---|
| `__tests__/foo.test.ts` | **ignored** | type-checked |
| `__tests__/helpers.ts` | type-checked *and emitted to `dist/`* | type-checked |

So a shared helper parked in `__tests__/` without the `.test.ts` suffix is
compiled into the shipped build. Give it the suffix, or keep it out of `src/`.

Corollary — **`Response` in a backend test is usually the wrong `Response`.**
Route tests import `import type { Request, Response } from 'express'`, so a bare
`as unknown as Response` on a mocked `fetch` result casts to *Express's*
`Response` and fails to satisfy `fetch`'s return type. Qualify it:
`as unknown as globalThis.Response`. `tsc` will not warn you; only `npm test` will.

### ⚠️ Pin the test schema on the pool — `SET search_path` does not hold

A `*.db.test.ts` suite isolates itself in a timestamped schema, but the route
handler under test issues **unqualified** SQL (`FROM requests`), so those fixtures
are only reached via `search_path`. `SET search_path` is *session*-scoped: it
applies to the single pooled connection that ran it. Recycle that connection
(pg's default `idleTimeoutMillis` is 10s) or open a second one (any concurrent
query) and the new connection has the default path instead.

Locally that fails **silently**, because `globalSetup` resolves to the
docker-compose dev database: `requests`, `users`, `tv_shows` and
`request_follows` all exist in its `public` schema with real rows, so a drifted
connection returns live data and the assertions start depending on the
developer's own request history. CI hides it — its `public` is an empty,
unmigrated `test_db`, so the same drift throws `relation "requests" does not
exist`. Measured with a forced recycle: 3 of the 4 tests in
`newlyAvailable.db.test.ts` failed against real data before this was fixed.

Two rules, both applied in that suite:

1. **Pass `options: '-c search_path=<schema>'` to the `Pool` constructor.**
   Postgres applies it to every connection the pool opens, so it cannot drift.
   It works with both config shapes `globalSetup` publishes (discrete params and
   `connectionString`). Never rely on a one-off `SET`. A path naming a
   not-yet-created schema is ignored, so pinning before `CREATE SCHEMA` is fine.
2. **Leave `public` out of the path.** A table the suite forgot to create then
   fails loudly and identically in both environments, instead of quietly
   resolving to a real dev-database table on a developer's machine.

Writes in these suites are schema-qualified, so pointing them at the dev database
corrupts nothing — this is about read isolation and whether the assertions mean
anything.

## Deployment Architecture
- **Docker containers**: Consistent deployment environment
- **Environment configuration**: Environment-specific settings
- **Health checks**: Container health monitoring
- **Graceful shutdown**: Proper resource cleanup
- **Rolling updates**: Zero-downtime deployments

## Monitoring & Observability
- **Application logs**: Structured logging with levels
- **Error tracking**: Comprehensive error monitoring
- **Performance metrics**: Response times and throughput
- **Health endpoints**: Service health monitoring
- **Audit trails**: User activity and system changes

## Development Workflow
- **Hot reloading**: Automatic server restart during development
- **Type checking**: Real-time TypeScript validation
- **Database migrations**: Version-controlled schema changes
- **Testing integration**: Automated testing in CI/CD
- **Code quality**: Linting and formatting enforcement

## Troubleshooting
- **Database issues**: Connection and query debugging
- **External API problems**: Timeout and rate limiting issues
- **Authentication failures**: JWT and session management
- **Performance problems**: Query optimization and caching
- **Service failures**: Background service debugging

## Logging Standards & Guidelines

### Overview
The backend uses a standardized logging system built on the `Logger` utility (`backend/src/utils/logger.ts`). This provides structured, environment-aware logging with configurable levels and secure data handling.

### Creating Service-Specific Loggers

Always create a dedicated logger for each service or route module:

```typescript
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('ServiceName');
```

**Examples from the codebase:**
- `createServiceLogger('Plex')` - plexService.ts:168
- `createServiceLogger('PasswordAuth')` - passwordAuth.ts:7

### Log Levels & When to Use Them

The Logger supports four levels with automatic environment-based filtering:

#### ERROR - Critical failures requiring attention
**Use for:**
- Database connection failures
- External API errors (Plex, TMDB, Jackett)
- Authentication failures
- Unhandled exceptions
- Data integrity issues

```typescript
logger.error('Failed to initialize Plex service:', error);
logger.error('Database query failed when finding matching requests:', error);
logger.error('Plex authentication timeout for ${username} (attempt ${attempt}/${maxRetries}):', {
  errorName: error.name,
  errorMessage: error.message
});
```

**Best practice:** Include error object as second parameter to capture stack traces.

#### WARN - Potential issues that don't block operations
**Use for:**
- Deprecated API usage
- Fallback to default values
- Rate limit approaching
- Configuration issues (non-critical)
- Retry attempts before failure

```typescript
logger.warn('Plex token not configured, some features will be unavailable');
logger.warn('Cache miss, fetching from database');
```

#### INFO - Important operational events
**Use for:**
- Service initialization/shutdown
- Successful authentication events
- Completed batch operations
- Status changes (request approved, movie available)
- Important business logic milestones

```typescript
logger.info('Plex authentication successful for ${username} on attempt ${attempt}');
logger.info('Server authorization check passed for user:', username, `(${user.email})`);
logger.info(`Retrieved ${sortedMovies.length} recently added movies from Plex`);
```

**Special INFO methods:**
```typescript
logger.status('🔧 Service starting...');  // Service lifecycle events
logger.success('✅ Migration completed'); // Successful operations
logger.batch('Plex movie detection scan completed', libraryCount, 'scanned 3 libraries, 12 movies processed');
```

#### DEBUG - Detailed diagnostic information
**Use for:**
- Internal state changes
- Detailed API request/response data
- Cache hits/misses
- Search query details
- Performance timing

```typescript
logger.debug('Cache hit for movie search: ${query}');
logger.serviceDebug('plex', `Found ${shows.length} TV show(s) matching "${title}" in library ${libraryKey}`);
```

**Service-specific debug logging:**
```typescript
logger.serviceDebug('plex', `Retrieved Plex server machine ID: ${machineIdentifier}`);
```
Enable with environment variable: `DEBUG_PLEX=true`

### Environment-Based Log Level Control

Log levels are controlled via the `LOG_LEVEL` environment variable:

```bash
# Development (default: DEBUG - shows everything)
LOG_LEVEL=DEBUG

# Production (default: INFO - hides DEBUG logs)
LOG_LEVEL=INFO

# Error-only mode
LOG_LEVEL=ERROR
```

**Automatic defaults:**
- Development (`NODE_ENV=development`): DEBUG level
- Production (`NODE_ENV=production`): INFO level

### Secure Logging for Sensitive Data

**NEVER log sensitive information directly.** Use `secureLogging` utilities to automatically mask sensitive fields.

```typescript
import { maskSensitiveData, secureLog, secureLogError } from '../shared/utils/secureLogging';

// Automatically masks password, token, api_key, secret, etc.
secureLog('User login attempt:', { username, password, token });
// Output: { username: "dave", password: "[MASKED]", token: "[MASKED]" }

secureLogError('Authentication failed:', error);
```

**Sensitive fields auto-masked:**
- `password`, `token`, `plex_token`
- `api_key`, `secret`, `key`
- `auth`, `oauth`, `jwt`, `refresh_token`

**Best practice:** When logging request bodies or database records, always use `maskSensitiveData()`.

#### ⚠️ `logger.warn`/`logger.error` build TWO copies — both must be sanitized

`warn`/`error` write a console copy **and** a Sentry copy. The console copy has
always gone through `sanitizeErrorForLogging`; the Sentry `extra` payload used to
be built from the **raw** args, and that shipped API keys to Sentry in cleartext.

The trap is the guard `typeof arg === 'object' && !(arg instanceof Error)`:
**an AxiosError *is* `instanceof Error`**, so it fell straight through to
`extra['arg_N'] = arg` untouched. `maskSensitiveData` is the last thing before
the wire and it masks by **key name**, which cannot reach a credential embedded
in a *string* — namely `error.request._header`, the full outgoing request line
and headers:

```
GET /3/person/popular?api_key=… HTTP/1.1\r\n…\r\nX-Plex-Token: …
```

Around 800 call sites pass a raw error as the last argument (`logger.warn('…:',
err)`), so this was never fixable site-by-site — it is fixed centrally, in two
layers:

1. **`utils/logger.ts`** builds `extraData` from `sanitizedArgs`, the *same*
   copies the console gets. Never reintroduce a second, unsanitized traversal of
   `args` — that divergence is the whole bug.
2. **`shared/utils/secureLogging.ts`** redacts HTTP transport internals
   (`_header`, `headers`, `socket`, `agent`, and any object carrying `_header`)
   and scans **string values** for `…&api_key=…`-style credentials via
   `redactSensitiveQueryParams`. Layer 2 catches raw errors nested inside a
   wrapper object, which layer 1 does not descend into.

`SENSITIVE_PARAMS` lives in `secureLogging.ts` and is imported by `logger.ts`
so the two redaction paths can't drift.

Not covered, and worth knowing before changing Sentry config: `logger.error`
hands the raw `Error` to `Sentry.captureException` for the stack trace. With this
repo's `Sentry.init` (no `extraErrorDataIntegration`, no `beforeSend`) only
name/message/stack are serialized — **enabling either would put the axios
`config`/`request` back on the wire.** Regression test:
`utils/__tests__/loggerSentryLeak.test.ts`, which asserts on the **Sentry**
payload. Asserting on `console.warn` passes against the vulnerable code, since
that copy was already sanitized.

### Format Expectations

All log messages are automatically formatted with timestamp, level, and service name:

```
[2025-10-12T22:30:15.123Z] [INFO] [Plex] Retrieved 12 recently added movies from Plex
[2025-10-12T22:30:16.456Z] [ERROR] [PasswordAuth] Login error: Error: Invalid credentials
[2025-10-12T22:30:17.789Z] [DEBUG] [Plex] Cache hit for movie search: "Inception"
```

**Message style guidelines:**
- Use clear, concise descriptions
- Include relevant context (usernames, IDs, counts)
- Use template literals for dynamic values
- Start with action verb for operations ("Retrieved", "Failed to", "Checking")

### Common Logging Scenarios

#### 1. API Request Lifecycle
```typescript
// Start of operation
logger.info(`Plex authentication attempt ${attempt}/${maxRetries} for user: ${username}`);

// Success
logger.info(`Plex authentication successful for ${username} on attempt ${attempt}`);

// Failure
logger.error(`Plex authentication failed for ${username} (attempt ${attempt}/${maxRetries}):`, {
  status: response.status,
  statusText: response.statusText
});
```

#### 2. Database Operations
```typescript
// Query execution (debug level)
logger.debug(`Executing query: ${query.substring(0, 100)}...`);

// Query errors (error level)
logger.error('Database query failed when finding matching requests:', error);

// Successful results (info level)
logger.info(`Found ${results.length} matching requests`);
```

#### 3. Batch Operations
```typescript
logger.info('Starting Plex movie detection scan...');

// Use batch() for summary
logger.batch('Plex movie detection scan completed', movieLibraries.length,
  `scanned ${movieLibraries.length} libraries, ${totalMoviesProcessed} movies processed, ${errorCount} errors`);
```

#### 4. Performance Timing
```typescript
import { Timer } from '../utils/logger';

const timer = new Timer(logger, 'Movie search operation');
// ... perform operation
timer.end('Movie search operation');
// Output: ⏱️ Completed: Movie search operation (1234ms)
```

### Integration with secureLogging Utilities

The Logger and secureLogging utilities work together:

1. **Logger** - Structured logging with levels and formatting
2. **secureLogging** - Automatic sensitive data masking

```typescript
import { createServiceLogger } from '../utils/logger';
import { maskSensitiveData } from '../shared/utils/secureLogging';

const logger = createServiceLogger('Auth');

// Log user data safely
logger.info('User login:', maskSensitiveData({
  username,
  password,  // Will be masked
  email,
  plex_token // Will be masked
}));
```

### Production Log Aggregation Considerations

**Structured logging benefits:**
- Timestamps in ISO 8601 format for easy parsing
- Service names for filtering by component
- Consistent format for log aggregation tools (Splunk, ELK, Datadog)
- Error objects include stack traces

**Log volume management:**
- Use DEBUG sparingly in production (`LOG_LEVEL=INFO`)
- Leverage `logger.serviceDebug()` for component-specific debugging
- Batch operation logging reduces noise (use `logger.batch()`)

**Best practices for production:**
- Set `LOG_LEVEL=INFO` in production environment
- Enable `DEBUG_<SERVICE>=true` only for specific troubleshooting
- Monitor error rates through log aggregation
- Include correlation IDs in logs for request tracing (future enhancement)

### Migration from Legacy Logging

**Old pattern (avoid):**
```typescript
console.log('User logged in:', username);
console.error('Error:', error);
```

**New pattern (use):**
```typescript
const logger = createServiceLogger('ServiceName');
logger.info('User logged in:', username);
logger.error('Error:', error);
```

**Legacy support:** The `log()` function is available for gradual migration but should be avoided in new code.

## Server-Sent Events (SSE) Architecture

### Overview
The SSE system provides real-time, unidirectional communication from server to client, enabling instant UI updates when backend services detect changes (e.g., scheduler finds movies available on Plex).

### Why SSE over WebSockets?
- ✅ **Unidirectional** - Server → Client is all we need
- ✅ **Standard HTTP** - Works through proxies and firewalls
- ✅ **Auto-reconnect** - Built into EventSource API
- ✅ **Lighter weight** - Simpler than WebSockets
- ✅ **Better browser support** - Native EventSource in all modern browsers

### Architecture Components

#### Backend Components

**1. SSEManager Service** (`backend/src/shared/services/sseManager.ts`)
- Singleton pattern for centralized connection management
- Tracks all connected clients with metadata (clientId, userId, connectedAt)
- Methods:
  - `addClient(clientId, res, userId)` - Register new SSE connection
  - `removeClient(clientId)` - Clean up disconnected client
  - `broadcast(event, data)` - Send to all connected clients
  - `broadcastToUser(userId, event, data)` - Send to specific user
  - `sendHeartbeat()` - Keep connections alive
  - `getStats()` - Connection statistics for monitoring

**2. SSE Routes** (`backend/src/features/admin/routes/sse.ts`)
- `GET /api/sse/events` - Main SSE endpoint (authenticated)
  - JWT token passed via query parameter (EventSource can't send headers)
  - Returns `text/event-stream` content type
  - Sends initial `connected` event
  - Heartbeat every 30 seconds
- `GET /api/sse/stats` - Connection statistics (admin only)
- `POST /api/sse/test-broadcast` - Manual event trigger (admin only, for testing)

**3. Event Emission Points**
- **Availability Service** (`availabilityCheckService.ts`)
  - Emits `request:changed` when content is confirmed available on Plex
  - Payload includes: changeType, requestId, status change, title, timestamp
- **Future**: Can be extended to other services (user actions, system events)

#### The availability-flip contract

`AvailabilityCheckService.updateRequestToAvailable()` is the **single** entry point for moving a request to available-on-Plex. It sets `status = 'available'` **and** `plex_available = true`, persists the Plex rating/library keys, broadcasts `request:changed` over SSE, invalidates `recently_added_plex` (plus `tv_show_cache` for episodes), notifies the owner (push always; email only when the user has an address), and fans out to "+1" followers.

Callers: the Plex `library.new` webhook, `tvRequestReconciler`, the admin bulk sweep, the scheduler forward-check (`plexAvailabilityService`), and `PlexAvailabilityService.manualCheck`.

Six invariants to preserve:

1. **The flip is atomically guarded.** The `UPDATE` carries `AND (status IS DISTINCT FROM 'available' OR plex_available IS DISTINCT FROM true) RETURNING id`, and notifications are skipped when it matches no row. That is what stops several unsynchronized detectors from each emailing/pushing the same user. Never add a second, local implementation of this flip — a divergent copy previously skipped SSE and follower fan-out and gated push on the user having an email.
2. **Callers must probe Plex read-only.** Do **not** write `plex_available = true` before calling (e.g. via `checkMovieAvailability`, which persists as a side effect). The guard keys off that column, so pre-stamping turns the flip into a no-op and silently suppresses the notification.
3. **Pass `tmdb_id` to every movie probe.** `isMovieAvailable` and `getMovieAvailabilityWithRatingKey` share one search ladder in `searchMovieInLibraryWithDetails`; supply the id and it resolves by TMDB GUID, omit it and the *same function* silently degrades to title-search-only — a different definition of "on Plex". The parameter is optional, so this is enforced by review, not by the compiler. Known residual divergence: the two entry points still use different default timeouts (3s for `isMovieAvailable`, 15s for `getMovieAvailabilityWithRatingKey`), so they can still disagree under a slow Plex. Remaining caller without an id: `movies/routes/plex.ts`.
4. **Every `plex_available = false` write is a notification trigger — treat it as one.** The guard uses that column as the "already notified" signal, so clearing it re-arms the flip. Only write `false` on an *authoritative* negative. Exactly three places write it — the reverse check (deliberate removal detection), the forward check's negative branch, and `manualCheck` — and all three bail out when `probeFailed` is set, for **both** movies and episodes. A phase that merely failed to *resolve* a row must never demote it: that is why the rating-key sync phase leaves availability untouched on a miss, and why `updatePlexAvailability` `COALESCE`s the Plex keys instead of nulling them.
5. **Both availability probes return `probeFailed` — never ignore it.** `isAvailable: false` means "it isn't there" *only* when `probeFailed` is false. `getMovieAvailabilityWithRatingKey` sets it when the service isn't configured, the connection is cooling down, the library list can't be fetched, there are no movie libraries, or **any** library search errored — a negative is authoritative only when *every* library answered, since with "Movies" + "4K Movies" the one holding the film may be the one that failed. `resolveEpisodeAvailabilityByTmdbId` sets it on a database error or a missing show tmdb id. Persisting a failed probe is how a Plex outage becomes a library-wide false "removed from Plex": the reverse check would demote every available movie in the batch, and the forward check would re-flip and re-notify all of them once Plex returned — the original loop, at batch scale, triggered by an outage instead of a title mismatch. Regression tests: `plexSearchService.probeFailure.test.ts`, `plexAvailabilityService.probeFailure.test.ts`, `plexEpisodeSyncLookup.test.ts`.

   The forward check assigns `probe` wholesale rather than copying fields, so the two branches can't drift — an earlier per-field copy is exactly how the episode branch lost `probeFailed`.

   `isMovieAvailable` deliberately does *not* report this: no caller ever *persists* its `false` (every persistence path is forward-only, acting on `true`). Around ten call sites do put that `false` straight into an API/GraphQL response, so during a Plex outage users transiently see "not on Plex" for content that is there — surfaced, never stored.

6. **Each notification channel must be independently isolated — email above all.** `send{Movie,TVShow}AvailableNotifications` fire four channels in sequence: email, push, the in-app inbox row (written *inside* `sendMediaAvailableNotification`), and the follower fan-out. They share one method-level `try/catch`, so **any un-wrapped `await` aborts every channel after it**. Email is first and by far the most fragile — it renders nine templates over caller-supplied values — so it is the one that must always carry its own `try/catch`. The movie path had one; the TV path did not, and that asymmetry silently killed **every TV availability notification from 2026-02-03 until 2026-08-23** — `5be0261d3` began passing the DB row's `first_air_date` into the un-wrapped call, and the `.split('-')` it lands on has been there since `d9627f54b` (2025-12-07). Date the span from those commits, not from row counts: the failure is deterministic, so nothing could have got through, but `notifications` is *user-deletable* (308 of 430 ids issued were already gone when this was diagnosed, and one user's surviving rows started at id 428), so a zero there is never evidence a notification was not sent. Trigger was a type lie, not a logic error: `sendTVShowAvailableNotifications` passed `tv.first_air_date` — a Postgres `date`, so a JS `Date` from pg — into `EmailData.firstAirDate`, declared `string`, and the templates' `.split('-')` threw `TypeError: data.firstAirDate?.split is not a function`. `pool.query()` rows are `any`, so the compiler saw nothing. Two lessons generalize: **normalize DB date values at the boundary** (`toIsoDateString` in `shared/utils/dateUtils.ts`; `normalizeEmailDates` in `emailService.ts` is the backstop), and **never widen a channel's blast radius by leaving an `await` bare** in these methods. Regression test: `availabilityCheckService.tvNotify.test.ts` asserts the push and fan-out still fire when the email throws.

##### Notification transports must be initialized before any emitter starts

`index.ts` initializes `pushNotificationService` and `apnsService` **first**, above `initializePlexAvailabilityService`, `SchedulerService.start()`, `scoringJobService.start()` and `initializeAvailabilityService`. Keep them there. Regression test: `src/__tests__/startupNotificationTransportOrder.test.ts` (a source-order scan, same approach as `omdbSingleClient.test.ts`).

They used to sit at the *end* of boot, and two ordering facts combined into a silent outage. The Plex availability service runs a check the moment it starts, and `scoringJobService.start()` sat between them `await`ing a full-library walk — 4m44s in production for 1727 movies + 89 shows. So for nearly five minutes after every restart the scheduler was flipping requests to available and sending their **emails**, while both push transports were still uninitialized: web push logged `Push service not initialized` per subscription, and APNs was skipped mutely because `isReady()` was false. Deploys restart the backend, so this fired on every deploy — the symptom is "I got the email and the modal but no push".

Two supporting rules, both load-bearing:

- **Never `await` a batch job in the boot sequence.** `scoringJobService.startWithSettings` arms its interval first and then kicks the startup recalculation off detached. The `await` it replaced carried the comment "Await to prevent race condition with interval setup" — a real concern, fixed by ordering the setup first, not by blocking the caller. Anything awaited in boot delays every service below it.
- **Delivery logs must report `{ sent, failed }`.** `sendMediaAvailableNotification` used to log `Sent ... to user N` unconditionally after the call, discarding the result — so reaching nobody logged identically to reaching every device, which is exactly why the outage above looked healthy. It now logs `Delivered ...` at info with counts, or warns when nothing was delivered. Push has no other observable; the log line is the whole signal. Regression test: `pushDeliveryLogHonesty.test.ts`.

##### Auto-archive ages from `available_at`, not `requested_at`

`buildArchiveAgePredicate` (`admin/services/schedulerService.ts`) is the single source for the auto-archive age comparison, used by all four archive queries. It measures from `COALESCE(available_at, requested_at)`.

Using `requested_at` — as all four queries originally did — is pathological for TV. A season is requested **once, up front**: one row per episode, all sharing that timestamp. Every episode that airs later is therefore *already* past the 24h threshold the instant it flips to available, so the next scheduler tick archives it. Observed on Lioness S3: E02 archived 11 minutes after becoming available, E03 after 17, E04 after 47. Episodes vanished from the UI while the user was still being told they had just arrived. Movies hid the bug because request→available is usually minutes.

`available_at` is best-effort (not every path that sets `status='available'` stamps it — see `STAMP_AVAILABLE_AT`), hence the `COALESCE`: legacy unstamped rows stay archivable rather than becoming immortal. Note `archiveMovieRequests` has no `content_type` filter, so it also sweeps episodes; the episode-specific query is a narrowing, not the only one that touches them.

##### The hourly duplicate-notification loop (fixed — don't reintroduce it)

Request 760 ("Kung Fu Hustle", tmdb 9470) pushed "Movie Available!" to its requester **once an hour for 24 hours**. Neither the guard nor any single phase was wrong in isolation; two phases disagreed and fed each other:

- Plex had the film indexed under its original title, `功夫`. TMDB-GUID lookup matched it; title search never could.
- `checkAvailableRequestsForRatingKeys` probed by title/year only, missed, and persisted `plex_available = false` — on a row that was on Plex.
- `checkDownloadingRequests` ran moments later. Its query carries the `OR (status='available' AND plex_available=false)` arm, so it picked the row up, probed **by tmdb_id**, matched, and ran the guarded flip — which now passed, because the previous step had just cleared the flag. Push + email sent.
- The flip left `plex_movie_key` NULL, restoring the exact precondition. Repeat next tick.

It stopped only because auto-archiving fired at 24h. Regression tests: `plexAvailabilityService.ratingKeySync.test.ts` and `pushNotificationService.availableCooldown.test.ts`.

As a blast-radius limiter — not a correctness mechanism — a user is not told the same request is available twice within `MEDIA_AVAILABLE_COOLDOWN_HOURS` (24h). `pushNotificationService.wasMediaAvailableRecentlySent` is the check; it is applied in **two** places on purpose:

- `availabilityCheckService.sendMovie/TVShowAvailableNotifications`, gating the **owner's** email + push together. Gating only the push would still have sent 24 duplicate emails. It must gate *only* those two channels — an early `return` there would also skip the follower fan-out at the end of the same method, silently dropping everyone who "+1"d the request.
- Inside `sendMediaAvailableNotification` itself, catching every other caller — notably the per-follower "+1" fan-out, which needs an independent cooldown per follower.

It fails open on lookup error and suppresses before the inbox write, so a suppressed notification leaves no trace. Two consequences to know: the cooldown state lives in `notifications`, which users can delete (self-service only — no cross-user impact); and the only signal a suppression happened is a `logger.warn`, so a future oscillation would be quieter than the one that exposed this bug.

**`pushNotificationService` is the only writer of media inbox rows.** Every `notificationLogService.record`/`recordForAdmins` call for a media notification lives inside a `send*Notification` method, next to the `getPosterPathByRequestId` lookup that gives the row its `poster_path` (plus `request_id` and `url`, which the iOS client needs to route a tap). A caller that also records is writing a *second* row for the same event, and — having no poster lookup of its own — a poster-less one. `followNotifier` did exactly that: it was written a month after inbox persistence shipped, so every "+1" follower got two `media_available` rows, one complete and one rendering as a bare glyph in the iOS inbox. Its inbox parameter is now gone, so the mistake is a compile error rather than a review catch. `sendTasteProfileUpdatedNotification` is the sole deliberate poster-less row: it names no media. Regression test: `followFanout.test.ts` mocks `notificationLogService` and asserts the fan-out never records.

**Whatever you pass as `requestId` must vary per real availability event.** `tv-shows/routes/tv-show-requests.ts` once passed `RETURNING`'s first row from an UPDATE with no status predicate — pinned to the show's oldest episode forever, which would have collided with this cooldown and swallowed genuine "more episodes are ready" notifications. It now restricts the UPDATE to actual transitions and notifies with each recipient's own `MIN(r.id)` from that set.

Follow-ups not addressed here: `isMovieAvailable`/`getMovieAvailabilityWithRatingKey` should collapse into one function with a required `tmdbId` (turning invariant 3 into a compiler check) and a single shared timeout; suppression should be observable (a counter or `plex_availability_logs` row) rather than warn-only.

##### The put.io flip is DELAYED until the file actually lands (Aug 2026)

`syncTransferProgress` (`external-services/routes/putio.ts`) used to write a plain `SET status = 'available'` the instant put.io reported `COMPLETED`. That is no longer true, and the difference matters: put.io `COMPLETED` only means the file reached put.io's **cloud**. A separate optional daemon (`putio-plex-processor`, polled through `services/processorStatusService.ts`) then rclone-downloads it and copies it to the media share — the "final mile", which is often the longest part. Flipping at put.io completion told the user the film had arrived while gigabytes were still moving.

`shouldFlipToAvailable` (`services/delayedFlip.ts`) is now the single decision point. **It can only ever DELAY the flip, never block it.** Every degraded input — kill switch off, daemon unreachable, transfer uncorrelated, safety valve expired — returns to the exact pre-integration behaviour of flipping on `COMPLETED`. Preserve that property in any change here: the daemon is optional and may never be installed at all.

Five supporting facts, each of which has already been a bug:

- **`IN_FLIGHT_TRANSFER_PREDICATE` (`putio.ts`) needs its second arm.** A deferred row is written back as `putio_transfer_status = 'COMPLETED'` while `status` stays `'acquiring'`. Arm 1 (`putio_transfer_status NOT IN ('COMPLETED', 'ERROR', 'NOT_FOUND', 'SEEDING')`) excludes it, so without `OR (putio_transfer_status IN ('COMPLETED', 'SEEDING') AND status IN ('acquiring', 'approved'))` the row drops out of the *very next* poll and strands in `'acquiring'` forever — the delay becomes permanent. Same family of trap as the `plex_available = false` arm below.
  - **Arm 2 must list `SEEDING`, not just `COMPLETED`.** put.io does not always land on `COMPLETED`: a torrent it finishes is parked in `SEEDING` and stays there while it seeds, so a seeding row is put.io-done in exactly the sense this arm cares about. While arm 2 covered only `COMPLETED`, every seeding torrent dropped out of polling the instant put.io finished — no tick, no `computeStage`, no SSE — and its card sat on put.io's own "done" rendering (checkmark + "Downloaded") until Plex indexed the file. `computeStage` carries the matching `SEEDING` arm for the same reason. This does **not** widen the flip: `shouldFlipToAvailable` still returns false for anything but `COMPLETED` (`delayedFlip.ts:22`), so seeding rows keep being flipped by the Plex-side detector.
  - **The seeding arm needs its own time bound, and `status IN ('acquiring','approved')` is not enough.** That exemption from the flip is exactly the problem: a `COMPLETED` row is self-limiting because it flips within `processor_landing_timeout_minutes` and falls out, but *no poller path can end a seeding row*. If the processor never lands the file and Plex never indexes it, the request stays `'acquiring'` forever — and would be polled every 5 seconds forever with it, holding `hasActiveTransfers()` (and the put.io API calls) open indefinitely. The arm therefore also requires `putio_transfer_completed_at > CURRENT_TIMESTAMP - INTERVAL '24 hours'`. That backstop is deliberately far longer than any sane landing timeout (default 30 min) so it can never pre-empt the real valve. For it to work, **`putio_transfer_completed_at` must stamp on `SEEDING` too** — guarded on `COMPLETED` alone it stayed NULL forever for a straight-to-SEEDING torrent, so `completedAtMs` fell back to `Date.now()` every tick, restarting the landing timeout and preventing the verdict from ever reaching `timed_out`. Stamping does not widen the flip either, since `alreadyCompleted` keys on the *persisted* status being `COMPLETED`.
- **Never write `putio_transfer_status = NULL` to "reset" a row.** Both predicate arms compare against a value, and SQL `NULL NOT IN (...)` and `NULL = 'COMPLETED'` both evaluate to NULL, so a NULL column fails *both* and the row becomes invisible to the poller. Use `'DOWNLOADING'`. This matters at the "transfer already exists, and `getTransfer()` failed" fallback in `acquisition/putioProvider.ts`, which both manual-download routes (movie and episode) reach: only the admin cancel route clears `putio_transfer_status`, so a request that was available once and was moved back to `wanted` still carries `'COMPLETED'`. Re-downloading it without a reset lands it as `acquiring` + `COMPLETED`, arm 2 selects it, the landing detector has never seen the transfer so `correlated` is false, and the uncorrelated degraded arm flips it to `available` on the next tick at 3% downloaded. Regression test: `requests/routes/__tests__/putioAlreadyExistsResetsTransferStatus.test.ts`.
- **Deleting or cancelling an in-flight request must release its put.io transfer — through `putioTransferRelease.ts`, never `putioService.deleteTransfer` directly.** A transfer left on put.io makes the next add of the same torrent answer "already exists", and both download paths then *relink* the finished transfer, so a re-requested title shows as downloaded instantly (Magnum P.I., Sept 2026). Every `DELETE FROM requests` path (REST and GraphQL) calls `releaseDeletedRequests(deletedRows)` from `features/acquisition`, which hands put.io's rows to `releaseInFlightTransfers`; each path must `RETURNING status, putio_transfer_id`; the cancel route unlinks its row first and then calls `releaseTransferIfUnused`. The helper only deletes once **no** `acquiring`/`approved` row still references the transfer, because a season pack is one transfer shared by every episode — the old cancel route deleted it outright and killed the siblings' download. Cancelling a put.io transfer keeps its downloaded files.
- **Two settings govern it** (migration `192_add_processor_status_integration.sql`). `processor_status_enabled` is the kill switch: false reverts *every* processor-driven behaviour, including the delayed flip, to the pre-integration status quo. `processor_landing_timeout_minutes` (default 30) is a daemon-independent safety valve — that many minutes past put.io `COMPLETED`, the request flips regardless. A failed settings read is treated as "disabled" on purpose: a settings outage must never hold a request in `'acquiring'`.
- **The daemon's address is resolved on every poll, not once at startup** (`resolveConfiguredStatusdUrl`, `processorStatusService.ts`). Order: the `processor_status_url` setting (migration 217, Settings › Download client › Drovie Downloader card), then `PUTIO_STATUSD_URL`, then the old `/.dockerenv` guess. Saved wins over env as for every setting. A changed address resets the cached snapshot, so a reading from the old daemon is never shown as the new one's. The self-host compose's `downloader` profile sets `PUTIO_STATUSD_URL=http://downloader:9494`.
- **The degraded path attaches no `stage` at all.** With the kill switch off or the daemon unreachable, the SSE payload is emitted unchanged (`trackResult.payload`) rather than through `transferStateTracker.withProcessorData`. The web client branches on `stage` being *present*, so attaching it unconditionally would switch every download to the stepper and pin a permanent "Possibly out of date" banner on a deployment with no processor. Regression tests: `external-services/routes/__tests__/putioSyncFinalMile.test.ts`.
- **The forward check must include `'acquiring'`.** `plexAvailabilityService`'s scheduled forward check selects `r.status IN ('pending', 'wanted', 'acquiring')`. Holding a request at `'acquiring'` through the final mile drops it out of that query, and the scheduler stops probing Plex for it entirely. All three statuses are pinned by `plex/services/__tests__/plexAvailabilityForwardCheckStatuses.test.ts` — asserting only on `'acquiring'` would pass against a list reduced to `IN ('acquiring')`, which is the six-month-outage shape.

Rows in the "downloaded, awaiting a Plex scan" state (`status = 'available' AND plex_available = false`) are invisible to any query filtering only on the pending/wanted/acquiring status list. Several call sites carry an explicit `OR (status = 'available' AND plex_available = false)` arm for exactly this reason — keep them in sync. The delayed flip adds a second such list to keep in sync: `IN_FLIGHT_TRANSFER_PREDICATE`'s two arms and the forward check's three statuses, both described above. Changing any of the three status lists in isolation strands requests.

#### Acquisition providers (`features/acquisition/`)

Request routes never call a download system directly. "Download with" (`download_provider_movies` / `download_provider_tv`, read by `settingsService.getDownloadProvider(contentType)`) picks the provider per media type; `putio_enabled` is kept in sync with it by the settings service (true when either is put.io) because the poller and wizard still read it, so never write `putio_enabled` on its own. For a hand-picked release, routes ask `getAcquisitionProvider(contentType)` and call `startDownload`; it throws `ManualDownloadUnavailableError` (route → 409) when the choice is Radarr/Sonarr. Deletes go through `releaseDeletedRequests(rows)`, which releases put.io transfers and unmonitors Radarr movies (`radarrProvider.ts`, never deletes files); every DELETE must `RETURNING status, putio_transfer_id, acquisition_provider, provider_item_id`.

Radarr mode (PLX-220, `movieApproval.ts`): `movieRequestAdmission(userId)` makes new movie requests `pending`; admins and users with `users.auto_approve_movies` get `approveMovieRequest` straight after the insert. Approval calls `sendMovieToRadarr` first and only then flips `pending → wanted` with `acquisition_provider = 'radarr'`, `provider_item_id` = Radarr movie id (guarded on `status = 'pending'`), so a Radarr failure leaves the row in the queue. Both REST `POST /api/movie-requests` and the GraphQL `createMovieRequest` go through it. The torrent sweep skips movies in Radarr mode (`NOT_HANDLED_BY_ARR` in `availabilityService.ts`). After approval, `radarrQueueMonitor.ts` (started in `index.ts`, independent of the Plex scheduler) follows Radarr-owned `wanted`/`acquiring` rows: in Radarr's queue → `acquiring` + `provider_*` progress columns (migration 211) + `transfer:progress` with `provider: 'radarr'` and `transferId: null`; file present (`hasFile`) → `available` with `plex_available = COALESCE(plex_available, false)` (so the Plex sweeps' `available AND plex_available = false` arm sees it; it is never set true here) and an immediate Plex check that flips through `updateRequestToAvailable()`; left the queue without a file → back to `wanted`. Waiting rows have their file checked every 5 minutes only. It polls every 10 s while downloading, 60 s otherwise, and makes no Radarr call when no row is Radarr-owned. `POST /api/arr/radarr/webhook` (authenticated with the saved Radarr API key) just calls `pollSoon()`. The SSE connect replay includes its snapshots. The web client turns the queue state it sends into `arr_*` card stages (`arrStageFromQueueState` in `src/shared/utils/transferCardProgress.ts`); the backend sends no `stage` for Radarr. Deleting a Radarr request also removes its queue item (`removeFromClient=true&blocklist=false`). Sonarr mode (PLX-221, `tvApproval.ts`, `sonarrProvider.ts`) mirrors it for episodes: `episodeRequestAdmission` (`users.auto_approve_tv`), `approveEpisodeRequests` grouped by show, `pending → wanted` with `provider_item_id` = Sonarr episode id (null for whole-season fallbacks, which deleting therefore can't unmonitor). A new series that is anime (TMDB Animation + `original_language` ja via `isAnimeOnTmdb`, or TVDB's "Anime" genre in Sonarr's lookup) is added as series type `anime` with `sonarr_anime_*` profile/folder when `sonarr_anime_enabled` (migration 213; empty profile/folder fall back to the regular ones); an existing series keeps its type. New series are added with `addOptions.monitor: 'skip'`, never `'none'`: Sonarr v4 saves `'none'` as an unmonitored series and RSS then never grabs its episodes (caught only by a live test, the fake Sonarr echoes whatever is sent). Episodes are matched by `matchSonarrEpisode`: air date (exact, then ±1 day; number then title break same-day ties), then number except for anime and season 0, else the whole season via `fallbackSeason` (anime picks the Sonarr season whose dates span the request). User-facing explanation: `docs/self-hosting/radarr-sonarr.md`. To re-verify against a real Sonarr, run the arr-test compose file and a throwaway jest test that mocks `settingsService.getArrConfig` and calls `sendEpisodesToSonarr` with real fetch and real TMDB air dates. `sonarrQueueMonitor.ts` follows Sonarr-owned episodes like the Radarr monitor (queue record per episode, so season packs work; waiting episodes' files are checked in one `GET /episode?episodeIds=` call every 5 minutes; after an import it runs `reconcileEpisodeRequestsForShow`, which only finds episodes the Plex sync or webhook has already seen). Requests are matched to synced Plex episodes by `plexEpisodeMatchSql` (`plex/services/plexEpisodeSyncLookup.ts`, shared by `resolveEpisodeAvailabilityByTmdbId` and the reconciler): same season/episode, or the show's only Plex episode with the request's `episode_air_date` (`plex_tv_episodes.air_date`, Plex's `originallyAvailableAt`, migration 214, written by the sync); a date match wins. The live-first bulk check (`resolveEpisodeAvailabilityLiveFirst`) still matches by number when the show resolves live. Its snapshots join the SSE connect replay, `GET /api/tv-requests/episodes` exposes `providerProgress`, and `POST /api/arr/sonarr/webhook` calls its `pollSoon()`. Rows with null `provider_item_id` (whole-season fallbacks) aren't followed and flip through Plex detection only. Each row records its owner in `requests.acquisition_provider` (migration 206; `provider_item_id` holds an Arr item id later), so a provider change never orphans an in-flight request. Every write that links a put.io transfer sets `acquisition_provider = 'putio'`, and the admin cancel route clears it with the transfer. The put.io poller, processor status and bulk Jackett search are put.io-mode machinery and stay where they are.

put.io auto-pick (`putioAutoPick.ts`): with put.io as "Download with", `torrent_auto_pick_movies` / `_tv` (`off` | `auto_approved` | `everyone`, migration 215) let Drovie send the top-scoring Jackett release itself. `auto_approved` reuses `users.auto_approve_*` (admins always count). `autoPickNewRequests` runs after every create path (REST and GraphQL, movies and episodes), in the background; the scheduled source check calls `autoPickRelease` again whenever it finds releases. Gates: `torrent_bulk_min_score`, no scorer warnings (these include under 3 seeders), and for episodes a single-episode release; CAMs are left to the Indexer's excluded words (`torrent_exclude_terms`), which filter before scoring. Screeners follow `torrent_screeners` (`allow` | `no_auto_pick` | `skip`; `skip` is applied in `torrentFilteringService` for search and auto-pick alike, `no_auto_pick` only in auto-pick). Season packs stay manual. `torrent_auto_pick_max_per_hour` caps picks, and `requests.auto_pick_attempted_at` is a 5-minute lease so two detectors can't pick one request. A pick records `auto_picked_at` / `_release` / `_score` (not yet shown in any client) and goes through `putioProvider.startDownload`, so cancel and delete work as for a manual pick. Every skip leaves the request `wanted`.

Providers throw their errors unchanged: the movie route maps put.io errors with `categorizePutioError`, the episode route answers 500 with the message. Keep those mappings in the routes, not the provider.

Radarr and Sonarr talk through `arr/arrClient.ts` (`ArrClient`, v3 API, Radarr 5+ / Sonarr 4+). Every failure is an `ArrError` whose `message` is written for the admin who pressed Test (wrong key, wrong app, localhost inside Docker, too old) and whose `kind` is for code; routes pass the message straight through as a 400. Settings live in the `arr_config` category as `radarr_*` / `sonarr_*` and are read with `settingsService.getArrConfig(app)`, which returns null for anything not chosen. `POST /api/arr/:app/test` (`routes/arr.ts`) and the Radarr provider use it.

#### Frontend Components

**1. useServerEvents / ServerEventsProvider** (`src/shared/contexts/ServerEventsContext.tsx`)
- Single shared EventSource connection for the whole app (prevents connection exhaustion)
- `useServerEvents()` hook exposes the shared connection's subscribe/status API
- Connects automatically when user authenticated
- Subscribe/unsubscribe pattern for event handlers
- Exponential backoff reconnection (1s → 2s → 4s → 8s → 16s → max 30s)
- Automatic cleanup on logout

**2. Component Integration**
All homepage sections listen for `request:changed` events:
- `PendingApprovals.tsx` - Refresh pending requests
- `UserRequests.tsx` - Refresh user's request list
- `FeaturedMovies.tsx` - Refresh trending movies
- `StreamingMovies.tsx` - Refresh in-theaters list
- `StreamingTVShows.tsx` - Refresh streaming TV shows
- `FeaturedTVShows.tsx` - Refresh trending TV shows

### Event Flow Diagram

```
┌─────────────────────────────────────────────────────────┐
│                 Scheduler Service                        │
│  - Runs every N minutes                                  │
│  - Checks Plex for newly available content               │
│  - Updates database: status = "available"                │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│            Availability Service                          │
│  updateRequestToAvailable()                              │
│    ↓                                                     │
│  sseManager.broadcast('request:changed', {...})          │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│                SSEManager (Singleton)                    │
│  - Iterates through all connected clients                │
│  - Sends event to each Response stream                   │
│  - Format: "event: request:changed\ndata: {...}\n\n"    │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼ (text/event-stream over HTTP)
┌─────────────────────────────────────────────────────────┐
│           Browser EventSource (per tab)                  │
│  - Receives event                                        │
│  - Parses JSON data                                      │
│  - Triggers registered event listeners                   │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│         useServerEvents Hook Subscribers                 │
│  - 6 homepage components listening                       │
│  - Each calls their refresh function                     │
│  - UI updates with new data instantly                    │
└─────────────────────────────────────────────────────────┘
```

### Event Format

**Standard SSE Message Structure:**
```
event: request:changed
data: {"changeType":"update","requestId":"abc-123","previousStatus":"pending","newStatus":"available","title":"Movie Title","contentType":"movie","source":"Scheduler","timestamp":1234567890}

```

**Event Types:**
- `connected` - Initial connection confirmation
- `request:changed` - Request status update (most common)
- `heartbeat` - Keep-alive ping (every 30s)

### Connection Lifecycle

**1. Connection Establishment**
```typescript
// Frontend (useServerEvents hook)
const token = localStorage.getItem('authToken');
const eventSource = new EventSource(`/api/sse/events?token=${token}`);

// Backend (SSE route)
res.writeHead(200, {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache',
  'Connection': 'keep-alive'
});
sseManager.addClient(clientId, res, userId);
```

**2. Heartbeat Mechanism**
```typescript
// Backend - every 30 seconds
setInterval(() => {
  sseManager.sendHeartbeat(); // Sends to all clients
}, 30000);
```

**3. Event Broadcasting**
```typescript
// Backend - from any service
sseManager.broadcast('request:changed', {
  changeType: 'update',
  requestId: request.id,
  previousStatus: 'pending',
  newStatus: 'available',
  timestamp: Date.now()
});
```

**4. Disconnection & Cleanup**
```typescript
// Backend - on client disconnect
req.on('close', () => {
  sseManager.removeClient(clientId);
  logger.info('SSE connection closed');
});

// Frontend - on logout or unmount
useEffect(() => {
  return () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }
  };
}, []);
```

### Nginx Configuration

**Critical Settings for SSE:**
```nginx
location ~ ^/plex/api/sse/events {
    proxy_pass http://backend:3001;
    proxy_http_version 1.1;

    # SSE-specific headers
    proxy_set_header Connection '';

    # CRITICAL: Disable buffering
    proxy_buffering off;
    proxy_cache off;

    # Long timeouts for persistent connections
    proxy_connect_timeout 1h;
    proxy_send_timeout 1h;
    proxy_read_timeout 1h;

    # Enable chunked transfer encoding
    chunked_transfer_encoding on;

    # Disable rate limiting
    limit_req off;
}
```

**Why These Settings Matter:**
- `proxy_buffering off` - Without this, nginx buffers SSE messages and breaks real-time delivery
- `proxy_cache off` - SSE streams must not be cached
- Long timeouts - Connections stay open for hours
- `Connection: ''` - Prevents nginx from adding Connection: close

### Monitoring & Debugging

**Check SSE Connection Statistics:**
```bash
# Admin only
curl -H "Authorization: Bearer $TOKEN" http://localhost:3001/api/sse/stats
```

**Response:**
```json
{
  "totalClients": 3,
  "authenticatedClients": 3,
  "anonymousClients": 0,
  "clients": [
    {
      "id": "uuid-1",
      "userId": 1,
      "connectedAt": "2025-10-13T12:00:00.000Z",
      "connectedForMs": 45000,
      "connectedForSeconds": 45
    }
  ]
}
```

**Browser DevTools Debugging:**
1. **Network Tab** - Look for `events?token=...` request
   - Type: `eventsource`
   - Status: `200` or `pending` (stays open)
2. **EventStream Sub-Tab** - Shows live events as they arrive
3. **Console Tab** - useServerEvents hook logs all activity

**Backend Logs:**
```
[SSE] New SSE connection request from user dave (ID: 1)
[SSE] Client connected: uuid-abc-123
[SSE] Broadcasting to 3 clients
[SSE] SSE connection closed for user dave (ID: 1)
```

### Testing SSE

**Manual Test Script:**
```bash
# 1. Authenticate
TOKEN=$(curl -s -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"user","password":"pass"}' | jq -r '.token')

# 2. Connect to SSE (will stream events)
curl -N -H "Accept: text/event-stream" \
  "http://localhost:3001/api/sse/events?token=$TOKEN"

# 3. In another terminal, trigger broadcast
curl -X POST http://localhost:3001/api/sse/test-broadcast \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"event":"request:changed","data":{"test":true}}'
```

### Error Handling

**Frontend Reconnection:**
```typescript
eventSource.onerror = (error) => {
  console.error('[SSE] Connection error');
  eventSource.close();

  // Exponential backoff: 1s → 2s → 4s → 8s → 16s → 30s max
  const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);
  setTimeout(() => connect(), delay);
};
```

**Backend Error Scenarios:**
- **Token expired** → 401 response, frontend re-authenticates
- **Token malformed** → 401 response, frontend clears localStorage
- **User not found** → 401 response, frontend redirects to login
- **Connection lost** → Frontend auto-reconnects with backoff

#### ⚠️ A client disconnect is not an error — never log one at ERROR

Every SSE connection eventually dies, and in production essentially all of them
die by ordinary disconnect: tab close, reload, navigation, phone locking, proxy
recycling. Node surfaces those as `Error: aborted` (`code: 'ECONNRESET'`) on
`req.on('error')`, or as a failed `res.write` inside `sseManager`.

`logger.error` forwards to Sentry (`utils/logger.ts` → `logToSentry`), so
blanket-logging them made **every tab close a Sentry exception with a stack
trace** — unbounded noise on the one connection type guaranteed to generate it,
burying the genuine SSE failures you need during an incident (see the
Cloudflare/HTTP-3 fragility notes above). Three fired in ten minutes from a
single user on 2026-08-10, each immediately followed by a normal reconnect.

**Route every long-lived-response error path through `logStreamError`**
(`shared/utils/clientDisconnect.ts`). It drops recognised disconnects to a
one-line DEBUG with no error object attached, and leaves everything else at
ERROR with the error attached. `isClientDisconnectError` matches on `code`
(`ECONNRESET`, `ECONNABORTED`, `EPIPE`, the `ERR_STREAM_*` family) and on an
**exact** message (`aborted`, `request aborted`, `socket hang up`) — exact,
because substring matching would silently swallow real failures whose message
merely mentions one of those words.

Two related invariants in this path:

1. **`close` and `error` both fire for a single disconnect** — and
   `sseManager.addClient` registers a third handler on `res.on('close')`. All
   three call `removeClient`, so its `if (client)` guard is load-bearing, not
   defensive clutter: without it one disconnect logs and cleans up three times.
   Regression test: `features/admin/routes/__tests__/sse.disconnect.test.ts`.
2. **An aborted connection is *destroyed*, never *ended*.** `res.writableEnded`
   stays `false` forever on exactly the path that matters, so every liveness
   check here is `writableEnded || destroyed`. A bare `writableEnded` guard on
   the route's heartbeat interval would leak the timer for any disconnect that
   somehow bypassed both cleanup handlers.

**Known inefficiency, deliberately not changed:** the per-connection heartbeat
interval in `sse.ts` calls `sseManager.sendHeartbeat()`, which broadcasts to
*all* clients. With N connections every client receives N heartbeats per 15s
window. Harmless at current scale, quadratic at any real one — fix by moving to
a single process-wide interval, not by making the route's timer smarter.

### Performance Considerations

**Scalability:**
- **Current**: In-memory Map of connections in SSEManager
- **Future**: For horizontal scaling, use Redis Pub/Sub for cross-server broadcasting
- **Memory**: Each connection ~1-2KB, 1000 connections = ~2MB

**Network:**
- Heartbeat overhead: ~50 bytes every 30s per connection
- Event overhead: ~200-500 bytes per event
- Negligible compared to polling (would be ~1KB+ every 30-60s per client)

**Load Testing:**
```bash
# Simulate 100 concurrent SSE connections
for i in {1..100}; do
  curl -N "http://localhost:3001/api/sse/events?token=$TOKEN" &
done

# Check stats
curl -H "Authorization: Bearer $TOKEN" \
  http://localhost:3001/api/sse/stats
```

### Security Considerations

**Authentication:**
- JWT token required for connection
- Token validated on every connection attempt
- User ID attached to connection for user-specific events

**Authorization:**
- `test-broadcast` endpoint: Admin only
- `stats` endpoint: Admin only
- Event filtering: Can filter events by user ID (not yet implemented)

**Rate Limiting:**
- SSE endpoint exempt from rate limiting (connections are long-lived)
- Test broadcast endpoint: Inherits general API rate limit

### Future Enhancements

**Planned:**
- User-specific event filtering (only send events for user's requests)
- Event replay for reconnection gaps (send missed events)
- Admin dashboard with live SSE connection metrics
- Rate limiting per user (connection quotas)
- Prometheus metrics for SSE health

**Possible:**
- Event channels (subscribe to specific event types only)
- Priority queuing for high-priority events
- Compression for event payloads
- Binary message support (currently JSON only)

### Cloudflare Configuration Requirements

**CRITICAL**: When deploying behind Cloudflare proxy, SSE requires specific configuration:

**Problem: QUIC protocol errors (`QUIC_PROTOCOL_ERROR`, `QUIC_TOO_MANY_RTOS`)**
- **Cause**: HTTP/3 (QUIC) is incompatible with long-lived SSE connections
- **Fix**: Disable HTTP/3 in Cloudflare dashboard (Speed → Optimization → Protocol Optimization)
- **Result**: Forces HTTP/2 (`h2`) which is stable for SSE
- **Reference**: See [deployment/README.md - Cloudflare Configuration](../../deployment/README.md#cloudflare-configuration-for-sse-server-sent-events)

**Required Cloudflare Settings:**
1. HTTP/3 (QUIC): **DISABLED**
2. Cache Rule: Bypass cache for `/plex/api/sse/events`
3. Read timeout: 600+ seconds

### Troubleshooting Guide

**Problem: No SSE connection in browser**
- Check: User logged in? Token in localStorage?
- Check: Backend running? Network tab shows 401?
- Fix: Logout and login again to refresh token

**Problem: Connection established but no events received**
- Check: EventStream tab in Network panel - shows events?
- Check: Backend logs - broadcasting to N clients?
- Fix: Trigger manual test broadcast to verify

**Problem: Connection drops frequently with QUIC errors**
- Check: HTTP/3 disabled in Cloudflare? (should use HTTP/2)
- Check: Cache bypass rule configured?
- Check: Network tab shows protocol `h2` not `h3`?
- Fix: See "Cloudflare Configuration Requirements" above

**Problem: Connection drops frequently (non-QUIC)**
- Check: Nginx buffering off? (`proxy_buffering off`)
- Check: Timeouts configured? (1h recommended)
- Fix: Update nginx config and restart

**Problem: Events delayed or batched**
- Cause: Nginx buffering enabled or Cloudflare caching
- Fix: Ensure `proxy_buffering off` in nginx config
- Fix: Verify cache bypass rule in Cloudflare
- Verify: Events should arrive within <1 second

**Problem: Memory leak in browser**
- Check: EventSource closed on logout/unmount?
- Check: Event listeners properly unsubscribed?
- Fix: Verify cleanup in useServerEvents hook

## Bulk Torrent Search Architecture

### Overview
The bulk torrent search system has been refactored from a monolithic "god class" (1,431 lines) into a modular, service-oriented architecture with clear separation of concerns.

### Service Decomposition (PLX-176)

**Main Orchestrator:**
- **`bulkSearchService.ts`** (589 lines) - Coordinates workflow between specialized services
  - Manages search queue and batch processing
  - Orchestrates service interactions
  - Handles error recovery and logging
  - Maintains public API (no breaking changes)

**Specialized Services:**

1. **`bulkOperationRepository.ts`** (455 lines) - Database Layer
   - All CRUD operations for `bulk_torrent_operations` table
   - Request fetching (movies + TV episodes with joins)
   - Filtering and scoring decision storage
   - Torrent availability logging
   - Atomic JSONB updates to prevent race conditions
   - Repository pattern for data access abstraction

2. **`progressBroadcaster.ts`** (111 lines) - SSE Events
   - Server-Sent Events broadcasting for real-time updates
   - Search progress notifications
   - Transfer progress tracking
   - Completion and error event handling
   - Clean abstraction over `sseManager`

3. **`torrentSearchService.ts`** (329 lines) - Jackett Integration
   - Jackett API client for torrent searches
   - Individual request searching (movies & TV episodes)
   - Season pack torrent discovery
   - Torrent scoring and best selection algorithm
   - Rate limiting with configurable delays
   - Integration with `torrentFilteringService` and `torrentScoringService`

4. **`tvShowGroupingService.ts`** (260 lines) - TV Show Logic
   - TV show episode grouping by show/season
   - Season pack detection and decision logic
   - TMDB air date verification
   - Minimum episode threshold management
   - Season pack search orchestration

### Architecture Benefits

**Single Responsibility Principle:**
- Each service has one clear, focused purpose
- Easier to understand and modify
- Reduced coupling between concerns

**Testability:**
- Services can be independently unit tested
- Dependency injection via singleton pattern
- Mock-friendly interfaces

**Maintainability:**
- Changes isolated to specific services
- Clear boundaries between responsibilities
- 59% reduction in main service size

**Reusability:**
- Services composable in different contexts
- Shared services (filtering, scoring) reused across operations
- Clean APIs for service interaction

### Data Flow

```
Client Request
    ↓
bulkSearchService (Orchestrator)
    ↓
├─→ bulkOperationRepository.createOperation()
├─→ bulkOperationRepository.fetchRequests()
├─→ tvShowGroupingService.detectTVShowGroupings()
├─→ tvShowGroupingService.processSeasonPacksForGroupings()
│       ↓
│   torrentSearchService.searchForSeasonPack()
│   torrentScoringService.scoreTorrents()
│
└─→ Queue Processing Loop (batched):
    ├─→ torrentSearchService.searchForRequest()
    │       ↓
    │   Jackett API → torrentFilteringService
    │
    ├─→ torrentSearchService.selectBestTorrent()
    │       ↓
    │   torrentScoringService.scoreTorrents()
    │
    ├─→ bulkOperationRepository.storeScoringDecisions()
    ├─→ bulkOperationRepository.storeFilteringDecisions()
    ├─→ bulkOperationRepository.logAvailability()
    ├─→ bulkOperationRepository.updateOperation()
    └─→ progressBroadcaster.broadcastSearchProgress()
```

### Integration Points

**Existing Services Used:**
- `torrentFilteringService` - Content matching and filtering
- `torrentScoringService` - Quality scoring algorithm
- `settingsService` - Configuration management
- `emailService` - Admin notifications
- `pushNotificationService` - Push notifications
- `sseManager` - Real-time event broadcasting

**Database Tables:**
- `bulk_torrent_operations` - Operation state and results
- `requests` - Movie/TV episode requests
- `tv_shows` - TV show metadata
- `torrent_availability_logs` - Search history

### Performance Characteristics

**Concurrency:**
- Configurable batch size (`torrent_bulk_concurrent_searches`)
- Parallel processing within batches
- Rate limiting between batches (500ms default delay)

**Scalability:**
- Stateless service design (singleton pattern)
- Database-backed state (no in-memory state)
- SSE for real-time updates without polling

**Error Handling:**
- Per-request error isolation
- Operation-level error recovery
- Comprehensive logging at each layer

### Monitoring & Debugging

**Logging:**
- Service-specific loggers for each component
- Debug-level logs for detailed troubleshooting
- Structured logging for operations

**SSE Events:**
- Real-time progress updates during search
- Completion notifications
- Error event broadcasting

**Database Inspection:**
- Operation results stored in JSONB
- Detailed filtering and scoring decisions
- Complete audit trail in `execution_log`

## Future Improvements
- **GraphQL**: Flexible query interface (planned)
- **Message queues**: Async processing with Redis/RabbitMQ
- **Microservices**: Service decomposition for scalability
- **API rate limiting**: Advanced rate limiting strategies
- **Metrics collection**: Prometheus/Grafana integration