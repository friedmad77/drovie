const path = require('path');

/**
 * Migration configuration for node-pg-migrate
 * @type {import('node-pg-migrate').MigrationOptions}
 */
module.exports = {
  'migrations-dir': path.join(__dirname, 'src/db/migrations'),
  'migration-file-language': 'sql',
  'migrations-table': 'pgmigrations',
  'dir': path.join(__dirname, 'src/db/migrations'),
  'database-url': process.env.DATABASE_URL,
  'host': process.env.DB_HOST || 'localhost',
  'port': parseInt(process.env.DB_PORT || '5432'),
  'database': process.env.DB_NAME || 'plex_requests',
  'user': process.env.DB_USER || 'postgres',
  'password': process.env.DB_PASSWORD || 'postgres',
  'schema': 'public',
  // Ignore template files and other non-migration files
  'ignore-pattern': '^template\\.|.*\\.bak$|.*\\.tmp$'
};