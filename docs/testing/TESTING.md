# Testing Guide

## Overview

Comprehensive testing strategy to catch issues before they reach production, including circular dependencies, runtime errors, and build problems.

## Test Commands

### Quick Tests

```bash
# Run all unit tests
npm test

# Run tests in watch mode (development)
npm run test:watch

# Run tests with coverage report
npm run test:coverage

# Run tests with UI (interactive)
npm run test:ui
```

### Production Build Testing

```bash
# Check for circular dependencies
npm run test:circular

# Test production build (build + preview + health check)
npm run test:build

# Run complete production test suite (circular + unit + build)
npm run test:prod
```

### Backend Tests Against a Real Postgres (`*.db.test.ts`)

Most backend tests run against a mocked `pool` (see `backend/src/shared/test/setup.ts`).
A few — the `*.db.test.ts` files — execute real SQL against a real server, because a
mocked pool can't catch a query that fails to parse (e.g. `UNION types integer and text
cannot be matched`, which reached production once).

**These suites need a running Postgres. If none is reachable they skip themselves** with
a message on stderr; `npm test` stays green either way, so a fresh clone with no Docker
running is not a red suite. To actually exercise them, start the documented local stack:

```bash
docker-compose -f deployment/docker/docker-compose.local.yml up -d
```

How the database is chosen: `backend/jest.globalSetup.js` probes candidates in order —
explicit `DB_*` env vars, then `DATABASE_URL`, then the docker-compose.local defaults
(`plex_user` / `plex_requests` on `localhost:5432`) — and hands the first one that answers
to the test workers as `TEST_PG_CONFIG`. The probe exists because CI's `DATABASE_URL`
(`postgresql://test_user:test_password@localhost:5432/test_db`) is byte-identical to the
placeholder `setup.ts` sets when the variable is unset, so its presence alone proves
nothing locally — and `test_user` does not exist in the local dev database.

**In CI the skip does not apply**: with `CI`/`GITHUB_ACTIONS` set, an unreachable Postgres
fails the run instead, so these regression tests can never silently vanish from the
pipeline.

Each suite creates and drops its own throwaway schema (`test_<name>_<timestamp>`); it never
touches your dev data in `public`.

### Linting

```bash
# Run ESLint
npm run lint

# Run TypeScript type checking (included in build)
npm run build
```

## Testing Workflow

### Before Committing

1. **Run unit tests**: `npm test -- --run`
2. **Check linting**: `npm run lint`
3. **Type check**: Build automatically runs TypeScript

### Before Deploying

1. **Run full test suite**: `npm run test:prod`
   - Checks circular dependencies
   - Runs all unit tests
   - Builds production bundle
   - Tests production preview server
   - Verifies app loads without errors

### Manual Production Testing

```bash
# Build for production
npm run build

# Preview production build locally
npm run preview

# Open http://localhost:4173/plex/ in browser
# Check browser console for errors
# Test critical user flows
```

## CI/CD Pipeline

### Frontend Tests (Automated)

1. **Circular Dependency Check**: Detects circular imports
2. **ESLint**: Code quality and style
3. **Unit Tests**: Vitest test suite (124 tests)
4. **TypeScript**: Type checking during build
5. **Production Build**: Vite build verification
6. **Preview Test**: Loads production build and checks for errors

### Backend Tests (Automated)

1. **Linting**: ESLint (currently disabled due to config conflicts)
2. **Unit Tests**: Jest test suite
3. **Build**: TypeScript compilation
4. **Migration Tests**: Database migration validation

### Integration Tests (Automated)

1. **Database Migrations**: Run migrations on test database
2. **Full Build**: Build both frontend and backend
3. **Deployment Readiness**: Verify all services can start

## Common Issues

### Circular Dependencies

**Problem**: "Cannot access 'X' before initialization" in production

**Detection**:
```bash
npm run test:circular
```

**Fix**: Refactor imports or avoid aggressive code splitting

### Production Build Errors

**Problem**: Build succeeds but app fails at runtime

**Detection**:
```bash
npm run test:build
```

**Fix**: Test production build locally with `npm run preview`

### Type Errors

**Problem**: Runtime type errors

**Detection**: TypeScript compilation during build

**Fix**: Run `npm run build` locally before pushing

## Test Coverage

### Frontend Coverage

```bash
npm run test:coverage
```

Current coverage areas:
- TV show transformers (39 tests)
- OAuth authentication (14 tests)
- Integration tests (19 tests)
- Database migrations (20 tests)
- Season utilities (24 tests)
- API utilities (8 tests)

### Backend Coverage

```bash
cd backend && npm run test:coverage
```

## Debugging Tests

### Frontend Tests

```bash
# Run specific test file
npm test -- src/path/to/test.test.ts

# Run tests matching pattern
npm test -- -t "test name pattern"

# Debug with UI
npm run test:ui
```

### Backend Tests

```bash
cd backend

# Run specific test
npm test -- path/to/test.test.ts

# Run with verbose output
npm test -- --verbose
```

## Best Practices

### 1. Test Locally Before Pushing

```bash
# Recommended pre-push workflow
npm run lint
npm test -- --run
npm run build
npm run preview
```

### 2. Watch for Production-Only Issues

- Always test production builds with `npm run preview`
- Check browser console for runtime errors
- Test critical user flows in production mode

### 3. Circular Dependency Prevention

- Run `npm run test:circular` periodically
- Avoid cross-feature imports when possible
- Keep shared code in `/shared` directory
- Be cautious with aggressive code splitting

### 4. Continuous Integration

- All tests run automatically on PR/push
- Production build test catches runtime issues
- Deployment only proceeds if all tests pass

## Troubleshooting

### Preview Server Won't Start

```bash
# Kill any existing preview servers
pkill -f "vite preview"

# Try again
npm run preview
```

### Port Already in Use

```bash
# Use different port
npm run preview -- --port 4174
```

### Build Fails but Dev Works

This indicates a production-specific issue:
1. Check for dynamic imports that aren't properly handled
2. Look for environment-specific code
3. Check code splitting configuration
4. Test with `npm run test:build`

## Future Enhancements

- [ ] E2E tests with Playwright/Cypress
- [ ] Visual regression testing
- [ ] Performance benchmarking
- [ ] Accessibility testing
- [ ] Load testing for API endpoints
