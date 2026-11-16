# CORS origin resolution and logging standards

Loaded when you work in `shared/utils/`. Logging rules apply to every backend file; the root `backend/src/CLAUDE.md` keeps the two that bite most often.

## CORS origin resolution (single source of truth)

All CORS origin decisions resolve through **`shared/utils/corsOrigin.ts`**. Three
consumers call it: the global `cors()` in `index.ts`, the GraphQL middleware in
`shared/graphql/server.ts`, and the image proxy in `features/plex/routes/plex.ts`.
Do not inline another copy — the four copies drifting apart is the bug this
module exists to prevent.

**Invariants:**

- **Permissive environments are an allowlist, not a negation.** `development` and
  `test` get the any-localhost-port rule; everything else — unset, misspelled,
  `staging` — takes the strict `CORS_ORIGINS` allowlist, so a container that
  loses its `NODE_ENV` fails closed. **Never reintroduce
  `NODE_ENV !== 'production'` on this path**: it inverts the default, and it is
  the original bug.
- **Development must accept any localhost port.** In dev the frontend talks
  *directly* to `http://localhost:3001` (`src/shared/utils/apiClient.ts`,
  `src/shared/graphql/client.ts` both bypass the Vite proxy), and Vite has no
  `strictPort`, so its port drifts off 3000. A rejected preflight is silent — the
  request is never sent, so the symptom is missing data, not a network error.
  This is how TV show seasons vanished from the show details page with nothing in
  the console.
- **`canEchoOrigin` is private on purpose.** It reads like an authorization
  predicate but is not one: it returns false for a *missing* Origin, and
  same-origin requests, health checks, curl, and every PlexDrop native client
  send no Origin header. Never export it or reach for it in auth middleware — it
  would reject all of them.
- **Handlers that write the header themselves use `corsOriginForResponse`**, which
  returns the first *allowed* candidate or the environment default, never
  caller-supplied input. Pass candidates in priority order
  (`[originHeader, refererDerivedOrigin]`). It always returns a non-empty string,
  so `res.setHeader` cannot throw `ERR_HTTP_INVALID_HEADER_VALUE`.
- **Referer-derived origins are rebuilt from a parsed `URL`**, never string-matched
  against the raw header. That is what makes
  `http://localhost:3004@evil.com/` resolve to `evil.com` and fail the check.
- **Echoing a per-request origin requires `Vary: Origin`.** `/api/plex/proxy-image`
  is served `Cache-Control: public, max-age=31536000`; without `Vary` a shared
  cache can hand one origin's `Access-Control-Allow-Origin` to another.

**A blank `CORS_ORIGINS` falls back to the built-in default and warns at startup.**
CI writes `CORS_ORIGINS=$CORS_ORIGINS` unconditionally, so a missing GitHub secret
reaches production as an empty value. `isUsingDefaultAllowlist()` detects it and
`index.ts` logs a warning, because the fallback matches no real deployment origin
and the production frontend is same-origin behind nginx — nothing visibly breaks
until some other consumer appears.

**Deliberately outside this module:** `/api/plex/proxy-thumb` and the HLS streaming
proxy (`features/plex/routes/streaming.ts`) send a constant
`Access-Control-Allow-Origin: *` with no credentials. A constant does not vary by
request, so it needs no `Vary` — and do not "consolidate" them onto the allowlist,
it would break streaming.

**Gotcha — a route-level `router.options(...)` runs only for *rejected* origins.**
The global `app.use(cors(...))` in `index.ts` precedes every router with the `cors`
package's default `preflightContinue: false`. When the origin is *allowed* it
answers the preflight and never calls `next()`, so the route handler is skipped —
and in production, where `origin` is an array (always truthy), that is every
preflight, making `router.options('/proxy-image')` dead code there. But when the
dev origin callback returns `false`, `cors` does `next(err2)` with a null error and
the request falls through to the route. Don't assume either "always runs" or "never
runs"; check which branch you're reasoning about.

## Logging Standards & Guidelines

### Overview
The backend uses a standardized logging system built on the `Logger` utility (`backend/src/utils/logger.ts`). This provides structured, environment-aware logging with configurable levels and secure data handling.

### Creating Service-Specific Loggers

Always create a dedicated logger for each service or route module:

```typescript
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('ServiceName');
```

**Examples from the codebase:**
- `createServiceLogger('Plex')` - plexService.ts:168
- `createServiceLogger('PasswordAuth')` - passwordAuth.ts:7

### Log Levels & When to Use Them

The Logger supports four levels with automatic environment-based filtering:

