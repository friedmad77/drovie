# Single app image (PLX-213): the backend serves the API and the built web app
# from one container, so a self-hosted install needs only this plus Postgres.
#
#   docker build -t plex-request .
#   docker buildx build --platform linux/amd64,linux/arm64 -t plex-request .
#
# The base path is a runtime setting (PLX-364): the same image serves the app
# at the domain root or under a sub-path chosen with BASE_PATH at `docker run`:
#
#   docker run -e BASE_PATH=/drovie ...     # app at /drovie/
#
# Multi-arch: the web app and the TypeScript build are platform-independent, so
# they run once on the build machine ($BUILDPLATFORM). Only the production
# node_modules (sharp ships per-platform binaries) install on each target, so
# an emulated arm64 build does an `npm ci` and nothing heavier.
#
# Dave's production stack does not use this file: it builds
# deployment/docker/Dockerfile.prod (nginx frontend) and backend/Dockerfile.

# ---- Web app -----------------------------------------------------------------
FROM --platform=$BUILDPLATFORM node:20-alpine AS web
WORKDIR /app

COPY package*.json ./
RUN npm ci && npm cache clean --force

COPY . .

# version.json drives the in-app "new version" modal; the same hash busts the
# service worker cache.
ARG BUILD_DATE
RUN node -e "const fs = require('fs'); \
  const d = process.env.BUILD_DATE ? new Date(parseInt(process.env.BUILD_DATE, 10) * 1000) : new Date(); \
  const hash = Math.random().toString(36).substring(2, 13); \
  fs.writeFileSync('public/version.json', JSON.stringify({ version: '1.0.0', build: d.toISOString(), hash }, null, 2)); \
  fs.writeFileSync('public/sw.js', fs.readFileSync('public/sw.js', 'utf8').replace('__BUILD_HASH__', hash)); \
  console.log('Build hash', hash);"

# Relative asset URLs: the backend writes <base href="${BASE_PATH}/"> into
# index.html when it serves it, so this one build works under any base path
# (backend/src/shared/http/frontendStatic.ts).
ENV VITE_BASE_PATH=./
RUN npm run build

# ---- Backend build -----------------------------------------------------------
FROM --platform=$BUILDPLATFORM node:20-alpine AS api-build
WORKDIR /app

COPY backend/package*.json ./
# Build-only install: the yt-dlp binary youtube-dl-exec fetches is unused here.
ENV YOUTUBE_DL_SKIP_PYTHON_CHECK=1 YOUTUBE_DL_SKIP_DOWNLOAD=1
RUN npm ci && npm cache clean --force

COPY backend/src/ ./src/
COPY backend/tsconfig.json ./
RUN rm -f ./src/migrate.ts \
  && npm run build \
  && mkdir -p migrations \
  && cp -r src/shared/database/db/migrations/* migrations/

# ---- Backend production dependencies (per target platform) ------------------
FROM node:20-alpine AS api-deps
WORKDIR /app

COPY backend/package*.json ./
# Skip youtube-dl-exec's GitHub download; the runtime uses the pip yt-dlp below.
ENV YOUTUBE_DL_SKIP_PYTHON_CHECK=1 YOUTUBE_DL_SKIP_DOWNLOAD=1
RUN npm ci --omit=dev && npm cache clean --force

# ---- Runtime -----------------------------------------------------------------
FROM node:20-alpine
WORKDIR /app

# curl for the health check; python3 + yt-dlp for trailer stream extraction;
# pg_dump for the backup taken before migrations (PLX-366). The client must be
# at least the server's major version: 17 matches docker-compose.yml.
RUN apk --no-cache upgrade \
  && apk --no-cache add curl python3 py3-pip postgresql17-client \
  && pip3 install --no-cache-dir --break-system-packages yt-dlp \
  && { [ -x /usr/local/bin/yt-dlp ] || ln -s "$(command -v yt-dlp)" /usr/local/bin/yt-dlp; }
# youtube-dl-exec runs this yt-dlp instead of one it downloads at install time.
ENV YOUTUBE_DL_DIR=/usr/local/bin

COPY --from=api-deps --chown=node:node /app ./
COPY --from=api-build --chown=node:node /app/dist ./dist
COPY --from=api-build --chown=node:node /app/migrations ./migrations
COPY --chown=node:node backend/migrate.config.json backend/run-unified-migrations.js backend/jwt-secret.js backend/start.sh ./
COPY --from=web --chown=node:node /app/dist ./public
# The migration runner builds a fresh database from this baseline
# (run-unified-migrations.js), which it reads from src/.
COPY --chown=node:node backend/src/shared/database/db/baseline.sql ./src/shared/database/db/baseline.sql

# Reported by GET /api/version. publish-image.yml passes the release ("0.2.0")
# or "edge", the release channel it was cut for (stable, beta or nightly;
# tools/ci/release-channel.mjs), and the commit. A local build is dev.
ARG APP_VERSION=dev
ARG DROVIE_CHANNEL=dev
ARG GIT_SHA=
# BASE_PATH: where the web app is served ('/' or e.g. '/drovie'). Override it
# at run time; it also shapes the links the backend builds (push, email).
ENV NODE_ENV=production \
    PORT=3001 \
    BASE_PATH=/ \
    FRONTEND_DIST_DIR=/app/public \
    APP_VERSION=${APP_VERSION} \
    DROVIE_CHANNEL=${DROVIE_CHANNEL} \
    GIT_SHA=${GIT_SHA} \
    JWT_SECRET_AUTOGENERATE=true \
    DB_BACKUP_DIR=/backups

# Before applying new migrations, run-unified-migrations.js writes a pg_dump
# here and keeps the newest 3 (PLX-366). docker-compose.yml mounts a named
# volume; VOLUME keeps the dumps across container re-creation for compose
# files from before that.
RUN mkdir -p /backups && chown node:node /backups
VOLUME ["/backups"]

USER node
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD curl -fsS http://localhost:3001/health || exit 1

CMD ["/bin/sh", "./start.sh"]
