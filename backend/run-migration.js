const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

// Database configuration
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'plex_requests',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
});

async function runMigration() {
  try {
    console.log('🔄 Connecting to database...');
    
    // Read the migration file
    const migrationPath = path.join(__dirname, 'src/shared/database/db/migrations/026_add_blocked_movies.sql');
    const migrationSQL = fs.readFileSync(migrationPath, 'utf8');
    
    console.log('📁 Read migration file: 026_add_blocked_movies.sql');
    
    // Execute the migration
    await pool.query(migrationSQL);
    
    console.log('✅ Migration 026_add_blocked_movies.sql executed successfully!');
    console.log('🎯 blocked_movies table created');
    
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
  } finally {
    await pool.end();
  }
}

runMigration();