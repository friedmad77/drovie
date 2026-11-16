/**
 * Backfill TMDB vote_average (and popularity) for existing movie requests.
 *
 * `requests.vote_average` is written exactly once, at request-creation time
 * (`requests.ts` INSERT, `movie.vote_average || 0`). A film requested before
 * release genuinely has a TMDB rating of 0 at that moment, and nothing ever
 * rewrote the column — so the pending-approvals and user-requests shelves kept
 * showing no TMDB rating long after the film released and acquired votes.
 *
 * The enrich endpoint now returns vote_average, so the *displayed* rating
 * self-heals. This script repairs the stored column too, which still feeds
 * newsletters and notification payloads (`movieRating`).
 *
 * Strategy (mirrors backfill-movie-release-dates.js):
 *   1. Bulk-update from tmdb_cache where available (one SQL statement, no
 *      API calls).
 *   2. For rows still at 0/NULL, hit the TMDB API row-by-row with rate
 *      limiting.
 *
 * Rows that are still 0 afterwards are genuinely unrated (unreleased films with
 * no votes yet). The script is idempotent and safe to re-run as they release.
 *
 * Optionally also clears *fresh* negative Rotten Tomatoes cache entries with
 * --purge-rt-negatives. Those are the entries where a failed OMDb call was
 * cached as "no rating"; dropping them lets RT re-resolve immediately instead
 * of waiting out the TTL. Deliberately scoped to unexpired rows only — expired
 * ones already re-fetch on their own, and purging all ~4.5k negatives at once
 * would blow OMDb's daily quota and cause the very failures this fixes.
 *
 * Usage:
 *   node backfill-request-vote-averages.js                        # apply changes
 *   node backfill-request-vote-averages.js --dry-run              # preview only
 *   node backfill-request-vote-averages.js --purge-rt-negatives   # also clear fresh RT negatives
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
const PURGE_RT = process.argv.includes('--purge-rt-negatives');

/**
 * The running backend reads tmdb_api_key from the settings table (admin UI),
 * not env — so the settings table is what "the key that actually works" means
 * here, and it is checked FIRST.
 *
 * This ordering is deliberate and the opposite of the older sibling scripts.
 * The production container carries a stale 22-character TMDB_API_KEY in its
 * environment while the settings table holds the real 32-character v3 key;
 * preferring env there makes every TMDB call 401 while the app itself works
 * fine. Env stays as the fallback so CI / fresh DBs with no settings row work.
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

/**
 * Returns movie data, or null when TMDB genuinely has no such id (404).
 * Every other failure THROWS so the caller can count it as an error rather
 * than silently mislabelling it "not found" — an earlier version swallowed a
 * 401 storm and reported 29 clean "not found on TMDB" results.
 * A 401/403 is flagged fatal: the key is wrong, so every remaining row would
 * fail identically and the loop should stop rather than burn the whole list.
 */
async function fetchMovieFromTMDB(tmdbId, apiKey) {
  // Key kept out of any log/error string — see the api_key redaction rule (TMDB rule 2)
  // in backend/src/shared/tmdb/CLAUDE.md.
  const url = `https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${apiKey}`;
  const response = await fetch(url);

  if (!response.ok) {
    if (response.status === 404) {
      console.log(`  ⚠️  Movie not found on TMDB: ${tmdbId}`);
      return null;
    }
    const error = new Error(`TMDB API error: ${response.status} ${response.statusText}`);
    if (response.status === 401 || response.status === 403) {
      error.fatal = true;
    }
    throw error;
  }

  const data = await response.json();
  return {
    vote_average: typeof data.vote_average === 'number' ? data.vote_average : null,
    popularity: typeof data.popularity === 'number' ? data.popularity : null,
    title: data.title || null
  };
}

/** Movie requests whose stored rating is missing or the frozen pre-release 0. */
const UNRATED_PREDICATE = `
  (content_type IS NULL OR content_type = 'movie')
  AND season_number IS NULL
  AND tmdb_id IS NOT NULL
  AND (vote_average IS NULL OR vote_average = 0)
`;

/**
 * Step 1: bulk update from tmdb_cache. Returns the number of rows updated.
 * Only touches rows the cache can actually improve (cached rating > 0).
 */
async function bulkUpdateFromCache() {
  // Deliberately ignores tmdb_cache.expires_at: even a stale cached rating is
  // strictly better than the frozen pre-release 0 being repaired, and step 2
  // re-queries anything the cache can't improve. Do not copy this omission into
  // request-path code — see the tmdb_cache trap in backend/src/features/movies/CLAUDE.md.
  const MATCH = `
      c.tmdb_id = r.tmdb_id
      AND c.media_type = 'movie'
      AND c.vote_average IS NOT NULL
      AND c.vote_average > 0
      AND (r.content_type IS NULL OR r.content_type = 'movie')
      AND r.season_number IS NULL
      AND r.tmdb_id IS NOT NULL
      AND (r.vote_average IS NULL OR r.vote_average = 0)
  `;

  if (DRY_RUN) {
    const preview = await pool.query(`
      SELECT COUNT(*)::int AS n
      FROM requests r
      JOIN tmdb_cache c ON ${MATCH}
    `);
    return preview.rows[0].n;
  }

  // popularity must be updated in the SAME statement. Once vote_average goes
  // non-zero the row stops matching UNRATED_PREDICATE, so step 2 can never
  // revisit it — leaving popularity frozen forever on exactly the rows the
  // free/no-API path repaired.
  const result = await pool.query(`
    UPDATE requests r
    SET vote_average = c.vote_average,
        popularity = COALESCE(c.popularity, r.popularity)
    FROM tmdb_cache c
    WHERE ${MATCH}
  `);
  return result.rowCount;
}

