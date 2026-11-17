# Documentation Index

Project documentation. Use this as a map to find existing docs — don't duplicate content from the root [CLAUDE.md](../CLAUDE.md) here.

## Top-Level Docs

| File | Purpose |
|---|---|
| [API.md](API.md) | REST API contract used by the web app and PlexDrop tvOS client. Update when changing routes or response shapes. |
| [ONBOARDING.md](ONBOARDING.md) | New developer onboarding |
| [PLX-8-TV-Show-Support-PRD.md](PLX-8-TV-Show-Support-PRD.md) | TV show feature PRD |

## legal/
Privacy policy, terms and credits (PLX-246). **The web app renders these files** at `/legal/*` (public, no sign-in) via `src/features/legal/`, so they only use the small Markdown subset `LegalMarkdown` supports: `#`–`###`, paragraphs, `- ` lists, `> ` callouts, `**bold**`, `` `code` ``, `[links](url)`. A relative link (`[Privacy Policy](privacy)`) becomes an in-app `/legal/privacy` link. `.dockerignore` re-includes `docs/legal/*.md` for the image builds; keep that line.

## architecture/
Design records and migration plans.
- `architecture-decisions.md` — ADR log
- `security-architecture.md` — Auth, JWT, audit logging
- `PLEX_WEBHOOK_API.md` — Plex webhook payload reference

## deployment/
Production deployment, CI/CD, Docker.
- `production-deployment.md` — Current production deploy process
- `github-actions.md` — Self-hosted runner CI/CD pipeline
- `docker-setup.md` — Container configuration
- `drovie-site.md` — The Drovie product site (`public/app/`): served at drovie.app by Cloudflare Pages via `site/build.sh` (coming-soon page until launch; nginx 301s `/drovie/app/` there); one-time DNS/Pages/Access setup (PLX-287, PLX-288, PLX-305)
- `DEPLOYMENT.md`, `DEPLOYMENT_UPDATES.md`, `GIT_DEPLOYMENT.md`, `GITHUB_ACTIONS_SETUP.md`, `PRODUCTION_MIGRATIONS.md` — Historical deployment notes (keep for context, prefer the lowercase files above for current procedure)

## development/
Local dev setup and workflow.
- `getting-started.md` — Local dev quickstart
- `DEVELOPMENT.md` — Detailed setup
- `migration-guide.md` — Database migrations how-to
- `environment-files.md` — Which `.env` file each process reads, and its template

## security/
Security framework (moved from the repo root in PLX-360): `README.md`, `policies/`, `auditing/`, `monitoring/`. `pentest-2026-06-13.md` stays private (not in the drovie snapshot).

## specs/
Feature specs by date.
- `2026-04-19-personalization-backend.md`
- `2026-04-23-actor-like-dislike.md`

## testing/
Test plans and SSE/EventBus testing references.
- `TESTING.md` — Overall testing strategy
- `SSE_TESTING_GUIDE.md`, `SSE-MANUAL-TEST.md`
- `EVENTBUS_TEST_PLAN.md`, `EVENT_TRIGGER_MAP.md`

## superpowers/
Project-specific skill/agent definitions.

## Adding New Docs

- **Architecture decisions** → `architecture/architecture-decisions.md` (append, don't replace)
- **New feature specs** → `specs/YYYY-MM-DD-<slug>.md`
- **API changes** → update [API.md](API.md) in the same PR
- **Deployment procedure changes** → update `deployment/production-deployment.md`
