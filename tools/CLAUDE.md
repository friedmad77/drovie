# Development Tools

Shell scripts and helpers organized by purpose. All paths below are real and runnable.

## Directory Layout

```
tools/
├── development/
│   └── setup-env.sh                    # Interactive prompts to write .env (TMDB, OMDb, Jackett keys)
├── build/
│   └── public/                         # Static assets used during build
├── maintenance/
│   ├── add-indexer-config.sh           # Add a Jackett indexer config
│   ├── backup-db.sh                    # Backup PostgreSQL volume
│   ├── copy-jackett-config.sh          # Copy local Jackett config into the container
│   ├── docker-cleanup.sh               # Prune images/build cache/containers (see CLAUDE.md "Docker Maintenance")
│   ├── prod-status.sh                  # Health check against production containers
│   ├── rollback-prod.sh                # Roll production back to previous image
│   └── sync-jackett-from-production.sh # Copy production Jackett config to local dev
└── ci/
    ├── checks-already-passed.mjs       # CI: skip push-to-main gates when a PR run passed the identical tree
    ├── docs-only.mjs                   # CI: skip PR gates when only docs changed; DOCS_FILTER is the one definition of "docs"
    ├── release-channel.mjs             # publish-image.yml: stable/beta/nightly channel, APP_VERSION and image tags (PLX-365)
    ├── smoke-single-image.sh           # CI: boot the single app image on an empty Postgres 17, check it serves, then the upgrade guard + backup (PLX-366)
    └── validate-migrations.sh          # Validate migration files before commit/deploy
```

## npm Script Aliases

These wrap the scripts above (see root `package.json`):

| npm script | Runs |
|---|---|
| `npm run setup:env` | `tools/development/setup-env.sh` |
| `npm run tools:backup` | `tools/maintenance/backup-db.sh` |
| `npm run tools:health` | `tools/maintenance/prod-status.sh` |
| `npm run tools:validate` | `tools/ci/validate-migrations.sh` |

## Common Operations

```bash
# Configure API keys interactively (writes .env with 600 perms)
./tools/development/setup-env.sh

# Free up disk on production (also runs automatically in CI before each build)
./tools/maintenance/docker-cleanup.sh             # safe defaults
./tools/maintenance/docker-cleanup.sh --aggressive # also removes unused volumes

# Roll production back if a deployment broke things
./tools/maintenance/rollback-prod.sh
```

## Script Conventions

- All shell scripts run with `set -euo pipefail`
- Sensitive output files (env files, dumps) are created with `chmod 600`
- Scripts are idempotent — safe to re-run

## Related

- **Docker disk maintenance**: See root [CLAUDE.md](../CLAUDE.md) → "Docker Maintenance & Disk Space Management"
- **Deployment scripts**: Live in `deployment/scripts/`, not here (those are exercised by CI; emergency-only for humans)