/** Step 2: rows the cache couldn't help with. */
async function findUnratedRows() {
  const result = await pool.query(`
    SELECT id, tmdb_id, title, vote_average
    FROM requests
    WHERE ${UNRATED_PREDICATE}
    ORDER BY requested_at DESC
  `);
  return result.rows;
}

/**
 * Step 3 (opt-in): drop RT cache entries that record a *failed* lookup, so a
 * rating blanked by a transient OMDb error re-resolves now rather than at TTL
 * expiry.
 *
 * Two shapes are targeted, for different reasons:
 *
 *  - `{"__lookupFailed": true}` — written since the cache started recording
 *    provenance. Unambiguously a failure, so freshness is irrelevant and every
 *    such row is safe to drop.
 *  - a bare `null` that is still unexpired — a *legacy* row, written before the
 *    marker existed, where "absent" and "failed" are indistinguishable. Scoped
 *    to unexpired rows only: expired ones already re-fetch on their own, and
 *    dropping the entire ~4.5k-row legacy backlog at once would exceed OMDb's
 *    daily quota and cause the very failures this repairs.
 *
 * Deleting a genuine absence costs one re-fetch, which is why the legacy arm is
 * bounded rather than exhaustive.
 */
async function purgeFreshRtNegatives() {
  const select = `
    FROM api_response_cache
    WHERE cache_type = 'rotten_tomatoes'
      AND (
        response_data @> '{"__lookupFailed": true}'::jsonb
        OR (jsonb_typeof(response_data) = 'null' AND expires_at > now())
      )
  `;
  if (DRY_RUN) {
    const preview = await pool.query(`SELECT COUNT(*)::int AS n ${select}`);
    return preview.rows[0].n;
  }
  const result = await pool.query(`DELETE ${select}`);
  return result.rowCount;
}

async function backfillVoteAverages() {
  console.log(`🚀 Starting request vote_average backfill${DRY_RUN ? ' (DRY RUN)' : ''}...\n`);

  try {
    console.log('📦 Step 1: Bulk update from tmdb_cache');
    const cacheUpdated = await bulkUpdateFromCache();
    console.log(`   ${DRY_RUN ? 'Would update' : 'Updated'}: ${cacheUpdated} row(s)\n`);

    console.log('🌐 Step 2: TMDB API for remaining unrated rows');
    const unrated = await findUnratedRows();
    console.log(`   Found ${unrated.length} row(s) still at 0/NULL\n`);

    let updated = 0;
    let stillZero = 0;
    let notFound = 0;
    let errors = 0;

    if (unrated.length > 0) {
      const resolved = await resolveTmdbApiKey();
      if (!resolved) {
        console.error('❌ TMDB API key not found in settings table or env (TMDB_API_KEY).');
        console.error(`   ${unrated.length} row(s) left unprocessed.`);
        process.exit(1);
      }
      const tmdbApiKey = resolved.key;
      console.log(`   Using TMDB key from ${resolved.source}\n`);

      for (let i = 0; i < unrated.length; i++) {
        const row = unrated[i];
        const progress = `[${i + 1}/${unrated.length}]`;
        console.log(`${progress} ${row.title} (tmdb_id=${row.tmdb_id}, current=${row.vote_average ?? 'NULL'})`);

        try {
          const data = await fetchMovieFromTMDB(row.tmdb_id, tmdbApiKey);
          if (!data) {
            notFound++;
          } else if (!data.vote_average || data.vote_average <= 0) {
            stillZero++;
            console.log('  ↔️  TMDB still has no votes (unreleased) — leaving at 0');
          } else {
            if (!DRY_RUN) {
              await pool.query(
                'UPDATE requests SET vote_average = $1, popularity = COALESCE($2, popularity) WHERE id = $3',
                [data.vote_average, data.popularity, row.id]
              );
            }
            updated++;
            console.log(`  ✅ ${DRY_RUN ? 'Would update' : 'Updated'}: ${row.vote_average ?? 'NULL'} → ${data.vote_average}`);
          }

          if (i < unrated.length - 1) {
            await sleep(RATE_LIMIT_DELAY);
          }
        } catch (error) {
          errors++;
          console.error('  ❌ Error:', error.message);
          if (error.fatal) {
            // Bad credentials — every remaining row fails the same way.
            console.error(`\n🛑 TMDB rejected the API key. Aborting step 2 with ${unrated.length - (i + 1)} row(s) unprocessed.`);
            break;
          }
        }
      }
    }

    let rtPurged = 0;
    if (PURGE_RT) {
      console.log('\n🍅 Step 3: Purge fresh negative Rotten Tomatoes cache entries');
      rtPurged = await purgeFreshRtNegatives();
      console.log(`   ${DRY_RUN ? 'Would delete' : 'Deleted'}: ${rtPurged} entr(ies)`);
      console.log('   (all recorded failures, plus unexpired legacy nulls whose cause is unknown;');
      console.log('    expired legacy nulls already re-fetch on their own and are left alone)');
    }

    console.log('\n📈 Backfill Summary:');
    console.log(`   📦 Bulk-updated from cache: ${cacheUpdated}`);
    console.log(`   ✅ ${DRY_RUN ? 'Would update' : 'Updated'} via TMDB API: ${updated}`);
    console.log(`   ↔️  Genuinely unrated (unreleased): ${stillZero}`);
    console.log(`   ⚠️  Not found on TMDB: ${notFound}`);
    console.log(`   ❌ Errors: ${errors}`);
    if (PURGE_RT) {
      console.log(`   🍅 RT negatives cleared: ${rtPurged}`);
    }
    console.log(`   📊 API rows processed: ${unrated.length}`);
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

backfillVoteAverages()
  .then(() => {
    console.log('\n👋 Goodbye!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n💥 Unhandled error:', error);
    process.exit(1);
  });
