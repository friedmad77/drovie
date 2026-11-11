import { Pool } from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('Database');

// Load .env from project root directory
const envPath = path.join(__dirname, '../../.env');
logger.debug('Loading .env from:', envPath);
dotenv.config({ path: envPath });
logger.debug('DB connection configured - host:', process.env.DB_HOST || 'localhost');

// Use DATABASE_URL if available (production), otherwise use individual env vars (development)
export const pool = new Pool(
  process.env.DATABASE_URL ? {
    connectionString: process.env.DATABASE_URL,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000,
  } : {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432'),
    database: process.env.DB_NAME || 'plex_requests',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000,
  }
);

// Database initialization function
export async function initializeDatabase() {
  try {
    logger.info('Checking database connection...');
    await pool.query('SELECT 1');
    logger.success('Database connection successful');

    // Run migrations automatically in development
    if (process.env.NODE_ENV !== 'production' && process.env.SKIP_MIGRATIONS !== 'true') {
      await runDevelopmentMigrations();
      return;
    }

    // Production: Check if migration system is being used
    const useMigrations = process.env.USE_MIGRATIONS === 'true';
    
    if (useMigrations) {
      logger.info('Migration system enabled - skipping manual schema initialization');
      logger.info('Run "npm run migrate:up" to apply migrations');
      return;
    }

    // Legacy initialization - only run if migrations table doesn't exist
    const migrationTableCheck = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'pgmigrations'
      );
    `);

    if (migrationTableCheck.rows[0].exists) {
      logger.info('Migration system detected - ensuring email settings exist');

      // Always ensure email notification settings exist (for backwards compatibility)
      await pool.query(`
        INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
          ('email_notifications_enabled', 'true', 'Enable email notifications for movie requests', 'email_config', false),
          ('email_notify_user_on_request', 'true', 'Send acknowledgment email to user when they request a movie', 'email_config', false),
          ('email_notify_user_on_available', 'true', 'Send notification email to user when their requested movie becomes available', 'email_config', false),
          ('email_notify_admin_on_request', 'true', 'Send notification email to admins when a new movie is requested', 'email_config', false),
          ('email_app_url', 'http://localhost:3000', 'Application URL for links in emails', 'email_config', false),
          ('email_delivery_user_request', 'immediate', 'Delivery method for user request acknowledgment emails (immediate/queued)', 'email_config', false),
          ('email_delivery_admin_request', 'immediate', 'Delivery method for admin new request notification emails (immediate/queued)', 'email_config', false),
          ('email_delivery_movie_available', 'queued', 'Delivery method for movie available notification emails (immediate/queued)', 'email_config', false)
        ON CONFLICT (key) DO NOTHING
      `);
      logger.success('Email notification settings initialized');
      return;
    }

    logger.info('Initializing database with legacy schema...');

    // Read and execute the initialization script
    const initSqlPath = path.join(__dirname, 'db', 'init.sql');
    if (fs.existsSync(initSqlPath)) {
      const initSql = fs.readFileSync(initSqlPath, 'utf-8');
      await pool.query(initSql);
      logger.success('Database initialized successfully');
    } else {
      logger.warn('No initialization script found, assuming database is ready');
    }
  } catch (error) {
    logger.error('Database initialization failed:', error);
    throw error;
  }
}

// Development-specific migration runner
async function runDevelopmentMigrations() {
  try {
    logger.info('Running development migrations...');

    // Create migrations table if it doesn't exist
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pgmigrations (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL UNIQUE,
        run_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Check if this is a fresh database by looking for core tables and if baseline migration was applied
    const tablesCheck = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'users'
      ) as has_users,
      EXISTS (
        SELECT FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'requests'
      ) as has_requests,
      EXISTS (
        SELECT FROM pgmigrations
        WHERE name = '064_baseline_migration'
      ) as has_baseline_migration
    `);

    const { has_users, has_requests, has_baseline_migration } = tablesCheck.rows[0];
    const isFreshDatabase = !has_users || !has_requests || !has_baseline_migration;

    if (isFreshDatabase) {
      logger.info('Fresh database detected - applying baseline schema...');

      // Apply baseline schema
      const baselineSchemaPath = path.join(__dirname, 'db', 'baseline_schema.sql');
      if (fs.existsSync(baselineSchemaPath)) {
        const baselineSql = fs.readFileSync(baselineSchemaPath, 'utf-8');
        await pool.query(baselineSql);
        logger.success('Baseline schema applied successfully');

        // Ensure pgmigrations table exists after baseline schema
        await pool.query(`
          CREATE TABLE IF NOT EXISTS pgmigrations (
            id SERIAL PRIMARY KEY,
            name VARCHAR(255) NOT NULL UNIQUE,
            run_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
          )
        `);

        // Record the baseline migration as completed
        await pool.query(
          'INSERT INTO pgmigrations (name, run_on) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (name) DO NOTHING',
          ['064_baseline_migration']
        );
        logger.success('Baseline migration marked as completed');
      } else {
        logger.error('Baseline schema file not found at:', baselineSchemaPath);
        throw new Error('Baseline schema file not found');
      }
    }

    // Get already run migrations
    const result = await pool.query('SELECT name FROM pgmigrations ORDER BY name');
    const completedMigrations = new Set(result.rows.map(row => row.name));

    // Get all migration files
    const migrationsDir = path.join(__dirname, 'db', 'migrations');
    if (!fs.existsSync(migrationsDir)) {
      logger.warn('No migrations directory found, using legacy initialization');
      return;
    }

    const migrationFiles = fs.readdirSync(migrationsDir)
      .filter(file => file.endsWith('.sql') && !file.startsWith('template'))
      .sort();

    let appliedCount = 0;

    for (const file of migrationFiles) {
      const migrationName = path.basename(file, '.sql');

      if (completedMigrations.has(migrationName)) {
        continue; // Skip already applied migrations
      }

      logger.info(`Applying migration: ${migrationName}`);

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
          'INSERT INTO pgmigrations (name, run_on) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (name) DO NOTHING',
          [migrationName]
        );

        logger.success(`Applied migration: ${migrationName}`);
        appliedCount++;

      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        logger.error(`Failed to apply migration ${migrationName}:`, errorMessage);
        throw error;
      }
    }

    if (appliedCount === 0) {
      logger.success('Development database is up to date');
    } else {
      logger.success(`Applied ${appliedCount} new migrations`);
    }

  } catch (error) {
    logger.error('Development migration failed:', error);
    throw error;
  }
}