#### ERROR - Critical failures requiring attention
**Use for:**
- Database connection failures
- External API errors (Plex, TMDB, Jackett)
- Authentication failures
- Unhandled exceptions
- Data integrity issues

```typescript
logger.error('Failed to initialize Plex service:', error);
logger.error('Database query failed when finding matching requests:', error);
logger.error('Plex authentication timeout for ${username} (attempt ${attempt}/${maxRetries}):', {
  errorName: error.name,
  errorMessage: error.message
});
```

**Best practice:** Include error object as second parameter to capture stack traces.

#### WARN - Potential issues that don't block operations
**Use for:**
- Deprecated API usage
- Fallback to default values
- Rate limit approaching
- Configuration issues (non-critical)
- Retry attempts before failure

```typescript
logger.warn('Plex token not configured, some features will be unavailable');
logger.warn('Cache miss, fetching from database');
```

#### INFO - Important operational events
**Use for:**
- Service initialization/shutdown
- Successful authentication events
- Completed batch operations
- Status changes (request approved, movie available)
- Important business logic milestones

```typescript
logger.info('Plex authentication successful for ${username} on attempt ${attempt}');
logger.info('Server authorization check passed for user:', username, `(${user.email})`);
logger.info(`Retrieved ${sortedMovies.length} recently added movies from Plex`);
```

**Special INFO methods:**
```typescript
logger.status('🔧 Service starting...');  // Service lifecycle events
logger.success('✅ Migration completed'); // Successful operations
logger.batch('Plex movie detection scan completed', libraryCount, 'scanned 3 libraries, 12 movies processed');
```

#### DEBUG - Detailed diagnostic information
**Use for:**
- Internal state changes
- Detailed API request/response data
- Cache hits/misses
- Search query details
- Performance timing

```typescript
logger.debug('Cache hit for movie search: ${query}');
logger.serviceDebug('plex', `Found ${shows.length} TV show(s) matching "${title}" in library ${libraryKey}`);
```

**Service-specific debug logging:**
```typescript
logger.serviceDebug('plex', `Retrieved Plex server machine ID: ${machineIdentifier}`);
```
Enable with environment variable: `DEBUG_PLEX=true`

### Environment-Based Log Level Control

Log levels are controlled via the `LOG_LEVEL` environment variable:

```bash
# Development (default: DEBUG - shows everything)
LOG_LEVEL=DEBUG

# Production (default: INFO - hides DEBUG logs)
LOG_LEVEL=INFO

# Error-only mode
LOG_LEVEL=ERROR
```

**Automatic defaults:**
- Development (`NODE_ENV=development`): DEBUG level
- Production (`NODE_ENV=production`): INFO level

### Secure Logging for Sensitive Data

**NEVER log sensitive information directly.** Use `secureLogging` utilities to automatically mask sensitive fields.

```typescript
import { maskSensitiveData, secureLog, secureLogError } from '../shared/utils/secureLogging';

// Automatically masks password, token, api_key, secret, etc.
secureLog('User login attempt:', { username, password, token });
// Output: { username: "dave", password: "[MASKED]", token: "[MASKED]" }

secureLogError('Authentication failed:', error);
```

**Sensitive fields auto-masked:**
- `password`, `token`, `plex_token`
- `api_key`, `secret`, `key`
- `auth`, `oauth`, `jwt`, `refresh_token`

**Best practice:** When logging request bodies or database records, always use `maskSensitiveData()`.

#### ⚠️ `logger.warn`/`logger.error` build TWO copies — both must be sanitized

`warn`/`error` write a console copy **and** a Sentry copy. The console copy has
always gone through `sanitizeErrorForLogging`; the Sentry `extra` payload used to
be built from the **raw** args, and that shipped API keys to Sentry in cleartext.

The trap is the guard `typeof arg === 'object' && !(arg instanceof Error)`:
**an AxiosError *is* `instanceof Error`**, so it fell straight through to
`extra['arg_N'] = arg` untouched. `maskSensitiveData` is the last thing before
the wire and it masks by **key name**, which cannot reach a credential embedded
in a *string* — namely `error.request._header`, the full outgoing request line
and headers:

```
GET /3/person/popular?api_key=… HTTP/1.1\r\n…\r\nX-Plex-Token: …
```

Around 800 call sites pass a raw error as the last argument (`logger.warn('…:',
err)`), so this was never fixable site-by-site — it is fixed centrally, in two
layers:

1. **`utils/logger.ts`** builds `extraData` from `sanitizedArgs`, the *same*
   copies the console gets. Never reintroduce a second, unsanitized traversal of
   `args` — that divergence is the whole bug.
