# Admin services: NAS storage snapshots and auto-archive

Loaded when you work in `features/admin/`.

## NAS storage snapshots
- **Scheduled + manual**: the scheduler snapshots on `nas_storage_check_interval_hours`; admins trigger one from the NAS Storage page
- **Shell-based walk**: `find … -exec stat` per library (movies, tv, and an "other" bucket that prunes the first two)
- **Progress over SSE**: per-user `nas:*` events, never a global broadcast
- **Service location**: `backend/src/features/admin/services/nasStorageService.ts`

### ⚠️ Invariant: every filesystem walk claims the one scan slot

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

### ⚠️ The NAS SSE event contract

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

### ⚠️ Cached NAS overview stats are derived, not measured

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

## Auto-archive ages from `available_at`, not `requested_at`

`buildArchiveAgePredicate` (`admin/services/schedulerService.ts`) is the single source for the auto-archive age comparison, used by all four archive queries. It measures from `COALESCE(available_at, requested_at)`.

Using `requested_at` — as all four queries originally did — is pathological for TV. A season is requested **once, up front**: one row per episode, all sharing that timestamp. Every episode that airs later is therefore *already* past the 24h threshold the instant it flips to available, so the next scheduler tick archives it. Observed on Lioness S3: E02 archived 11 minutes after becoming available, E03 after 17, E04 after 47. Episodes vanished from the UI while the user was still being told they had just arrived. Movies hid the bug because request→available is usually minutes.

`available_at` is best-effort (not every path that sets `status='available'` stamps it — see `STAMP_AVAILABLE_AT`), hence the `COALESCE`: legacy unstamped rows stay archivable rather than becoming immortal. Note `archiveMovieRequests` has no `content_type` filter, so it also sweeps episodes; the episode-specific query is a narrowing, not the only one that touches them.
