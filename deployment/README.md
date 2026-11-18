# Deployment Configuration

## Overview

This directory contains all deployment-related files organized by category for better maintainability and clarity.

## Directory Structure

```
deployment/
├── README.md              # This documentation
├── scripts/               # Deployment scripts
│   ├── deploy-dev.sh     # Development deployment
│   ├── deploy-git.sh     # Git-based production deployment
│   └── deploy-prod.sh    # Production deployment
├── docker/               # Docker configurations
│   ├── docker-compose.yml           # Main production composition
│   ├── docker-compose.local.yml     # Local development services
│   ├── docker-compose.prod.yml      # Production-specific composition
│   ├── Dockerfile                   # Main production Dockerfile
│   └── Dockerfile.prod             # Production-optimized Dockerfile
└── nginx/                # Nginx configurations
    ├── nginx.conf        # Development nginx configuration
    └── nginx-prod.conf   # Production nginx configuration
```

## Deployment Scripts

### deploy-git.sh
Primary production deployment script using git-based approach:
- Pulls latest code from repository
- Builds Docker containers
- Executes database migrations
- Performs health checks
- **Usage**: `./deployment/scripts/deploy-git.sh`

## GitHub Actions CI/CD

The project uses GitHub Actions with a self-hosted runner for automated deployment. The workflow implements a **pre-build strategy** to avoid Docker credential issues on macOS.

### Pre-Build Strategy

Due to macOS keychain integration issues with Docker Compose builds, the CI/CD process uses:

1. **Separate Image Building**: Build custom images individually with `docker build`
2. **Tagged Images**: Create tagged images (`plex-request-frontend-prod:latest`, `plex-request-backend-prod:latest`)
3. **Modified Orchestration**: Use `docker-compose up` with pre-built images instead of build contexts
4. **Credential Isolation**: Completely disable Docker credential system during automated builds

### macOS Docker Credential Issues

**Problem**: Docker Compose builds on macOS may fail with:
```
error getting credentials - err: exit status 1, out: `keychain cannot be accessed because the current session does not allow user interaction`
```

**Solution**: The workflow implements comprehensive credential disabling:
- Environment variables: `DOCKER_CREDENTIAL_HELPERS=""`, `DOCKER_CREDENTIAL_STORE=""`
- Docker config: `{"credsStore":"","credHelpers":{},"auths":{}}`
- Build separation: Use `docker build` instead of `docker-compose build`

### Troubleshooting Deployment

If you encounter credential issues during local deployment:

1. **Use the pre-build approach**:
   ```bash
   # Build images separately
   docker build -f deployment/docker/Dockerfile.prod -t plex-request-frontend-prod:latest .
   docker build -f backend/Dockerfile -t plex-request-backend-prod:latest backend/

   # Start with pre-built images
   docker-compose -f deployment/docker/docker-compose.prod.yml up -d
   ```

2. **Disable Docker credentials**:
   ```bash
   export DOCKER_CONFIG=/tmp/.docker
   mkdir -p $DOCKER_CONFIG
   echo '{"credsStore":"","credHelpers":{},"auths":{}}' > $DOCKER_CONFIG/config.json
   ```

### deploy-prod.sh
Alternative production deployment script:
- Direct Docker build and deployment
- Comprehensive validation checks
- **Usage**: `./deployment/scripts/deploy-prod.sh`

### deploy-dev.sh
Development environment deployment:
- Sets up development containers
- Configures development services
- **Usage**: `./deployment/scripts/deploy-dev.sh`

## Docker Configurations

### Production (docker-compose.yml)
Main production configuration with:
- Frontend (React + Nginx)
- Backend (Express.js + TypeScript)
- Database (PostgreSQL)
- Jackett (Torrent indexer)

### Single app image (root `Dockerfile`)

The self-hosted install path (PLX-213): one container serves both the API and the built web app, so an install is this image plus Postgres. Production does not use it; it still builds `Dockerfile.prod` (nginx) and `backend/Dockerfile`.

```bash
docker build -t plex-request .
docker run -p 3001:3001 -e DATABASE_URL=postgresql://... -e JWT_SECRET=... plex-request                       # app at /
docker run -p 3001:3001 -e BASE_PATH=/drovie -e DATABASE_URL=postgresql://... -e JWT_SECRET=... plex-request  # app at /drovie/
```

