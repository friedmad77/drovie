# Drovie

Drovie is a full-stack movie and TV request platform that combines a modern React UI with an Express + PostgreSQL backend. It helps users discover content, submit requests, and track availability on a Plex server, while giving admins the tools to manage requests, automate updates, and monitor the system.

The web app is served at `/` by default; set `VITE_BASE_PATH` at build time for a sub-path.

## Self-hosting

Run it with Docker Compose: one app container plus Postgres, and a setup wizard
on first sign-in. See [docs/self-hosting](docs/self-hosting/README.md) for the
quick start, reverse proxy setup, upgrades, backups and troubleshooting.

## Feature and capability overview
This evaluation reflects the current product surface area across end users, administrators, automation, and operations.

### Core user experience
- Search movies and TV shows with rich TMDB metadata (cast, crew, ratings, artwork)
- Curated discovery sections (trending, in theaters, streaming, recently added from Plex)
- Dedicated discover page with browsable content categories
- Request submission with notes, plus season/episode selection for TV shows
- Personal request history with status filters and notifications
- Watchlist for saving movies and shows to watch later
- Plex collections browsing with drawer and full-page views
- Person/actor detail pages with filmography
- Responsive, mobile-friendly UI

### Admin and operations
- Request queue with approvals, rejections, and status updates
- Configurable homepage sections and feature toggles
- Plex-linked user management and admin roles
- Torrent tooling via Jackett, including availability checks and bulk search (optional)
- Manual overrides and admin notes for availability and status

### Automation and real-time updates
- Background scheduler that checks Plex and updates request status
- Server-sent events for live UI refreshes without polling
- Auto-archiving of older items (configurable)

### Integrations and enrichment
- Plex Media Server integration for availability and recently added content
- TMDB search and caching (required)
- Optional: OMDb ratings, Fanart artwork, Trakt recommendations, Jackett torrent search
- Trailers: the iOS and tvOS apps play YouTube trailers natively through [yt-dlp](https://github.com/yt-dlp/yt-dlp), which ships in the Docker image
- Email and push notifications for request and availability events (optional)

### Security and observability
- JWT auth with refresh tokens and role-based access
- Audit logging for user activity and admin actions
- Structured logging, health checks, and optional Grafana/Loki monitoring

## Request lifecycle
Status definitions (not every deployment uses every status):

- pending: submitted and awaiting review
- approved: approved by admin (if manual review is enabled)
- wanted: queued for acquisition
- acquiring: download in progress
- downloaded: download completed
- available: detected on Plex
- rejected: denied by admin

## Tech stack
- Frontend: React 18, TypeScript, Vite, Tailwind CSS
- Backend: Express.js, TypeScript, Node.js
- Data: PostgreSQL with SQL migrations, GraphQL (Plex API queries with codegen)
- Infrastructure: Docker, Nginx, GitHub Actions CI/CD
- Testing: Vitest (frontend), Jest (backend)

## Getting started (local development)
Prerequisites:
- Node.js 18+
- Docker (for Postgres and optional Jackett)
- TMDB API key (required)

1. Install dependencies:
```bash
npm install
cd backend && npm install
```

2. Configure environment:
```bash
cp environments/.env.example .env
npm run setup:env
cp .env backend/.env.local
```

3. Start local services:
```bash
npm run dev:db              # starts postgres + jackett in docker
npm run dev:backend         # starts backend API server
```

4. Start the frontend:
```bash
npm run dev
```

5. Open http://localhost:3000/ (or your `VITE_BASE_PATH`, if you set one)

For more details, see the [getting started guide](docs/development/getting-started.md).

## Common scripts
- `npm run dev` - Start the frontend (Vite)
- `npm run dev:db` - Start Postgres + Jackett (Docker)
- `npm run dev:backend` - Start backend API
- `npm run build` - Build production bundle
- `npm run lint` - Run ESLint
- `npm test` - Run frontend tests
- `cd backend && npm test` - Run backend tests
- `npm run codegen` - Generate TypeScript types from GraphQL schema
- `npm run setup:env` - Configure API keys interactively
- `npm run test:circular` - Check for circular dependencies

## Project structure
```
src/                # React frontend
backend/            # Express API + migrations
configs/            # Build, database, and indexer configuration
deployment/         # Docker, nginx, monitoring
docs/               # Architecture and ops guides
environments/       # Environment templates (.env.example)
security/           # Security documentation
testing/            # Test helpers and fixtures
tools/              # Maintenance and dev scripts
```

## Documentation
- Getting started: [docs/development/getting-started.md](docs/development/getting-started.md)
- Development: [docs/development/DEVELOPMENT.md](docs/development/DEVELOPMENT.md)
- Deployment: [deployment/README.md](deployment/README.md)
- Security: [security/README.md](security/README.md)
- Testing: [docs/testing/TESTING.md](docs/testing/TESTING.md)
- Architecture: [docs/architecture/](docs/architecture/)

## Privacy, terms and credits
- [Privacy Policy](docs/legal/privacy.md)
- [Terms of Use](docs/legal/terms.md)
- [Credits and attributions](docs/legal/attributions.md)

A running server shows the same pages, without sign-in, at `/legal/privacy`, `/legal/terms` and `/legal/attributions`. Each Drovie server is run by its own administrator; Lowcontrast doesn't operate or have access to self-hosted servers.

## Contributing
Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to set up, test and open a pull request. To report a security problem, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## License
Copyright © Lowcontrast LLC. Licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). If you run a modified version as a network service, the AGPL requires you to offer your users its source code.
