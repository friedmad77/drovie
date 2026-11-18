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

const BASELINE_PATH = path.join(__dirname, 'src/shared/database/db/baseline.sql');

/**
 * Migrations 001-203 now exist only inside baseline.sql, and the baseline is
 * applied only to an empty database. A database that stopped partway through
 * them (say at 180) would otherwise skip the rest without a word and run the
 * newer migrations against a schema that is missing pieces. Refuse to start
 * instead. The check keys on the last squashed migration, which every
 * database that was fully migrated before the squash has recorded.
 */
function baselineMigrationNames() {
  if (!fs.existsSync(BASELINE_PATH)) return [];
  return [...fs.readFileSync(BASELINE_PATH, 'utf-8')
    .matchAll(/INSERT INTO public\.pgmigrations \(name\) VALUES \('([^']+)'\)/g)]
    .map(match => match[1]);
}

function assertCaughtUpToBaseline(completedMigrations) {
  const squashed = baselineMigrationNames();
  if (squashed.length === 0) return;
  const last = squashed[squashed.length - 1];
  if (completedMigrations.has(last)) return;
  const missing = squashed.filter(name => !completedMigrations.has(name));
  throw new Error(
    `This database stopped partway through the older migrations: ${missing.length} of ` +
    `${squashed.length} are missing, starting with ${missing[0]}. This release can only ` +
    `upgrade a database that has all of them (through ${last}). Upgrade through a Drovie ` +
    `release from before the migration squash first, or start from an empty database.`
  );
}

// ---------------------------------------------------------------------------
// Downgrade guard and pre-migration backup (PLX-366)
//
// Migrations only move forward. An older image started against a database a
// newer one has migrated would run code that doesn't know the newer schema,
// and could corrupt it quietly. So the runner refuses, and says which version
// the database needs and which backup to restore to go back instead.
//
// "Older" is decided by migrations, not by version strings: tags like `edge`,
// `nightly` or `dev` don't compare, and a release that added no migration is
// safe to go back from anyway. The database is newer than this image when it
// has recorded a migration numbered above the highest one this image ships.
// Comparing numbers rather than names keeps legacy rows (names from before
// the baseline that no file carries any more) from ever tripping it.
// ---------------------------------------------------------------------------

/** The leading number of a migration name ("225_app_version_history" → 225), or null. */
function migrationNumber(name) {
  const match = /^(\d+)_/.exec(name);
  return match ? parseInt(match[1], 10) : null;
}

/** The highest-numbered name in a list (ties: the last in sort order), or null. */
function newestMigration(names) {
  let best = null;
  let bestNumber = -1;
  for (const name of [...names].sort()) {
    const number = migrationNumber(name);
    if (number !== null && number >= bestNumber) {
      best = name;
      bestNumber = number;
    }
  }
  return best;
}

/** Recorded migrations numbered above anything this image knows, sorted. */
function findNewerMigrations(completedMigrations, knownMigrations) {
  const known = newestMigration(knownMigrations);
  const knownMax = known === null ? -1 : migrationNumber(known);
  return [...completedMigrations]
    .filter(name => {
      const number = migrationNumber(name);
      return number !== null && number > knownMax;
    })
    .sort();
}

/**
 * The image tag that runs a recorded version: a release is tagged with its
 * version, an edge build (APP_VERSION "edge", PLX-365; every per-merge build,
 * including the ones published as "nightly" before PLX-382) with sha-<short>,
 * and a nightly (APP_VERSION "nightly", PLX-382) with nightly-<short>.
 */
function versionTag(row) {
  if (!row) return '<that version>';
  if (/^\d+\.\d+/.test(row.app_version)) return row.app_version;
  if (row.app_version === 'edge' && row.git_sha) return `sha-${String(row.git_sha).slice(0, 7)}`;
  if (row.app_version === 'nightly' && row.git_sha) return `nightly-${String(row.git_sha).slice(0, 7)}`;
  return '<that version>';
}

function describeVersion(version, sha) {
  const short = sha ? String(sha).slice(0, 7) : '';
  return short && !String(version).includes(short) ? `${version} (${short})` : String(version);
}

/**
 * The refusal message. `history` is app_version_history, oldest first (may be
 * empty: a database migrated by a release from before the table existed).
 */
function buildDowngradeMessage({ newer, knownNewest, history, currentVersion, currentSha, backupDir, fileExists }) {
  const knownMax = knownNewest === null ? -1 : migrationNumber(knownNewest);
  const isNewer = row => (migrationNumber(row.newest_migration) ?? -1) > knownMax;
  const newerRows = history.filter(isNewer);
  // The version that applied the database's newest migration: the earliest
  // row recording the highest number, so a later forced start of an older
  // image can't pass itself off as the one needed.
  let needed = null;
  for (const row of newerRows) {
    if (!needed || migrationNumber(row.newest_migration) > migrationNumber(needed.newest_migration)) needed = row;
  }
  // The upgrade that first took the database past this image: the backup it
  // wrote just before migrating is the last state this image can run on.
  const firstUpgrade = newerRows.length > 0 ? newerRows[0] : null;

  const lines = [
    `This database has been upgraded by a newer version of Drovie than this one.`,
    ``,
    `  This version:      ${describeVersion(currentVersion, currentSha)}, which knows migrations up to ${knownNewest || '(none)'}`,
    `  Database needs:    ${needed ? describeVersion(needed.app_version, needed.git_sha) + ' or newer' : 'a newer version'} ` +
      `(it has ${newer.length} newer migration${newer.length === 1 ? '' : 's'}, up to ${newer[newer.length - 1]})`,
    ``,
    `Migrations only move forward, so this version can't safely run on it. Nothing was changed.`,
    ``,
    `To keep your data as it is, go back to the newer version (in .env: DROVIE_VERSION=` +
      `${versionTag(needed)}), then \`docker compose pull && docker compose up -d\`.`,
  ];

  const backup = firstUpgrade && firstUpgrade.backup_file;
  if (backup) {
    const backupPath = path.isAbsolute(backup) || !backupDir ? backup : path.join(backupDir, backup);
    const present = fileExists(backupPath);
    lines.push(
      ``,
      `To go back to this version instead, restore the backup taken just before that upgrade:`,
      `  ${backupPath}${present ? '' : '   (no longer on disk: only the newest few are kept)'}`,
    );
    if (present) {
      lines.push(
        `Anything changed since that upgrade is lost. With the standard docker-compose.yml:`,
        `  docker compose stop app`,
        `  docker compose exec db dropdb -U drovie drovie`,
        `  docker compose exec db createdb -U drovie drovie`,
        `  docker compose exec db pg_restore -U drovie -d drovie --no-owner ${backupPath}`,
        `  docker compose up -d`,
      );
    }
  } else {
    lines.push(
      ``,
      `To go back to this version instead, restore a backup taken before the upgrade.`,
    );
  }
  lines.push(
    ``,
    `More: https://github.com/friedmad77/drovie/blob/main/docs/self-hosting/upgrading.md#rolling-back`,
    `(Experts only: ALLOW_DATABASE_DOWNGRADE=true starts anyway.)`,
  );
  return lines.join('\n');
}

async function readVersionHistory(db) {
  try {
    const result = await db.query(
      'SELECT app_version, git_sha, newest_migration, backup_file FROM app_version_history ORDER BY id'
    );
    return result.rows;
  } catch (error) {
    if (error.code === '42P01') return []; // table not created yet
    throw error;
  }
}

/**
 * Throws (with the message above) when the database is newer than this image,
 * unless ALLOW_DATABASE_DOWNGRADE=true, which only warns. Returns true when
 * it let a downgrade through, so the run doesn't record the older version as
 * the database's own.
 */
async function assertNotDowngrade(db, completedMigrations, knownMigrations, { backupDir } = {}) {
  const newer = findNewerMigrations(completedMigrations, knownMigrations);
  if (newer.length === 0) return false;
  const message = buildDowngradeMessage({
    newer,
    knownNewest: newestMigration(knownMigrations),
    history: await readVersionHistory(db),
    currentVersion: appVersion(),
    currentSha: process.env.GIT_SHA,
    backupDir,
    fileExists: fs.existsSync,
  });
  if (process.env.ALLOW_DATABASE_DOWNGRADE === 'true') {
    console.warn(`⚠️  ALLOW_DATABASE_DOWNGRADE=true, starting anyway.\n${message}`);
    return true;
  }
  const error = new Error(message);
  error.isDowngrade = true;
  throw error;
}

function appVersion() {
  return (process.env.APP_VERSION || '').trim() || 'dev';
}

/** Adds a history row when the version or the newest migration changed. */
async function recordVersion(db, completedMigrations, backupFile) {
  const newest = newestMigration(completedMigrations);
  if (!newest) return;
  const version = appVersion();
  const sha = (process.env.GIT_SHA || '').trim() || null;
  const history = await readVersionHistory(db);
  const last = history[history.length - 1];
  if (last && last.app_version === version && (last.git_sha || null) === sha &&
      last.newest_migration === newest && !backupFile) {
    return;
  }
  try {
    await db.query(
      'INSERT INTO app_version_history (app_version, git_sha, newest_migration, backup_file) VALUES ($1, $2, $3, $4)',
      [version, sha, newest, backupFile || null]
    );
  } catch (error) {
    if (error.code !== '42P01') throw error; // no table: a dev DB mid-way, nothing to record into
  }
}

// --- Backup ---------------------------------------------------------------

const BACKUP_PATTERN = /^drovie-\d{8}T\d{6}Z-.+\.dump$/;

function backupFileName(now, version, firstPending) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const safe = value => String(value).replace(/[^A-Za-z0-9._-]+/g, '-');
  return `drovie-${stamp}-${safe(version)}-before-${safe(firstPending)}.dump`;
}

