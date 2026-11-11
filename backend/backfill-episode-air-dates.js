/**
 * Backfill episode air dates from TMDB for existing episode requests
 *
 * This script fetches episode air dates from TMDB and updates the episode_air_date
 * column in the requests table for all existing episode requests.
 *
 * Usage: node backfill-episode-air-dates.js
 */

const { Pool } = require('pg');
require('dotenv').config();

// Node.js 18+ has native fetch
const fetch = globalThis.fetch;

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'plex_requests',
  user: process.env.DB_USER || 'plex_user',
  password: process.env.DB_PASSWORD || 'plex_password'
});

// Resolved at startup by resolveTmdbApiKey(). The running backend reads
// tmdb_api_key from the settings table (admin UI), not env, so the settings
// table is checked FIRST and env is only a fallback for CI / fresh DBs.
// This is not cosmetic: the production container carries a stale 22-character
// TMDB_API_KEY in its environment while the settings table holds the real
// 32-character v3 key, so an env-only script 401s on every request there.
let TMDB_API_KEY = null;
const RATE_LIMIT_DELAY = 250; // 250ms between requests (4 requests per second)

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

// Sleep helper
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Fetch episode details from TMDB
 */
async function fetchEpisodeFromTMDB(tmdbId, seasonNumber, episodeNumber) {
  const url = `https://api.themoviedb.org/3/tv/${tmdbId}/season/${seasonNumber}/episode/${episodeNumber}?api_key=${TMDB_API_KEY}`;

  try {
    const response = await fetch(url);
    if (!response.ok) {
      if (response.status === 404) {
        console.log(`⚠️  Episode not found on TMDB: TV ${tmdbId} S${seasonNumber}E${episodeNumber}`);
        return null;
      }
      throw new Error(`TMDB API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    return {
      air_date: data.air_date || null,
      name: data.name || null
    };
  } catch (error) {
    console.error(`❌ Error fetching episode from TMDB: TV ${tmdbId} S${seasonNumber}E${episodeNumber}`, error.message);
    return null;
  }
}

/**
 * Main backfill function
 */
async function backfillEpisodeAirDates() {
  console.log('🚀 Starting episode air date backfill...\n');

  const resolved = await resolveTmdbApiKey();
  if (!resolved) {
    console.error('❌ TMDB API key not found in settings table or env (TMDB_API_KEY).');
    process.exit(1);
  }
  TMDB_API_KEY = resolved.key;
  console.log(`   Using TMDB key from ${resolved.source}\n`);

  try {
    // Fetch all episode requests without air dates or with generic titles
    // Generic titles include: "Episode N", "S01E07", or titles starting with "Episode"
    const query = `
      SELECT
        r.id,
        r.tmdb_id,
        r.season_number,
        r.episode_number,
        r.episode_title,
        r.episode_air_date,
        ts.show_title
      FROM requests r
      INNER JOIN tv_shows ts ON ts.id = r.show_id
      WHERE r.content_type = 'episode'
        AND (
          r.episode_air_date IS NULL 
          OR r.episode_title LIKE 'Episode%'
          OR r.episode_title LIKE 'S%E%'
          OR r.episode_title IS NULL
        )
      ORDER BY r.requested_at DESC
    `;

    const result = await pool.query(query);
    const episodes = result.rows;

    console.log(`📊 Found ${episodes.length} episode requests to update\n`);

    if (episodes.length === 0) {
      console.log('✅ All episode requests are up to date!');
      return;
    }

    let updated = 0;
    let notFound = 0;
    let errors = 0;

    for (let i = 0; i < episodes.length; i++) {
      const episode = episodes[i];
      const progress = `[${i + 1}/${episodes.length}]`;

      console.log(`${progress} Processing: ${episode.show_title} S${episode.season_number}E${episode.episode_number}`);

      try {
        // Fetch episode details from TMDB
        const episodeData = await fetchEpisodeFromTMDB(
          episode.tmdb_id,
          episode.season_number,
          episode.episode_number
        );

        if (episodeData) {
          // Update the database with air date and name
          await pool.query(
            'UPDATE requests SET episode_air_date = $1, episode_title = $2 WHERE id = $3',
            [episodeData.air_date, episodeData.name || episode.episode_title, episode.id]
          );
          console.log(`  ✅ Updated: "${episodeData.name || 'Unknown'}" - ${episodeData.air_date || 'No air date'}`);
          updated++;
        } else {
          console.log(`  ⚠️  No data available from TMDB`);
          notFound++;
        }

        // Rate limiting - wait between requests
        if (i < episodes.length - 1) {
          await sleep(RATE_LIMIT_DELAY);
        }
      } catch (error) {
        console.error(`  ❌ Error processing episode:`, error.message);
        errors++;
      }
    }

    console.log('\n📈 Backfill Summary:');
    console.log(`   ✅ Updated: ${updated}`);
    console.log(`   ⚠️  Not found: ${notFound}`);
    console.log(`   ❌ Errors: ${errors}`);
    console.log(`   📊 Total processed: ${episodes.length}`);
    console.log('\n✨ Backfill complete!');

  } catch (error) {
    console.error('❌ Fatal error during backfill:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

// Run the backfill
backfillEpisodeAirDates()
  .then(() => {
    console.log('\n👋 Goodbye!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n💥 Unhandled error:', error);
    process.exit(1);
  });
