#!/usr/bin/env node

/**
 * Unified migration runner for both development and production
 * 
 * This replaces both node-pg-migrate and the separate dev/production scripts
 * with a single, reliable migration system that works consistently.
 * 
 * Environment Detection:
 * - Development: Uses localhost database with plex_user
 * - Production: Uses environment variables for secure connection
 */

const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

// Detect environment and configure database connection
function getDatabaseConfig() {
  // Prioritize DATABASE_URL if available (production Docker environment)
  if (process.env.DATABASE_URL) {
    return {
      connectionString: process.env.DATABASE_URL,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
    };
  }

  const isProduction = process.env.NODE_ENV === 'production' || 
                      process.env.DB_HOST || 
                      process.env.DB_PASSWORD;

  if (isProduction) {
    // Production configuration from environment variables
    return {
      host: process.env.DB_HOST || 'plex-request-db',
      port: parseInt(process.env.DB_PORT || '5432'),
      database: process.env.DB_NAME || 'plex_requests',
      user: process.env.DB_USER || 'plex_secure_user',
      password: process.env.DB_PASSWORD
    };
  } else {
    // Development configuration
    return {
      host: 'localhost',
      port: 5432,
      database: 'plex_requests',
      user: 'plex_user',
      password: 'plex_password'
    };
  }
}

