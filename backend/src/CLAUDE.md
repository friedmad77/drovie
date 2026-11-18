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

## Where things live, and where the detail is

Detailed rules live in nested `CLAUDE.md` files beside the code they govern. Claude Code loads a nested `CLAUDE.md` when it reads a file in that folder, so the detail arrives when you work there. The rules that bite from *any* folder are repeated as one-liners in the next section.

```
backend/src/
├── CLAUDE.md (this file)
├── index.ts             # Express app entry point; boot order matters (see below)
├── features/            # Feature modules (routes/services/types co-located)
│   ├── acquisition/     # put.io / Radarr / Sonarr providers        → CLAUDE.md
│   ├── admin/           # Settings, audit logs, SSE routes, scheduler, NAS storage → CLAUDE.md
│   ├── authentication/  # JWT, login, passwordAuth
│   ├── external-services/  # put.io poller + final mile, push, Fanart → CLAUDE.md
│   ├── login/           # Plex OAuth login flow
│   ├── movies/          # Movie search/details, TMDB cache, OMDb/RT, Trakt service → CLAUDE.md
│   ├── notifications/   # Inbox log (notificationLogService)
│   ├── parental/        # Content-rating filters
│   ├── personalization/ # Taste profile, recommendations
│   ├── plex/            # Plex Media Server integration             → CLAUDE.md
│   ├── requests/        # Movie + TV requests, availability flip, metadata snapshots → CLAUDE.md
│   ├── search/
│   ├── setup/           # First-run wizard, owner detection
│   ├── storage/         # Deletion-candidate scoring
│   ├── torrents/        # Jackett + bulk torrent search              → CLAUDE.md
│   ├── tv-shows/        # TV show data, episodes, season packs
│   └── webhooks/        # Plex webhook receivers
├── shared/              # Cross-feature infrastructure
│   ├── cache/           # Cache key builders
│   ├── database/        # Connection pool + db/migrations/ + db/init.sql
│   ├── graphql/         # Apollo schema, resolvers, types
│   ├── http/            # Frontend static serving
│   ├── middleware/      # Auth, error handling, rate limiting
│   ├── services/        # sseManager (SSE)                          → CLAUDE.md
│   ├── test/            # Shared test helpers
│   ├── tmdb/            # tmdbClient.ts, THE TMDB client            → CLAUDE.md
│   ├── trakt/           # traktClient.ts, THE Trakt client          → CLAUDE.md
│   ├── types/
│   └── utils/           # corsOrigin, secureLogging, dateUtils, etc. → CLAUDE.md
├── routes/, services/, middleware/  # Legacy; now hold only __tests__ (code lives in features/ and shared/)
├── utils/               # logger.ts and sentryLogger.ts (other utils live in shared/utils/)
└── __tests__/           # Cross-cutting integration tests (most tests sit beside source)
```

**Migrations live at**: `backend/src/shared/database/db/migrations/` (sequential `###_description.sql` files).

## Rules that apply from any folder

Each has its full reasoning, history and regression tests in the file named.

- **TMDB and Trakt go through one client each.** Only `shared/tmdb/tmdbClient.ts` (`tmdbGet`) makes TMDB requests, and only `shared/trakt/traktClient.ts` (`traktGet`) makes Trakt requests: no `axios` or `fetch` to either API anywhere else (for TMDB, no `api.themoviedb.org` request URL either). `getTraktListItems` must paginate. Each client owns the timeout, rate-limit handling and retries for its API. → `shared/tmdb/CLAUDE.md`, `shared/trakt/CLAUDE.md`
- **`requests` TMDB columns are snapshots** of the client-supplied movie at request time; don't treat them as current TMDB data. Rows are written by two paths, REST (`features/requests/routes/requests.ts`) and GraphQL (`shared/graphql/resolvers/request.ts`), so a change to what is stored must land in both. → `features/requests/CLAUDE.md`
- **Only `rottenTomatoesService` talks to OMDb, and RT scores are read through it, never from `api_response_cache` directly**: the cache stores three shapes, and a raw read cannot tell "no rating" from "lookup failed". → `features/movies/CLAUDE.md`
- **`AvailabilityCheckService.updateRequestToAvailable()` is the only way to mark a request available on Plex.** Never write a second copy of the flip. Probe Plex read-only before calling it, pass `tmdb_id` to every movie probe, never persist a probe whose `probeFailed` is set, and treat every `plex_available = false` write as a notification trigger. → `features/requests/CLAUDE.md`
- **Notification channels are isolated from each other.** In the `send*AvailableNotifications` methods no `await` may stay unwrapped (one throw kills every later channel), and DB date values are normalized at the boundary with `toIsoDateString`. `pushNotificationService` is the only writer of media inbox rows. → `features/requests/CLAUDE.md`
- **Boot order in `index.ts`:** `pushNotificationService` and `apnsService` initialize before any service that can send a notification, and no batch job is `await`ed during boot. → `features/requests/CLAUDE.md`
- **Status lists travel together.** Several queries carry an `OR (status = 'available' AND plex_available = false)` arm for "downloaded, awaiting a Plex scan"; the put.io in-flight predicate and the Plex forward check's status list must move with it. Changing one in isolation strands requests. → `features/external-services/CLAUDE.md`
- **Every `DELETE FROM requests` path calls `releaseDeletedRequests`** and returns `status, putio_transfer_id, acquisition_provider, provider_item_id`, so put.io transfers and Radarr/Sonarr items are released. Never call `putioService.deleteTransfer` directly. → `features/acquisition/CLAUDE.md`
- **A client disconnect is not an error.** `ECONNRESET` / `aborted` on a long-lived response is a normal close; log it below ERROR, since `logger.error` goes to Sentry. → `shared/services/CLAUDE.md`
- **`logger.warn` and `logger.error` build two copies (console and Sentry), and both must be sanitized.** An `AxiosError` is `instanceof Error`, so object-only guards miss it. → `shared/utils/CLAUDE.md`
- **CORS decisions resolve only through `shared/utils/corsOrigin.ts`**, used by `index.ts`, `shared/graphql/server.ts` and `features/plex/routes/plex.ts`. Don't inline another copy. → `shared/utils/CLAUDE.md`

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

- **The claim needs the one-time setup code (PLX-396).** `announceSetupCode`
  prints it to the container log at boot (console, never Sentry) while the
  install is unclaimed; the login routes pass `setupCode` from the body and
  answer 403 `setup_code_required`/`setup_code_invalid` via `setupCodeRefusal`.
  It is cleared on a successful claim. With `PLEX_SERVER_OWNER_*` set nobody
  claims: only the named account is owner.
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
### Jackett (Torrent Indexers)
- **Torrent search**: Real-time torrent availability
- **Multiple indexers**: Support for private and public trackers
- **Quality filtering**: Seeder count and quality requirements
- **Background checking**: Automated availability updates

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

## Security Practices
- **Input validation**: Comprehensive request validation
- **SQL injection prevention**: Parameterized queries only
- **XSS protection**: Output sanitization and encoding
- **Rate limiting**: API abuse prevention
- **Secure headers**: Security headers for all responses
- **Audit logging**: Comprehensive activity tracking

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

## Future Improvements
- **GraphQL**: extend the existing Apollo layer (`shared/graphql/`) rather than adding a second one
- **Message queues**: Async processing with Redis/RabbitMQ
- **Microservices**: Service decomposition for scalability
- **API rate limiting**: Advanced rate limiting strategies
- **Metrics collection**: Prometheus/Grafana integration
