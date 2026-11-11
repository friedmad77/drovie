/**
 * Backfill movie release dates for existing requests.
 *
 * Older rows in the requests table have either a NULL release_date or the
 * synthetic <year>-01-01 set by legacy migration 016. This script replaces
 * those with the real TMDB release_date.
 *
 * Strategy:
 *   1. Bulk-update from tmdb_cache where available (one SQL statement, no
 *      API calls).
 *   2. For rows still NULL or still on Jan 1, hit the TMDB API row-by-row
 *      with rate limiting.
 *
 * Usage:
 *   node backfill-movie-release-dates.js              # apply changes
 *   node backfill-movie-release-dates.js --dry-run    # preview only
 */

const { Pool } = require('pg');
require('dotenv').config();

const fetch = globalThis.fetch;

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'plex_requests',
  user: process.env.DB_USER || 'plex_user',
  password: process.env.DB_PASSWORD || 'plex_password'
});

const RATE_LIMIT_DELAY = 250;
const DRY_RUN = process.argv.includes('--dry-run');

/**
 * The running backend reads tmdb_api_key from the settings table (admin UI),
 * not env — so the settings table is checked FIRST. Env is only a fallback so
 * CI / fresh DBs with no settings row still work.
 *
 * Order matters: the production container carries a stale 22-character
 * TMDB_API_KEY in its environment while the settings table holds the real
 * 32-character v3 key. Preferring env there makes every TMDB call 401 while the
 * app itself works fine.
 */
