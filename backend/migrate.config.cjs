const path = require('path');

/**
 * Migration configuration for node-pg-migrate
 * Using .cjs extension to ensure CommonJS module loading
 * @type {import('node-pg-migrate').MigrationOptions}
 */
module.exports = {
  'migrations-dir': path.join(__dirname, 'src/shared/database/db/migrations'),
  'migration-file-language': 'sql',
  'migrations-table': 'pgmigrations',
  'dir': path.join(__dirname, 'src/shared/database/db/migrations'),
  
  // Primary connection method - use DATABASE_URL if available
  'database-url': process.env.DATABASE_URL,
  
  // Fallback connection parameters
  'host': process.env.DB_HOST || process.env.DATABASE_HOST || 'localhost',
  'port': parseInt(process.env.DB_PORT || '5432'),
  'database': process.env.DB_NAME || 'plex_requests',
  'user': process.env.DB_USER || 'postgres',
  'password': process.env.DB_PASSWORD || 'postgres',
  'schema': 'public',
  
  // Ignore template files and other non-migration files
  'ignore-pattern': '^template\\.|.*\\.bak$|.*\\.tmp$',
  
  // Additional options for debugging
  'verbose': true,
  'log': console.log
};