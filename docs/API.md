# Drovie API (client contract)

This document describes the REST API surface used by the web app and the PlexDrop tvOS client. The backend is the **source of truth**; when you change routes or response shapes, update this doc in the same PR.

**Base URL**: Clients use a configurable base (e.g. `https://example.com/drovie`; older installs may still hold `https://example.com/plex`, which the reference deployment keeps serving for the API). All paths below are relative to that base. The API is mounted at `/api`, so full paths are `{baseURL}/api/...`.

**Auth**: Protected endpoints require `Authorization: Bearer <accessToken>`. Tokens are obtained via `/api/auth/login` or the Plex PIN flow. On 401, clients should attempt refresh via `/api/auth/refresh` (see Auth section).

---

## Health & config (no auth)

| Method | Path | Description | Used by |
|--------|------|-------------|---------|
| GET | `/health` | Server health. Returns `{ status: "ok", timestamp }`. No `/api` prefix. | TV (server validation) |
| GET | `/api/version` | Which server this is and what its code supports: `{ name: "Drovie", version, channel, commit, apiVersion, features, latest, updateAvailable }`. `version` is the release (`"0.2.0"`, `"0.3.0-beta.1"`), `"nightly"` or `"edge"` for an image built from main, or `"dev"`; `channel` is the release channel the image was cut for: `"stable"`, `"beta"`, `"nightly"`, `"edge"` or `"dev"` (a stable release is also published on beta, so this is where the build came from, not which channel the owner follows); `commit` is the git SHA or `null`. `apiVersion` (currently `1`) changes only for a breaking change to this contract. `features` is a list of strings, only ever added to: `download-providers` (per-type "Download with" and the `pending` approval queue), `radarr`, `sonarr`, `arr-progress` (`provider` and nullable `transferId` on `transfer:progress`, `providerProgress` on episodes), `processor-stages` (final-mile `stage` fields), `putio-auto-pick`, `capabilities` (`GET /api/capabilities`). Self-hosted servers update on their owner's schedule, so native clients should gate features on `features`, not on `version`; a server without this route (404) predates all of them. It describes the build, not what the owner set up: that's `/api/capabilities`. `latest` (string or `null`) and `updateAvailable` (boolean) come from the server's last update check (PLX-367) and are `null`/`false` until one has run, when the admin turned checks off, and on a dev build; `latest` is a version for stable/beta and `"nightly"`/`"edge"` for those channels. Asking this route never triggers a check. `Cache-Control: no-store`. | TV, Web |
| GET | `/api/settings/sentry/frontend` | Sentry DSN for frontend (if any). | Web |

### Updates (admin)

Base path **`/api/updates`**, admin only (PLX-367, PLX-371). The server stores which channel or version it *should* run; it never replaces its own image. Production's deploy job reads `update_channel`/`update_pin` from the database, and a self-hoster applies them with the commands Settings shows.

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/` | Admin | `{ current, desired, appliedBy, checkEnabled, repo, check }`. `current` is the `GET /api/version` body. `desired` is `{ channel, pin, effectiveChannel, target }`: `channel` is the saved choice or `null` (follow the channel the image came from), `pin` an exact version or `null`, `target` what a deploy should pull (`pin` ?? `effectiveChannel`). `appliedBy` is `"deploy"`, `"updater"` or `null` (nothing applies it; show commands). `check` is `null` until the first check, else `{ channel, checkedAt, error, latest: { version, commit, publishedAt, url, notes } \| null, updateAvailable, releases: [{ version, name, prerelease, publishedAt, url, notes, older }], nightlyCommits: [{ sha, message, date }], behindBy, channels }` (`nightlyCommits` and `behindBy` cover both nightly, compared with the `nightly` git tag, and edge, compared with the `edge` git tag, or `main` before that tag exists). `channels` (PLX-390) is the newest build on every channel whichever one the server follows: `{ stable, beta, nightly, edge }`, each `{ version, commit, publishedAt, url }` or `null` when GitHub couldn't say; `url` is the GitHub release page for stable and beta; for nightly and edge it compares the running build's commit with that build (`/compare/<running>...<sha>`); when the server already runs that build or has no commit recorded, it compares from the newest stable release tag instead (`/compare/vX.Y.Z...<sha>`), and only with no stable release is it the plain commit history. Stable is the newest release, beta the newest release or prerelease, nightly and edge the commits the `nightly` and `edge` git tags point at, which each publish moves to the commit it built (edge reads `main` until its tag first exists). `older` is true for a release older than the running build (the database would refuse it), `null` when unknown. | Web |
| POST | `/check` | Admin | Check GitHub now (honoured at most once a minute; checks run every 6 hours anyway). 409 when checks are off. Returns the GET body. | Web |
| PUT | `/desired` | Admin | `{ channel: "stable" \| "beta" \| "nightly" \| "edge" \| null, pin: string \| null }`. A pin is a version (`0.8.1`, `0.9.0-beta.2`, a leading `v` is dropped), a nightly (`nightly-1a2b3c4`) or an edge build (`sha-1a2b3c4`); a moving tag (`beta`, `latest`, `edge`) is 400. 409 for a pin the last check knows is older than the running build. Returns the GET body. | Web |
| GET | `/desired` | Admin | Just `desired`, for whatever applies it. | — |

### Capabilities (authenticated)

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/api/capabilities` | Bearer (any user) | Which optional integrations are set up. `{ torrentSearch, downloads, ratings, artwork, trakt, aiSummaries, plexSync, email, downloadWith }`: booleans for Jackett, put.io, OMDb, Fanart.tv, Trakt, Anthropic, scheduled Plex sync and an email provider, plus `downloadWith: { movies: 'radarr' \| 'putio' \| 'none', tv: 'sonarr' \| 'putio' \| 'none' }` (the "Download with" choice). No keys, URLs or tokens. A check that fails reads as `false` (or `'none'`). When Radarr or Sonarr downloads a media type, a new request of that type needs no Jackett check: clients say the app handles it instead of showing torrent availability. Clients show a "not set up" prompt for a feature whose flag is `false`, and keep normal behaviour while it's unknown. | Web |
| GET | `/api/capabilities/reminders` | Admin | Things that still need setting up: `{ reminders: Array<'appUrl' \| 'email' \| 'downloads' \| 'integrations' \| 'jackett'> }`. The first four are wizard steps the owner skipped; each drops off by itself once set up (`appUrl`: an app URL is saved or `APP_URL` is set; `email`: an email provider is configured; `downloads`: "Download with" is something other than Off for movies or TV; `integrations`: any of Jackett, put.io, OMDb, Fanart.tv, Trakt or Anthropic is set up). `jackett` needs no skip: it is listed whenever torrent search isn't set up (`torrentSearch` false in `/api/capabilities`), unless dismissed or Radarr and Sonarr download both movies and TV. The web client shows these as dots in the Settings menu. | Web |
| POST | `/api/capabilities/reminders/:item/dismiss` | Admin | Stop reminding about one item (a dismissed `jackett` stays dismissed). 400 for an unknown item. Returns the same shape as GET. | Web |

---

## Auth