2. **`shared/utils/secureLogging.ts`** redacts HTTP transport internals
   (`_header`, `headers`, `socket`, `agent`, and any object carrying `_header`)
   and scans **string values** for `…&api_key=…`-style credentials via
   `redactSensitiveQueryParams`. Layer 2 catches raw errors nested inside a
   wrapper object, which layer 1 does not descend into.

`SENSITIVE_PARAMS` lives in `secureLogging.ts` and is imported by `logger.ts`
so the two redaction paths can't drift.

Not covered, and worth knowing before changing Sentry config: `logger.error`
hands the raw `Error` to `Sentry.captureException` for the stack trace. With this
repo's `Sentry.init` (no `extraErrorDataIntegration`, no `beforeSend`) only
name/message/stack are serialized — **enabling either would put the axios
`config`/`request` back on the wire.** Regression test:
`utils/__tests__/loggerSentryLeak.test.ts`, which asserts on the **Sentry**
payload. Asserting on `console.warn` passes against the vulnerable code, since
that copy was already sanitized.

### Format Expectations

All log messages are automatically formatted with timestamp, level, and service name:

```
[2025-10-12T22:30:15.123Z] [INFO] [Plex] Retrieved 12 recently added movies from Plex
[2025-10-12T22:30:16.456Z] [ERROR] [PasswordAuth] Login error: Error: Invalid credentials
[2025-10-12T22:30:17.789Z] [DEBUG] [Plex] Cache hit for movie search: "Inception"
```

**Message style guidelines:**
- Use clear, concise descriptions
- Include relevant context (usernames, IDs, counts)
- Use template literals for dynamic values
- Start with action verb for operations ("Retrieved", "Failed to", "Checking")

### Common Logging Scenarios

#### 1. API Request Lifecycle
```typescript
// Start of operation
logger.info(`Plex authentication attempt ${attempt}/${maxRetries} for user: ${username}`);

// Success
logger.info(`Plex authentication successful for ${username} on attempt ${attempt}`);

// Failure
logger.error(`Plex authentication failed for ${username} (attempt ${attempt}/${maxRetries}):`, {
  status: response.status,
  statusText: response.statusText
});
```

#### 2. Database Operations
```typescript
// Query execution (debug level)
logger.debug(`Executing query: ${query.substring(0, 100)}...`);

// Query errors (error level)
logger.error('Database query failed when finding matching requests:', error);

// Successful results (info level)
logger.info(`Found ${results.length} matching requests`);
```

#### 3. Batch Operations
```typescript
logger.info('Starting Plex movie detection scan...');

// Use batch() for summary
logger.batch('Plex movie detection scan completed', movieLibraries.length,
  `scanned ${movieLibraries.length} libraries, ${totalMoviesProcessed} movies processed, ${errorCount} errors`);
```

#### 4. Performance Timing
```typescript
import { Timer } from '../utils/logger';

const timer = new Timer(logger, 'Movie search operation');
// ... perform operation
timer.end('Movie search operation');
// Output: ⏱️ Completed: Movie search operation (1234ms)
```

### Integration with secureLogging Utilities

The Logger and secureLogging utilities work together:

1. **Logger** - Structured logging with levels and formatting
2. **secureLogging** - Automatic sensitive data masking

```typescript
import { createServiceLogger } from '../utils/logger';
import { maskSensitiveData } from '../shared/utils/secureLogging';

const logger = createServiceLogger('Auth');

// Log user data safely
logger.info('User login:', maskSensitiveData({
  username,
  password,  // Will be masked
  email,
  plex_token // Will be masked
}));
```

### Production Log Aggregation Considerations

**Structured logging benefits:**
- Timestamps in ISO 8601 format for easy parsing
- Service names for filtering by component
- Consistent format for log aggregation tools (Splunk, ELK, Datadog)
- Error objects include stack traces

**Log volume management:**
- Use DEBUG sparingly in production (`LOG_LEVEL=INFO`)
- Leverage `logger.serviceDebug()` for component-specific debugging
- Batch operation logging reduces noise (use `logger.batch()`)

**Best practices for production:**
- Set `LOG_LEVEL=INFO` in production environment
- Enable `DEBUG_<SERVICE>=true` only for specific troubleshooting
- Monitor error rates through log aggregation
- Include correlation IDs in logs for request tracing (future enhancement)

### Migration from Legacy Logging

**Old pattern (avoid):**
```typescript
console.log('User logged in:', username);
console.error('Error:', error);
```

**New pattern (use):**
```typescript
const logger = createServiceLogger('ServiceName');
logger.info('User logged in:', username);
logger.error('Error:', error);
```

**Legacy support:** The `log()` function is available for gradual migration but should be avoided in new code.