/** Backups to delete so only the newest `keep` remain (names sort by time). */
function backupsToPrune(fileNames, keep) {
  const backups = fileNames.filter(name => BACKUP_PATTERN.test(name)).sort();
  return backups.slice(0, Math.max(0, backups.length - keep));
}

function backupSettings() {
  const dir = (process.env.DB_BACKUP_DIR || '').trim();
  const enabled = dir !== '' && !/^(false|off|0|no)$/i.test(process.env.DB_BACKUP_BEFORE_MIGRATE || '');
  const keep = parseInt(process.env.DB_BACKUP_KEEP || '', 10);
  return { dir, enabled, keep: Number.isInteger(keep) && keep >= 1 ? keep : 3 };
}

function pgDumpEnv(config) {
  const env = { ...process.env };
  if (!config.connectionString) {
    if (config.host) env.PGHOST = config.host;
    if (config.port) env.PGPORT = String(config.port);
    if (config.database) env.PGDATABASE = config.database;
    if (config.user) env.PGUSER = config.user;
    if (config.password) env.PGPASSWORD = config.password;
  }
  return env;
}

/**
 * Writes a pg_dump (custom format, for pg_restore) to `dir` before pending
 * migrations run, then keeps only the newest `keep`. Written under a temporary
 * name and renamed, so a dump cut short never looks like a good one.
 * Returns the file name. Throws with a plain message if it can't.
 */
