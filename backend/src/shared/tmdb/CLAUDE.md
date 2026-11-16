# TMDB client

Loaded when you work in `shared/tmdb/`. The `tmdbGet` rule applies to TMDB calls from anywhere in the backend; the root `backend/src/CLAUDE.md` keeps a one-line copy.

## TMDB (The Movie Database)
- **Movie search**: Real-time movie data retrieval
- **Metadata enrichment**: Cast, crew, ratings, and images
- **Caching strategy**: Response caching for performance

### ⚠️ Invariant: every outbound TMDB request goes through `tmdbGet`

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
