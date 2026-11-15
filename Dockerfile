# Single app image (PLX-213): the backend serves the API and the built web app
# from one container, so a self-hosted install needs only this plus Postgres.
#
#   docker build -t plex-request .
#   docker build --build-arg VITE_BASE_PATH=/plex/ -t plex-request .   # sub-path
#   docker buildx build --platform linux/amd64,linux/arm64 -t plex-request .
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

# '/' serves the app at the domain root. For a sub-path use e.g. /plex/.
ARG VITE_BASE_PATH=/
ENV VITE_BASE_PATH=${VITE_BASE_PATH}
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

# curl for the health check; python3 + yt-dlp for trailer stream extraction.
RUN apk --no-cache upgrade \
  && apk --no-cache add curl python3 py3-pip \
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

ARG VITE_BASE_PATH=/
# Reported by GET /api/version. publish-image.yml passes the release ("0.2.0")
# or "edge", and the commit.
ARG APP_VERSION=dev
ARG GIT_SHA=
# Links the backend builds (push, email) must match the web app's base path.
ENV NODE_ENV=production \
    PORT=3001 \
    BASE_PATH=${VITE_BASE_PATH} \
    FRONTEND_DIST_DIR=/app/public \
    APP_VERSION=${APP_VERSION} \
    GIT_SHA=${GIT_SHA} \
    JWT_SECRET_AUTOGENERATE=true

USER node
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD curl -fsS http://localhost:3001/health || exit 1

CMD ["/bin/sh", "./start.sh"]
