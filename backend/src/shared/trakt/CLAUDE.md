# Trakt client and curated lists

Loaded when you work in `shared/trakt/`. The `traktGet` rule applies to Trakt calls from anywhere in the backend; the root `backend/src/CLAUDE.md` keeps a one-line copy.

## Trakt (curated lists)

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

### ⚠️ Invariant: every outbound Trakt request goes through `traktGet`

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
