# The availability flip, media notifications and request metadata snapshots

Loaded when you work in `features/requests/`. These rules also govern `features/external-services/services/pushNotificationService.ts`, `features/plex/` availability probes and `index.ts` boot order; the root `backend/src/CLAUDE.md` keeps one-line summaries.

## The availability-flip contract

`AvailabilityCheckService.updateRequestToAvailable()` is the **single** entry point for moving a request to available-on-Plex. It sets `status = 'available'` **and** `plex_available = true`, persists the Plex rating/library keys, broadcasts `request:changed` over SSE, invalidates `recently_added_plex` (plus `tv_show_cache` for episodes), notifies the owner (push always; email only when the user has an address), and fans out to "+1" followers.

Callers: the Plex `library.new` webhook, `tvRequestReconciler` (which the Sonarr queue monitor also reaches after an import), `acquisition/radarrQueueMonitor.ts`, the admin bulk sweep, the scheduler forward-check (`plexAvailabilityService`), and `PlexAvailabilityService.manualCheck`.

Six invariants to preserve:

1. **The flip is atomically guarded.** The `UPDATE` carries `AND (status IS DISTINCT FROM 'available' OR plex_available IS DISTINCT FROM true) RETURNING id`, and notifications are skipped when it matches no row. That is what stops several unsynchronized detectors from each emailing/pushing the same user. Never add a second, local implementation of this flip — a divergent copy previously skipped SSE and follower fan-out and gated push on the user having an email.
2. **Callers must probe Plex read-only.** Do **not** write `plex_available = true` before calling (e.g. via `checkMovieAvailability`, which persists as a side effect). The guard keys off that column, so pre-stamping turns the flip into a no-op and silently suppresses the notification.
3. **Pass `tmdb_id` to every movie probe.** `isMovieAvailable` and `getMovieAvailabilityWithRatingKey` share one search ladder in `searchMovieInLibraryWithDetails`; supply the id and it resolves by TMDB GUID, omit it and the *same function* silently degrades to title-search-only — a different definition of "on Plex". The parameter is optional, so this is enforced by review, not by the compiler. Known residual divergence: the two entry points still use different default timeouts (3s for `isMovieAvailable`, 15s for `getMovieAvailabilityWithRatingKey`), so they can still disagree under a slow Plex. Remaining caller without an id: `movies/routes/plex.ts`.
4. **Every `plex_available = false` write is a notification trigger — treat it as one.** The guard uses that column as the "already notified" signal, so clearing it re-arms the flip. Only write `false` on an *authoritative* negative. Exactly three places write it — the reverse check (deliberate removal detection), the forward check's negative branch, and `manualCheck` — and all three bail out when `probeFailed` is set, for **both** movies and episodes. A phase that merely failed to *resolve* a row must never demote it: that is why the rating-key sync phase leaves availability untouched on a miss, and why `updatePlexAvailability` `COALESCE`s the Plex keys instead of nulling them.
5. **Both availability probes return `probeFailed` — never ignore it.** `isAvailable: false` means "it isn't there" *only* when `probeFailed` is false. `getMovieAvailabilityWithRatingKey` sets it when the service isn't configured, the connection is cooling down, the library list can't be fetched, there are no movie libraries, or **any** library search errored — a negative is authoritative only when *every* library answered, since with "Movies" + "4K Movies" the one holding the film may be the one that failed. `resolveEpisodeAvailabilityByTmdbId` sets it on a database error or a missing show tmdb id. Persisting a failed probe is how a Plex outage becomes a library-wide false "removed from Plex": the reverse check would demote every available movie in the batch, and the forward check would re-flip and re-notify all of them once Plex returned — the original loop, at batch scale, triggered by an outage instead of a title mismatch. Regression tests: `plexSearchService.probeFailure.test.ts`, `plexAvailabilityService.probeFailure.test.ts`, `plexEpisodeSyncLookup.test.ts`.

   The forward check assigns `probe` wholesale rather than copying fields, so the two branches can't drift — an earlier per-field copy is exactly how the episode branch lost `probeFailed`.

   `isMovieAvailable` deliberately does *not* report this: no caller ever *persists* its `false` (every persistence path is forward-only, acting on `true`). Around ten call sites do put that `false` straight into an API/GraphQL response, so during a Plex outage users transiently see "not on Plex" for content that is there — surfaced, never stored.