- Express serves the SPA only when `public/index.html` exists in the image (`backend/src/shared/http/frontendStatic.ts`), with the same cache and security headers as `nginx-prod.conf`. The prod backend image has no `public/`, so it is unaffected.
- The base path is a runtime setting (PLX-364). The web app is built with relative asset URLs (`VITE_BASE_PATH=./`), and Express writes `<base href="${BASE_PATH}/">` into every `index.html` it sends, deep links included; `src/shared/utils/basePath.ts` reads the base back from that tag. So the one published image serves `/` or any sub-path, set with `BASE_PATH` (default `/`). Requests to `${BASE_PATH}/api/...` are rewritten to `/api/...`, so a proxy can forward the whole sub-path to the container. The web app itself still calls `/api` at the origin, so a sub-path proxy must also forward root `/api`.
- Migrations run on start. A fresh database is built from `backend/src/shared/database/db/baseline.sql`, which both images keep for that reason, then any newer migrations.
- Self-hosters run it with the root `docker-compose.yml` (app plus Postgres 17), optionally through `install.sh`. Nothing is required: a one-shot `secrets` service (the app image, run as root) writes the database password to the `secrets` volume, generating it on first start or copying `POSTGRES_PASSWORD` from `.env` when set (installs before PLX-283). Postgres reads it via `POSTGRES_PASSWORD_FILE`, the app via `DB_PASSWORD_FILE`, which `backend/start.sh` exports as `DB_PASSWORD`. `.env.example` lists the optional settings.
- With no `JWT_SECRET`, the single image generates one on first boot and keeps it in the `app_secrets` table (migration 196, read only by `backend/jwt-secret.js` from `start.sh`), so sessions survive restarts. Only this image opts in, via `JWT_SECRET_AUTOGENERATE=true`; the prod backend image still refuses to start without `JWT_SECRET`. A secret that is set must be at least 32 characters.
- Published as `ghcr.io/friedmad77/drovie` for linux/amd64 and linux/arm64 by `.github/workflows/publish-image.yml`: release channels from `tools/ci/release-channel.mjs` (PLX-365, PLX-382): edge (`edge`, `sha-<short>`) from every green merge to `main`, nightly (`nightly`, `nightly-<short>`) from `main` once a day, beta (`beta`, `X.Y.Z-beta.N`) from any release tag, and stable (`stable`, `latest`, `X.Y.Z`, `X.Y`, plus `beta`) from non-prerelease `vX.Y.Z` tags. The image bakes in `APP_VERSION` and `DROVIE_CHANNEL`, reported by `GET /api/version`. It publishes only in the public `drovie` repo; elsewhere, and on PRs that touch the Dockerfile, it runs the same multi-arch build without pushing. A new GHCR package starts private, so make it public once after the first push.
- On every PR, the Docker Build Sanity job builds it once and boots it on an empty Postgres 17 at `/` and again with `BASE_PATH=/drovie` (`tools/ci/smoke-single-image.sh`). It also runs `docker-compose.yml` with the PR's image and no `.env` at all, restarts it to cover the upgrade path and check both generated secrets are kept, then installs again with `POSTGRES_PASSWORD` set to cover installs from before PLX-283. Run the image check locally with `tools/ci/smoke-single-image.sh <image> [base-path]`.

### Local Services (docker-compose.local.yml)
Local development services only:
- PostgreSQL database
- Jackett indexer
- Used with local frontend/backend dev servers

## Nginx Configurations

### nginx-prod.conf
Production nginx configuration:
- Optimized for production traffic
- Security headers
- Compression enabled
- Static file serving

### nginx.conf
Development nginx configuration:
- Development-friendly settings
- Debug logging enabled

## Usage Examples

### Production Deployment
```bash
# Git-based deployment (recommended)
./deployment/scripts/deploy-git.sh

# Alternative production deployment
./deployment/scripts/deploy-prod.sh

# Manual Docker deployment
cd deployment/docker
docker-compose -f docker-compose.yml up -d
```

### Development Setup
```bash
# Start local services only
docker-compose -f deployment/docker/docker-compose.local.yml up -d

# Then run the frontend and backend dev servers on the host (hybrid setup)
cd backend && npm run dev   # start the backend FIRST — see the port-drift note in CLAUDE.md
npm run dev                 # then the frontend
```

There is no all-in-Docker development stack. `docker-compose.dev.yml` and
`Dockerfile.dev` were removed: the compose file set `context: .` relative to
`deployment/docker/`, which has no `package.json`, so the image could never
build. The hybrid setup above (Docker for Postgres + Jackett, host processes for
the app) is the only supported local development path.

### Service Management
```bash
# Check service status
docker-compose -f deployment/docker/docker-compose.yml ps

# View logs
docker-compose -f deployment/docker/docker-compose.yml logs -f

# Stop services
docker-compose -f deployment/docker/docker-compose.yml down
```

## Environment Integration

Production reads `.env.prod` at the root of the checkout, which the CI deploy job writes from GitHub secrets (template: `.env.prod.example`). Self-hosted installs read `.env` beside `docker-compose.yml` (template: `.env.example`). The full map of which process reads which file is in [docs/development/environment-files.md](../docs/development/environment-files.md).

## Health Checks

All deployment scripts include comprehensive health checks:
- Container startup verification
- Database connectivity
- API endpoint testing
- Frontend accessibility

## Cloudflare Configuration for SSE (Server-Sent Events)

### Critical Configuration Requirements

The application uses Server-Sent Events (SSE) for real-time updates from server to client. SSE requires specific Cloudflare configuration to function reliably.

#### 1. Disable HTTP/3 (QUIC) - REQUIRED ⚠️

