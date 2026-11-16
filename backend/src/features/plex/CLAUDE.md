# Plex Media Server integration

Loaded when you work in `features/plex/`.

## Plex Media Server
- **Library scanning**: Real-time availability checking
- **Content matching**: GUID-based content identification
- **User watching**: Watch status synchronization
- **Library management**: Content organization and metadata

### ⚠️ Section listings need `includeGuids=1` — omitting it fails silently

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

### ⚠️ A TV section listing returns episodes and seasons, not just shows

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

### ⚠️ Shared-user emails come from `plex.tv/api/users` — `/api/v2/friends` is retired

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
for transient 5xx — same reasoning as `isTraktBlockedError` (see `shared/trakt/CLAUDE.md`).
Retrying a 410 can never succeed, so it is a code change waiting to happen, not
noise. Regression test:
`plexAuthService.sharedUserEmails.test.ts`.
