#!/usr/bin/env node

/**
 * Development migration runner
 * 
 * This script runs all pending migrations for the development database.
 * It's designed to work around module loading issues with node-pg-migrate in ESM environments.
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

async function runMigrations() {
  try {
    console.log('🔄 Starting development database migrations...');
    
    // Create migrations table if it doesn't exist
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pgmigrations (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        run_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    
    // Get already run migrations
    const result = await pool.query('SELECT name FROM pgmigrations ORDER BY name');
    const completedMigrations = new Set(result.rows.map(row => row.name));
    
    // Get all migration files
    const migrationsDir = path.join(__dirname, 'src/shared/database/db/migrations');
    const migrationFiles = fs.readdirSync(migrationsDir)
      .filter(file => file.endsWith('.sql') && !file.startsWith('template'))
      .sort();
    
    console.log(`📋 Found ${migrationFiles.length} migration files`);
    console.log(`✅ Already completed: ${completedMigrations.size} migrations`);
    
    let appliedCount = 0;
    
    for (const file of migrationFiles) {
      const migrationName = path.basename(file, '.sql');
      
      if (completedMigrations.has(migrationName)) {
        console.log(`⏭️  Skipping ${migrationName} (already applied)`);
        continue;
      }
      
      console.log(`🔧 Applying ${migrationName}...`);
      
      try {
        // Read migration file
        const migrationPath = path.join(migrationsDir, file);
        const migrationSql = fs.readFileSync(migrationPath, 'utf-8');
        
        // Extract UP migration (everything before "-- Down migration" if it exists)
        const upMigration = migrationSql.split('-- Down migration')[0];
        
        // Execute migration
        await pool.query(upMigration);
        
        // Record migration as completed
        await pool.query(
          'INSERT INTO pgmigrations (name, run_on) VALUES ($1, CURRENT_TIMESTAMP)',
          [migrationName]
        );
        
        console.log(`✅ Applied ${migrationName}`);
        appliedCount++;
        
      } catch (error) {
        console.error(`❌ Failed to apply ${migrationName}:`, error.message);
        throw error;
      }
    }
    
    if (appliedCount === 0) {
      console.log('✨ Database is up to date - no migrations to apply');
    } else {
      console.log(`🎉 Successfully applied ${appliedCount} migrations`);
    }
    
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigrations();