# Documentation Index

Project documentation. Use this as a map to find existing docs — don't duplicate content from the root [CLAUDE.md](../CLAUDE.md) here.

## Top-Level Docs

| File | Purpose |
|---|---|
| [API.md](API.md) | REST API contract used by the web app and PlexDrop tvOS client. Update when changing routes or response shapes. |
| [ONBOARDING.md](ONBOARDING.md) | New developer onboarding |
| [GIT_WORKFLOW.md](GIT_WORKFLOW.md) | Git/branching conventions |
| [PLX-8-TV-Show-Support-PRD.md](PLX-8-TV-Show-Support-PRD.md) | TV show feature PRD |

## architecture/
Design records and migration plans.
- `architecture-decisions.md` — ADR log
- `security-architecture.md` — Auth, JWT, audit logging
- `PLEX_WEBHOOK_API.md` — Plex webhook payload reference
- `frontend-reorganization-plan.md` — features/ + shared/ migration
- `graphql-migration-plan.md` — REST → GraphQL migration plan
- `file-naming-analysis.md` — Naming conventions audit

## deployment/
Production deployment, CI/CD, Docker.
- `production-deployment.md` — Current production deploy process
- `github-actions.md` — Self-hosted runner CI/CD pipeline
- `docker-setup.md` — Container configuration
- `DEPLOYMENT.md`, `DEPLOYMENT_UPDATES.md`, `GIT_DEPLOYMENT.md`, `GITHUB_ACTIONS_SETUP.md`, `PRODUCTION_MIGRATIONS.md` — Historical deployment notes (keep for context, prefer the lowercase files above for current procedure)

## development/
Local dev setup and workflow.
- `getting-started.md` — Local dev quickstart
- `DEVELOPMENT.md` — Detailed setup
- `migration-guide.md` — Database migrations how-to
- `GIT_WORKFLOW.md` — Workflow (duplicate of top-level; prefer top-level)

## specs/
Feature specs by date.
- `2026-04-19-personalization-backend.md`
- `2026-04-23-actor-like-dislike.md`

## testing/
Test plans and SSE/EventBus testing references.
- `TESTING.md` — Overall testing strategy
- `TEST_COVERAGE_ANALYSIS.md`
- `SSE_TESTING_GUIDE.md`, `SSE-MANUAL-TEST.md`
- `EVENTBUS_TEST_PLAN.md`, `EVENTBUS_FIXES.md`, `EVENT_TRIGGER_MAP.md`
- `eventbus-console-test.js` — Browser-console snippet for manual EventBus testing

## superpowers/
Project-specific skill/agent definitions.

## Adding New Docs

- **Architecture decisions** → `architecture/architecture-decisions.md` (append, don't replace)
- **New feature specs** → `specs/YYYY-MM-DD-<slug>.md`
- **API changes** → update [API.md](API.md) in the same PR
- **Deployment procedure changes** → update `deployment/production-deployment.md`
