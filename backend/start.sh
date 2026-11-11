#!/bin/bash

# Production startup script with unified migrations
set -e

echo "🚀 Starting Plex Request Backend..."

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
    echo "❌ Migrations failed!"
    exit 1
fi

# Start the application
echo "🏃 Starting application..."
exec npm start