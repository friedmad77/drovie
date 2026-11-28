# Plex Mismatch Warning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Flag a put.io-finished movie request that Plex indexed under a different movie, name what Plex matched, show that on cards and the details panel, and notify admins once.

**Architecture:** A reusable SQL `LEFT JOIN LATERAL` fragment (beside `plexMissingSql`) finds a recently added `plex_movies` row whose normalized title and year match the request but whose TMDB id differs. The `/downloading` endpoint exposes it as `putioTransfer.plexMismatch`. A 5-minute sweep uses the same fragment with a guarded `plex_mismatch_notified_at` stamp to notify admins once. The web client ORs the mismatch into its existing `plexMissing` warning plumbing and adds specific copy.

**Tech Stack:** Express + raw SQL (pg), Jest (`*.db.test.ts` against real Postgres), React + Vitest.

**Spec:** `docs/superpowers/specs/2026-11-27-plex-mismatch-warning-design.md`

## Global Constraints

- Movies only (`content_type IS NULL OR content_type = 'movie'`). TV is out of scope.
- Status arms identical to `plexMissingSql`: `status IN ('acquiring','approved') OR (status = 'available' AND plex_available IS NOT TRUE)`, plus `putio_transfer_completed_at IS NOT NULL`.
- `putio_transfer_completed_at` and `plex_movies.added_at` are both naive `TIMESTAMP`. Compare them directly, and use `LOCALTIMESTAMP`, never `NOW()`.
- Slack: Plex item `added_at >= putio_transfer_completed_at - INTERVAL '10 minutes'`.
- Normalized title: `regexp_replace(regexp_replace(lower(t), '^(the|a|an)\s+', ''), '[^[:alnum:]]+', '', 'g')`.
- Year: `abs(pm.year - r.year) <= 1`. Both are integers. If either is NULL, there is no match.
- TMDB id must differ: `pm.tmdb_id IS DISTINCT FROM r.tmdb_id`. Require `pm.is_active`.
- Multiple candidates: take `ORDER BY pm.added_at DESC LIMIT 1`.
- Copy, verbatim:
  - card caption `Plex matched a different movie`
  - badge `Wrong Plex match`
  - details panel `Plex matched this as <title> (<year>). Fix the match in Plex.` (omit ` (<year>)` when year is null)
  - push/inbox title `<request title> matched the wrong movie on Plex`, body `Plex identified the download as <title> (<year>). Fix the match in Plex.`
- Inbox type `admin_plex_mismatch`. Push tag `admin-plex-mismatch-<requestId>`. Push goes to admins with `notify_on_new_requests` (same as `sendAdminHealthNotification`). The inbox row is written even when push is globally off.
- Migration `227_add_plex_mismatch_notified_at.sql`: idempotent `ALTER TABLE requests ADD COLUMN IF NOT EXISTS plex_mismatch_notified_at TIMESTAMPTZ`.
- Every notification-channel `await` wrapped (backend CLAUDE.md "Notification channels are isolated").
- Commits: Conventional Commits, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Use exactly this trailer; do not substitute your own model name. Commit only, never push.

## Review Focus

1. A remake or same-name film with a different year (e.g. request 2026, Plex has 2024 film added earlier) must not flag. Pinned in Task 1 (year off by 2; added before completion).
2. A request whose own title starts with "The" vs a Plex title without it ("The Runner" request, "Runner" on Plex) must flag the same way. Pinned in Task 1.
3. Once the user fixes the match, the Plex row's `tmdb_id` equals the request's and the warning must disappear on the next fetch. Pinned in Task 1 (same tmdb row).
4. Two sweeps overlapping, or a sweep after a restart, must not notify twice. Pinned in Task 3.
5. A details-panel viewer with a mismatch and no SSE stage yet (no processor, or first paint) must still see the warning, not the plain single bar. Pinned in Task 5.

---

### Task 1: Mismatch SQL fragment

**Files:**
- Create: `backend/src/features/external-services/services/plexMismatch.ts`
- Test: `backend/src/features/external-services/services/__tests__/plexMismatch.db.test.ts`

