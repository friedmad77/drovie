# Environments

Templates and helpers for env files. **The live env files do not live here** — they sit at the repo root and `backend/`. This directory is git-tracked templates plus setup/validation scripts.

## Where Env Files Actually Live

| File | Used by | Tracked? |
|---|---|---|
| `./.env` | Vite frontend (`npm run dev`) | git-ignored |
| `./.env.prod` | Production overrides for the frontend | git-ignored |
| `./backend/.env` | Backend production-ish settings | git-ignored |
| `./backend/.env.local` | **Backend dev — what `cd backend && npm run dev` reads** (`dotenv -e .env.local -- tsx watch`) | git-ignored |

If a backend env var isn't being picked up in dev, you're almost certainly editing the wrong file — `backend/.env.local` is the one tsx loads.

## Templates Tracked in This Directory

```
environments/
├── .env.example                              # Master template
├── development/
│   ├── .env.development.template
│   └── .env.local.example                    # Copy to backend/.env.local
├── production/
│   └── .env.production.example
└── scripts/
    ├── migrate-env.sh                         # Helper to move legacy env files
    └── validate-env.sh                        # Checks required vars are present
```

## Required Environment Variables

### Core (required)
- `TMDB_API_KEY` — TMDB API for movie data
- `JWT_SECRET` — JWT signing secret (generate with `openssl rand -base64 32`)
- `POSTGRES_PASSWORD` — DB password (production)

### Database
- `DB_HOST` — **`postgres-prod` in production**, `localhost` in dev (see root CLAUDE.md "Production Deployment" for the common pitfall here)
- `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`

### Optional integrations
- `OMDB_API_KEY` — Rotten Tomatoes ratings
- `FANART_API_KEY` — clearLogos and background images
- `JACKETT_URL`, `JACKETT_API_KEY` — Torrent search
- `PLEX_SERVER_URL`, `PLEX_TOKEN` — Plex Media Server
- `PUTIO_OAUTH_TOKEN` — Put.io
- `TRAKT_CLIENT_ID`, `TRAKT_CLIENT_SECRET` — Trakt.tv

## Setup

```bash
# Interactive — writes root .env with 600 perms
./tools/development/setup-env.sh

# Or copy templates manually
cp environments/development/.env.local.example backend/.env.local
chmod 600 backend/.env.local
# then edit
```

## Validation

```bash
./environments/scripts/validate-env.sh
```

## Security

- All `.env*` files (except `*.example` / `*.template`) are gitignored
- Set perms to `600` after creation
- Never paste secrets into Slack/PRs — use `setup-env.sh` or copy from the production server directly
