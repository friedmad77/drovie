# Plex mismatch warning — design

Date: 2026-11-27. Status: awaiting approval.

## Why

Runner (2026, TMDB 1377237) downloaded fine. Plex then identified the file as
*The Runner* (2026, TMDB 1386315), a different film. Drovie checks Plex by TMDB
id, so it correctly never matched the request. put.io left the transfer in
`SEEDING`, which the landing timeout doesn't cover. So the request sat at
`acquiring` showing "Waiting to start the library download", which looked like
a stuck download. The real problem was a Plex match, and fixing it took one
click once someone knew.

The existing "Not found on Plex" flag (`plexMissing.ts`, 2 hours after put.io
finishes) would have appeared eventually, but:
- only after 2 hours,
- never on the full-width details panel (`TransferProgress` →
  `TransferStageStepper`), which is where the stuck caption was seen,
- without saying what went wrong.

## Goals

1. Spot a likely misidentification within minutes of Plex adding the file, and
   name what Plex matched: "Plex matched this as *The Runner* (2026)".
2. Notify admins once per request (inbox + push), linking to the request.
3. The details panel shows both this warning and the existing "Not found on
   Plex" one.
4. The warning clears by itself once the match is fixed in Plex or the request
   becomes available.

## Non-goals

- TV episodes. Their availability is checked by TMDB id against the sync DB, and
  a show-level mismatch is a different problem. Movies only.
- Fuzzy title matching beyond the normalization below. A false "wrong match"
  alarm is worse than relying on the 2-hour backstop.
- Fixing the match automatically. Plex's Fix Match stays a manual step.
- Investigating why the downloader never reported progress on Runner. That's
  separate.

## Approaches considered

- **A. Wire `plexMissing` into the details panel only.** Small, but still takes
  2 hours and gives a vague message.
- **B. A + direct mismatch detection + admin notification.** *Chosen by Dave.*
- **C. Lower the 2-hour threshold.** Faster but still vague, and falsely flags
  slow large final miles.

## Design

**Detection rule (backend, one SQL fragment beside `plexMissingSql`).** A movie
request is *mismatched* when all of these hold:
- the request is put.io-finished and not yet confirmed on Plex: the same status
  arms as `plexMissingSql` (`acquiring`/`approved`, or `available` with
  `plex_available` not true), and `putio_transfer_completed_at` is set;
- a `plex_movies` row (`is_active`) was added at or after
  `putio_transfer_completed_at` minus a small slack (10 min, for clock skew);
- its normalized title equals the request's normalized title. Normalizing means
  lower-casing, removing a leading "the ", "a " or "an ", and dropping
  punctuation and repeated whitespace;
- its year is within ±1 of the request's year;
- its `tmdb_id` differs from the request's (or is null).

If several rows qualify, take the most recently added. The fragment returns
the matched title, year and TMDB id.

**API.** The `/api/movie-requests/downloading` transfer object (the one that
already carries `plexMissing`) gains
`plexMismatch: { title: string; year: number | null; tmdbId: number | null } | null`.
The field is additive, so PlexDrop's `Codable` ignores it. `docs/API.md` gets
updated.

**Web UI.**
- Cards: caption "Plex matched a different movie". It takes priority over
  "Not found on Plex", in `getTransferStageCaption`.
- Details panel (`TransferProgress`/`TransferStageStepper`): pass both flags
  through. Mismatch shows "Plex matched this as *The Runner* (2026). Fix the
  match in Plex." `plexMissing` shows the existing "Not found on Plex" text in
  place of the stage caption.
- Requesters and admins see the same warning, following the repo's "one shared
  rule" for transfer progress (my call).

**Admin notification.** A sweep runs about every 5 minutes (builder's call
where to hook it; the health-check timer or the scheduler are candidates). It
selects mismatched requests not yet notified and calls a new
`pushNotificationService.sendAdminPlexMismatchNotification`, shaped like
`sendAdminHealthNotification`: an inbox row for every admin via
`recordForAdmins`, plus a push to admins with `notify_on_new_requests`, tag
`admin-plex-mismatch-<requestId>`, linking to the request. Push is skipped when
push is globally off, but the inbox row is always written. Each await is
wrapped, per the notification-isolation rule.

**Dedupe.** Migration `227_add_plex_mismatch_notified_at.sql` adds a nullable
`requests.plex_mismatch_notified_at`, set by a guarded
`UPDATE … WHERE plex_mismatch_notified_at IS NULL RETURNING id` before
sending. That way two sweeps can't double-notify. It's never cleared: one alert
per request (my call).

## Tests (builder fills in the detail)

- SQL rule against a real Postgres (`*.db.test.ts`): the Runner/The Runner case
  flags. Same TMDB id, a Plex item added before completion, a year off by 2, and
  an unrelated title each don't flag.
- Title normalization unit tests.
- Sweep notifies exactly once across two runs, and not when push is off (inbox
  still written).
- Caption priority and the details panel showing both flags (Vitest).

## Left to the builder

Where the sweep hooks in, the exact SQL shape (a LATERAL join is fine), and
component wiring.