**Interfaces:**
- Produces: `plexMismatchJoinSql(alias = 'r', joinAlias = 'pmm'): string`, a `LEFT JOIN LATERAL (...) <joinAlias> ON true` clause selecting `mismatch_title`, `mismatch_year`, `mismatch_tmdb_id` (all NULL when there's no mismatch). Also produces `PlexMismatch = { title: string; year: number | null; tmdbId: number | null }` and `toPlexMismatch(row): PlexMismatch | null`, which reads those three columns and returns null when `mismatch_title` is null.

- [ ] **Step 1: Write the failing db test.** Follow `plexMissing.db.test.ts`: pinned `search_path` on the Pool, no `public`. Create `requests` (id, title, year int, tmdb_id int, content_type, status, plex_available, putio_transfer_completed_at TIMESTAMP) and `plex_movies` (title, year, tmdb_id, is_active, added_at TIMESTAMP). Let `C = LOCALTIMESTAMP - INTERVAL '1 hour'` be every request's completed_at. Plex rows and requests:
  - P1 `The Runner`, 2026, tmdb 1386315, added `C + 20 min`.
  - R1 `Runner` 2026 tmdb 1377237 acquiring → mismatch `{The Runner, 2026, 1386315}`.
  - R2 `The Runner` 2026 tmdb 1386315 → null (same tmdb: the fixed-match case).
  - R3 `Runner` 2024 tmdb 999 → null (year off by 2).
  - R4 `Runner` 2026 tmdb 1377237 with completed_at `C + 1 hour` (later than P1 + 10-min slack) → null.
  - R5 `Runner` 2026, status `wanted` → null.
  - R6 `Runner` 2026, `content_type='episode'` → null.
  - R7 `Unrelated` 2026 → null.
  - R8 `The Runner` 2026 tmdb 1 with Plex row P2 `Runner`, 2026, tmdb 2, added `C + 5 min` → mismatch title `Runner` (leading article on the request side). Make P2's title unique to R8's case, e.g. both `Runner: Redux` / `The Runner: Redux`, so it doesn't collide with R1.
  - R9 `Runner`, `plex_available = true`, status `available` → null.
  - R10 `Runner` 2026 with an `is_active = false` Plex row only (use a distinct title pair) → null.

  Assert `SELECT r.id, pmm.* FROM requests r ${plexMismatchJoinSql('r','pmm')} ORDER BY r.id` against those expectations. Add a unit test that `toPlexMismatch` maps the columns and returns null for a null title.
- [ ] **Step 2:** Run `cd backend && npx jest plexMismatch` → FAIL (module not found). The Docker dev DB must be up; if the suite is skipped, say so.
- [ ] **Step 3:** Implement per Global Constraints. Note the status arms on the outer row belong inside the LATERAL's `WHERE`, referencing `${alias}`, so the join returns NULLs (not missing rows) for non-candidates.
- [ ] **Step 4:** Re-run → PASS.
- [ ] **Step 5:** Commit `feat(plex): detect downloads Plex indexed as a different movie`.

### Task 2: Expose `plexMismatch` on `/downloading` + API contract

**Files:**
- Modify: `backend/src/features/requests/routes/requests.ts` (`router.get('/downloading'…)`, ~L1524; `radarrDownloadingRow` sets `plexMismatch: null`)
- Modify: `docs/API.md` (the `putioTransfer` shape and a dated changelog entry beside the 2026-09-30 `plexMissing` one)
- Test: the existing `/downloading` route test (find it with `grep -rln "'/downloading'" backend/src --include=*.test.ts`); add a case there.

**Interfaces:**
- Consumes: `plexMismatchJoinSql`, `toPlexMismatch` (Task 1).
- Produces: JSON `putioTransfer.plexMismatch: { title, year, tmdbId } | null`.

- [ ] **Step 1:** Failing test: a mocked row carrying `mismatch_title: 'The Runner', mismatch_year: 2026, mismatch_tmdb_id: 1386315` yields `putioTransfer.plexMismatch` equal to `{ title: 'The Runner', year: 2026, tmdbId: 1386315 }`, a row with nulls yields `null`, and a Radarr row yields `null`.
- [ ] **Step 2:** Run it → FAIL.
- [ ] **Step 3:** Add `pmm.mismatch_title, pmm.mismatch_year, pmm.mismatch_tmdb_id` to the SELECT and `${plexMismatchJoinSql('r','pmm')}` after the `users` join. Map with `toPlexMismatch(row)`. Update API.md: additive field, always present on new servers, not on SSE, absence means null.
- [ ] **Step 4:** `cd backend && npx jest <that test> plexMismatch` → PASS.
- [ ] **Step 5:** Commit `feat(api): report Plex mismatches on downloading movies`.

### Task 3: Migration, admin notification, sweep

**Files:**
- Create: `backend/src/shared/database/db/migrations/227_add_plex_mismatch_notified_at.sql`
- Create: `backend/src/features/external-services/services/plexMismatchSweep.ts`
- Modify: `backend/src/features/external-services/services/pushNotificationService.ts` (add a method; add `'admin_plex_mismatch'` to the payload `type` union ~L49)
- Modify: `backend/src/features/notifications/services/notificationLogService.ts` (add `'admin_plex_mismatch'` to the type union ~L17)
- Modify: `backend/src/index.ts` (start the sweep next to `healthCheckService.start()`; never awaited)
- Modify: `docs/API.md` (inbox `type` union ~L735/L781, plus a paragraph like the `admin_health` one)
- Test: `backend/src/features/external-services/services/__tests__/plexMismatchSweep.db.test.ts` and `pushNotificationService.plexMismatch.test.ts`

**Interfaces:**
- Consumes: `plexMismatchJoinSql`, `toPlexMismatch`, `PlexMismatch`.
- Produces:
  - `pushNotificationService.sendAdminPlexMismatchNotification(data: { requestId: string; requestTitle: string; match: PlexMismatch }): Promise<void>`. It never throws. The inbox `data` is `{ url: '/movie/<tmdbId of the request>', tag, request_id, matched_title, matched_year, matched_tmdb_id }`. Check `src/` for the request-details route; use the movie details path the existing `media_available` inbox rows use.
  - `plexMismatchSweep: { start(): void; stop(): void; runOnce(pool?: Pool): Promise<number> }`. It runs every 5 minutes, first run 60s after start. `runOnce` returns the count notified.

- [ ] **Step 1:** Failing tests.
  - Sweep db test: build the same two tables plus `plex_mismatch_notified_at`. Mock `pushNotificationService.sendAdminPlexMismatchNotification`.
    - Assert `runOnce` notifies the Runner row once with `match.title === 'The Runner'`.
    - A second `runOnce` notifies 0 times.
    - Two concurrent `runOnce` calls on a fresh row notify exactly once in total.
    - A non-mismatched row is never stamped.
  - Push test: with `push_notifications_enabled = 'false'`, `recordForAdmins` is still called with type `admin_plex_mismatch` and the exact copy, and no push is sent. With it `'true'`, `sendNotificationWithUserFiltering` gets the tag and `'notify_on_new_requests', { adminOnly: true }`. A throw from `recordForAdmins` does not prevent the push.
- [ ] **Step 2:** Run both → FAIL.
- [ ] **Step 3:** Implement.
  - Sweep claim: one statement, `UPDATE requests r SET plex_mismatch_notified_at = NOW() FROM (SELECT r2.id, pmm.* FROM requests r2 <join> WHERE r2.plex_mismatch_notified_at IS NULL AND pmm.mismatch_title IS NOT NULL) m WHERE r.id = m.id AND r.plex_mismatch_notified_at IS NULL RETURNING r.id, r.title, m.mismatch_title, m.mismatch_year, m.mismatch_tmdb_id`. Then notify for each returned row, each in its own try/catch.
  - Guard the timer against overlapping runs.
  - Add the migration file.
- [ ] **Step 4:** Run both → PASS. Then `cd backend && npm run build` → exit 0.
- [ ] **Step 5:** Commit `feat(notifications): tell admins when Plex matches a download to the wrong movie`.

### Task 4: Web cards and badges

**Files:**
- Modify: `src/shared/utils/apiTypes.ts` (~L354), `src/features/movies/contexts/DownloadingMoviesContext.tsx` (~L49, ~L208)
- Modify: `src/shared/utils/transferStageCaptions.ts`, `src/shared/utils/transferBadge.ts`
- Modify the movie caption and badge call sites to pass the flag: `MovieCard.tsx:113`, `MobileMovieCard.tsx:85`, `MovieListSection.tsx:224`, `ContentListSection.tsx:199`, `MovieDetailsContainer.tsx:412`, and the movie (not episode) call sites in `UserRequests.tsx:222`, `PendingApprovals.tsx:172`, `ReadyForDownload.tsx:218`, plus the `transferBadge*` calls beside them.
- Test: `testing/unit/frontend/transferStageCaptions.test.ts`, a new `testing/unit/frontend/transferBadge.test.ts` (or the existing one if present), and a context test if `DownloadingMoviesContext` has one.

**Interfaces:**
- Consumes: JSON `putioTransfer.plexMismatch` (Task 2).
- Produces:
  - `PlexMismatch` type exported from `apiTypes.ts`.
  - The context's `putioTransfer` gains `plexMismatch: PlexMismatch | null`, and its `plexMissing` becomes `rawPlexMissing || plexMismatch != null`. Every existing warning ring and amber state lights up with no other change; comment why at the assignment.
  - `getTransferStageCaption(stage, opts: { started?; plexMissing?; plexMismatch?: boolean })`.
  - `PLEX_MISMATCH_CAPTION = 'Plex matched a different movie'`.
  - `TransferBadgeState.plexMismatch?: boolean` → text `Wrong Plex match`, same classes as `plexMissing`.

- [ ] **Step 1:** Failing tests.
  - Caption: `plexMismatch: true` beats `plexMissing: true` and every stage → `'Plex matched a different movie'`.
  - Badge: `plexMismatch` → `'Wrong Plex match'`.
  - Context: a REST item with `plexMismatch` set and `plexMissing: false` exposes `plexMissing: true`, and the mismatch object is preserved.
- [ ] **Step 2:** `npx vitest run transferStageCaptions transferBadge` → FAIL.
- [ ] **Step 3:** Implement and pass `plexMismatch: downloadingMovie?.putioTransfer.plexMismatch != null` at each listed call site.
- [ ] **Step 4:** Run the tests → PASS, then `npx tsc -p configs/build/tsconfig.app.json --noEmit` → no errors.
- [ ] **Step 5:** Commit `feat(web): show "Plex matched a different movie" on download cards`.

### Task 5: Details panel shows both warnings

**Files:**
- Modify: `src/shared/components/TransferProgress.tsx` (new props), `src/shared/components/TransferStageStepper.tsx` (warning caption)
- Modify the callers: `src/features/movies/components/MovieDetailsContent.tsx:806`, `src/features/movies/pages/MovieDetailsPage.tsx:844`. Look up the movie in `useDownloadingMovies()` by request id, and pass `plexMissing` / `plexMismatch` from its `putioTransfer`.
- Test: `testing/unit/frontend/TransferStageStepper.test.tsx`, plus a new `testing/unit/frontend/TransferProgress.plexWarning.test.tsx` (model it on `TransferProgress.restAccess.test.tsx`).

**Interfaces:**
- Consumes: the context's `plexMissing`, `plexMismatch` (Task 4).
- Produces:
  - `TransferProgressProps.plexMissing?: boolean`
  - `TransferProgressProps.plexMismatch?: PlexMismatch | null`
  - `TransferStageStepper` props `plexMissing?: boolean`, `plexMismatch?: PlexMismatch | null`

- [ ] **Step 1:** Failing tests.
  - Stepper with `stage='library_download'`, `localProgress=null`, `plexMismatch={title:'The Runner',year:2026,tmdbId:1}` → `stage-caption` reads `Plex matched this as The Runner (2026). Fix the match in Plex.`; with `year: null` it reads `Plex matched this as The Runner. Fix the match in Plex.`; with only `plexMissing` → `Not found on Plex`.
  - TransferProgress with no SSE stage received but `plexMismatch` set → that same sentence is rendered, with `data-testid="plex-warning"`, above the single bar.
- [ ] **Step 2:** `npx vitest run TransferStageStepper TransferProgress` → FAIL.
- [ ] **Step 3:** Implement.
  - In the stepper, mismatch beats missing, which beats the stage caption. Render the sentence in amber (`text-amber-400`).
  - In the non-stepper branch of `TransferProgress`, render the same warning line when either flag is set. Put the sentence builder in `transferStageCaptions.ts` as `plexMismatchSentence(m: PlexMismatch): string` and share it.
- [ ] **Step 4:** Run the tests → PASS. Then `npm run lint`, `npm test` and `npm run build` → all exit 0. Then `cd backend && npm test` → green.
- [ ] **Step 5:** Commit `feat(web): show Plex match warnings on the download details panel`.