async function backupBeforeMigrating(config, { dir, keep }, firstPending) {
  const { spawn } = require('child_process');
  fs.mkdirSync(dir, { recursive: true });
  for (const stale of fs.readdirSync(dir).filter(name => name.startsWith('.partial-'))) {
    fs.rmSync(path.join(dir, stale), { force: true });
  }
  const name = backupFileName(new Date(), appVersion(), firstPending);
  const partial = path.join(dir, `.partial-${name}`);
  const args = ['--format=custom', '--no-owner', `--file=${partial}`];
  if (config.connectionString) args.push(`--dbname=${config.connectionString}`);

  console.log(`💾 Backing up the database before migrating: ${path.join(dir, name)}`);
  const stderr = await new Promise((resolve, reject) => {
    let output = '';
    let child;
    try {
      child = spawn(process.env.PG_DUMP_PATH || 'pg_dump', args, { env: pgDumpEnv(config) });
    } catch (error) {
      reject(error);
      return;
    }
    child.stderr.on('data', chunk => { output += chunk; });
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve(output) : reject(new Error(output.trim() || `pg_dump exited with ${code}`))));
  }).catch(error => {
    fs.rmSync(partial, { force: true });
    const reason = error.code === 'ENOENT' ? 'pg_dump is not installed in this image' : error.message;
    const failure = new Error(
      `Could not back up the database before migrating, so no migration was run.\n` +
      `  ${reason.split('\n').join('\n  ')}\n` +
      `Fix the cause (for example free some disk space where ${dir} lives) and start again, or set ` +
      `DB_BACKUP_BEFORE_MIGRATE=false to upgrade without a backup.`
    );
    failure.isBackupFailure = true;
    throw failure;
  });
  if (stderr.trim()) console.log(stderr.trim());
  fs.renameSync(partial, path.join(dir, name));
  const size = fs.statSync(path.join(dir, name)).size;
  console.log(`✅ Backup written (${(size / 1024 / 1024).toFixed(1)} MB)`);

  for (const old of backupsToPrune(fs.readdirSync(dir), keep)) {
    fs.rmSync(path.join(dir, old), { force: true });
    console.log(`🧹 Removed old backup ${old} (keeping the newest ${keep})`);
  }
  return name;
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

    // Every migration this image knows: the files it ships plus the ones the
    // baseline replaced.
    const productionMigrationsDir = path.join(__dirname, 'migrations');
    const developmentMigrationsDir = path.join(__dirname, 'src/shared/database/db/migrations');
    const migrationsDir = fs.existsSync(productionMigrationsDir) ? productionMigrationsDir : developmentMigrationsDir;
    const migrationFiles = fs.readdirSync(migrationsDir)
      .filter(file => file.endsWith('.sql') && !file.startsWith('template'))
      .sort();
    const knownMigrations = [...baselineMigrationNames(), ...migrationFiles.map(file => path.basename(file, '.sql'))];
    const backup = backupSettings();
    let forcedDowngrade = false;

    if (isFreshDatabase) {
      // A fresh database starts from the baseline: the schema and default
      // rows that running every migration up to the squash produced, plus a
      // record of each migration it replaces. Only migrations added after the
      // squash then run below. Databases migrated before the squash already
      // have those migrations recorded and never reach this branch.
      const baselinePath = BASELINE_PATH;
      if (!fs.existsSync(baselinePath)) {
        throw new Error(`Fresh database but no baseline at ${baselinePath}`);
      }
      console.log('🆕 Fresh database detected - applying the baseline schema...');

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`
          CREATE TABLE IF NOT EXISTS public.pgmigrations (
            id SERIAL PRIMARY KEY,
            name VARCHAR(255) NOT NULL UNIQUE,
            run_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
          )
        `);
        // SET LOCAL so nothing leaks into the pooled connection afterwards.
        // Function bodies may name tables the baseline creates later on.
        await client.query('SET LOCAL search_path TO public');
        await client.query('SET LOCAL check_function_bodies = false');
        await client.query(fs.readFileSync(baselinePath, 'utf-8'));
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      const result = await pool.query('SELECT name FROM pgmigrations ORDER BY name');
      completedMigrations = new Set(result.rows.map(row => row.name));
      console.log(`✅ Applied the baseline (${completedMigrations.size} migrations recorded)`);
    } else {
      forcedDowngrade = await assertNotDowngrade(pool, completedMigrations, knownMigrations, { backupDir: backup.dir });
      assertCaughtUpToBaseline(completedMigrations);
    }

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
      if (!forcedDowngrade) await recordVersion(pool, completedMigrations, null);
      return;
    }

    // A restore point for going back to this version later. Not for a fresh
    // database: there is nothing in it to lose.
    let backupFile = null;
    if (!isFreshDatabase && backup.enabled) {
      backupFile = await backupBeforeMigrating(config, backup, pendingMigrations[0].name);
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
      for (const { name } of pendingMigrations) completedMigrations.add(name);
      if (!forcedDowngrade) await recordVersion(pool, completedMigrations, backupFile);
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    if (error.isDowngrade || error.isBackupFailure) {
      // A plain message for the person running the install, not a stack trace.
      console.error(`\n❌ ${error.message}\n`);
    } else {
      console.error('❌ Migration failed:', error);
      console.error('Stack:', error.stack);
    }
    process.exit(1);
  } finally {
    await pool.end();
  }
}

// Handle command line arguments
const args = process.argv.slice(2);
const command = args[0];

if (require.main === module && (command === '--help' || command === '-h')) {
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

if (require.main === module && command === '--status') {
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
} else if (require.main === module) {
  // Run migrations
  runMigrations();
}

module.exports = {
  migrationNumber,
  newestMigration,
  findNewerMigrations,
  buildDowngradeMessage,
  backupFileName,
  backupsToPrune,
  backupSettings,
};