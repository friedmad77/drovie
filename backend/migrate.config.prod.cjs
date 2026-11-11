// Production migration configuration (CommonJS format)
// Robust configuration for reliable production migrations

const path = require('path');

// Production database connection parameters
const config = {
  'migrations-dir': path.join(__dirname, 'src/shared/database/db/migrations'),
  'migration-file-language': 'sql', 
  'migrations-table': 'pgmigrations',
  'schema': 'public',
  'verbose': true,
  'single-transaction': true,
  'check-order': true,
  
  // Use explicit connection parameters for production reliability
  'host': 'plex-request-db-prod',
  'port': 5432,
  'database': 'plex_requests',
  'user': 'plex_secure_user',
  'password': process.env.DB_PASSWORD,
  
  // Ignore template files and backups
  'ignore-pattern': '^template\\.|.*\\.bak$|.*\\.tmp$|.*\\.old$'
};

// Debug output
console.log('🔧 Production migration configuration loaded');
console.log(`🔧 Database: ${config.host}:${config.port}/${config.database}`);
console.log(`🔧 User: ${config.user}`);
console.log(`🔧 Migrations dir: ${config['migrations-dir']}`);

module.exports = config;