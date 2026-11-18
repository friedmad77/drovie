# CLAUDE.md

Guidance for Claude Code (claude.ai/code) and other coding agents working in this repository.

## Project Overview

This is a React-based Plex movie request application that allows users to search for movies and submit requests to be added to a Plex server. Administrators can view and manage these requests through an admin panel.

## Where work happens, and what a merge does

**This repository is the only place Drovie's code is written.** Web app, backend, migrations, tests, CI and dev tooling all live here; there is no other copy to sync from or to (until late 2026 a private repo was the source and pushed snapshots here — that flow is retired). Open every product PR against `main` here.

- **A merge to `main` is a release to the edge channel.** When CI ("CI/CD Pipeline") passes on `main`, `publish-image.yml` publishes `ghcr.io/<owner>/drovie:edge` (plus `sha-<short>`). It is started by CI completing, not by the push, so a red `main` publishes nothing (`tools/ci/publish-gate.mjs`). The maintainer's own production server follows `edge` and picks up a new image within minutes, so **treat merging a PR as deploying it**: maintainers decide when to merge, and agents never merge without being told to. A docs-only or drovie.app-site-only push starts no CI and so publishes nothing (`DEPLOY_FILTER` in `tools/ci/docs-only.mjs`).
- **Nightly is once a day, not per merge (PLX-382).** A schedule (08:17 UTC, with backup slots at 11:17 and 14:17 because GitHub runs schedules late or drops them) builds the newest `main` commit whose CI passed as `nightly` + `nightly-<short>`, then moves that tag. It skips when the `nightly` git tag already points there, or when an earlier slot already published that UTC day (the tag is annotated with the event that published it; a manual nightly doesn't count). Each edge publish likewise moves an `edge` git tag to the commit it built (PLX-390); the in-app update check compares against those two tags, not main. Self-hosters who want early changes get one image a day; only `edge` gets every merge. Run `publish-image.yml` by hand (channel `nightly`) to put a fix out to them sooner.
- **Beta and stable come from tags** (`vX.Y.Z-beta.N`, `vX.Y.Z`), which the maintainer pushes; see the header of `.github/workflows/publish-image.yml`.
- **No private identifiers.** This repo is headed public. `tools/ci/check-identifiers.sh` runs on every PR (the "Private Identifier Check" job, docs-only PRs included) and fails on the maintainer's hostnames, home paths, LAN addresses or private tracker links. Write `<production-server>`, `/path/to/...`, or a bare ticket id instead. Production deployment config (compose file, edge proxy, runbooks) lives in a separate private ops repo and must not be copied in.

## Architecture Documentation Links

This comprehensive guide includes links to specialized documentation for different parts of the system:

- **[Frontend Architecture](src/CLAUDE.md)** - React components, state management, and UI patterns
- **[Backend Architecture](backend/src/CLAUDE.md)** - API design, services, and database management
- **[Client API contract](docs/API.md)** - REST API spec for web and PlexDrop tvOS client; update when changing routes or response shapes
- **[Configuration Guide](configs/CLAUDE.md)** - Build tools and environment setup

### ⚠️ Config File Gotcha — Read Before Editing Any `*.config.ts`

Config location depends on **how the tool finds its config**, and this repo has both kinds:

| Tool | How it resolves | Authoritative file |
|---|---|---|
| Vite, Vitest, ESLint, TSConfig (frontend) | `--config` / `-p` flag in `package.json` | **`configs/build/`** |
| **Tailwind, PostCSS** | auto-discovered from cwd = repo root | **repo root** ⚠️ |
| **Jest, ESLint, TSC (backend)** | auto-discovered from cwd = `backend/` | **`backend/`** ⚠️ |

Tailwind v3 and PostCSS are never passed a path — they are found by searching from the cwd, which is the repo root for the root-level scripts they run under. **`tailwind.config.js` and `postcss.config.js` must therefore stay at the root.** They are not leftovers:

- Deleting `tailwind.config.js` → `npm run build` **fails**, exit 1.
- Deleting `postcss.config.js` → build **exits 0** but Tailwind silently stops running and the emitted CSS drops from ~134 KB to ~9 KB. That failure ships.

The same applies one directory down: `backend/package.json` runs bare `jest`, `eslint src`, and `tsc`, so `backend/jest.config.js`, `backend/eslint.config.mjs`, and `backend/tsconfig.json` are the live backend configs.

Everything else at the root is either a thin re-export of the `configs/build/` file (`eslint.config.js`, `vitest.config.ts` — kept because editors and a bare `vitest` auto-discover the root) or the IDE-facing `tsconfig.json`, which only references `configs/build/tsconfig.app.json` and `tsconfig.node.json` (the root used to carry drifted copies of both; PLX-360 deleted them).

### ⚠️ `npx tsc --noEmit` at the root typechecks NOTHING

Same trap as PostCSS above, same failure shape — exits 0 while doing no work:

```
npx tsc --noEmit --listFilesOnly                                    → 0 files
npx tsc -p configs/build/tsconfig.app.json --noEmit --listFilesOnly → 1717 files
```

The root `tsconfig.json` is **solution-style** — `"files": []` plus `references` — and outside
build mode tsc **ignores project references entirely**. So a bare `npx tsc --noEmit` compiles the
empty file list and reports success for any error whatsoever. It is not a weaker check than the
build; it is not a check at all. (This has already let a real type error through to `npm run
build` after a "clean" `--noEmit` run.)

- **Authoritative check: `npm run build`** — it runs `tsc -b configs/build/tsconfig.json`, and `-b`
  is what makes references resolve.
- **Faster inner loop: `npx tsc -p configs/build/tsconfig.app.json --noEmit`.**

Also: **`testing/` is outside every tsconfig `include`** (root and `configs/build` both scope to
`src`), so test files are never typechecked by anything — only ESLint plus Vitest's transpile,
which strips types without checking them. A green `npm run build` says nothing about the
correctness of test code.

Before editing any config file:
1. Check `package.json` scripts to confirm which path is loaded (e.g. `vite --config configs/build/vite.config.ts`)
2. If no script names it, the tool auto-discovers from the **process cwd** — the repo root for root-level scripts, but `backend/` for anything behind `cd backend &&` (bare `jest`, `eslint src`, `tsc`). Edit the copy in that directory
3. Never fix a config by copying the change into a duplicate. Delete duplicates, or make them re-export the canonical file
4. See [configs/CLAUDE.md](configs/CLAUDE.md) for the full layout

### What lives at the repo root, and why

Keep the root to files that **must** be there. Everything else goes in a folder. Before adding a root file, check it belongs in this table:

| File | Why it can't move |
|---|---|
| `install.sh`, `docker-compose.yml`, `.env.example` | The one-line installer and its docs fetch them from `raw.githubusercontent.com/friedmad77/drovie/main/<name>`; moving one breaks every published install command |
| `downloader.env.example` | `docker-compose.yml` reads `downloader.env` from the folder it sits in |
| `Dockerfile` | The single app image; `publish-image.yml` and the self-hosting docs build it by this path |
| `index.html` | Vite's entry, resolved from its root (the repo root) |
| `tailwind.config.js`, `postcss.config.js` | Auto-discovered from the cwd (see above) |
| `eslint.config.js`, `vitest.config.ts`, `tsconfig.json` | Editor-facing pointers to `configs/build/` |
| `package.json`, `package-lock.json` | npm |
| `README.md`, `LICENSE`, `CLAUDE.md`, `AGENTS.md` | Read from the root by GitHub and coding agents. `CONTRIBUTING.md` and `SECURITY.md` live in `.github/`, which GitHub also reads |

## API Clients

This backend serves two first-party clients. Routes and response shapes are a shared contract — changing one means updating both:

- **Web client** — React app in `src/` (this repo, same deployment)
- **PlexDrop** — native tvOS + iOS client (separate repository). Endpoint surface lives in `PlexDrop/Shared/Networking/APIClient.swift` and `APIEndpoints.swift`; SSE consumer is `SSEClient.swift`. Has its own CLAUDE.md tree — open Claude Code in that repo for native-side changes.

**When modifying routes, response shapes, or SSE events:**
1. Update `docs/API.md` (the shared contract)
2. Check PlexDrop's `APIEndpoints.swift` for matching DTOs — Swift's `Codable` will silently break on field renames
3. Consider whether the change is breaking for native clients on older app versions in the wild

## Development Commands

**Don't start the dev servers on someone's behalf without asking: developers usually run them in their own terminals.**

### Frontend (React)
- `npm run dev` - Start development server with hot reload
- `npm run build` - Build production bundle (runs TypeScript compilation first)
- `npm run lint` - Run ESLint for code quality checks
- `npm run preview` - Preview production build locally
- `npm test` - Run Vitest test suite
- `npm run test:watch` - Run tests in watch mode
- `npm run test:coverage` - Generate test coverage report

### Backend (Express.js)
- `cd backend && npm run dev` - Start backend development server
- `cd backend && npm run build` - Build backend TypeScript
- `cd backend && npm start` - Start production backend
- `cd backend && npm test` - Run Jest test suite
- `cd backend && npm run test:watch` - Run tests in watch mode
- `cd backend && npm run test:coverage` - Generate test coverage report

### Local Development (Hybrid Setup)
- `docker-compose -f deployment/docker/docker-compose.local.yml up -d` - Start local development services (PostgreSQL + Jackett)
- `docker-compose -f deployment/docker/docker-compose.local.yml down` - Stop local development services
- `docker-compose -f deployment/docker/docker-compose.local.yml logs -f` - View development service logs
- `docker compose -f deployment/docker/docker-compose.arr-test.yml up -d` then `./tools/development/arr-test-keys.sh` - Throwaway Radarr (:7878) and Sonarr (:8989) for testing Arr support; the script prints their API keys and adds the `/movies` and `/tv` root folders
- `cd backend && npm run dev` - Start backend development server (connects to local services)
- `npm run dev` - Start frontend development server

### Testing
- `npm test` - Run all frontend tests (Vitest)
- `cd backend && npm test` - Run all backend tests (Jest)
- `npm run test:coverage` - Generate test coverage report
- Tests automatically run in GitHub Actions on every PR/commit

### Database Migrations

#### UNIFIED MIGRATION SYSTEM (Completely Redesigned)
- **Automatic in Development**: Migrations run automatically when starting `npm run dev` in backend
- **Automatic in Production**: Migrations run automatically during container startup via `start.sh`
- **Single Migration Runner**: `backend/run-unified-migrations.js` handles both environments
- **Baseline for fresh databases**: migrations up to 203 were squashed into `backend/src/shared/database/db/baseline.sql` (2026-11-13). An empty database gets the baseline, then newer migrations; an existing one only runs migrations it hasn't recorded. Never edit the baseline. See `backend/src/shared/database/db/migrations/README.md`
- **Environment Detection**: Automatically detects dev vs production and configures accordingly
- **Transaction Safety**: All migrations run in transactions with automatic rollback on failure
- **Migration Tracking**: All applied migrations recorded in `pgmigrations` table with timestamps
- **Safe & Idempotent**: Migrations can run multiple times without conflicts

#### Development Migration Commands
- **Start with Auto-Migrations**: `cd backend && npm run dev` (migrations run automatically)
- **Manual Migration**: `cd backend && npm run migrate` (unified migration runner)
- **Check Status**: `cd backend && npm run migrate:status` (shows applied migrations)
- **Direct Database Access**: `docker exec plex-request-db-local psql -U plex_user -d plex_requests -c "SQL_COMMAND_HERE"`

#### Creating New Migrations
- **Create Migration File**: Add new `.sql` file in `backend/src/shared/database/db/migrations/` with the next free number, 204 or above (e.g., `204_add_new_feature.sql`)
- **File Format**: Use idempotent SQL with `IF NOT EXISTS`, `ON CONFLICT DO NOTHING` patterns
- **Auto-Apply**: Next service restart will automatically detect and apply the new migration
- **Template Available**: Use `backend/src/shared/database/db/migrations/template.sql` as starting point

#### Migration Best Practices
- **CRITICAL**: Never edit existing migration files - create new ones for changes
- **Idempotent SQL**: Always use `IF NOT EXISTS`, `ON CONFLICT DO NOTHING` patterns for safety
- **Template Ignored**: The `template.sql` file is automatically ignored by the migration system
- **Safe Patterns**: Use `ALTER TABLE table ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`
- **Production Safety**: Migrations must succeed or deployment will fail (prevents partial deployments)
- **Development Reset**: ⚠️ **DESTRUCTIVE - ASK FIRST** - Recreate development database (loses all data): `docker-compose -f deployment/docker/docker-compose.local.yml down -v && docker-compose -f deployment/docker/docker-compose.local.yml up -d`

#### Migration System Details
- **Migration Directory**: `backend/src/shared/database/db/migrations/`
- **Migration Table**: `pgmigrations` (id, name, run_on)
- **File Pattern**: `###_description.sql` (e.g., `055_add_new_feature.sql`)
- **Ignore Pattern**: Files starting with `template.` are automatically ignored
- **Migration Runner**: `backend/run-unified-migrations.js` (custom implementation)
- **Environment Config**: Automatic detection via environment variables
- **Database Connectivity**: Built-in connection testing and wait logic

#### Migration Troubleshooting
- **Migration Status**: Check with `npm run migrate:status` (dev) or production commands above
- **Fresh Database**: ⚠️ **DESTRUCTIVE - ASK FIRST** - Start completely fresh (loses all data): `docker-compose -f deployment/docker/docker-compose.local.yml down -v && docker-compose -f deployment/docker/docker-compose.local.yml up -d`
- **Check Current Schema**: Use `docker exec plex-request-db-local psql -U plex_user -d plex_requests -c "\dt"` to list tables
- **Manual SQL Fixes**: Apply emergency fixes with appropriate database access commands above
- **Backend Won't Start**: Migration errors prevent startup - check console logs for specific SQL errors
- **State Synchronization**: If migrations show wrong counts, may need manual synchronization (contact admin)

## Architecture

### Core Structure
- **Frontend**: React 18 with TypeScript and Vite
- **Backend**: Express.js with TypeScript and PostgreSQL
- **Database**: PostgreSQL with persistent storage
- **API Integration**: TMDB (The Movie Database) for real movie search, OMDb for Rotten Tomatoes ratings
- **Deployment**: Docker Compose with multi-container orchestration
- **Security**: Environment-based configuration with git-ignored secrets

### Key Components
- `RequestPage` - Main user interface for movie search and requests
- `SettingsPage` - Admin interface for system configuration and management
- `UserAdminPage` - Admin interface for user audit logs and user management
- `MovieSearch` - Handles movie search functionality
- `RequestForm` - Form for submitting movie requests
- `RequestContext` - Manages request state (add, update status, delete)
- `AuditLogService` - Backend service for user activity tracking

### Data Flow
- **Movie Search**: Frontend → Backend API → TMDB API → Database (cached)
- **List Items**: Frontend → Backend API → TMDB Cache → TMDB API (cache miss) → Database
- **Request Management**: Frontend → Backend API → PostgreSQL Database
- **Request Statuses**: `pending`/`wanted` → `acquiring` → `available` (or `rejected`). Legacy `approved` still appears in a few status matchers. There is **no** `downloaded` status — the DB never stores that value.
- **⚠️ `available` does NOT mean "on Plex"** (load-bearing distinction): `status = 'available'` only means the file was *acquired* — the put.io poller sets it (`backend/src/features/external-services/routes/putio.ts`). Since Aug 2026 that is no longer a plain flip on put.io `COMPLETED`: the poller waits for the `putio-plex-processor` daemon to report the file has landed on the media share, subject to the `processor_status_enabled` kill switch and the `processor_landing_timeout_minutes` safety valve. Every degraded path reverts to the old flip-on-`COMPLETED` behaviour — see [The put.io flip is DELAYED until the file actually lands](backend/src/features/external-services/CLAUDE.md). A separate boolean column, `plex_available`, tracks whether Plex has actually indexed it.
  - The availability email/push fires on the **`plex_available` flip**, not on the status change.
  - **Any query meaning "acquired but not yet confirmed on Plex" must include the `(status = 'available' AND plex_available = false)` arm** — omitting it is how the webhook silently skipped downloaded requests and never sent their notifications.
  - The **"Downloaded"** badge and every card progress ring — admin and requester-facing alike — are computed by `deriveCardProgress` (`src/shared/utils/transferCardProgress.ts`), *not* from `plex_available`; no client reads that column. `'downloaded'` is a client-side display string only. The badge follows the processor's final-mile stages (`library_download` → `library_copy` → `plex_scan`) rather than put.io's `COMPLETED`, so it does not claim the file exists while the processor is still copying it to the media share. **This is one shared rule on purpose** — admins deliberately see the same end-to-end truth as requesters, so no two surfaces can disagree about the same transfer. The `stage`/`localProgress` it keys on arrive **only** via the SSE merge in `DownloadingMoviesContext`/`DownloadingEpisodesContext`; any transfer without a stage falls through to the pre-existing put.io rules unchanged.
    - **Completion is not the same question as "is put.io done?"** Surfaces that gate a *cancel* control need the latter and must keep their own `isPutioComplete` — see `MovieCard.tsx`/`EpisodeList.tsx`. Admin surfaces gate cancel on `status === 'acquiring'` instead, so they need no such flag.
- **Flip-to-available contract**: `AvailabilityCheckService.updateRequestToAvailable()` is the **single** entry point for marking a request available-on-Plex — atomically guarded so concurrent detectors notify exactly once. See [The availability-flip contract](backend/src/features/requests/CLAUDE.md) for the full contract and its invariants before touching any availability code path.
- **Persistence**: All data stored in PostgreSQL with full CRUD operations

### Caching Strategy
- **TMDB Cache**: Individual movie/TV show responses cached in `tmdb_cache` table (24hr TTL)
- **API Response Cache**: List-level caching for trending, in-theaters, streaming sections
- **TV Show Cache**: Enriched TV show data with Plex availability in `tv_show_cache`
- **Image Cache**: Fanart.tv artwork cached in `media_image_cache` table

### API Endpoints
- `GET /api/movie-requests` - Fetch all movie requests
- `POST /api/movie-requests` - Create new movie request
- `PATCH /api/movie-requests/:id/status` - Update request status
- `DELETE /api/movie-requests/:id` - Delete request
- `GET /api/movies/search?query=` - Search movies via TMDB
- `GET /api/movies/:id` - Get movie details by TMDB ID
- `GET /api/lists/:id/items` - Get curated list items with TMDB data (uses tmdbCacheService)
- `GET /api/torrents/search?query=` - Search torrents via Jackett (admin only)
- `GET /api/torrents/indexers` - Get Jackett indexer status (admin only)
- `GET /api/audit-logs` - Fetch user audit logs (admin only)
- `GET /api/audit-logs/filters` - Get audit log filter options (admin only)

### Type System
Core types in `src/types/index.ts`:
- `Movie` - Movie data structure (matches TMDB API format)
- `MovieRequest` - Complete request with metadata and status
- `Genre` - Genre information

### Styling Architecture
- Tailwind CSS with PostCSS configuration
- Reusable UI components (`Button`, `Card`, `Input`) in `src/shared/components/ui/`
- Utility classes for common patterns (card hover effects, badges, icon buttons)
- CSS custom properties for theme colors in pseudo-elements
- Standardized z-index scale and animation keyframes in Tailwind config
- Responsive design patterns throughout

## Environment Configuration

### Required Environment Variables
- `TMDB_API_KEY` - Required for movie search (get from https://themoviedb.org/settings/api)
- `OMDB_API_KEY` - Optional for Rotten Tomatoes ratings (get from http://www.omdbapi.com/apikey.aspx)
- `FANART_API_KEY` - Optional for high-quality clearLogo and background images (get from https://fanart.tv/get-an-api-key/)
- `JACKETT_URL` - Optional Jackett server URL for torrent search (default: http://localhost:9117)
- `JACKETT_API_KEY` - Optional Jackett API key for admin torrent search functionality
- `TMDB_MAX_CONCURRENCY` - Optional. Max simultaneous in-flight TMDB requests process-wide (default: 8). Must be a positive integer; a blank or malformed value falls back to the default rather than hanging.
- `TMDB_TIMEOUT_MS` - Optional. Per-request TMDB timeout in ms (default: 10000). Same validation.
- `CORS_ORIGINS` - **Required in production.** Comma-separated allowlist of browser origins (e.g. `https://<your-domain>`). Blank entries are dropped, and a set-but-empty value is treated as unset — it falls back to `http://localhost`, which matches no real deployment origin, so a missing GitHub secret degrades quietly (the backend logs a startup warning when this happens). Ignored in `development`/`test`, which accept any localhost port. Resolution lives in `backend/src/shared/utils/corsOrigin.ts` — see [CORS origin resolution](backend/src/shared/utils/CLAUDE.md).
- Database credentials (auto-configured in Docker)

### Security Setup
1. Run `./setup-env.sh` to configure TMDB, OMDb, and Jackett API keys securely
2. `.env` file is git-ignored and has restricted permissions (600)
3. Never commit API keys or sensitive data to version control

### Torrent Search Setup (Optional)
1. Jackett is automatically deployed as a Docker container in the stack
2. Access Jackett at http://localhost:9117 after deployment
3. Configure your private tracker indexers in Jackett (IPTorrents, Speed.cd, etc.)
4. Copy the API key from Jackett's settings and add it to your environment
5. Admin users can then search torrents directly from movie detail pages

**Jackett Configuration Steps:**
1. Open http://localhost:9117 in your browser
2. Click "Add Indexer" and search for your private trackers
3. Enter your tracker credentials for IPTorrents, Speed.cd, etc.
4. Copy the API key from the top-right corner
5. Run `./setup-env.sh` to configure the API key in your environment

### Fanart.tv Setup (Optional)
Fanart.tv provides high-quality clearLogo and background images for movies and TV shows not available from Plex.

**How it works:**
- Movies: Looks up artwork directly via TMDB ID
- TV Shows: First fetches TVDB ID from TMDB's external_ids endpoint, then looks up Fanart.tv
- Results are cached in the `media_image_cache` database table to avoid repeated API calls
- Used as fallback when Plex doesn't have clearLogo or backgroundSquare images

**Configuration Steps:**
1. Create a free account at https://fanart.tv
2. Get your personal API key from https://fanart.tv/get-an-api-key/
3. Add the API key in Admin Settings → 3rd Party APIs → Fanart.tv API Key

### Services and Ports

#### Local Development (Hybrid)
- **Frontend**: http://localhost:3000 (Vite dev server)
  - ⚠️ Vite does **not** set `strictPort`, so when 3000 is occupied it silently binds the next free port. **Start the backend before the frontend** — otherwise Vite takes **3001, the backend's port**, and `cd backend && npm run dev` then fails with `EADDRINUSE`.
  - The dev backend accepts *any* localhost port for CORS precisely because of that drift (`backend/src/shared/utils/corsOrigin.ts`). If API calls ever return no data with no visible network error, check the browser's actual port against the backend's allowed origins first — a rejected preflight is silent.
  - ⚠️ Vite binds `host: '::'` (IPv6 wildcard, dual-stack), **not** `0.0.0.0`. macOS resolves `localhost` to `::1` first, so an IPv4-only bind makes http://localhost:3000 connection-refused in the browser while http://127.0.0.1:3000 still works — the server looks dead even though it's running. Anything passing `--host 0.0.0.0` on the CLI overrides the config and reintroduces this.
  - The app is served at `/` unless `VITE_BASE_PATH` is set (see `deployment/README.md`). Under a sub-path such as `/drovie/`, use the trailing slash: a dev-only middleware in `configs/build/vite.config.ts` 301s `/drovie` → `/drovie/`.
- **Backend API**: http://localhost:3001 (Express.js dev server)
- **Database**: localhost:5432 (PostgreSQL in Docker)
- **Jackett**: http://localhost:9117 (Docker container)
- **Docker Network**: plex-request-local-network
- **Trakt**: API integration (requires TRAKT_CLIENT_ID in environment)

**CRITICAL DEV SERVER RULES:**
- User always manages development servers from their local terminal
- NEVER auto-start `npm run dev` or `cd backend && npm run dev`
- Always check if servers are already running before suggesting to start them
- Hot updates work automatically - no need to restart servers for code changes
- Only start Docker services (`docker-compose -f deployment/docker/docker-compose.local.yml up -d`) when needed

#### Production
- **Frontend**: http://localhost:3000 (Nginx)
- **Backend API**: http://localhost:3001 (Express.js)
- **Database**: localhost:5432 (PostgreSQL)
- **Jackett**: http://localhost:9117 (Docker container)
- **Docker Network**: plex-request-network

### UI/UX Design Guidelines
- **NEVER replace Rotten Tomatoes SVG images** with emojis or simplified icons without explicit permission
- Maintain visual consistency with existing Plex-style theming
- Preserve existing interactive elements and hover states

### Background Scheduler Features
- **Auto-status Updates**: Automatically detects when requested movies become available on Plex
- **Pending → Available**: Checks pending/wanted requests and updates them to "available" if found on Plex
- **Acquiring → Available**: Monitors downloading requests and updates status when complete
- **Auto-archiving**: Archives old available requests after configurable time period
- **Email Notifications**: Sends movie available emails when status changes
- **Configurable**: Interval and settings controlled via admin settings page

### User Audit Logging System
- **Comprehensive Tracking**: Logs all user interactions including login/logout, searches, movie views, requests, and settings changes
- **Admin Interface**: Dedicated User Admin page accessible from main navigation with sortable, filterable data table
- **Event Categories**: Authentication, Search, Movie View, Request, List Browse, Settings, Notifications
- **Detailed Data**: Stores event metadata in JSONB format (search queries, movie details, IP addresses, user agents)
- **Privacy Controls**: Admin-configurable settings for IP tracking, data retention, and feature enable/disable
- **Performance Optimized**: Indexed database queries for fast admin reporting and analysis
- **Security Conscious**: JWT token verification for user context in non-authenticated routes

### Scheduler Service Implementation
- **Service Location**: `backend/src/services/schedulerService.ts` (singleton pattern)
- **Settings Endpoint**: `PUT /api/settings/scheduler` (specialized endpoint to avoid race conditions)
- **Database Settings**: `plex_auto_detection` (boolean) and `plex_detection_interval_minutes` (number ≥ 5), shown in Settings → System → Background jobs. The old `scheduler_enabled`/`scheduler_interval_minutes` keys were never read and were deleted in migration 199
- **Auto-start**: Scheduler starts automatically on backend startup if enabled
- **Race Condition Fix**: Frontend uses specialized endpoint that passes settings directly to avoid database timing issues
- **Status Check**: `GET /api/settings/scheduler/status` shows current state (running, enabled, interval)
- **Manual Trigger**: `POST /api/settings/scheduler/check` for admin manual checks
- **Error Handling**: Comprehensive error logging and graceful failure handling

### Commit Message Guidelines

This project uses **Conventional Commits** format for clear, consistent commit history and automated changelog generation.

#### Conventional Commit Format
Use the following format for all commits:
```
<type>[optional scope]: <description>

[optional body]

[optional footer(s)]
```

#### Commit Type Reference
- `feat:` - New feature or functionality
- `fix:` - Bug fix or error correction
- `docs:` - Documentation changes only
- `style:` - Code formatting (no logic changes)
- `refactor:` - Code restructuring without changing behavior
- `perf:` - Performance improvements
- `test:` - Adding or updating tests
- `chore:` - Build process, dependencies, tooling
- `ci:` - CI/CD configuration changes

#### Optional Scopes
Add scope for clarity about what area is affected:
```
feat(admin): Add user management dashboard
fix(api): Resolve authentication timeout
docs(readme): Update installation steps
refactor(auth): Simplify JWT token handling
```

#### Breaking Changes
For changes that break backwards compatibility:
```
feat!: Remove legacy API endpoint
fix!: Change response format for /api/movies

BREAKING CHANGE: Old clients will need to update
```

#### Examples
```
✅ GOOD:
feat: Add automatic version detection modal
fix: Resolve email notification database error
refactor: Simplify torrent search logging
chore: Upgrade nodemailer to 7.0.7
docs: Update deployment instructions

❌ BAD:
Added new feature (no type prefix)
update (too vague)
WIP (work in progress - commit when done)
various fixes (not descriptive)
fixed stuff (not specific enough)
```

#### Best Practices
1. **One logical change per commit** - Easier to understand and review
2. **Be specific** - Describe what changed and why
3. **Use imperative mood** - "Add feature" not "Added feature"
4. **Reference issues** - Include the GitHub issue number: `feat: Add dark mode (#123)`
5. **Keep it concise** - First line should be clear and under 72 characters

#### Version Detection
This project uses **hash-based version detection** rather than semantic versioning:
- Each deployment generates a unique hash and timestamp in `version.json`
- Frontend checks for hash changes every minute via `useVersionCheck` hook
- When a new hash is detected, users see an update modal prompting them to reload
- No manual version bumping required - automatic with every deployment

### Code Style Guidelines
- **Prefer reusing existing code** over creating new implementations
- Follow existing patterns and conventions in the codebase
- Check existing components before creating new ones
- Use existing utilities and libraries already in the project

#### Component displayName Requirement (CRITICAL)
When checking component types at runtime (e.g., filtering children by component type), **always use `displayName`**, never `component.name`:

```typescript
// ✅ CORRECT - survives minification
MyComponent.displayName = 'MyComponent';
if (child.type.displayName === 'MyComponent') { ... }

// ❌ WRONG - breaks in production (minified to single letters)
if (child.type.name === 'MyComponent') { ... }
```

**Why**: JavaScript minification transforms function names in production builds (e.g., `MovieInfo` → `e`), breaking any code that checks `component.name`. The `displayName` attribute is preserved through minification.

**Reference**: See `src/features/movies/pages/MovieDetailsContainer.tsx` for correct implementation.
