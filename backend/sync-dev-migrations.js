#!/usr/bin/env node

/**
 * Sync development migration state
 * 
 * This script marks all existing migrations as completed in the pgmigrations table
 * without actually running them. Use this when the database schema is already up-to-date
 * but the migration tracking is out of sync.
 */

const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  host: 'localhost',
  port: 5432,
  database: 'plex_requests',
  user: 'plex_user',
  password: 'plex_password'
});

async function syncMigrations() {
  try {
    console.log('🔄 Syncing development migration state...');
    
    // Ensure migrations table exists
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pgmigrations (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        run_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    
    // Get all migration files
    const migrationsDir = path.join(__dirname, 'src/shared/database/db/migrations');
    const migrationFiles = fs.readdirSync(migrationsDir)
      .filter(file => file.endsWith('.sql') && !file.startsWith('template'))
      .sort();
    
    console.log(`📋 Found ${migrationFiles.length} migration files to mark as completed`);
    
    // Mark all migrations as completed
    for (const file of migrationFiles) {
      const migrationName = path.basename(file, '.sql');
      
      await pool.query(`
        INSERT INTO pgmigrations (name, run_on) 
        VALUES ($1, CURRENT_TIMESTAMP)
        ON CONFLICT (name) DO NOTHING
      `, [migrationName]);
      
      console.log(`✅ Marked ${migrationName} as completed`);
    }
    
    // Verify final state
    const result = await pool.query('SELECT COUNT(*) as count FROM pgmigrations');
    console.log(`🎉 Migration sync complete - ${result.rows[0].count} migrations marked as completed`);
    
  } catch (error) {
    console.error('❌ Migration sync failed:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

// Add unique constraint to prevent duplicate migration names
async function ensureMigrationTableStructure() {
  try {
    await pool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints 
          WHERE constraint_name = 'pgmigrations_name_key' 
          AND table_name = 'pgmigrations'
        ) THEN
          ALTER TABLE pgmigrations ADD CONSTRAINT pgmigrations_name_key UNIQUE (name);
        END IF;
      END $$;
    `);
  } catch (error) {
    console.log('⚠️  Note: Could not add unique constraint (may already exist)');
  }
}

async function main() {
  await ensureMigrationTableStructure();
  await syncMigrations();
}

main();