async function runMigrations() {
  const config = getDatabaseConfig();
  const isProduction = config.connectionString || config.host !== 'localhost';
  
  console.log(`🔄 Starting ${isProduction ? 'production' : 'development'} database migrations...`);
  
  // Handle DATABASE_URL connection string display
  if (config.connectionString) {
    console.log(`🔧 Database: Connected via DATABASE_URL`);
  } else {
    console.log(`🔧 Database: ${config.host || 'undefined'}:${config.port || 'undefined'}/${config.database || 'undefined'}`);
    console.log(`🔧 User: ${config.user || 'undefined'}`);
  }
  
  const pool = new Pool(config);

  try {
    // Test database connection with retry logic for production stability
    let connectionAttempts = 0;
    const maxAttempts = 5;
    
    while (connectionAttempts < maxAttempts) {
      try {
        await pool.query('SELECT 1');
        console.log('✅ Database connection successful');
        break;
      } catch (connectionError) {
        connectionAttempts++;
        if (connectionAttempts >= maxAttempts) {
          throw connectionError;
        }
        console.log(`⏳ Database connection attempt ${connectionAttempts}/${maxAttempts} failed, retrying in 3 seconds...`);
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    }
    
    // Check if pgmigrations table exists to determine if this is a fresh database
    let isFreshDatabase = false;
    let completedMigrations = new Set();

    try {
      // Try to query pgmigrations table
      const result = await pool.query('SELECT name FROM pgmigrations ORDER BY name');
      completedMigrations = new Set(result.rows.map(row => row.name));
      isFreshDatabase = completedMigrations.size === 0;
      console.log(`📊 Found ${completedMigrations.size} completed migrations in database`);
    } catch (error) {
      // If table doesn't exist, this is definitely a fresh database
      if (error.code === '42P01') { // relation does not exist
        isFreshDatabase = true;
        console.log(`📊 pgmigrations table does not exist - fresh database detected`);
      } else {
        throw error;
      }
    }

    if (isFreshDatabase) {
      console.log(`🚨 WARNING: Fresh database detected with 0 migrations`);
    }
    
    if (isFreshDatabase) {
      console.log('🆕 Fresh database detected - executing ALL legacy migrations for complete schema...');
      console.log('⚠️  This will ensure production gets the correct schema without data loss');

      // Create pgmigrations table first for fresh databases
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.pgmigrations (
          id SERIAL PRIMARY KEY,
          name VARCHAR(255) NOT NULL UNIQUE,
          run_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);

      // Execute all legacy migrations instead of applying baseline schema
      const legacyMigrationsDir = path.join(__dirname, 'src/shared/database/db/legacy-migrations');
      if (fs.existsSync(legacyMigrationsDir)) {
        const legacyFiles = fs.readdirSync(legacyMigrationsDir)
          .filter(file => file.endsWith('.sql') && !file.startsWith('template'))
          .sort();

        console.log(`🔧 Executing ${legacyFiles.length} legacy migrations sequentially...`);

        for (const file of legacyFiles) {
          const migrationName = path.basename(file, '.sql');
          const migrationPath = path.join(legacyMigrationsDir, file);

          console.log(`🔧 Applying legacy migration ${migrationName}...`);

          try {
            const migrationContent = fs.readFileSync(migrationPath, 'utf-8');

            // Extract only the UP migration portion (before "-- DOWN migration")
            const upMigrationMatch = migrationContent.match(/^(.*?)(?=-- DOWN migration|$)/s);
            const upMigrationOnly = upMigrationMatch ? upMigrationMatch[1].trim() : migrationContent;

            console.log(`📝 Extracted UP migration portion (${upMigrationOnly.length} chars)`);

            // Use a dedicated client for each migration
            const client = await pool.connect();
            try {
              await client.query('BEGIN');
              await client.query('SET search_path TO public');
              await client.query(upMigrationOnly);

              // Mark this migration as completed
              await client.query(
                'INSERT INTO public.pgmigrations (name, run_on) VALUES ($1, CURRENT_TIMESTAMP)',
                [migrationName]
              );

              await client.query('COMMIT');
              console.log(`✅ Applied legacy migration ${migrationName}`);
            } catch (error) {
              await client.query('ROLLBACK');
              console.error(`❌ Error in migration ${migrationName}: ${error.message}`);

              // Check if this is a "column already exists" or similar non-fatal error
              if (error.code === '42701' || // duplicate column
                  error.code === '42P07' || // duplicate table
                  error.code === '42P16' || // duplicate index
                  error.message.includes('already exists')) {
                console.log(`⚠️  Non-fatal error in ${migrationName} (likely already applied), continuing...`);

                // Still mark as completed since the structure exists
                await client.query('BEGIN');
                await client.query(
                  'INSERT INTO public.pgmigrations (name, run_on) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (name) DO NOTHING',
                  [migrationName]
                );
                await client.query('COMMIT');
              } else {
                throw error;
              }
            } finally {
              client.release();
            }
          } catch (error) {
            console.error(`❌ Failed to apply legacy migration ${migrationName}:`, error.message);
            throw error;
          }
        }

        console.log(`✅ Executed all ${legacyFiles.length} legacy migrations successfully`);
      }

      // Mark the baseline migration marker as applied for fresh databases
      await pool.query(
        'INSERT INTO public.pgmigrations (name, run_on) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (name) DO NOTHING',
        ['064_baseline_migration']
      );
      console.log(`✅ Marked baseline migration marker (064) as completed`);

      // Refresh completed migrations list after fresh database setup
      const result = await pool.query('SELECT name FROM pgmigrations ORDER BY name');
      completedMigrations = new Set(result.rows.map(row => row.name));
      console.log(`📊 After legacy migration execution: ${completedMigrations.size} completed migrations`);
    }
    
    // Get current migration files (only new migrations after baseline)
    const productionMigrationsDir = path.join(__dirname, 'migrations');
    const developmentMigrationsDir = path.join(__dirname, 'src/shared/database/db/migrations');
    
    const migrationsDir = fs.existsSync(productionMigrationsDir) ? productionMigrationsDir : developmentMigrationsDir;
    const migrationFiles = fs.readdirSync(migrationsDir)
      .filter(file => file.endsWith('.sql') && !file.startsWith('template'))
      .sort();
    
    console.log(`📋 Found ${migrationFiles.length} migration files`);
    console.log(`✅ Already completed: ${completedMigrations.size} migrations`);
    
    let appliedCount = 0;
    const pendingMigrations = [];
    
    // Identify pending migrations
    for (const file of migrationFiles) {
      const migrationName = path.basename(file, '.sql');
      if (!completedMigrations.has(migrationName)) {
        pendingMigrations.push({ file, name: migrationName });
      }
    }
    
    if (pendingMigrations.length === 0) {
      console.log('✨ Database is up to date - no migrations to apply');
      return;
    }
    
    console.log(`🔧 Applying ${pendingMigrations.length} pending migrations...`);

    // Ensure pgmigrations table exists before applying any migrations (only if not fresh database)
    if (!isFreshDatabase) {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.pgmigrations (
          id SERIAL PRIMARY KEY,
          name VARCHAR(255) NOT NULL UNIQUE,
          run_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
    }

    // Apply migrations in transaction for safety
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      for (const { file, name } of pendingMigrations) {
        console.log(`🔧 Applying ${name}...`);
        
        try {
          // Read migration file
          const migrationPath = path.join(migrationsDir, file);
          const migrationSql = fs.readFileSync(migrationPath, 'utf-8');
          
          // Extract UP migration (everything before down migration marker)
          const downMarkers = ['-- DOWN migration', '-- Down migration', '-- down migration'];
          let upMigration = migrationSql;
          
          for (const marker of downMarkers) {
            if (migrationSql.includes(marker)) {
              upMigration = migrationSql.split(marker)[0].trim();
              break;
            }
          }
          
          if (upMigration) {
            // Execute migration SQL
            await client.query(upMigration);
          }
          
          // Record migration as completed
          await client.query(
            'INSERT INTO public.pgmigrations (name, run_on) VALUES ($1, CURRENT_TIMESTAMP)',
            [name]
          );
          
          console.log(`✅ Applied ${name}`);
          appliedCount++;
          
        } catch (error) {
          console.error(`❌ Failed to apply ${name}:`, error.message);
          throw error;
        }
      }
      
      await client.query('COMMIT');
      console.log(`🎉 Successfully applied ${appliedCount} migrations`);
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error('❌ Migration failed:', error);
    console.error('Stack:', error.stack);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

// Handle command line arguments
const args = process.argv.slice(2);
const command = args[0];

if (command === '--help' || command === '-h') {
  console.log(`
Unified Migration Runner

Usage: node run-unified-migrations.js [options]

Options:
  --help, -h     Show this help message
  --status       Show migration status without running
  --version      Show version information

Environment:
  NODE_ENV=production   Use production database configuration
  DB_HOST              Production database host
  DB_PORT              Production database port (default: 5432)
  DB_NAME              Production database name (default: plex_requests)  
  DB_USER              Production database user
  DB_PASSWORD          Production database password
`);
  process.exit(0);
}

if (command === '--status') {
  // Show migration status without running
  const config = getDatabaseConfig();
  const pool = new Pool(config);
  
  pool.query('SELECT name, run_on FROM pgmigrations ORDER BY name')
    .then(result => {
      console.log(`📊 Migration Status (${result.rows.length} applied):`);
      result.rows.forEach(row => {
        console.log(`  ✅ ${row.name} (${row.run_on.toISOString()})`);
      });
    })
    .catch(error => {
      console.error('❌ Failed to check status:', error.message);
      process.exit(1);
    })
    .finally(() => pool.end());
} else {
  // Run migrations
  runMigrations();
}