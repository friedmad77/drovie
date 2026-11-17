# Contributing

Thanks for helping out. This is a small project, so the process is light.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on the approach before you spend time on it.
- Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Setting up

The app is a React + Vite frontend (`src/`) and an Express + PostgreSQL backend (`backend/`). See [docs/development/getting-started.md](../docs/development/getting-started.md) for the full local setup. In short:

```bash
npm install
(cd backend && npm install)
cp backend/.env.example backend/.env.local   # see docs/development/environment-files.md
docker compose -f deployment/docker/docker-compose.local.yml up -d   # Postgres (+ optional Jackett)
(cd backend && npm run dev)   # start the backend first: it owns port 3001
npm run dev                   # then the frontend, at http://localhost:3000/
```

Database migrations run automatically when the backend starts.

## Checks to run before opening a pull request

```bash
npm run lint
npm test
npm run build            # the authoritative frontend typecheck
(cd backend && npm run lint && npm test && npm run build)
```

Note that a bare `npx tsc --noEmit` at the repo root checks nothing; use `npm run build`.

## Pull requests

- Keep each pull request to one logical change, and include tests for behavior changes.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages and PR titles, for example `fix(api): handle empty search results`.
- New database changes go in a new numbered migration in `backend/src/shared/database/db/migrations/`. Never edit a migration that has already shipped, and write migrations to be safe to re-run (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`).
- If you change an API route, a response shape or an SSE event, update [docs/API.md](../docs/API.md). Native clients decode these responses and break silently on renamed fields.

## Tech stack

- Frontend: React 18, TypeScript, Vite, Tailwind CSS (`src/`)
- Backend: Express, TypeScript, Node.js (`backend/`)
- Data: PostgreSQL with SQL migrations; GraphQL for Plex API queries, with codegen
- Infrastructure: Docker, nginx, GitHub Actions
- Tests: Vitest (frontend), Jest (backend)

The web app is served at `/` by default. The single app image takes the base path at runtime from `BASE_PATH`; a separately built frontend (`npm run dev`, `Dockerfile.prod`) takes it from `VITE_BASE_PATH` at build time, and `BASE_PATH` must match.

## Common scripts

- `npm run dev`: start the frontend (Vite)
- `npm run dev:db`: start Postgres and Jackett in Docker
- `npm run dev:backend`: start the backend API
- `npm run build`: build the production bundle (and typecheck)
- `npm run lint`: run ESLint
- `npm test` / `cd backend && npm test`: frontend / backend tests
- `npm run codegen`: generate TypeScript types from the GraphQL schema
- `npm run setup:env`: configure API keys interactively
- `npm run test:circular`: check for circular dependencies

## Project structure

```
src/                # React frontend
backend/            # Express API + migrations
configs/            # Build, database and indexer configuration
deployment/         # Docker, nginx, monitoring
docs/               # Architecture, API, security and ops guides
public/             # Static files copied into the build (public/static/ = images, icons, email banner)
testing/            # Test helpers and fixtures
tools/              # Maintenance, CI and dev scripts
```

## Further reading

- [Getting started](../docs/development/getting-started.md) and [development guide](../docs/development/DEVELOPMENT.md)
- [Client API contract](../docs/API.md)
- [Deployment](../deployment/README.md) and [self-hosting](../docs/self-hosting/README.md)
- [Testing](../docs/testing/TESTING.md)
- [Architecture](../docs/architecture/)
- [Security](../docs/security/README.md)

## License

By contributing, you agree that your contributions are licensed under the project's [AGPL-3.0 license](../LICENSE).
