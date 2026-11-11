# ERROR Logging Standards

## Critical Rule: ERROR Logs Must Be Debuggable

**Every ERROR log MUST include enough information to diagnose and fix the issue without additional investigation.**

## ERROR Log Requirements

### ✅ REQUIRED: Always Include the Error Object

```typescript
// ✅ CORRECT - Includes full error with stack trace
logger.error('Failed to process request:', error);

// ❌ WRONG - Only logs message, loses stack trace
logger.error(`Failed to process request: ${error.message}`);
```

### ✅ REQUIRED: Include Contextual Information

```typescript
// ✅ CORRECT - Includes what failed and with what data
logger.error(`Failed to update request ${requestId} status to ${newStatus}:`, error);

// ❌ WRONG - Too vague to debug
logger.error('Update failed:', error);
```

### ✅ REQUIRED: Include Identifiers

```typescript
// ✅ CORRECT - Includes user ID, request ID for investigation
logger.error(`Failed to send email to user ${userId} for request ${requestId}:`, error);

// ❌ WRONG - Can't identify which user/request failed
logger.error('Failed to send email:', error);
```

## ERROR Log Checklist

Before committing ERROR logs, verify:

- [ ] **Error object is passed** - `logger.error('message', error)` not `logger.error('message: ' + error.message)`
- [ ] **Context is clear** - What operation failed?
- [ ] **Identifiers included** - User ID, request ID, movie ID, etc.
- [ ] **Input data mentioned** - What was being processed when it failed?
- [ ] **NOT using string concatenation** - Passes error as separate parameter

## Examples by Scenario

### Database Operations
```typescript
// ✅ CORRECT
logger.error(`Failed to fetch movie ${movieId} from database:`, error);

// ✅ CORRECT - Query context
logger.error('Database query failed when finding matching requests:', error);
```

### External API Calls
```typescript
// ✅ CORRECT - Includes URL and parameters
logger.error(`TMDB API request failed for movie ${tmdbId}:`, error);

// ✅ CORRECT - Includes retry context
logger.error(`Plex authentication failed for ${username} (attempt ${attempt}/${maxRetries}):`, error);
```

### File Operations
```typescript
// ✅ CORRECT - Includes file path
logger.error(`Failed to read migration file ${filePath}:`, error);
```

### User Actions
```typescript
// ✅ CORRECT - Includes user and action
logger.error(`User ${username} (${userId}) failed to submit request:`, error);
```

## What NOT to Include in ERROR Logs

### ❌ Sensitive Data
```typescript
// ❌ WRONG - Logs password
logger.error('Login failed:', { username, password, error });

// ✅ CORRECT - Redacts sensitive data
logger.error(`Login failed for user ${username}:`, error);
```

### ❌ Large Objects
```typescript
// ❌ WRONG - Logs entire movie list
logger.error('Failed to process movies:', { movies: allMovies, error });

// ✅ CORRECT - Logs count and sample
logger.error(`Failed to process ${movies.length} movies, first: ${movies[0]?.title}:`, error);
```

## INFO vs DEBUG vs ERROR Levels

### ERROR - Something broke that needs attention
- Database connection failures
- External API errors (after retries exhausted)
- Authentication/authorization failures
- Data integrity issues
- Unhandled exceptions
- Operations that prevent feature functionality

### WARN - Potential issues that don't block operations
- Deprecated API usage
- Fallback to default values
- Rate limit approaching (not exceeded)
- Non-critical configuration issues
- Retry attempts before failure

### INFO - Important operational events
- Service initialization/shutdown
- Successful authentication events
- Completed batch operations
- Status changes (request approved, movie available)
- Important business logic milestones

### DEBUG - Detailed diagnostic information
- Internal state changes
- Detailed API request/response data (success cases)
- Cache hits/misses
- Search query details
- Performance timing

## Migration Audit Script

Use this command to find ERROR logs that might need improvement:

```bash
# Find ERROR logs without error object
grep -r "logger\.error" backend/src --include="*.ts" | \
  grep -v "test" | \
  grep -v ", error)" | \
  grep -v ", err)" | \
  grep -v "Error:" | \
  head -20

# Find ERROR logs with string concatenation
grep -r "logger\.error.*\${.*error" backend/src --include="*.ts" | \
  grep -v "test" | \
  head -20
```

## Quick Reference

**Good ERROR Log Pattern:**
```typescript
try {
  await riskyOperation(importantId, criticalData);
} catch (error) {
  logger.error(
    `Failed to [operation] for [resource] ${importantId} with [data]:`,
    error
  );
  // Handle error appropriately
}
```

**Components:**
1. ✅ Descriptive message with context
2. ✅ Resource identifiers (IDs, usernames, etc.)
3. ✅ Operation being performed
4. ✅ Error object as separate parameter (preserves stack trace)

## Remember

- **ERROR logs are for debugging** - Include everything needed to fix the issue
- **INFO logs are for monitoring** - Keep concise, focus on business events
- **DEBUG logs are for development** - Can be verbose, usually disabled in production
- **The error object is sacred** - Always pass it, never concatenate it
