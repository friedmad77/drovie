FROM node:20-alpine

# Install curl for health checks, python3 + yt-dlp for YouTube stream extraction
RUN apk --no-cache upgrade && \
    apk --no-cache add curl python3 py3-pip && \
    pip3 install --no-cache-dir --break-system-packages yt-dlp && \
    { [ -x /usr/local/bin/yt-dlp ] || ln -s "$(command -v yt-dlp)" /usr/local/bin/yt-dlp; }

WORKDIR /app

# Copy package files first for better caching
COPY package*.json ./

# Install dependencies once (production + dev for build)
# youtube-dl-exec would otherwise download its own yt-dlp binary from the GitHub
# API on every build, unauthenticated, which fails whenever the runner's IP is
# rate limited. Skip that and point it at the yt-dlp pip installed above.
ENV YOUTUBE_DL_SKIP_PYTHON_CHECK=1 YOUTUBE_DL_SKIP_DOWNLOAD=1 YOUTUBE_DL_DIR=/usr/local/bin
RUN npm ci && npm cache clean --force

# Copy source code and migration files (excluding development-only files)
COPY src/ ./src/
COPY tsconfig.json ./
COPY migrate.config.json ./
COPY run-unified-migrations.js ./
COPY start.sh ./

# Remove development-only migration script from production build
RUN rm -f ./src/migrate.ts

# Build the application
RUN npm run build

# Preserve migrations directory and remove other source files
RUN mkdir -p migrations && \
    cp -r src/shared/database/db/migrations/* migrations/ && \
    npm prune --production && \
    rm -rf src/ tsconfig.json && \
    npm cache clean --force

# A fresh database is built from this baseline by run-unified-migrations.js,
# so it must survive the src/ cleanup above. Existing databases never read it.
COPY src/shared/database/db/baseline.sql ./src/shared/database/db/baseline.sql

# Make startup script executable
RUN chmod +x start.sh

# Expose port
EXPOSE 3001

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:3001/health || exit 1

# Start the application with migration support
CMD ["/bin/sh", "./start.sh"]