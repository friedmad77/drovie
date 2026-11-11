const path = require('path');

// Development migration configuration
module.exports = {
  'migrations-dir': path.join(__dirname, 'src/shared/database/db/migrations'),
  'migration-file-language': 'sql',
  'migrations-table': 'pgmigrations',
  'dir': path.join(__dirname, 'src/shared/database/db/migrations'),
  'host': 'localhost',
  'port': 5432,
  'database': 'plex_requests',
  'user': 'plex_user',
  'password': 'plex_password',
  'schema': 'public',
  // Ignore template files and other non-migration files
  'ignore-pattern': '^template\\.|.*\\.bak$|.*\\.tmp$'
};