**Problem**: HTTP/3 (QUIC) protocol causes connection instability with long-lived SSE connections, resulting in:
- `QUIC_PROTOCOL_ERROR` errors
- `QUIC_TOO_MANY_RTOS` timeouts
- `QUIC_PACKET_WRITE_ERROR` failures
- Continuous reconnection loops

**Solution**: Disable HTTP/3 globally for the domain

**Steps**:
1. Log into Cloudflare Dashboard
2. Select your domain (e.g., `your-domain.com`)
3. Navigate to: **Speed** → **Optimization** → **Protocol Optimization**
4. Toggle **HTTP/3 (with QUIC)** to **OFF**
5. Wait ~30 seconds for propagation

**Verification**: After disabling, connections should use HTTP/2 (`h2`) protocol instead of HTTP/3 (`h3`).

#### 2. Create Cache Rule for SSE Endpoint - REQUIRED ⚠️

**Problem**: Cloudflare's default caching can buffer SSE responses, breaking real-time delivery.

**Solution**: Create a cache bypass rule specifically for the SSE endpoint

**Steps**:
1. Navigate to: **Caching** → **Cache Rules**
2. Click **Create Rule**
3. Configure:
   - **Rule name**: `Bypass SSE Endpoint`
   - **When incoming requests match**:
     - Field: `URI Path`
     - Operator: `equals`
     - Value: `/drovie/api/sse/events` (your base path + `/api/sse/events`; add one rule per base path you serve, e.g. a legacy `/plex/api/sse/events` kept for older app installs)
   - **Then**:
     - **Cache eligibility**: `Bypass cache`
     - **Origin Cache Control**: `ON`
     - **Read timeout**: `600` seconds (or higher)
4. Save and deploy

**Alternative (Page Rules)**: If Cache Rules are unavailable on your plan:
1. **Rules** → **Page Rules** → **Create Page Rule**
2. **URL**: `yourdomain.com/drovie/api/sse/events*` (one rule per base path)
3. **Settings**: Cache Level: `Bypass`, Disable Performance

#### 3. Verify Configuration

After applying changes:

1. **Clear browser cache** (hard refresh: Cmd+Shift+R or Ctrl+Shift+R)
2. **Check protocol in DevTools**:
   - Open DevTools → Network tab
   - Enable "Protocol" column (right-click headers)
   - Find `events?token=...` request
   - Should show: `h2` (HTTP/2) ✅ not `h3` (HTTP/3) ❌
3. **Monitor for stability**:
   - EventStream should stay open 10+ minutes without errors
   - Console should show heartbeats every 15 seconds
   - No `QUIC_PROTOCOL_ERROR` or reconnection messages

#### Why HTTP/2 Instead of HTTP/3?

- **HTTP/3 (QUIC)**: UDP-based protocol optimized for short requests/responses
  - **Issue**: Long-lived SSE connections over UDP struggle with packet loss and retransmission
  - **Result**: Frequent connection drops and errors
- **HTTP/2**: TCP-based protocol with multiplexing
  - **Benefit**: Proven reliability for persistent connections
  - **Result**: Stable SSE connections that stay open indefinitely

#### Cloudflare SSE Limits

- **100-second timeout**: Cloudflare drops connections if no data sent for 100 seconds
- **Mitigation**: Application sends heartbeat every 15 seconds (6.6x safety margin)
- **Read timeout**: Set to 600+ seconds in cache rule for additional safety

#### Troubleshooting SSE Issues

**Symptom**: QUIC protocol errors in browser console
- **Cause**: HTTP/3 still enabled
- **Fix**: Verify HTTP/3 is OFF, clear browser cache, reload

**Symptom**: Connection drops after ~100 seconds
- **Cause**: No data sent, Cloudflare timeout triggered
- **Fix**: Verify heartbeat is functioning (check backend logs)

**Symptom**: Events delayed or buffered
- **Cause**: Cache rule not applied or nginx buffering
- **Fix**: Verify cache bypass rule, check nginx configuration

**Symptom**: Connection never established
- **Cause**: JWT token expired or authentication issue
- **Fix**: Logout and login again, check backend authentication logs

## Troubleshooting

### Common Issues
- **Permission denied**: Ensure deployment scripts have execute permissions
- **Docker not running**: Start Docker Desktop before deployment
- **Port conflicts**: Check that required ports (3000, 3001, 5432, 9117) are available
- **Environment variables**: Verify all required environment variables are set
- **SSE Connection Issues**: See "Cloudflare Configuration for SSE" section above

### Debug Commands
```bash
# Check container status
docker ps -a

# View container logs
docker logs [container-name]

# Access container shell
docker exec -it [container-name] /bin/bash

# Check nginx configuration
docker exec [nginx-container] nginx -t

# Test SSE connection directly
curl -N -H "Accept: text/event-stream" \
  "https://your-domain.com/plex/api/sse/events?token=YOUR_JWT_TOKEN"
```

This organized structure improves deployment workflow management and makes it easier to maintain different deployment configurations.