async function resolveTmdbApiKey() {
  try {
    const { rows } = await pool.query("SELECT value FROM settings WHERE key = 'tmdb_api_key' LIMIT 1");
    if (rows[0]?.value) return { key: rows[0].value, source: 'settings table' };
  } catch {
    // fall through to env
  }
  if (process.env.TMDB_API_KEY) return { key: process.env.TMDB_API_KEY, source: 'env' };
  return null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchMovieFromTMDB(tmdbId, apiKey) {
  const url = `https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${apiKey}`;
  try {
    const response = await fetch(url);
    if (!response.ok) {
      if (response.status === 404) {
        console.log(`  ⚠️  Movie not found on TMDB: ${tmdbId}`);
        return null;
      }
      throw new Error(`TMDB API error: ${response.status} ${response.statusText}`);
    }
    const data = await response.json();
    return { release_date: data.release_date || null, title: data.title || null };
  } catch (error) {
    console.error(`  ❌ TMDB fetch error for ${tmdbId}:`, error.message);
    return null;
  }
}

/**
 * Step 1: bulk update from tmdb_cache. Returns the number of rows updated.
 * Only touches rows whose current release_date is NULL or differs from cache.
 */
async function bulkUpdateFromCache() {
  if (DRY_RUN) {
    const preview = await pool.query(`
      SELECT COUNT(*)::int AS n
      FROM requests r
      JOIN tmdb_cache c ON c.tmdb_id = r.tmdb_id AND c.media_type = 'movie'
      WHERE (r.content_type IS NULL OR r.content_type = 'movie')
        AND r.tmdb_id IS NOT NULL
        AND c.release_date IS NOT NULL
        AND (r.release_date IS NULL OR r.release_date IS DISTINCT FROM c.release_date)
    `);
    return preview.rows[0].n;
  }
  const result = await pool.query(`
    UPDATE requests r
    SET release_date = c.release_date
    FROM tmdb_cache c
    WHERE c.tmdb_id = r.tmdb_id
      AND c.media_type = 'movie'
      AND c.release_date IS NOT NULL
      AND (r.content_type IS NULL OR r.content_type = 'movie')
      AND r.tmdb_id IS NOT NULL
      AND (r.release_date IS NULL OR r.release_date IS DISTINCT FROM c.release_date)
  `);
  return result.rowCount;
}

/**
 * Step 2: rows whose release_date still looks suspect (NULL or year-01-01).
 * These are the legacy-synthetic rows the cache couldn't help with.
 */
async function findSuspectRows() {
  const result = await pool.query(`
    SELECT id, tmdb_id, title, year, to_char(release_date, 'YYYY-MM-DD') AS release_date
    FROM requests
    WHERE (content_type IS NULL OR content_type = 'movie')
      AND tmdb_id IS NOT NULL
      AND (
        release_date IS NULL
        OR (EXTRACT(MONTH FROM release_date) = 1 AND EXTRACT(DAY FROM release_date) = 1)
      )
    ORDER BY requested_at DESC
  `);
  return result.rows;
}

async function backfillMovieReleaseDates() {
  console.log(`🚀 Starting movie release date backfill${DRY_RUN ? ' (DRY RUN)' : ''}...\n`);

  try {
    // Step 1: bulk update from tmdb_cache
    console.log('📦 Step 1: Bulk update from tmdb_cache');
    const cacheUpdated = await bulkUpdateFromCache();
    console.log(`   ${DRY_RUN ? 'Would update' : 'Updated'}: ${cacheUpdated} row(s)\n`);

    // Step 2: TMDB API for remaining suspect rows
    console.log('🌐 Step 2: TMDB API for remaining suspect rows');
    const suspects = await findSuspectRows();
    console.log(`   Found ${suspects.length} row(s) still needing real data\n`);

    if (suspects.length === 0) {
      console.log('✅ All movie requests have real release dates!');
      return;
    }

    const resolved = await resolveTmdbApiKey();
    if (!resolved) {
      console.error('❌ TMDB API key not found in settings table or env (TMDB_API_KEY).');
      console.error(`   ${suspects.length} row(s) left unprocessed.`);
      process.exit(1);
    }
    const tmdbApiKey = resolved.key;
    console.log(`   Using TMDB key from ${resolved.source}\n`);

    let updated = 0;
    let unchanged = 0;
    let notFound = 0;
    let errors = 0;

    for (let i = 0; i < suspects.length; i++) {
      const row = suspects[i];
      const progress = `[${i + 1}/${suspects.length}]`;
      console.log(`${progress} ${row.title} (tmdb_id=${row.tmdb_id}, current=${row.release_date || 'NULL'})`);

      try {
        const data = await fetchMovieFromTMDB(row.tmdb_id, tmdbApiKey);
        if (!data || !data.release_date) {
          notFound++;
          console.log('  ⚠️  No release date from TMDB');
        } else if (data.release_date === row.release_date) {
          unchanged++;
          console.log(`  ↔️  Already correct: ${data.release_date}`);
        } else {
          if (!DRY_RUN) {
            await pool.query('UPDATE requests SET release_date = $1 WHERE id = $2', [
              data.release_date,
              row.id
            ]);
          }
          updated++;
          console.log(`  ✅ ${DRY_RUN ? 'Would update' : 'Updated'}: ${row.release_date || 'NULL'} → ${data.release_date}`);
        }

        if (i < suspects.length - 1) {
          await sleep(RATE_LIMIT_DELAY);
        }
      } catch (error) {
        errors++;
        console.error('  ❌ Error:', error.message);
      }
    }

    console.log('\n📈 Backfill Summary:');
    console.log(`   📦 Bulk-updated from cache: ${cacheUpdated}`);
    console.log(`   ✅ ${DRY_RUN ? 'Would update' : 'Updated'} via TMDB API: ${updated}`);
    console.log(`   ↔️  Already correct: ${unchanged}`);
    console.log(`   ⚠️  Not found: ${notFound}`);
    console.log(`   ❌ Errors: ${errors}`);
    console.log(`   📊 API rows processed: ${suspects.length}`);
    if (DRY_RUN) {
      console.log('\nℹ️  Re-run without --dry-run to apply changes.');
    } else {
      console.log('\n✨ Backfill complete!');
    }
  } catch (error) {
    console.error('❌ Fatal error during backfill:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

backfillMovieReleaseDates()
  .then(() => {
    console.log('\n👋 Goodbye!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n💥 Unhandled error:', error);
    process.exit(1);
  });