6. **Each notification channel must be independently isolated — email above all.** `send{Movie,TVShow}AvailableNotifications` fire four channels in sequence: email, push, the in-app inbox row (written *inside* `sendMediaAvailableNotification`), and the follower fan-out. They share one method-level `try/catch`, so **any un-wrapped `await` aborts every channel after it**. Email is first and by far the most fragile — it renders nine templates over caller-supplied values — so it is the one that must always carry its own `try/catch`. The movie path had one; the TV path did not, and that asymmetry silently killed **every TV availability notification from 2026-02-03 until 2026-08-23** — `5be0261d3` began passing the DB row's `first_air_date` into the un-wrapped call, and the `.split('-')` it lands on has been there since `d9627f54b` (2025-12-07). Date the span from those commits, not from row counts: the failure is deterministic, so nothing could have got through, but `notifications` is *user-deletable* (308 of 430 ids issued were already gone when this was diagnosed, and one user's surviving rows started at id 428), so a zero there is never evidence a notification was not sent. Trigger was a type lie, not a logic error: `sendTVShowAvailableNotifications` passed `tv.first_air_date` — a Postgres `date`, so a JS `Date` from pg — into `EmailData.firstAirDate`, declared `string`, and the templates' `.split('-')` threw `TypeError: data.firstAirDate?.split is not a function`. `pool.query()` rows are `any`, so the compiler saw nothing. Two lessons generalize: **normalize DB date values at the boundary** (`toIsoDateString` in `shared/utils/dateUtils.ts`; `normalizeEmailDates` in `emailService.ts` is the backstop), and **never widen a channel's blast radius by leaving an `await` bare** in these methods. Regression test: `availabilityCheckService.tvNotify.test.ts` asserts the push and fan-out still fire when the email throws.

### Notification transports must be initialized before any emitter starts

`index.ts` initializes `pushNotificationService` and `apnsService` **first**, above `initializePlexAvailabilityService`, `SchedulerService.start()`, `scoringJobService.start()` and `initializeAvailabilityService`. Keep them there. Regression test: `src/__tests__/startupNotificationTransportOrder.test.ts` (a source-order scan, same approach as `omdbSingleClient.test.ts`).

They used to sit at the *end* of boot, and two ordering facts combined into a silent outage. The Plex availability service runs a check the moment it starts, and `scoringJobService.start()` sat between them `await`ing a full-library walk — 4m44s in production for 1727 movies + 89 shows. So for nearly five minutes after every restart the scheduler was flipping requests to available and sending their **emails**, while both push transports were still uninitialized: web push logged `Push service not initialized` per subscription, and APNs was skipped mutely because `isReady()` was false. Deploys restart the backend, so this fired on every deploy — the symptom is "I got the email and the modal but no push".

Two supporting rules, both load-bearing:

- **Never `await` a batch job in the boot sequence.** `scoringJobService.startWithSettings` arms its interval first and then kicks the startup recalculation off detached. The `await` it replaced carried the comment "Await to prevent race condition with interval setup" — a real concern, fixed by ordering the setup first, not by blocking the caller. Anything awaited in boot delays every service below it.
- **Delivery logs must report `{ sent, failed }`.** `sendMediaAvailableNotification` used to log `Sent ... to user N` unconditionally after the call, discarding the result — so reaching nobody logged identically to reaching every device, which is exactly why the outage above looked healthy. It now logs `Delivered ...` at info with counts, or warns when nothing was delivered. Push has no other observable; the log line is the whole signal. Regression test: `pushDeliveryLogHonesty.test.ts`.

### The hourly duplicate-notification loop (fixed — don't reintroduce it)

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

## ⚠️ `requests` TMDB columns are snapshots — only `imdb_id` self-heals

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