Base path: **`/api/auth`**

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| POST | `/login` | No | Login with `{ username, password, rememberMe? }` or `{ plexToken, rememberMe? }`. With `plexToken`, identity comes from plex.tv (any `username` is ignored) and the account must have access to the Plex server: invalid token → 401, not on the server → 403. Admin only for the owner (see **Setup** below); the owner skips the server-membership check. Returns `{ token, refreshToken?, user }`. | Web, TV (password fallback) |
| POST | `/plex/pin` | No | Start Plex PIN flow. Returns `{ id, code, expiresAt }`. `forLink: true` gives a short code for plex.tv/link. **v2 (PLX-400):** send `{ flow: 2 }` (or header `X-Drovie-Pin-Flow: 2`) to also get `clientIdentifier` (use it as `clientID` in the app.plex.tv URL; it is this install's own identifier) and `pollSecret`. Without it the legacy shared identifier `plex-request-app` is used, for older iOS builds. | Web, iOS, TV |
| GET | `/plex/pin/:id` | No | Poll for PIN completion. Returns `{ claimed: false }` or `{ claimed: true, authToken }`. Only answers PINs this server issued; a v2 PIN also needs header `X-Drovie-Pin-Secret: <pollSecret>`. Anything else is 404. | Web, iOS, TV |
| POST | `/refresh` | No | Refresh access token. Web: sends refresh in HTTP-only cookie. TV/non-browser: send `{ refreshToken }` in body if backend supports it; returns `{ token, refreshToken? }`. | Web, TV |
| GET | `/me` | Bearer | Current user. Returns `{ id, username, email, role?, plexToken?, ... }`. | Web, TV |
| POST | `/logout` | Bearer | Invalidate session/refresh token. | Web, TV |
| GET | `/apple-app` | Bearer | Whether this account uses the iPhone or Apple TV app: `{ usesAppleApp: boolean }`. True when it has a live sign-in from a native client (its User-Agent carries `CFNetwork`) or an APNs registration. The web app hides its "get the app" banner when true (PLX-364). Never errors on a failed lookup; answers false. | Web |

**Owner claim**: on a fresh install (setup not completed, no owner recorded, no admin), the **first** Plex account to sign in through any login route becomes the owner and admin. After that, the owner is the recorded plex.tv account id, or whoever matches `PLEX_SERVER_OWNER_EMAIL` / `PLEX_SERVER_OWNER_USERNAME` when set.

**TV client note**: If the backend only supports cookie-based refresh, add support for sending `refreshToken` in the request body for non-browser clients so the TV app can refresh without cookies.

---

## Setup (first-run wizard)

Base path: **`/api/setup`**. Everything but `/status` needs an admin session and answers **409** once setup is complete (change the values in Settings instead). Errors are `{ error }` with text meant for the owner.

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/status` | No | `{ claimed, completed }`. `claimed` is false only on a fresh install, before the owner's first sign-in. | Web |
| GET | `/state` | Admin | `{ claimed, completed, plexConfigured, tmdbConfigured, appUrl }`. | Web |
| GET | `/servers` | Admin | Servers the owner owns on plex.tv: `{ servers: [{ name, machineIdentifier, connections: [{ uri, local, relay }] }] }`, local addresses first. No tokens. | Web |
| POST | `/server` | Admin | `{ machineIdentifier, uri }`. `uri` must be one plex.tv lists for that server, and the server must answer `/identity` there; then its URL and access token are saved. Returns `{ name, uri }`. | Web |
| POST | `/tmdb` | Admin | `{ apiKey }`. Checked against TMDB before saving. | Web |
| POST | `/app-url` | Admin | `{ appUrl }` (http/https). Saved as the public address for email and push links. Returns `{ appUrl }` normalized. | Web |
| GET | `/integrations` | Admin | Optional integrations: `{ omdb, fanart, trakt, anthropic, putio: { enabled, tokenConfigured }, jackett: { url, apiKeyConfigured }, plexSync: { enabled, intervalMinutes } }`. Booleans only; keys are never returned. | Web |
| POST | `/integrations` | Admin | Any of `omdbApiKey`, `fanartApiKey`, `traktClientId`, `anthropicApiKey`, `putioOauthToken`, `jackettUrl`, `jackettApiKey` (strings), `putioEnabled`, `plexSyncEnabled` (booleans), `plexSyncIntervalMinutes` (integer ≥ 15). Absent or blank fields keep their stored value. `putioEnabled: true` needs a token. `useBundledJackett: true` stores the bundled Jackett's address and API key (read server-side from its config volume); 400 when it isn't running or its key can't be read. Changing library sync restarts it, which runs a first sync. Returns the same shape as GET. | Web |
| GET | `/jackett/bundled` | Admin | The optional Jackett container from `docker-compose.yml` (`--profile jackett`): `{ found, url, apiKeyFound, indexerCount (number or null), uiPort }`. The API key is never returned. Address and config location can be overridden with `JACKETT_BUNDLED_URL` and `JACKETT_CONFIG_DIR`. | Web |
| GET | `/storage` | Admin | NAS storage monitoring as the container sees it: `{ enabled, moviesPath, tvPath, capacityGb (number or null), detectedCapacityGb (number or null), checks: [{ library: 'movies'\|'tv', path, ok, problem (string or null) }] }`. | Web |
| POST | `/storage/check` | Admin | `{ moviesPath, tvPath }` → `{ checks }` (same shape as above). Checks that each path is a readable folder inside the container. Saves nothing. | Web |
| POST | `/storage` | Admin | `{ enabled (boolean), moviesPath?, tvPath?, capacityGb? }`. Turning it on needs both folders to exist in the container (400 otherwise, nothing saved); with no `capacityGb` the drive size the container reports is stored. Returns the same shape as GET. | Web |
| GET | `/email` | Admin | `{ provider: 'smtp' \| 'resend', configured, smtp: { host, port, secure, username, passwordSet, fromAddress, fromName }, resend: { fromEmail, fromName, apiKeySet } }`. `configured` means email is switched on and the chosen provider has what it needs. The password and API key are never returned. | Web |
| POST | `/email` | Admin | SMTP: `{ provider: 'smtp', smtpHost, smtpPort (1–65535), smtpSecure? (boolean; defaults to true on port 465), smtpUsername?, smtpPassword?, fromAddress, fromName? }`. Resend: `{ provider: 'resend', resendApiKey?, resendFromEmail, resendFromName? }`. A blank password or key keeps the stored one (Resend needs a key the first time). Everything is checked before anything is written; saving switches email notifications on. Returns the same shape as GET. | Web |
| POST | `/email/test` | Admin | Checks the saved settings with the provider. Sends nothing. Returns `{ success, message }`, including when the provider can't be built from the settings. | Web |
| POST | `/skip` | Admin | `{ step: 'appUrl' \| 'email' \| 'downloads' \| 'integrations' }`. Records an optional step the owner skipped, so Settings can remind them (see `/api/capabilities/reminders`). 400 for any other step. | Web |
| POST | `/complete` | Admin | Marks setup complete. 400 until a Plex server and TMDB key are configured. | Web |

---

## Settings (authenticated)

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/api/settings/public` | Bearer | UI feature toggles (which homepage sections are enabled). Returns `{ sectionId: boolean, ... }`. No sensitive keys. | Web, TV |

---

## Movie requests

Base path: **`/api/movie-requests`**

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/` | Bearer | List **all** requests from **all** users. Not admin-gated and not scoped to the caller — every authenticated client sees every user's requests (this is what powers "requested by someone else" badges). Query: `status`, etc. Returns `{ requests: MovieRequest[] }` or array. | Web, TV |
| GET | `/user/:username` | Bearer | List requests for a user. Scoped: **403** unless the caller is `:username` or an admin. Returns array of `MovieRequest`. | Web, TV |
| POST | `/` | Bearer | Create request. Body: `{ tmdbId, title, year?, ... }`. Returns `MovieRequest`. With `checkAvailability: true` the response carries `torrentAvailability`; it is `null` when torrent search (Jackett) isn't set up, because nothing was searched. | Web, TV |
| POST | `/:id/approve` | Bearer (admin) | Approve a movie request that is `pending` because movies download with Radarr (see below). Drovie adds the movie to Radarr (monitored, searching; an existing Radarr movie is re-monitored and searched), then sets `status: "wanted"`. Returns `{ requestId, title, status: "wanted", radarrMovieId, alreadyInRadarr }`. If Radarr refuses, the request stays `pending` and the answer is **502** `{ error, code: "radarr_failed", kind }` with Radarr's reason. **409** `code: "not_pending"` or `"not_radarr"`; **404** for an unknown request. Decline with `PATCH /:id/status` `{ status: "rejected", rejectionReason }`. | Web (admin) |
| POST | `/:id/check-availability` | Bearer | Re-run the torrent availability check. Admin only. Returns `{ torrentAvailability }`. **409** `{ error, code: "torrent_search_not_configured" }` when Jackett isn't set up (the row is left unchecked, `torrent_last_checked` stays `null`). | TV (admin) |
| PATCH | `/:id/status` | Bearer | Update status. Body: `{ status }` (e.g. approved, rejected, available). Admin only for approve/reject. | Web, TV (admin) |
| PATCH | `/:id/screener` | Bearer | Set the screener quality flag. Body: `{ isScreener: boolean }`. Admin only. Returns `{ message, isScreener }`. **400** if `isScreener` is not a boolean. | Web (admin) |
| POST | `/:id/download` | Bearer | Start a Put.io download. Body: `{ magnetUri, torrentTitle? }`. When `torrentTitle` indicates a screener (e.g. contains `SCREENER`/`DVDSCR`), the request's `isScreener` flag is set automatically. Admin only. **409** `{ error, code: "manual_download_unavailable" }` while movies download with Radarr. | Web (admin) |
| DELETE | `/:id` | Bearer | Delete request. Admins can delete any; a requester can cancel their own while it is `pending` or `wanted`. A Radarr-owned movie is unmonitored in Radarr (files are never deleted). | Web, TV (admin) |
| GET | `/downloading` | Bearer | List requests currently downloading (`status: "acquiring"`). Each item has `provider` (`"putio"` \| `"radarr"`, absent on older servers) and its progress in `putioTransfer` (named before Radarr). For a Radarr download `putioTransfer.id` is `null`, `status` is Radarr's queue state (`downloading`, `queued`, `paused`, `warning`, `importPending`, `importing`, `failedPending`, …), `speed` is measured between polls, and it adds `sizeBytes` / `sizeLeftBytes`. | Web, TV |

**Weekly request limits (PLX-291).** Each person may make so many movie requests, and request so many TV seasons, in any rolling 7 days. Defaults are the settings `request_limit_movies_weekly` / `request_limit_tv_weekly` (General › Requests, 0 = no limit); `PATCH /api/users/:userId/request-limits` `{ movies?: number | null, tv?: number | null }` (admin) gives one person their own limit (0 = no limit, null = back to the default), and `GET /api/users` items carry `request_limit_movies` / `request_limit_tv`. Admins are never limited; declined requests and +1 follows don't count. For TV, each distinct show + season the person asked for episodes of counts once, so more episodes of a season already counted this week are free. A request over the limit is refused **before** anything is written, by REST `POST /api/movie-requests` and `POST /api/tv-requests` with **409** `{ error, code: "request_limit_reached", requestLimit }`, and by the GraphQL `createMovieRequest` / `createTVShowRequest` with extension code `REQUEST_LIMIT_REACHED` (and `requestLimit`). Show `error` to the person: it is written for them. `requestLimit` is `{ kind: "movie" | "tv", limit: number | null, used, remaining: number | null, resetsAt: ISO string | null, exempt }`; `resetsAt` is when the oldest counted request leaves the window. `GET /api/users/me/request-limits` returns `{ movie, tv }` in the same shape for the signed-in person (`limit: null` = no limit) so a client can show "2 of 3 left this week" before asking. 409 rather than 403 or 429 on purpose: the web client treats 403 as an auth failure and PlexDrop retries 429.

**Kid accounts (PLX-291).** `PATCH /api/users/:userId/content-rating` `{ maxRating: "G" | "PG" | "PG-13" | "R" | null }` (admin) caps the highest US age rating a person sees and can request; TV maps across (G ↔ TV-Y/TV-Y7/TV-G, PG ↔ TV-PG, PG-13 ↔ TV-14, R ↔ TV-MA), NC-17 is above every cap, and **titles with no US rating are hidden** from a capped account. null removes the cap; admins are never capped. `GET /api/users` items carry `max_content_rating`, and `GET /api/users/me/request-limits` adds `maxContentRating` (null = no cap). For a capped caller the server filters every response under `/api/movies`, `/api/tv`, `/api/discover`, `/api/search`, `/api/lists` and `/api/taste`: movies and shows above the cap are removed from every array, so shelves and search results simply come back shorter (clients must not assume a fixed count). A response that *is* one title above the cap (a title page) is **404** `{ error, code: "content_rating_restricted" }`. Filtered responses carry `Cache-Control: private, no-store`; if ratings can't be checked the answer is **503** rather than unfiltered. Requests for a title above the cap are refused before anything is written: REST **409** `{ error, code: "content_rating_restricted", maxContentRating, contentRating }`, GraphQL extension code `CONTENT_RATING_RESTRICTED`. Show `error`. Plex library browsing and playback (`/api/plex/*`) are not filtered: use Plex's own managed-user restrictions for those.

**Radarr mode.** The setting `download_provider_movies` (`radarr` \| `putio` \| `none`, Settings › Download client › Download with) decides what handles movie requests; `download_provider_tv` (`sonarr` \| `putio` \| `none`) does the same for TV (see **Sonarr mode** under [TV requests](#tv-requests)). With Radarr, `POST /` creates the request as **`pending`** and it waits for an admin, unless the requester is an admin or has auto-approve for movies (`PATCH /api/users/:userId/auto-approve`), in which case it is sent to Radarr at once and comes back `wanted` (or stays `pending` if Radarr refused). Clients should show `pending` as "waiting for approval". In put.io mode requests start `wanted`; an admin picks a release, or, with auto-pick on (`torrent_auto_pick_movies` / `torrent_auto_pick_tv`: `off` \| `auto_approved` \| `everyone`, Settings › Release rules), the server sends the top-scoring release to put.io itself and the request moves to `acquiring` as if an admin had picked it. With `none`, requests are kept as `wanted` and nothing downloads.

**Radarr progress (PLX-222).** Drovie polls Radarr's queue (every 10 s while something downloads, every minute otherwise). A `wanted` request whose movie appears in the queue becomes `acquiring` and its progress goes out as `transfer:progress` with `provider: "radarr"`. When Radarr has the file, the request becomes `available` (acquired; `plex_available` still waits for Plex) and Drovie checks Plex at once. An `acquiring` request whose download leaves the queue without a file goes back to `wanted`; Radarr keeps searching. Deleting a Radarr request also removes its download from Radarr's queue (never blocklists, never deletes imported files).

**MovieRequest** (typical fields): `id`, `tmdbId`, `title`, `year`, `status`, `requestedBy`, `createdAt`, `updatedAt`, `notes?`, `plexRatingKey?` (if available), `isScreener` (boolean — the acquired copy is a lower-quality screener; admin-set or auto-detected from the torrent title).

> **No requestor email in list responses.** Because the listings above are unfiltered, they must never carry the requestor's email address — otherwise any authenticated user could enumerate every household member's email. `requestorEmail` was removed from `GET /` (and from both `/api/tv-requests` listings) on 2026-08-19. Identify a requester by `requestedBy` (username) instead. The `requestor_email` column is still stored and is still used server-side to send availability notifications; it is simply never serialized to a client. Regression guards: `backend/src/features/requests/routes/__tests__/requestsPiiLeak.test.ts` and `backend/src/features/tv-shows/routes/__tests__/tvRequestsPiiLeak.test.ts`.

---

## Put.io transfers

Base path: **`/api/putio`**. All endpoints require Bearer auth and admin.

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| POST | `/requests/:requestId/add` | Bearer (admin) | Add a torrent/magnet to Put.io and link it to a movie request (status → `acquiring`). Body: `{ url, torrentTitle? }`. `torrentTitle` is **optional**; when provided it drives screener auto-detection. When omitted, the server falls back to Put.io's resolved transfer name. Either way the request's `isScreener` flag is set/cleared two-way (a no-op when no usable title is available, preserving a manual admin flag). | Web (admin), PlexDrop (url-only) |

| POST | `/folders/browse` | Bearer (admin) | The settings page's folder picker. Body `{ parentId?, oauthToken? }` (`parentId` defaults to 0, the account root; `oauthToken` is one typed but not saved). Returns `{ success: true, folder: { id, name }, path: [{ id, name }], folders: [{ id, name }] }`: the listed folder (name empty for the root), its path from the root (root excluded) and its subfolders sorted by name. **400** `not_configured` / `invalid_folder`; **502** `browse_failed` when put.io refuses. | Web (admin) |
| POST | `/folders` | Bearer (admin) | Creates a folder. Body `{ name, parentId?, oauthToken? }`. Returns `{ success: true, folder: { id, name } }`. Does not save it as the download folder; the settings form does that. **400** `invalid_name` (empty, over 255 characters or containing `/`), `invalid_folder`, `not_configured`; **502** `create_failed`. | Web (admin) |

PlexDrop currently posts only `{ url }`; the transfer-name fallback means downloads from the native client still auto-flag screeners without a client change. Passing `torrentTitle` makes detection more reliable.

---

## Radarr and Sonarr (admin)

Base path: **`/api/arr`**. Admin only. Web settings page only; PlexDrop does not call it.

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| POST | `/:app/webhook` | That app's API key | Optional, `radarr` or `sonarr`. Point Radarr or Sonarr › Settings › Connect › Webhook here (On Grab, On Import, On Upgrade) so Drovie checks the queue right away instead of on its next poll. The app proves itself with its API key saved in Drovie, as an `X-Api-Key` header, an `apikey` query parameter (`/api/arr/sonarr/webhook?apikey=…`), or the webhook password. Answers `{ ok: true }`, **401** for a missing or wrong key, **404** for any other app. | Radarr, Sonarr |
| POST | `/:app/test` | Bearer (admin) | `:app` is `radarr` or `sonarr` (404 otherwise). Body: `{ url?, apiKey? }`; anything missing, or the masked `••••••••`, falls back to the saved setting. Checks `/api/v3/system/status` (right app, Radarr 5+ / Sonarr 4+) and returns `{ success: true, app, url, appName, version, qualityProfiles: [{ id, name }], rootFolders: [{ id, path, freeSpace?, accessible? }], tags: [{ id, label }] }`. A problem with the admin's server answers **400** `{ success: false, error, kind }`, where `error` is written for the admin and `kind` is one of `not_configured`, `invalid_url`, `unreachable`, `timeout`, `unauthorized`, `not_found`, `wrong_app`, `unsupported_version`, `bad_response`. | Web (admin) |

---

### GET /api/processor/status

Admin only. Cached snapshot of Drovie Downloader's status service
(`putio-statusd`, formerly "the put.io processor").

The address is resolved on every poll, in this order: the `processor_status_url`
setting (Settings › Download client › put.io › Drovie Downloader status
address), then the `PUTIO_STATUSD_URL` environment variable, then the old
guess for a Downloader on the same machine (`http://host.docker.internal:9494`
inside a container, `http://127.0.0.1:9494` outside). The self-host
`docker-compose.yml` sets `PUTIO_STATUSD_URL=http://downloader:9494` for its
`downloader` profile. Blank or non-http(s) values are skipped.

Always returns 200. An unreachable daemon is a missing view, not an error —
branch on `reachable`, and never treat `reachable: false` as a download problem.

| Field | Type | Notes |
|---|---|---|
| `reachable` | boolean | False when the daemon is down, booting, or not installed |
| `unreachableReason` | `"refused" \| "timeout" \| "no_reading" \| "bad_response" \| null` | |
| `snapshotAgeMs` | number \| null | Age of `status`; null if never read |
| `status` | PutioStatus \| null | Last **good** reading, retained across failures |

`status` mirrors `STATUS_API.md` schema 1. Fields are added upstream without a
schema bump, so treat unknown fields as ignorable.

### POST /api/processor/test

Admin only. One live request against a status address, for the Test button.
Body: `{ url? }`: the address the admin typed but hasn't saved; omitted or
blank tests the address Drovie would use now. Answers 200 either way:

- reachable: `{ reachable: true, url, state, schedule, last_run, message }`
- unreachable: `{ reachable: false, url, reason, message }`, `reason` as in
  `unreachableReason` above, `message` written for the admin.

**400** `{ reachable: false, reason: "invalid_url", message }` when `url` is
not an http(s) URL.

---

## Health checks (admin)

### GET /api/health-checks

The last timed run of the admin health checks (PLX-295). The server runs every check 30 seconds after boot and then every 5 minutes. Add `?refresh=true` to run them now. The first request before any run also runs them, and so does the first request after any setting is saved (in Settings or the setup wizard, PLX-359), so the report never describes a configuration that has changed.

```json
{
  "checkedAt": "2026-11-16T03:00:00.000Z",
  "checks": [
    { "id": "plex", "label": "Plex", "state": "ok", "message": "Connected.", "fixPath": null, "checkedAt": "2026-11-16T03:00:00.000Z" },
    { "id": "tmdb", "label": "TMDB", "state": "problem", "message": "TMDB rejected the API key, so search and title details don't work.", "fixPath": "/settings/connections/metadata", "checkedAt": "2026-11-16T03:00:00.000Z" }
  ]
}
```

- `id`: `plex`, `tmdb`, `radarr`, `sonarr`, `putio`, `jackett`, `downloader`, `mediaShare`, `disk` or `push`. Clients should ignore ids they don't know.
- `push` (PLX-240) covers browser push and iOS push together. It is `off` when push is turned off, and `ok` when the owner chose not to use the relay. It reads only what the server already knows (loaded keys, the relay's last answer, device counts) and never contacts Apple or the relay.
- `jackett` (PLX-359) is `off` unless something downloads with put.io, since put.io releases are found through Jackett. It asks Jackett for its configured indexers (through Torznab `t=indexers` when an admin password sends the JSON list to the login page, PLX-362) and is a problem when Jackett isn't set up, torrent search is off, Jackett can't be reached or rejects the key, or it has no indexers.
- `state`: `ok`, `problem`, or `off` (not used on this server, e.g. Radarr when movies download with put.io). Only `problem` needs attention.
- `message`: one plain sentence, ready to show.
- `fixPath`: the web Settings page that fixes it (relative to the app's base path), set only for problems.

Only the timed runs alert. When a check stays a problem for two timed runs in a row, admins get an `admin_health` inbox row and push; they get another when it recovers, which means six good runs in a row (about 30 minutes). A problem in between is the same outage and sends nothing. A check that breaks again within 6 hours of recovering needs six problem runs in a row to alert again (PLX-387). The first run after a restart only records a baseline, so deploys don't repeat alerts. A `push` alert is also emailed to admins with an address when email is set up, since a push can't report that push is broken.

---

## Follows ("+1" tracking)

Base path: **`/api/follows`**. All endpoints require Bearer auth.

Users can follow another user's active request to express interest without creating a duplicate request. A follow is scoped to a `contentType` (`movie` or `show`) and a `mediaId` (TMDB id).

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| POST | `/:contentType/:mediaId` | Bearer | Follow another user's request. `contentType` = `movie`\|`show`, `mediaId` = TMDB id. Idempotent (duplicate follows silently ignored). Returns `{ following: true, followerCount }`. **400** if `contentType` or `mediaId` is invalid. **409** if no active, non-rejected request by another user exists for that title. | Web |
| DELETE | `/:contentType/:mediaId` | Bearer | Stop following. Removes only the caller's follow — never cancels the underlying request. Returns `{ following: false, followerCount }`. **400** if `contentType` or `mediaId` is invalid. | Web |
| GET | `/` | Bearer | List the caller's follows. Returns `[{ contentType, mediaId }]`. | Web |
| GET | `/requests` | Bearer | The caller's followed titles joined to their request data, for the "My Requests" tab. Returns `{ movies: [MovieRequest], shows: [TVShowRequest] }` — each item shaped like the respective list endpoint, with `isFollowedByMe: true` and `followerCount`. Movies use the canonical (earliest non-rejected) request per tmdb id; shows use the furthest-along aggregate status across episode requests. Follows whose underlying request no longer exists are omitted. | iOS |

`GET /api/movie-requests` responses now include two additional fields on each item:

- `isFollowedByMe: boolean` — whether the authenticated caller follows this title.
- `followerCount: number` — total number of users following this title.

`GET /api/movie-requests/newly-available` now also surfaces followed titles that became available (i.e. `available_notified_at` is set on the follow row) and that the caller has not yet acknowledged. `POST /api/movie-requests/newly-available/ack` stamps `acknowledged_at` on those follow rows so they do not resurface on the next call.

Requests badge (non-admins). These use their own watermark, `users.last_requests_seen_at`, separate from the "now available" modal's `last_availability_seen_at`, so acking one never clears the other.

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/api/movie-requests/unseen-available-count` | Bearer | The caller's requests with `status = 'available'` and `plex_available = true` whose `available_at` is after their last Requests visit (new users: after `created_at`). A show counts once however many episodes arrived. Returns `{ count }`. | Web |
| POST | `/api/movie-requests/seen` | Bearer | The caller opened their Requests page; sets the watermark to now. Returns `{ success, lastRequestsSeenAt }`. | Web |

---

## Movies (discovery, search, detail)

Base path: **`/api/movies`**

### Discovery (shelves)

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/trending/week` | No | Trending movies (TMDB). Returns array of movie objects. | Web, TV |
| GET | `/streaming` | No | Streaming / in-theaters style list (Trakt + TMDB). Returns array. | Web, TV |
| GET | `/now-playing` | No | Now playing in theaters. Returns array. | Web, TV |
| GET | `/person/popular` | No for the cached page 1; **`page>1` and `refresh=true` require auth** | Popular people shelf. Query: `page?` (1–50, default 1), `refresh?=true`. Returns an array of `{ id, name, profile_path, known_for_department, popularity }`. Quality-filtered (drops people with no profile image, flagged adult, or fewer than **two** *notable* named credits — each credit must clear the app-wide foreign-language notability gate, so performers known only for low-profile non-English titles are excluded while ones known for widely-rated foreign titles are kept; two are required because TMDB ranks this endpoint by search traffic, and a single qualifying credit let performers through on an incidental bit part in one famous film) and back-filled toward 20 per page; `known_for_department` is always present (defaults to `"Acting"`). **Fewer than 20 (even 0) is a normal response** — a tight notability threshold or a partly-failed upstream fetch both shorten the shelf, so clients must not treat a short or empty array as an error. Pages map to non-overlapping TMDB windows, so consecutive pages don't repeat people. **Only page 1 is cached.** Both `page>1` and `refresh=true` therefore skip the cache and force a 5-page TMDB fan-out, and both require a bearer token; anonymous callers can read the cached page-1 shelf (`page` absent, `page=1`, or any unparseable/out-of-range value that resolves to 1). Concurrent cold requests for the same page are collapsed into a single upstream fetch. Upstream TMDB throttling surfaces as `429` **with a `Retry-After` header**; upstream 5xx surfaces as `503` (no `Retry-After`). | Web, TV |
| GET | `/discover` | No | Discover with query params (e.g. genre, year). Returns `{ results }`. | Web, TV |

### Search

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/search` | No | Search. Query: `query`, `page?`. Returns TMDB search response shape. | Web, TV |
| GET | `/search/fast` | No | Fast search. Query: `query`, `page?`. | Web, TV |

### Detail & enrich

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/:id` | No | Movie by TMDB id. Basic details. | Web, TV |
| GET | `/enrich/:movieId` | Bearer | Enriched movie (Plex availability, backdrop, clearLogo, cast, etc.). Used for detail screen. | Web, TV |
| GET | `/:id/credits` | No | Cast and crew. | Web, TV |
| GET | `/:id/similar` | No | Similar movies (TMDB). Returns `{ results }`. Films in the movie's own TMDB collection (prequels/sequels) come first, oldest first. | Web, TV |
| GET | `/:id/recommendations` | No | Related movies (Trakt, falling back to `/similar` when Trakt isn't configured or has nothing). Returns `{ results }`. Films in the movie's own TMDB collection come first, oldest first. | Web, TV |
| GET | `/:id/universe` | No | The movie's shared-universe or studio shelf, or none. Returns `{ shelf: null }` or `{ shelf: { kind: 'universe' \| 'studio', title, results } }`, e.g. `title: "Marvel Cinematic Universe"` (universe, release order) or `"More from Pixar"` (studio, most popular first). Most movies return `null`, and every failure also returns `null` with 200, so clients should simply hide the shelf. Matching uses a hand-picked list of TMDB keywords and production companies (`movieUniverseService`); a movie gets at most one shelf, universe before studio. The current movie is excluded; results are **not** deduped against `/recommendations`. Each result carries `isAvailableOnPlex` and `ratingKey?` from the synced Plex library (no live Plex search). 400 for a non-numeric id. | Web |

**Enrich response** (key fields): TMDB fields plus `onPlex`, `plexRatingKey?`, `backdropPath`, `posterPath`, `backdropSquare?`, `clearLogo?`, `ultrablurColors?`, cast, crew, etc. Including `plexRatingKey` in list/detail responses avoids an extra lookup for playback.

`vote_average` and `popularity` are always present and numeric (`0` when TMDB has no votes yet). They carry the **live** TMDB values, which is deliberate: `requests.vote_average` is a snapshot frozen at request-creation time, so a title requested before release keeps that moment's genuine `0`. Clients that merge enrichment over a stored request object should let these fields win. `rotten_tomatoes` is intentionally **absent** here — fetch it from `/enrich/:movieId/rotten-tomatoes`.

`ultrablurColors` (if present): `{ topLeft, topRight, bottomLeft, bottomRight }` — hex color strings for mesh gradient backgrounds. Source is Plex UltraBlur API when the movie is on Plex; falls back to server-side dominant-color extraction from the TMDB backdrop image for non-Plex movies.

---

## Plex (URLs & streaming)

Base path: **`/api/plex`**

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/movie-url` | Bearer | Query: `title`, `year?`. Returns `{ url }` (Plex deep link or app URL) for a movie. | Web, TV ("Open in Plex") |
| GET | `/tvshow-url` | Bearer | Query: `title`, `year?`. Returns `{ url }` for a TV show. | Web, TV |
| GET | `/tvseason-url` | Bearer | Query: `title`, `year?`, `season`. Returns `{ url }`. | Web, TV |
| GET | `/status` | Bearer | Plex server connection status. | Web, TV |
| GET | `/server-info` | Bearer | The Plex server this backend talks to: `{ machineIdentifier, name }`. `name` is the server's Plex friendly name (may be `null`). 503 when the server can't be reached. Cached server-side for an hour. | Web (sidebar / account drawer), iOS, TV |
| GET | `/media-info/:ratingKey` | Bearer | Quality badges for the file behind a Plex rating key: `{ resolution: '4K'\|'HD'\|'SD'\|null, hdr: 'Dolby Vision'\|'HDR10+'\|'HDR10'\|'HLG'\|null, audio: 'Dolby Atmos'\|'DTS:X'\|null, channels: '7.1'\|'5.1'\|null, subtitles: boolean }`. With several versions the best one wins. A show or season key reports its first episode. Unknown or unreachable reads as all null/false (never an error); 400 for a non-numeric key. Cached server-side for 10 minutes. | Web (detail hero) |

### In-app streaming

Base path: **`/api/plex/stream`**

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/enabled` | Bearer | Check if in-app streaming is enabled. Returns `{ enabled: boolean }`. | Web, TV |
| POST | `/session` | Bearer | Create stream session. Body: `{ ratingKey, quality? }`. Returns `{ sessionId, streamUrl, duration, resumeOffset, hasPreviewThumbnails, subtitles?, audioTracks? }`. `streamUrl` is relative (e.g. `/api/plex/stream/proxy/{sessionId}/master.m3u8`). Client builds full URL as `baseURL + streamUrl` and passes Bearer token if required. | Web, TV |

---

## Server-Sent Events (SSE)

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| POST | `/api/sse/ticket` | Bearer | `{ ticket, expiresIn }`: a one-time stream ticket, valid for 60 seconds. | Web |
| GET | `/api/sse/events` | `ticket`, Bearer, or query `token` | SSE stream. Credentials, in order: `?ticket=<one-time ticket>` (preferred, what the web app uses), `Authorization: Bearer <accessToken>`, or the legacy `?token=<accessToken>` (kept for shipped iOS builds; it puts the token in proxy logs). Events: `connected`, `request:changed`, `transfer:progress`, `transfer:stalled`, `transfer:resumed`, `heartbeat`. | Web (TV: optional, or polling fallback) |

**`request:changed` payload:** `{ changeType: 'add'|'update'|'delete', requestId: string, tmdbId?: number, previousStatus?: string, newStatus?: string, title?: string, contentType?: 'movie'|'episode', source?: string, timestamp: number }`. `tmdbId` is included on availability broadcasts (e.g. `newStatus: 'available'`); the web client uses it to patch its movie-enrichment cache in place so an already-open tab reflects a Plex availability flip without a reload.

`PATCH /api/tv-requests/:id/status` cascades one status across every episode row of a show and emits a **single** event for the whole cascade (`source: 'TVStatusPatch'`, `contentType: 'episode'`), not one per episode — `request:changed` subscribers refetch unconditionally, so a per-episode fan-out would multiply one admin action into N refetches. On this event `requestId` is a handle, not an identity: it is an arbitrary member of the transitioned set, and unrelated to the id carried by the availability email/push. `previousStatus` is omitted, since the cascaded episodes may each have started from a different status.

### `transfer:progress` / `transfer:stalled` / `transfer:resumed`

All three carry the **same** payload shape. `transfer:stalled` and `transfer:resumed`
are emitted on the transition only; `transfer:progress` covers every other update.
Unlike most of this API these payloads are **camelCase on the wire** — they are
broadcast verbatim, with no snake_case conversion.

| Field | Type | Notes |
|---|---|---|
| `requestId` | string | |
| `title` | string | |
| `transferId` | number \| null | put.io transfer id; `null` for Radarr and Sonarr |
| `provider` | `"radarr"` \| `"sonarr"` \| absent | Added 2026-11-14 (PLX-221, PLX-222). Absent for put.io. |
| `status` | string | Raw put.io status (`DOWNLOADING`, `COMPLETING`, `COMPLETED`, …), or Radarr's queue state (`downloading`, `queued`, `paused`, `warning`, `importPending`, `importing`, `failedPending`, …) |
| `progress` | number | put.io download percent, 0-100 |
| `completionProgress` | number \| null | put.io's post-download "Finishing" percent |
| `speed` | number | put.io download speed, bytes/sec |
| `eta` | number \| null | seconds |
| `isStalled` | boolean | |
| `stalledSince` | number \| null | epoch ms |
| `timestamp` | number | epoch ms |
| `sizeBytes` | number \| absent | Radarr and Sonarr only: download size |
| `sizeLeftBytes` | number \| absent | Radarr and Sonarr only |
| `errorMessage` | string \| null \| absent | Radarr and Sonarr only: the queue item's warning or error text |

#### Request status by download client

The request `status` values are the same for every client. What moves a request between them differs:

| `download_provider_*` | New request | `pending` → `wanted` | `wanted` → `acquiring` | `acquiring` → `available` |
|---|---|---|---|---|
| `radarr` / `sonarr` | `pending` (auto-approved users and admins skip to `wanted`) | Admin approves; sent to Radarr/Sonarr | The item appears in Radarr's/Sonarr's queue | Radarr/Sonarr has the file. A download that leaves the queue without one goes back to `wanted` |
| `putio` | `wanted` | n/a | An admin picks a release, or auto-pick does | put.io finishes and, with the processor, the file lands (final-mile fields below) |
| `none` | `wanted` | n/a | Never | n/a |

`available` means acquired. Whether Plex has it yet is separate (`plex_available` server-side), and notifications wait for Plex. `rejected` can follow `pending` or `wanted`. Clients that render stages should take the stage set from `provider`: Radarr's/Sonarr's queue `status` strings for `radarr`/`sonarr`, and `stage` (when present) or put.io's `status` otherwise.

#### Final-mile fields (added 2026-08)

All fields below are **optional and additive** (added 2026-08). Older servers
omit them; clients must tolerate their absence. `localSpeed` and `localEta` are
`null` for the ENTIRE `library_copy` stage by design — a large file can sit
there for minutes and is not stalled.

| Field | Type |
|---|---|
| `stage` | `"putio_download" \| "putio_finalize" \| "library_download" \| "library_copy" \| "plex_scan"` |
| `localProgress` | number \| null |
| `localSpeed` | number \| null |
| `localEta` | number \| null |
| `localBytesDone` | number \| null |
| `localSizeBytes` | number \| null |
| `processorStale` | boolean |

They are populated from the optional `putio-plex-processor` status daemon.

**When that daemon is unreachable or never installed, or when the
`processor_status_enabled` kill switch is off, NONE of these fields are emitted
at all** — the event carries only the base payload above. Clients must key off
`stage` being *present* to decide whether to show final-mile UI, and fall back
to put.io-only progress when it is absent. Emitting them with placeholder values
would put every deployment without a processor into a permanent "stale" state.

When the daemon is reachable but the transfer cannot be correlated to a request,
the fields ARE emitted: `stage` falls back to the put.io-only derivation and the
`local*` fields are `null`. `processorStale: true` means the reading is stale or
errored — display it, but flag it.

`localSpeed`/`localEta` are `null` for the whole put.io phase (rclone has not
started), so a client rendering a stage UI should fall back to the base
payload's `speed`/`eta` while `stage` is `putio_download` or `putio_finalize`.
It must NOT do so for `library_copy`, which genuinely reports neither.

**These fields also gate when a request flips to `available`.** Once put.io
reports `COMPLETED`, the flip is held until the processor confirms the file
landed on the media share, or until `processor_landing_timeout_minutes`
(default 30) elapses. Every degraded path — feature disabled, daemon
unreachable, transfer uncorrelated, valve expired — flips immediately, exactly
as before the feature existed. The flip can be delayed, never blocked.

**Granularity rule for new `request:changed` emitters:** one event per user action, not one per row. Fan out per row only when a consumer keys off `requestId` — today exactly one does (`useBulkProgress`, gated on `source === 'BulkTransfer'`).

---

## NAS storage (admin)

Base path: **`/api/nas-storage`**. Every endpoint requires Bearer auth **and** admin role. Used by the web admin NAS Storage page and PlexDrop's admin NAS Storage screen.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/current` | Live per-library metrics. Walks the filesystem — slow, and **409** if a scan is running. Returns `[{ libraryPath, libraryType, totalBytes, usedBytes, freeBytes, totalGB, usedGB, freeGB, usedPercentage, fileCount }]` (byte fields are strings; they exceed `Number.MAX_SAFE_INTEGER` well before a real NAS does). |
| GET | `/overview` | Combined filesystem + per-library breakdown. Query: `refresh=true` forces a live walk (**409** if a scan is running); default reads the last snapshot. Returns `{ filesystem: { totalBytes, usedBytes, freeBytes, totalGB, usedGB, freeGB, usedPercentage }, libraries: [{ libraryType, libraryPath, directoryBytes, directoryGB, fileCount }], lastUpdated: string\|null, fromCache: boolean }`. |
| GET | `/status` | Is a scan running? Returns `{ running: boolean, startedAt: string\|null, libraryType: 'movies'\|'tv'\|'other'\|null, trigger: 'manual'\|'scheduler'\|null }`. |
| GET | `/snapshots` | Historical snapshots for charting. Query: `days` (default 30). Returns `{ "<libraryPath>": [snapshot, ...] }`, keyed by path, **including the `other` bucket**. |
| GET | `/trends` | Trend series for one library. Query: `libraryPath` (**required**, 400 without it), `days` (default 90). Returns `[{ date, used_bytes, free_bytes, file_count }]`. |
| POST | `/snapshot` | Start a scan. **202** `{ message, timestamp, status: 'started' }`, or **409** `{ error, scan }` where `scan` is the `GET /status` shape. Progress arrives over SSE. |
| POST | `/cancel` | Cancel the running scan. Returns `{ success: true, message }`. |
| POST | `/check-paths` | Check folders without saving or scanning. Body `{ moviesPath, tvPath, otherPath? }`. Returns `{ checks: [{ library: 'movies'\|'tv'\|'other', path, ok, problem: string\|null }], detectedCapacityGb: number\|null }`. `path` is normalized; `problem` is owner-facing text. Same check as `POST /api/setup/storage/check`, but available after setup is complete. |

### One scan at a time

Every filesystem walk — `POST /snapshot`, `GET /overview?refresh=true`, and `GET /current` — shares a single scan slot and answers **409** when it is taken. Concurrent walks interleave their `nas:scan-progress` events on one SSE stream with no way to tell them apart, so a client must treat 409 as an expected outcome — not an error — and fall back to following the in-flight scan. The scheduler's periodic snapshot skips silently when the slot is busy.

A client that connects or reconnects mid-scan should call `GET /status` rather than inferring scan state from whichever event arrives first.

### SSE events

Broadcast to **the admin who started the scan only** (via `broadcastToUser`), on the shared `/api/sse/events` stream. A scheduler-triggered scan has no owner and emits no events.

| Event | Payload | When |
|-------|---------|------|
| `nas:scan-start` | `{ libraries: ('movies'\|'tv'\|'other')[], timestamp }` | Before the walk begins. Names the libraries the scan will cover. |
| `nas:scan-progress` | `{ libraryType, filesScanned, bytesScanned, sizeGB, currentPath, timestamp }` | Every 500 files or 1s, whichever comes first. Sampled — totals are partial. |
| `nas:scan-complete` | `{ libraryType, filesScanned, bytesScanned, sizeGB, timestamp }` | One library finished. Totals are **final**, and `currentPath` is **absent** — that absence is how clients mark a library done. |
| `nas:scan-finished` | `{ timestamp }` | All libraries done. Also emitted when a scan fails, so a client is never stranded mid-scan; not emitted after a cancellation. |
| `nas:scan-cancelled` | `{ timestamp, message }` | Scan cancelled. Sent to the scan's owner and to whoever cancelled it. |

**Ordering is guaranteed**: `scan-start` precedes every `scan-progress`/`scan-complete` for that scan, and `scan-finished` is last. Clients do not need to defend against a start event arriving late.

**`filesystem.usedBytes` is derived, not `statvfs`.** Both the live and cached paths report it as *configured capacity* (`nas_total_capacity_gb`) minus the sum of every library's directory size — Docker cannot read NAS stats via `df` on the deployment host. It therefore does not count anything on the volume outside the configured library paths.

---

## Personalization (PlexDrop Phase 3)

Base path: **`/api/taste`**. All endpoints require Bearer auth. See [`docs/specs/2026-04-19-personalization-backend.md`](specs/2026-04-19-personalization-backend.md) for the full design.

| Method | Path | Body / Query | Returns | Used by |
|--------|------|-------------|---------|---------|
| POST   | `/signals` | `{ signals: TasteSignal[] }` (max 100/req) | `{ accepted: number }` | TV/iOS (taste capture) |
| DELETE | `/signals/:tmdbId` | Query `?mediaType=movie\|tv` (default `movie`), optional `?kind=like\|dislike\|...` | `{ deleted: number }` | TV/iOS (undo like / mark; granular when `kind` provided) |
| GET    | `/explicit-marks` | Query `?mediaType=movie\|tv` (default `movie`) | `{ likedTmdbIds: number[], dislikedTmdbIds: number[] }` | TV/iOS (hydrate per-title icon state on launch) |
| GET    | `/preferences` | — | `{ mutedGenreIds, boostedGenreIds, personalizationEnabled, availableGenres: { id, name }[] }` | TV/iOS (Settings) |
| PATCH  | `/preferences` | Partial `{ mutedGenreIds?, boostedGenreIds?, personalizationEnabled? }` | Same as GET | TV/iOS (Settings save) |
| GET    | `/survey/next` | — | `{ pair: SurveyPair \| null }` (null when pool exhausted) | Web/iOS (legacy — prefer `/survey/pairs`) |
| GET    | `/survey/pairs` | Query `?count=N` (1-20, default 10) | `{ pairs: SurveyPair[], strategy: 'coverage' \| 'gap-fill', poolExhausted: boolean }` | iOS (batched cold-start onboarding) |
| POST   | `/survey/respond` | `{ pickedTmdbId, droppedTmdbId, mediaType?: 'movie' \| 'tv' }` (default `movie`) | `{ accepted: true }` | Web/iOS (legacy — prefer `/survey/respond-batch`) |
| POST   | `/survey/respond-batch` | `{ responses: Array<{ pickedTmdbId, droppedTmdbId, mediaType?: 'movie' \| 'tv' }> }` (max 20) | `{ accepted: number }` | iOS (record full session in one POST) |
| GET    | `/survey/status` | — | `{ lastPairSeenAt: string \| null }` | Web/iOS (telemetry) |
| GET    | `/directors` | Query `?limit=N` (1-12, default 12) | `RecommendedDirectorsResponse` | Web/iOS (directors you likely like) |

`TasteSignal`:

```ts
{
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  kind: 'like' | 'dislike' | 'watched' | 'abandoned'
      | 'requested' | 'request_cancelled'
      | 'watchlist_add' | 'watchlist_remove'
      | 'this_or_that_pick' | 'this_or_that_drop';
  source: 'explicit' | 'implicit' | 'survey';
  weight: number;       // -1.0 … +1.0; server clamps defensively
  occurredAt?: string;  // ISO 8601; defaults to NOW() when omitted
}
```

`POST /signals` is rate-limited to 100 requests / 1 minute per authenticated user (in addition to the global `/api` limiter). Batches of up to 100 signals per request.

`SurveyPair`:

```ts
interface SurveyCard {
  tmdbId: number;
  title: string;
  posterPath: string | null;  // TMDB path; clients prepend image base URL
  releaseDate: string | null; // YYYY-MM-DD
  overview: string;
  popularity: number;
  genreIds: number[];         // TMDB genre IDs; clients may render a chip
}

interface SurveyPair { a: SurveyCard; b: SurveyCard; }
```

`POST /survey/respond` writes two `taste_signals` rows in one batch: `{ kind: 'this_or_that_pick', weight: 0.4, source: 'survey' }` for the picked title and `{ kind: 'this_or_that_drop', weight: -0.1, source: 'survey' }` for the dropped one. The pool is sourced from TMDB popular movies (vote_count ≥ 200, non-adult, has poster) excluding any title the user already has a signal on. There is no per-session or per-week cap — clients call `/survey/next` again after each response to advance.

### Batched survey (preferred for iOS)

`GET /survey/pairs?count=N` returns `count` pairs in a single round-trip (capped at 20). The pairs are pairwise-disjoint within the batch — no title appears twice. The response carries the strategy the server used so clients can adjust onboarding copy:

- `strategy: 'coverage'` — user has fewer than 10 total signals. Pairs span maximally-different primary genres (e.g. Action ↔ Romance, Horror ↔ Family, Sci-Fi ↔ Documentary) so each tap resolves a distinct corner of the taste space.
- `strategy: 'gap-fill'` — user has 10+ signals. Pairs are drawn from genres where the user's vector still has the least signal, sharpening rather than re-confirming.

`poolExhausted: true` when the server returned fewer pairs than requested (typically because the user has signaled on most popular titles); clients should hide the survey UI when exhausted.

`POST /survey/respond-batch` accepts the entire onboarding session in one call:

```ts
{
  responses: Array<{
    pickedTmdbId: number;
    droppedTmdbId: number;
    mediaType?: 'movie' | 'tv';  // default 'movie'
  }>;  // 1..20 items
}
```

Writes all signals in a single transaction (one cache invalidation, one rate-limit credit). Returns `{ accepted: number }` — the count of pairs accepted, equal to `responses.length` on success.

### Recommended directors

`GET /directors` returns directors the caller likely likes, inferred from their positive taste signals (watched / like / requested / watchlist_add / this_or_that_pick) on the titles each director worked on, with recency decay applied. Explicit director thumbs are layered on top: a thumbs-down excludes the director; a thumbs-up boosts their rank. Read-only.

```ts
interface RecommendedDirectorsResponse {
  directors: RecommendedDirector[];
  generatedAt: string;                 // ISO
}

interface RecommendedDirector {
  tmdbId: number;                      // TMDB person id
  name: string;
  profilePath: string | null;         // TMDB path; clients prepend image base URL
  score: number;                       // ranking score (decayed signal sum + thumb boost)
  titleCount: number;                  // # of the user's positive titles this director worked on
  titles: Array<{                      // up to 5 representative titles, highest weight first
    tmdbId: number;
    mediaType: 'movie' | 'tv';
    title: string;
    posterPath: string | null;
  }>;
  thumb: 'up' | 'down' | null;         // the user's current explicit mark on this director
}
```

**Thumbs up/down on a director reuse the existing signal pipeline — there is no dedicated thumb endpoint.** A director is a TMDB person, so the client toggles one exactly like an actor:

- **Set:** `POST /signals` with `{ signals: [{ tmdbId: <directorId>, mediaType: 'person', kind: 'like' | 'dislike', source: 'explicit', weight: 1 | -1 }] }`. The server enforces like/dislike mutual exclusion atomically.
- **Clear:** `DELETE /signals/:directorId?mediaType=person` (optionally `&kind=like|dislike`).
- **Hydrate:** the current mark is echoed on each director here as `thumb`; for a standalone check use `GET /explicit-marks?mediaType=person`.

### Rate queue (web "Sharpen your picks" shelf, PLX-337)

| Method | Path | Body / Query | Returns |
|--------|------|-------------|---------|
| GET | `/api/taste/rate-queue` | Query `?limit=12` (1-30), `?skip=movie:550,tv:1399` | `RateQueueResponse` |

```ts
interface RateQueueItem {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  year: number | null;
  posterPath: string | null;  // TMDB path; never null in practice (posterless titles are dropped)
}
interface RateQueueResponse { items: RateQueueItem[]; }
```

Titles with a `watched` signal (from the one-time Plex history warmup, its nightly re-scan, or a `media.scrobble` webhook; PLX-342) and no explicit `like`/`dislike`, most recently watched first. Rating one with `POST /signals` removes it from the next response. There is no skip signal kind, so the web client keeps skipped keys in `localStorage` and passes them as `skip` (malformed keys are ignored, at most 200). Titles missing from the detail caches are looked up through `tmdb_cache`/TMDB (PLX-341); a title still without a poster is left out.

A director the user explicitly likes who also directed films they've enjoyed surfaces as a `because-you-like-director` shelf in `/api/discover/for-you`.

### Personalized discovery

| Method | Path | Body / Query | Returns |
|--------|------|-------------|---------|
| GET | `/api/discover/for-you` | Query `?limit=10` (1-50) | `ForYouResponse` |

```ts
interface ForYouResponse {
  sections: PersonalizedSection[];   // 0..limit Band-2 shelves
  tasteDriver?: string | null;       // one-line "why these?", e.g. "These picks lean Action, Thriller, and Drama."
  tasteGenres?: string[];            // the same top genres as labels, strongest first (≤3); [] with no signals
  promptSurvey: boolean;             // true when user has < 5 signals OR personalization disabled
  generatedAt: string;               // ISO; for client cache freshness display
}

interface PersonalizedSection {
  id: string;                        // unique per shelf, e.g. "for-you:because-watched:550"
  title: string;                     // human-readable, e.g. "Because you watched Fight Club"
  type: 'media';
  source: string;                    // generator name; for telemetry
  items: unknown[];                  // enriched Movie[] same shape as /api/discover/sections
}
```

Generators: `because-watched`, `because-liked`, `because-requested`, `because-watched-tv`, `because-you-like` (actor), `because-you-like-director`, `inferred-person`, `top-genre`, `coming-soon`, `recently-available`. When a user has at least one positive signal but no generator produces a shelf above the 6-item minimum, the server injects a single `trending-in-top-genre` fallback so iOS never renders an empty Band 2 alongside the survey CTA. Server caches per-user for 6h; the cache is invalidated automatically when the user writes a new taste signal (including survey pick/drop responses).

`tasteDriver` is a single sentence naming the user's top 3 scoring genres, built by `tasteDriverService`. It is null when personalization is off, the user has no signals, or no genre scores above zero. `tasteGenres` carries the same genres as display labels from the same merge, so the two never disagree. Web renders `tasteGenres` as the chips on the For You taste hero (PLX-337), whose headline is the AI summary from `GET /api/taste/profile`, falling back to "You lean …" built from the chips. Until PLX-337 web rendered `tasteDriver` as the label of a "View profile →" bar; it is kept for clients that read it. `tasteDriver` replaced an earlier `insights: ForYouInsight[]` array of three cards, two of which described the recommender rather than the user's taste. No native client consumed `insights`.

---

## TV requests

Base path: **`/api/tv-requests`**

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/` | Bearer | List **all** TV requests from **all** users, grouped by show with an aggregated status. Not admin-gated and not scoped to the caller. | Web, TV |
| GET | `/episodes` | Bearer | List **all** TV requests from **all** users as individual episode rows (for per-episode torrent availability). Not admin-gated and not scoped to the caller. Each row carries `acquisitionProvider` (`"sonarr"` once approved to Sonarr, else `"putio"` or null). | Web, TV |
| POST | `/episodes/approve` | Bearer (admin) | Body `{ requestIds }`. Approve `pending` episode requests while TV downloads with Sonarr (see below). Requests are grouped by show; each show is added to Sonarr (or reused), just its requested episodes are monitored and searched, and its requests become `wanted`. Returns `{ shows: [{ showTitle, tmdbId, requestIds, error?, errorKind?, wholeSeasons? }] }`: a show Sonarr refused keeps its requests `pending` and carries `error`. **200** if any show went through, **502** (with a combined `error`) if none did. **409** `code: "not_pending"` or `"not_sonarr"`; **404** when none of the ids is an episode request. | Web (admin) |
| POST | `/episodes/decline` | Bearer (admin) | Body `{ requestIds, reason? }`. Sets the still-`pending` ones to `rejected` with `rejectionReason`. Returns `{ declined: string[] }`. | Web (admin) |

**Sonarr mode.** While `download_provider_tv` is `sonarr`, new episode requests (REST `POST /` and the GraphQL `createTVShowRequest`) start **`pending`** and wait for an admin, unless the requester is an admin or has auto-approve for TV, in which case they are sent to Sonarr at once. Episodes are matched to Sonarr's (TVDB-numbered) episodes by air date first, since TMDB and TVDB often number anime and renumbered shows differently, then by season and episode number (not for anime or specials). A requested episode with no safe match gets its whole season monitored instead (`wholeSeasons`). Deleting a request stops Sonarr looking for that episode and cancels its download, unless another request still wants it; files and the series are left alone. Pending episodes get no torrent checks. After approval, Sonarr-handled episodes move `wanted → acquiring → available` on their own from Sonarr's queue and files, like Radarr movies: `transfer:progress` carries `provider: "sonarr"` and `transferId: null`, and `GET /episodes` rows carry `providerProgress` (`{ status, progress, speed, eta, sizeBytes, sizeLeftBytes }`, null until Sonarr starts). Episodes covered by a whole-season fallback have no Sonarr episode id and become available through Plex detection only. put.io mode is unchanged.

Neither listing returns `requestorEmail` — see the note under [Movie requests](#movie-requests). Use `requestedBy` (username).

---

## TV shows (Phase 2+ for PlexDrop)

Base path: **`/api/tv`** (or under tv-shows routes). Key endpoints used by web: trending, streaming, show detail, enrich, season/episode list, watch status. Document in this file when PlexDrop adds TV support.

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/search` | No | TV show search via TMDB. Query: `query`, `page?`, `first_air_date_year?`. Each result now carries `isAvailableOnPlex` and `isManualOverride` (mirrors `/api/movies/search`). | Web, TV (PlexDrop iOS) |
| GET | `/enrich/:tvShowId` | Bearer | Enriched TV show (Plex availability, seasons/episodes, cast, ratings, etc.). Used for the show detail screen. | Web, TV (PlexDrop iOS) |
| GET | `/:id/recommendations` | Bearer | Related shows (Trakt, falling back to TMDB `/similar` when Trakt isn't configured, has no IMDb id for the show, has nothing, or fails). Returns `{ results, source: 'trakt' \| 'tmdb', total_results, cached? }`. Shows in the same franchise (spinoffs, prequels, sequels: e.g. Better Call Saul on Breaking Bad) come first, oldest first, up to 10; TMDB has no TV collections, so families come from a hand-picked list (`tvFranchiseService`). The current show is excluded. Blocked titles and low-notability foreign titles are removed on every source. Each result carries `isAvailableOnPlex`. | Web |

**`/enrich/:tvShowId` availability fields**:
- `isAvailableOnPlex: boolean` — the show *exists* on Plex (at least one episode present). Does **not** imply completeness.
- `fullyAvailableOnPlex: boolean` — `true` iff **every aired episode of every non-specials season** (`season_number > 0`) is on Plex. Specials (season 0) are excluded; future/unaired seasons don't count against it. Computed conservatively from TMDB season `episode_count` vs. Plex's available-episode count per started season, so a currently-airing show reads `false` until its library is caught up to TMDB's full episode list. Returns `false` whenever Plex availability can't be resolved (fail safe). Lets the client show a **Play** CTA instead of **Request** when `true`.

---

## Federated search (PlexDrop iOS Phase 2)

Base path: **`/api/search`**

A single endpoint that fans out to TMDB movie + TV + person search in parallel and overlays Plex availability + per-user state. Backs the single search box in both the web app and the iOS Search tab, so a client hits one endpoint per keystroke instead of merging three. See PlexDrop spec `docs/specs/2026-04-25-ios-search-design.md`.

| Method | Path | Auth | Description | Used by |
|--------|------|------|-------------|---------|
| GET | `/` | Optional Bearer | Federated search. Query: `query` (≥2 chars, required), `page?` (default 1). With a Bearer token, results carry the user's `isRequested` overlay; without it, that field is always `false`. | Web (search sheet, Home and Discover search), PlexDrop iOS |

**Response shape**:

```json
{
  "people": [
    { "id": 500, "name": "Tom Cruise", "profile_path": "https://image.tmdb.org/t/p/w185/...", "known_for_department": "Acting", "popularity": 89.2 }
  ],
  "results": [
    {
      "id": 603,
      "media_type": "movie",
      "title": "The Matrix",
      "overview": "...",
      "poster_path": "https://image.tmdb.org/t/p/w500/...",
      "backdrop_path": "https://image.tmdb.org/t/p/original/...",
      "release_date": "1999-03-31",
      "vote_average": 8.2,
      "genre_ids": [28, 878],
      "popularity": 87.4,
      "isAvailableOnPlex": true,
      "isManualOverride": false,
      "isRequested": false
    }
  ],
  "page": 1,
  "total_pages": 5,
  "total_results": 87
}
```

**Notes**:
- `people` is populated only on `page = 1` (top 8 by popularity); subsequent pages return `[]`.
- `results` mixes movies and TV; the discriminator is `media_type`.
- TV items use `release_date` for the show's `first_air_date` so the client can render movies + TV with shared code.
- Rotten Tomatoes scores and content ratings are **not** included in this endpoint to keep latency low — clients should fetch them lazily via the detail/enrich endpoints when the user opens a card.
- `isRequested` overlay covers movies only in v1. TV requests live in a separate table and are deferred.
- `isOnWatchlist` is **not** overlaid. Plex watchlist is fetched live per user and is too expensive on every search; clients can intersect against `/api/movies/plex/watchlist` if they want it locally.

---

## Notifications

Push notifications are delivered via Web Push (browsers) and APNs (PlexDrop iOS / tvOS). Both channels share a single payload contract and a single per-user preferences row.

### Preferences endpoint

Base path: **`/api/user`**. Requires Bearer auth.

| Method | Path | Body | Returns | Notes |
|--------|------|------|---------|-------|
| GET | `/notification-preferences` | — | `UserNotificationPreferences` | Auto-creates row with defaults on first call. Every field is populated in the response. |
| PUT | `/notification-preferences` | `Partial<UserNotificationPreferences>` | `{ success: true }` | Every field is optional. Any field omitted from the body is preserved via SQL `COALESCE`. |

```ts
// GET response: every field is populated. PUT body: every field is optional
// (the same shape, treated as a Partial — any field omitted is preserved
// server-side via SQL COALESCE). The wire validator only rejects fields
// whose type is not boolean; it never demands a field's presence.
interface UserNotificationPreferences {
  // Push
  notify_on_my_requests: boolean;
  notify_on_media_available: boolean;        // unified movies + TV
  notify_on_movie_available: boolean;        // legacy mirror of media_available
  notify_on_new_requests: boolean;           // admin-only effect
  notify_on_torrent_available: boolean;      // admin-only effect
  notify_on_taste_profile_updated: boolean;
  notify_on_admin_health: boolean;           // admin-only effect: health alerts
  // Email
  email_on_my_requests: boolean;
  email_on_media_available: boolean;         // unified movies + TV
  email_on_movie_available: boolean;         // legacy mirror
  email_on_new_requests: boolean;
  email_on_torrent_available: boolean;
  email_newsletter: boolean;
}
```

**Backward-compatibility for native clients:** the PUT handler `COALESCE`s every field, so older PlexDrop builds that don't know about a newly-added key can keep PUTing the subset of fields they do know about without clobbering the user's opt-out on the new key. New rows (first call) use sensible defaults: `notify_on_new_requests` and `notify_on_torrent_available` opt OUT (admin signals start off), everything else opts IN.

### Push payload (APNs + Web Push)

iOS clients receive the following JSON in the APNs `payload` field (Web Push receives the same data in `notification.data`):

```ts
interface PushPayload {
  type: 'request_acknowledgment'
      | 'admin_new_request'
      | 'media_available'
      | 'torrent_available'
      | 'taste_profile_updated'
      | 'admin_health'       // a health check broke or recovered; url is the Status page
      | 'admin_plex_mismatch'; // Plex indexed a download as a different movie; url is the movie page
  title: string;
  body: string;
  url?: string;          // Deep link path (e.g. "/plex/personalization/profile")
  tag?: string;          // Dedupe tag (e.g. "taste-profile-42")
  requestId?: number;    // Present for request-scoped notifications
  posterUrl?: string;    // TMDB w500 URL for iOS notification attachment
}
```

Clients should switch on `type` to route the tap (e.g. `media_available` + `requestId` → request detail; `taste_profile_updated` → taste profile screen).

#### Relay mode: encrypted payloads (PLX-240)

A server with no `APNS_*` key can send iOS pushes through the Drovie push relay (`push-relay/`, hosted at `push.drovie.app`). It is opt-in: the owner turns it on in the setup wizard or Settings › Push (`apns_relay_enabled`, off by default). The server contacts the relay only to send an iOS push, registering on the first one; nothing is sent at boot. The relay must not see titles, so the payload above travels sealed:

```ts
interface RelayedApnsPayload {
  aps: { alert: { title: 'Drovie'; body: 'You have a new notification.' }; sound: 'default'; 'mutable-content': 1 };
  enc?: string;  // base64(nonce[12] || ciphertext || tag[16]), AES-256-GCM = CryptoKit AES.GCM.SealedBox(combined:)
  v?: 1;         // encryption format version
}
```

Opening `enc` with the device's key gives `{ title, body, type, tag?, url?, requestId?, posterUrl? }`, the same fields as `PushPayload`. The notification service extension decrypts it and replaces the alert before iOS shows it. When `enc` is absent (the app sent no key) the generic alert is all there is.

The key comes from the app: `POST /api/push/apns/subscribe` takes an optional `encryptionKey`, the base64 of 32 random bytes. A server in direct mode ignores it and sends plain payloads as before.

### Inbox endpoint

In-app notification history. **Inbox rows are written independently of push delivery *preferences*** — a user who muted banners still sees the row in-app.

Two server-side conditions do suppress the row entirely, so clients must not assume an inbox row exists for every event:
- Push disabled globally by an admin (`push_notifications_enabled`).
- The 24h media-available cooldown: a second "now available" for the same `(user, requestId)` inside the window is dropped before the inbox write, so it produces neither a push nor a row.

`InboxNotificationType` union:

```ts
type InboxNotificationType =
  | 'request_acknowledgment'
  | 'media_available'
  | 'request_rejected'
  | 'admin_new_request'
  | 'admin_torrent_available'
  | 'taste_profile_updated'
  | 'admin_health'
  | 'admin_plex_mismatch';
```

`admin_health` rows (PLX-295) go to every admin when a health check has been a problem for two runs in a row, and again when it has been fine for six runs in a row (see the health section for the flapping rule, PLX-387). `data` carries `{ url, tag, check_id, recovered }`. They are written even when push is disabled globally; the push itself goes to admins with `notify_on_admin_health` on (its own preference since 2026-11-24, default on; it used to follow `notify_on_new_requests`). On iOS a tap opens Server Status.

`admin_plex_mismatch` rows go to every admin, once per request, when Plex has indexed a finished download as a different movie (the same rule as `putioTransfer.plexMismatch` on `GET /api/movie-requests/downloading`). `data` carries `{ url, tag, request_id, media_title, media_type, poster_path, matched_title, matched_year, matched_tmdb_id }`; `url` is the requested movie's page. They are written even when push is disabled globally; the push itself goes to admins with `notify_on_admin_health` on.

Each row's `data` JSON carries `{ url, tag }` plus type-specific fields (`request_id`, `media_title`, etc.). `request_id` and `media_id` are always JSON integers when present; the server normalizes them on write (PLX-346), because the iOS client decodes them as `Int`.

---

## Image URLs

Poster/backdrop URLs returned by the API may be:

- Absolute TMDB or Fanart URLs (HTTPS).
- **Proxy URLs** relative to the backend: `/api/plex/proxy-image?url=<encoded-url>`. Clients must resolve these to full base URL (e.g. `baseURL + "/api/plex/proxy-image?url=" + encoded`).

---

## Error responses

- **401 Unauthorized**: Missing or invalid token. Client should try refresh, then re-request or show login.
- **403 Forbidden**: Valid token but not allowed (e.g. admin-only).
- **4xx/5xx**: JSON body with `{ error: string, details?: string }` or similar.

---

## Changelog / versioning

- **2026-11-28** — **Behavioural: Related Shows lead with the franchise.** `GET /api/tv/:id/recommendations` now puts the show's own franchise first (Better Call Saul on Breaking Bad, House of the Dragon on Game of Thrones), oldest first, from a hand-picked list of families. The TMDB fallback now applies the blocked list, reports real `isAvailableOnPlex` (it always said `false`) and carries `original_language`/`vote_count`; every source drops low-notability foreign titles, like movies. The show being viewed never appears in its own list. Same response shape. GraphQL `relatedTVShows` is unchanged.
- **2026-11-27** — **Additive: "Plex matched a different movie" (`plexMismatch`).** `GET /api/movie-requests/downloading` items gain `putioTransfer.plexMismatch`: `{ title, year, tmdbId }` (year and tmdbId may be null), or `null`. Always present on new servers; treat absence as `null`. It is set when put.io finished a movie and Plex has since added a movie with the same title (a leading "The"/"A"/"An" and punctuation ignored, year within one) but a different TMDB id, which almost always means Plex misidentified the file. It names what Plex matched, so a client can say "Plex matched this as The Runner (2026)". It clears by itself once the match is fixed in Plex. Movies only; not carried on SSE. Radarr rows always send `null`.
- **2026-11-25** — **Additive: `acquisitionProvider` on `GET /api/movie-requests/user/:username`.** Each item now carries `acquisitionProvider` (`"radarr"` once approved to Radarr, else `"putio"` or null), like `GET /api/movie-requests` already does. The web My requests page uses it to say a wanted request is being searched for in Radarr. No other field changed.
- **2026-11-19** — **Additive: `downloadWith` in `GET /api/capabilities`; removed: Trakt client secret.** Capabilities now reports the "Download with" choice per media type. `traktClientSecret` is no longer accepted by `POST /api/setup/integrations` (it is ignored) and the `trakt_client_secret` setting is deleted (migration 228): only the client ID is used.
- **2026-11-18** — **Security: kid caps on GraphQL, and caps fail closed (PLX-399).** For a capped account, GraphQL `movie`, `tvShow` and `tvShowSeason` above the cap fail with `CONTENT_RATING_RESTRICTED`, and `searchMovies`, `searchTVShows`, `relatedMovies`, `relatedTVShows`, `person`, `personEnrichedCredits` and the curated-list queries drop titles above it (the REST browse routes already did). If the cap can't be read, REST browse routes answer **503**, requests fail, and GraphQL answers `SERVICE_UNAVAILABLE`; before, they let everything through. Uncapped accounts see no change.
- **2026-11-18** — **Security + additive: SSE tickets and access-token revocation (PLX-399).** New `POST /api/sse/ticket` (Bearer → `{ ticket, expiresIn }`). `GET /api/sse/events` accepts `?ticket=` or `Authorization: Bearer` as well as the old `?token=`, which keeps working. Access tokens now carry `tv` (the user's `token_version`, migration 227); signing out of all devices bumps it, and every older access token answers **401** `Token revoked` at once. Clients already treat a 401 as "refresh, then sign in", so no change is needed; tokens issued before the upgrade stay valid.
- **2026-11-18** — **Security + additive: first-run setup code (PLX-396).** On a fresh install (no owner, setup not finished, no `PLEX_SERVER_OWNER_*`), the first sign-in must include `setupCode` (the one-time code the server prints to its log) in the body of `POST /api/auth/login` or `POST /api/auth/plex/oauth-login`. Without it the claim is refused with **403** `{ code: "setup_code_required" | "setup_code_invalid", error }`; spaces, dashes and case are ignored. `GET /api/setup/status` gains `setupCodeRequired`. Installs that already have an owner see no change. A native client signing in to a brand-new server should show the `error` text, which tells the person to set it up from the web app.
- **2026-11-18** — **Security: browse routes require sign-in (PLX-398).** Everything under `/api/movies`, `/api/tv`, `/api/discover`, `/api/search`, `/api/lists` and `/api/taste` now answers **401** without a valid bearer token (several used to answer anonymously, which disclosed the Plex library and acted as an open TMDB proxy). PlexDrop already sends the token on every call. Still public: `/health`, `/api/version`, `/api/setup/status`, `/api/login/*`, `/api/plex/proxy-thumb`, `/api/plex/proxy-image`, newsletter unsubscribe and webhooks.
- **2026-11-18** — **Changed: nightly and edge `check.channels[].url`** now compares the running build with the channel's newest commit instead of listing the full commit history.
- **2026-11-18** — **Additive: release-notes link per channel.** Each `check.channels` entry gains `url`.
- **2026-11-18** — **Additive: newest build per channel (PLX-390).** `GET /api/updates` `check` gains `channels`. Edge is now compared with the `edge` git tag each edge publish moves, so merges with no image yet no longer count as an update.
- **2026-11-17** — **Additive: update notice and channel choice (PLX-367, PLX-371).** `GET /api/version` gains `latest` and `updateAvailable`. New admin routes under `/api/updates`. New settings `update_check_enabled`, `update_channel`, `update_pin` (migration 226, category `updates`).
- **2026-11-18** — **Additive: the `edge` channel (PLX-382).** `channel` on `GET /api/version` and the updates routes can now be `"edge"` (every merge to main, what `"nightly"` meant until now); `"nightly"` images are built once a day and report `version: "nightly"`. Pins accept `nightly-<short>`. Clients that switch on `channel` should treat an unknown value like `"dev"`.
- **2026-11-17** — **Additive: `channel` on `GET /api/version` (PLX-365).** `"stable" | "beta" | "nightly" | "dev"`, the release channel the image was published for.
- **2026-11-17** — **Additive: `jackett` health check, fresh report after a settings save (PLX-359).** `GET /api/health-checks` gains a `jackett` check, and re-runs the checks before answering when a setting was saved since the last run. On-demand runs no longer send alerts; only the timed runs do.
- **2026-11-16** — **Additive: first library sync status (PLX-355).** `GET /api/plex-sync/first-run` (admin) → `{ enabled, syncing, progress: { phase: 'movies' | 'shows', done, total } | null, completed, lastRunAt, lastRunHadErrors, movies, shows }`. `completed` is true once a full scan has finished (`plex_sync_last_full_run` is set); `movies`/`shows` count active library rows. No existing route changed.
- **2026-11-16** — **Additive: turn off the Plex webhook in setup (PLX-354).** `DELETE /api/setup/plex-webhook` (owner, setup wizard) sets `webhook_enabled` to false and clears the stored key, so the URL saved in Plex stops working; returns `{ enabled: false, keyConfigured: false }`. No existing route changed.
- **2026-11-16** — **Additive: Plex webhook in setup (PLX-343).** `GET /api/setup/plex-webhook` (owner, setup wizard) → `{ enabled, keyConfigured }`; `POST /api/setup/plex-webhook` (`{ fallbackAppUrl? }`) turns `webhook_enabled` on, issues a new key and returns `{ enabled, keyConfigured, url }`, where `url` is `<origin>/api/webhooks/plex-event?api_key=…` and is shown once. 400 when no app address is saved and no `fallbackAppUrl` is sent. No existing route changed.
- **2026-11-16** — **Push relay is opt-in (PLX-240, PLX-328).** Migration 223 turns `apns_relay_enabled` off for every server that has never registered with the relay; one that already registered keeps it on. Turning it on contacts nothing: the server registers on its first iOS push. New: `GET`/`POST /api/setup/push-relay` (owner, setup wizard; `{ enabled: boolean }` → `{ available, enabled }`, where `available` is false on a server with its own Apple key), `PUT /api/push/apns/relay` (admin; `{ enabled: boolean }` → the `GET /api/push/apns/status` body). `GET /api/push/apns/status` gains `relayAvailable`. `GET /api/health-checks` gains a `push` check.
- **2026-11-16** — **Additive: iOS push relay (PLX-240).** `POST /api/push/apns/subscribe` accepts an optional `encryptionKey` (base64, 32 bytes; 400 if malformed). `GET /api/push/apns/status` gains `mode` (`'direct' | 'relay' | 'off'`) and, in relay mode, `relay: { url, registered, disabled, usedToday, dailyCap, encryptedDevices }`; `missing` is empty in relay mode. Servers without `APNS_*` now send iOS pushes through the relay as described under *Relay mode: encrypted payloads*. New settings `apns_relay_enabled`, `apns_relay_install_id`, `apns_relay_secret` (migration 222). Direct mode is unchanged.
- **2026-11-16** — **Additive + behavioural (only for accounts an admin caps): kid accounts (PLX-291).** New `users.max_content_rating` and `content_ratings` cache (migration 221, no caps on upgrade). Admin `PATCH /api/users/:userId/content-rating`; `GET /api/users` gains `max_content_rating`, `GET /api/users/me/request-limits` gains `maxContentRating`. For a capped account, browse responses drop titles above the cap (shelves can come back shorter), a title page above it is 404 `content_rating_restricted`, and requests for it are 409 `content_rating_restricted` (GraphQL `CONTENT_RATING_RESTRICTED`).
- **2026-11-16** — **Additive + behavioural (only once an admin sets a limit): weekly request limits (PLX-291).** New settings `request_limit_movies_weekly` / `request_limit_tv_weekly` (migration 220, both 0 = off, so nothing changes on upgrade). Over the limit, `POST /api/movie-requests` and `POST /api/tv-requests` answer **409** `code: "request_limit_reached"` with a readable `error` and `requestLimit`; GraphQL creates fail with `REQUEST_LIMIT_REACHED`. New `GET /api/users/me/request-limits` and admin `PATCH /api/users/:userId/request-limits`; `GET /api/users` gains `request_limit_movies` / `request_limit_tv`. PlexDrop's `APIError` already shows a 409 body's `error` text.

- **2026-11-15** — **Breaking for the web client only: put.io folder picker (PLX-268).** `POST /api/putio/drovie-folder` is removed (only the web settings page called it) and replaced by `POST /api/putio/folders/browse` and `POST /api/putio/folders`.

- **2026-11-15** — **Additive: Drovie Downloader address and folder (PLX-238).** New setting `processor_status_url` (category `putio_config`) wins over `PUTIO_STATUSD_URL`; new admin routes `POST /api/processor/test` and `POST /api/putio/drovie-folder`. `GET /api/processor/status` is unchanged.

- **2026-11-14** — **Additive: `GET /api/version` (PLX-224).** Public; version, commit, `apiVersion: 1` and a `features` list to gate on. Also additive: `'downloads'` in `GET /api/capabilities/reminders` and `POST /api/setup/skip` (setup wizard Downloads step, PLX-257).

- **2026-11-14** — **Additive + behavioural (Sonarr mode only): Sonarr download progress (PLX-221).** Sonarr-handled episode requests now move `wanted → acquiring → available` from Sonarr's queue and files. `transfer:progress` events for them carry `provider: "sonarr"` and `transferId: null`, plus `sizeBytes`, `sizeLeftBytes`, `errorMessage` (same shape as Radarr's). `GET /api/tv-requests/episodes` items gain `providerProgress` (null except for a Sonarr download in progress). `POST /api/arr/sonarr/webhook` now works (was 404). put.io mode is unchanged.

- **2026-11-14** — **Behavioural (Sonarr mode only) + additive: Sonarr approval (PLX-221).** While TV downloads with Sonarr, new episode requests start `pending` unless the requester is auto-approved for TV. New admin routes `POST /api/tv-requests/episodes/approve` and `/episodes/decline`. `GET /api/tv-requests/episodes` and `GET /api/movie-requests` items gain `acquisitionProvider`. Download progress from Sonarr's queue comes in a later change. Servers on put.io see no change. PlexDrop already treats an episode's `pending` like `wanted`.

- **2026-11-14** — **Additive + behavioural (Radarr mode only): Radarr download progress (PLX-222).** Radarr-handled requests now move `wanted → acquiring → available` on their own, from Radarr's queue and files (migration 211 adds `provider_*` progress columns). `transfer:progress` events for them carry `provider: "radarr"` and `transferId: null` (decoders that require a number must accept null; PlexDrop's is already `Int?`), plus `sizeBytes`, `sizeLeftBytes`, `errorMessage`. `GET /api/movie-requests/downloading` items gain `provider`, and Radarr rows have `putioTransfer.id: null` with `sizeBytes`/`sizeLeftBytes`. New optional `POST /api/arr/radarr/webhook`. Deleting a Radarr request also cancels its download in Radarr. put.io mode is unchanged.

- **2026-11-14** — **Behavioural (Radarr mode only) + additive: approval queue (PLX-220).** New settings `download_provider_movies` / `download_provider_tv` (migration 208, seeded from `putio_enabled`, which now follows them). While movies download with Radarr, new movie requests start `pending` (not `wanted`) unless the requester is auto-approved; `POST /api/movie-requests/:id/approve` (admin) sends one to Radarr; `POST /api/movie-requests/:id/download` answers 409 `manual_download_unavailable`. New `PATCH /api/users/:userId/auto-approve` `{ movies?, tv? }` (admin); `GET /api/users` and `/api/users/plex-users` gain `auto_approve_movies`/`auto_approve_tv` (`autoApproveMovies`/`autoApproveTv`, `appUserId` on plex-users). Servers left on put.io see no change. PlexDrop already maps `pending` to its pending stage.
- **2026-11-14** — **Additive: `POST /api/arr/:app/test` (admin).** Radarr / Sonarr connection test for Settings › Download client. New `arr_config` settings rows (migration 207). No existing route changed.
- **2026-11-13** — **Additive: `jackett` reminder.** `GET /api/capabilities/reminders` may now include `'jackett'` whenever torrent search isn't set up, with no skipped step needed. Clients switching on the item should ignore values they don't know.
- **2026-11-13** — **Additive: `POST /api/nas-storage/check-paths` (admin).** Settings › Storage checks that its folders exist in the container and are readable, after setup is complete.
- **2026-11-12** — **Additive: `GET /api/push/apns/status` (admin).** Returns `{ ready, bundleId, sandbox, production, missing: string[], devices: { total, production, sandbox, active } }` for the Push settings page. `missing` lists env var names only, never values. The iOS test push title now reads "Drovie test".
- **2026-11-12** — **Security: push maintenance endpoints are admin-only.** `GET /api/push/stats` and `POST /api/push/cleanup` now require an admin token (they had no auth at all). `cleanup`'s optional `daysOld` must be a whole number from 1 to 3650 (400 otherwise); omit it to use the `push_subscription_expiry_days` setting. Neither is used by PlexDrop.
- **2026-11-12** — **Additive: Plex sync status.** `GET /api/plex-sync/status` also returns `intervalMinutes` (the interval the running timer uses, or null when stopped). Saving `plex_sync_enabled` or `plex_sync_interval_minutes` through `PUT /api/settings` or `PUT /api/settings/:key` now starts, stops or re-arms the sync immediately, as does `PUT /api/plex-sync/settings`. Fresh installs start with library sync on (migration 198). Both `GET /api/plex-sync/status` and `GET /api/settings/scheduler/status` also return `lastRunAt` and `nextRunAt` (ISO, or null), and the scheduler status adds `runningIntervalMinutes`. Saving `plex_auto_detection` or `plex_detection_interval_minutes` through either settings route now starts, stops or re-arms the background scheduler immediately, as does `PUT /api/settings/scheduler`.
- **2026-11-11** — **Additive: NAS storage in setup.** `GET /api/setup/storage`, `POST /api/setup/storage/check`, `POST /api/setup/storage`. Fresh installs start with NAS storage monitoring off (migration 197). No existing route changed.
- **2026-11-24** — **Additive: `notify_on_admin_health` preference.** `admin_health` pushes now follow this key (default `true`) instead of `notify_on_new_requests`, so muting new-request pushes no longer mutes outage alerts. Older clients that don't send the key keep it on via the PUT's `COALESCE`.
- **2026-11-11** — **Additive: bundled Jackett.** `GET /api/setup/jackett/bundled`, and `useBundledJackett` on `POST /api/setup/integrations`. No existing route changed.
- **2026-11-11** — **Additive: email in the setup wizard and skip reminders.** New `GET`/`POST /api/setup/email`, `POST /api/setup/email/test`, `POST /api/setup/skip`, `GET /api/capabilities/reminders` and `POST /api/capabilities/reminders/:item/dismiss`. Same email settings rows as the Settings page; no existing route changed.
- **2026-11-11** — **Additive: `GET /api/capabilities`; behavioural: no fake torrent checks without Jackett.** When Jackett isn't set up, the background availability sweep no longer runs, so requests keep `torrent_last_checked = null` ("not checked") instead of being stamped with zero sources. `POST /api/movie-requests` returns `torrentAvailability: null` in that case, and `POST /api/movie-requests/:id/check-availability` (and `/api/availability/check/:requestId`) answer **409** with `code: "torrent_search_not_configured"` instead of reporting zero. Servers with Jackett configured are unaffected.

- **2026-11-11** — **Additive: setup wizard integrations (`GET`/`POST /api/setup/integrations`).** The wizard can switch on OMDb, Fanart.tv, Trakt, Anthropic, Jackett, put.io and set the Plex library sync schedule. Same settings rows as the Settings page; no existing route changed.
- **2026-11-11** — **Additive: first-run setup (`/api/setup/*`).** Owner detection no longer needs `PLEX_SERVER_OWNER_*`: on a fresh install the first Plex sign-in claims ownership and admin, and the recorded owner skips the server-membership check on every login route. Existing installs (any user in the database) are marked set up by migration 195 and keep their current owner detection.
- **2026-09-30** — **Additive: "downloaded but not found on Plex" flag.** `GET /api/movie-requests/downloading` items gain `putioTransfer.plexMissing` and `GET /api/tv-requests/episodes` items gain `putioTransferPlexMissing` (both boolean, always present on new servers; treat absence as `false`). It is `true` when put.io finished the transfer more than 2 hours ago but the request still is not on Plex — typically the wrong release was downloaded, so no detector will ever match it. Clients should stop rendering such an item as a completed download and let admins cancel/reset it. Not carried on SSE. Also behavioural: deleting an in-flight request, or cancelling one via `POST /api/putio/requests/:requestId/cancel`, now cancels its put.io transfer only once no other in-flight request (e.g. the rest of a season pack) still uses it — cancel previously cancelled the shared transfer outright.
- **2026-08-20** — **NAS storage (`/api/nas-storage/*`) documented for the first time**, plus behavior fixes clients can rely on. `POST /snapshot`, `GET /overview?refresh=true` and `GET /current` now answer **409** when a scan is already running instead of starting a second concurrent filesystem walk (new: `GET /status` to query scan state). `nas:scan-start` is now broadcast **before** the walk rather than after it, so clients can drop guards against a late start event. `nas:scan-complete` — documented but never emitted — is now sent per library. `nas:scan-cancelled` goes to the scan's owner and canceller instead of every connected admin. The cached `/overview` now includes the `other` bucket and reports whole-filesystem usage rather than the alphabetically-first library's directory size.
- **2026-08-19** — **PII fix (breaking for any client reading `requestorEmail`).** Removed the requestor's email address from every response reachable by a non-admin: `GET /api/movie-requests`, `GET /api/tv-requests`, and `GET /api/tv-requests/episodes` no longer emit `requestorEmail`, and the GraphQL `RequestUser` type no longer has an `email` field. These listings are unfiltered by design, so the email column let any authenticated user enumerate every other user's email. No rows were filtered and no other field changed — `requestedBy` (username) still identifies the requester, so "requested by someone else" badges are unaffected. PlexDrop never read the field; the web client only plumbed it into unused types. Self-scoped surfaces (`GET /api/movie-requests/user/:username`, the `POST /api/tv-requests` creation response) still return the caller's own email.
- **2026-05-23** — `PUT /notification-preferences` now honors true `Partial<UserNotificationPreferences>` semantics. The handler previously validated 8 push+email fields as required-boolean and 400'd on a partial body, contradicting the docs and breaking PlexDrop's per-toggle PUT pattern. Every field is now optional and preserved via `COALESCE` when omitted.
- **2026-05-23** — Added `notify_on_taste_profile_updated` preference key and `taste_profile_updated` push/inbox type.
- Document notable breaking changes here (e.g. response shape changes, deprecated endpoints). For now the API is evolving; when stable, consider versioning (e.g. `/api/v1/...`) or an OpenAPI spec in `docs/api/openapi.yaml` for codegen and contract tests.
