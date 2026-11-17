#!/bin/bash

# Production startup script with unified migrations
set -e

echo "🚀 Starting Plex Request Backend..."

# The self-host compose file hands over the database password as a file
# (generated on first start). Everything below reads DB_PASSWORD, so export it
# once here. An explicit DB_PASSWORD wins.
if [ -z "${DB_PASSWORD:-}" ] && [ -n "${DB_PASSWORD_FILE:-}" ]; then
    if [ -r "$DB_PASSWORD_FILE" ]; then
        DB_PASSWORD="$(cat "$DB_PASSWORD_FILE")"
        export DB_PASSWORD
    else
        echo "❌ DB_PASSWORD_FILE is set but $DB_PASSWORD_FILE can't be read"
        exit 1
    fi
fi

# Always run migrations in production (they're idempotent and safe)
echo "🔄 Running database migrations..."

# Wait for database to be ready with robust connection test
# Prioritize DATABASE_URL if available, otherwise use individual env vars
echo "⏳ Waiting for database connection..."
while ! node -e "
const { Pool } = require('pg');
const config = process.env.DATABASE_URL ? {
  connectionString: process.env.DATABASE_URL,
  max: 1,
  connectionTimeoutMillis: 5000,
} : {
  host: process.env.DB_HOST || 'postgres-prod',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'plex_requests',
  user: process.env.DB_USER || 'plex_secure_user',
  password: process.env.DB_PASSWORD,
  max: 1,
  connectionTimeoutMillis: 5000,
};
const pool = new Pool(config);
pool.query('SELECT 1').then(() => { console.log('Connected'); pool.end(); }).catch(() => process.exit(1));
" > /dev/null 2>&1; do
    echo "Waiting for database..."
    sleep 3
done

echo "📊 Running unified migrations..."
if node run-unified-migrations.js; then
    echo "✅ Migrations completed successfully"
else
    echo "❌ Not starting: the database step above did not complete"
    exit 1
fi

# No JWT_SECRET in the environment: use the one this install generated and
# stored on first boot, so self-hosted installs need no hand-made secret. An
# env JWT_SECRET always wins. Only the single app image opts in
# (JWT_SECRET_AUTOGENERATE=true in the root Dockerfile); the maintainer's prod
# image keeps failing fast on a missing secret instead of silently minting a
# new one and signing every client out.
if [ -z "${JWT_SECRET:-}" ] && [ "${JWT_SECRET_AUTOGENERATE:-false}" = "true" ]; then
    echo "🔑 JWT_SECRET not set - using this install's stored secret"
    JWT_SECRET=$(node jwt-secret.js) || { echo "❌ Could not load the stored JWT secret"; exit 1; }
    export JWT_SECRET
fi

# Start the application
echo "🏃 Starting application..."
exec npm start