# Testing

## Where Tests Live

**Tests live next to the code they test**, not in `testing/`. The conventional locations:

- **Frontend**: `src/**/__tests__/*.test.ts(x)` — e.g. `src/shared/utils/__tests__/seasonUtils.test.ts`
- **Backend**: `backend/src/**/__tests__/*.test.ts` and `backend/src/**/*.test.ts` (some adjacent, some in `__tests__/`)

This `testing/` directory holds shared fixtures and utilities only:

```
testing/
├── unit/            # Reserved for cross-cutting unit test helpers (currently empty)
├── integration/     # Reserved for cross-cutting integration scaffolding
└── utilities/
    ├── setup/
    └── test-helpers/
```

When in doubt about whether to add a test here or alongside the source, **alongside the source is the default**.

## Running Tests

```bash
# Frontend (Vitest)
npm test                       # all frontend tests
npm run test:watch
npm run test:coverage
npm run test:ui                # Vitest UI

# Backend (Jest)
cd backend && npm test
cd backend && npm run test:watch
cd backend && npm run test:coverage

# Additional frontend checks
npm run test:circular          # madge — flags circular dependencies
npm run test:build             # build, serve, curl /plex/
npm run test:prod              # circular + tests + build
```

## Configuration Locations

- **Vitest**: `configs/build/vitest.config.ts`, frontend setup at `src/test/setup.ts`
- **Jest**: `backend/jest.config.js` (backend)

## Disabled Tests

A handful of legacy tests are committed with `.disabled` suffix (e.g. `backend/src/services/__tests__/schedulerService.test.ts.disabled`). Treat these as known broken — re-enable only after fixing.

## CI

All frontend + backend tests run on every PR and on push to `main` via GitHub Actions. Deployments are gated on test success. Exception: a push to `main` whose tree is byte-identical to a PR run that already passed skips the test jobs and deploys on the strength of that PR run (see `tools/ci/checks-already-passed.mjs`).

## Patterns Worth Knowing

- **External services**: Mock TMDB/Jackett/Plex/Fanart at the HTTP layer
- **Database**: Backend tests use a real PostgreSQL via Docker (`docker-compose.local.yml`)
- **secureLogging**: Never log raw credentials in tests; use the same `maskSensitiveData` helper the backend uses
- **SSE**: See `docs/testing/SSE_TESTING_GUIDE.md` for the manual + automated SSE flow
