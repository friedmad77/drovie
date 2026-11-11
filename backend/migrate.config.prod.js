// Production migration configuration that falls back to DATABASE_URL
// This configuration is more resilient to Node.js version differences

const path = require('path');

const config = {
  'migrations-dir': path.join(__dirname, 'src/shared/database/db/migrations'),
  'migration-file-language': 'sql',
  'migrations-table': 'pgmigrations',
  'dir': path.join(__dirname, 'src/shared/database/db/migrations'),
  'schema': 'public',
  'verbose': true,
  
  // Ignore template files and other non-migration files
  'ignore-pattern': '^template\\.|.*\\.bak$|.*\\.tmp$'
};

// Use DATABASE_URL if available (production), otherwise fall back to connection parameters
if (process.env.DATABASE_URL) {
  config['database-url'] = process.env.DATABASE_URL;
  console.log('🔧 Using DATABASE_URL for migrations');
} else {
  // Fallback connection parameters for development
  config['host'] = process.env.DB_HOST || process.env.DATABASE_HOST || 'plex-request-db';
  config['port'] = parseInt(process.env.DB_PORT || '5432');
  config['database'] = process.env.DB_NAME || 'plex_requests';
  config['user'] = process.env.DB_USER || 'plex_secure_user';
  config['password'] = process.env.DB_PASSWORD;
  console.log('🔧 Using individual connection parameters for migrations');
  console.log(`🔧 Connecting to: ${config['host']}:${config['port']}/${config['database']} as ${config['user']}`);
}

module.exports = config;