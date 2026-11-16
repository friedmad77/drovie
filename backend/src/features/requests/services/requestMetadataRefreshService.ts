/**
 * Refreshes the TMDB/RT metadata snapshots stored on `requests`.
 *
 * `POST /api/requests` copies TMDB fields off the client-supplied payload at
 * insert time and nothing ever rewrites them (see the requests-snapshot trap in
 * backend/src/features/requests/CLAUDE.md). That has shipped as a user-visible bug three times —
 * synthesized `release_date`, episode air dates, and `vote_average` frozen at
 * the genuine pre-release `0` — each repaired by writing yet another one-shot
 * `backfill-*.js`.
 *
 * This is the standing version of those scripts: a cheap periodic UPDATE that
 * pulls from caches the app already maintains. No external API calls, so it can
 * run often and costs nothing against the TMDB/OMDb quotas.
 *
 * Enrichment cannot replace this. It repairs only the browser, lazily, and only
 * for fields the client's merge happens to override — while approval/rejection
 * emails and put.io deletion scoring read the stored columns directly.
 *
 * ## Which columns, and why not the others
 *
 * Refreshed: `vote_average`, `popularity`, `release_date`, and the two
 * `rotten_tomatoes_*` scores. These are unambiguous scalars whose staleness has
 * caused real bugs.
 *
 * Deliberately NOT refreshed:
 *  - `poster_path` / `backdrop_path` — these may hold a Plex-sourced or
 *    proxy-rewritten URL rather than a bare TMDB path, so blindly copying the
 *    TMDB value risks breaking images. Artwork has its own resolution chain.
 *  - `title` / `overview` — cosmetic drift only, and overwriting a title users
 *    recognise is worse than leaving it.
 *  - `content_rating` / `genre_ids` — not among `tmdb_cache`'s flattened
 *    columns, so they would need a `tmdb_response` dig; no observed drift.
 */

import { Pool } from 'pg';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('RequestMetadataRefresh');

export interface RefreshCounts {
  tmdbRowsUpdated: number;
  rottenTomatoesRowsUpdated: number;
}

/**
 * Copy fresh TMDB scalars onto movie requests.
 *
 * Only touches a row when the cache holds a usable value that actually differs,
 * so the statement is a no-op once converged and safe to run on a short
 * interval.
 *
 * `vote_average` guards on `> 0` rather than `IS NOT NULL`: TMDB reports 0 for a
 * film with no votes yet, and overwriting a real rating with 0 because the cache
 * entry predates release would recreate the exact bug this repairs.
 *
 * ## Why the ROUND is load-bearing
 *
 * `requests.vote_average` is `NUMERIC(3,1)` but `tmdb_cache.vote_average` is
 * `NUMERIC(4,2)`. Assigning `7.23` silently stores `7.2`, so comparing the
 * *stored* value against the *raw* cache value leaves the row permanently
 * "different" and it is rewritten on every tick, forever — defeating the
 * convergence this whole design depends on. About 72% of cached ratings carry a
 * hundredths digit, so that is the common case. Rounding on BOTH sides is what
 * makes the statement idempotent. If you extend this to another column, check
 * the two scales first.
 *
 * `tmdb_cache.expires_at` is intentionally ignored — a stale cached value still
 * beats a snapshot frozen at request time, and the entry refreshes on its own
 * next read.
 */
export async function refreshTmdbColumns(pool: Pool): Promise<number> {
  const result = await pool.query(`
    UPDATE requests r
    SET vote_average = COALESCE(NULLIF(ROUND(c.vote_average, 1), 0), r.vote_average),
        popularity   = COALESCE(c.popularity, r.popularity),
        release_date = COALESCE(c.release_date, r.release_date)
    FROM tmdb_cache c
    WHERE c.tmdb_id = r.tmdb_id
      AND c.media_type = 'movie'
      AND (r.content_type IS NULL OR r.content_type = 'movie')
      AND r.season_number IS NULL
      AND r.tmdb_id IS NOT NULL
      AND (
        (c.vote_average IS NOT NULL AND ROUND(c.vote_average, 1) <> 0
           AND r.vote_average IS DISTINCT FROM ROUND(c.vote_average, 1))
        OR (c.popularity IS NOT NULL AND r.popularity IS DISTINCT FROM c.popularity)
        OR (c.release_date IS NOT NULL AND r.release_date IS DISTINCT FROM c.release_date)
      )
  `);
  return result.rowCount ?? 0;
}

/**
 * Copy cached Rotten Tomatoes scores onto movie requests.
 *
 * `requests.rotten_tomatoes_critics` is the same kind of frozen snapshot: if the
 * RT lookup was unresolved when the user clicked Request, the column stays NULL
 * forever — including for put.io deletion scoring, which consults `requests`
 * ahead of the caches.
 *
 * The cache stores three shapes (see rottenTomatoesService): a score object,
 * `null` for a genuine absence, and `{"__lookupFailed": true}` for a failed
 * lookup. Only the score object is read here. The explicit marker guard is
 * belt-and-braces — `->>` on the marker yields NULL, so it would be filtered
 * anyway — and note it *degrades safely* rather than surviving a change to the
 * marker's shape: a renamed marker stops being excluded here, but its lack of
 * score fields still keeps it out of the result.
 *
 * Scores are cast through a digit check rather than a bare `::int`. Postgres has
 * no try-cast, so one malformed row would abort the whole statement — and since
 * the caller swallows the error, the RT refresh would then silently no-op
 * forever. Current writers can only emit `parseInt` output, so this is a guard
 * against a future writer, not a present bug.
 */
export async function refreshRottenTomatoesColumns(pool: Pool): Promise<number> {
  // Safe integer extraction: NULL unless the value is all digits.
  const score = (key: string) =>
    `CASE WHEN a.response_data->>'${key}' ~ '^[0-9]+$'
          THEN (a.response_data->>'${key}')::int END`;

  const result = await pool.query(`
    UPDATE requests r
    SET rotten_tomatoes_critics  = COALESCE(${score('critics_score')},  r.rotten_tomatoes_critics),
        rotten_tomatoes_audience = COALESCE(${score('audience_score')}, r.rotten_tomatoes_audience)
    FROM api_response_cache a
    WHERE a.cache_type = 'rotten_tomatoes'
      AND a.cache_key = 'rotten_tomatoes_' || r.imdb_id
      AND jsonb_typeof(a.response_data) = 'object'
      AND NOT (a.response_data @> '{"__lookupFailed": true}'::jsonb)
      AND r.imdb_id IS NOT NULL
      AND r.imdb_id <> ''
      AND (r.content_type IS NULL OR r.content_type = 'movie')
      AND r.season_number IS NULL
      AND (
        (${score('critics_score')} IS NOT NULL
           AND r.rotten_tomatoes_critics IS DISTINCT FROM ${score('critics_score')})
        OR (${score('audience_score')} IS NOT NULL
           AND r.rotten_tomatoes_audience IS DISTINCT FROM ${score('audience_score')})
      )
  `);
  return result.rowCount ?? 0;
}

/**
 * Run both refreshes. Each is independent: one failing must not prevent the
 * other, since a partial refresh is strictly better than none.
 */
export async function refreshRequestMetadata(pool: Pool): Promise<RefreshCounts> {
  const counts: RefreshCounts = { tmdbRowsUpdated: 0, rottenTomatoesRowsUpdated: 0 };

  try {
    counts.tmdbRowsUpdated = await refreshTmdbColumns(pool);
  } catch (error) {
    logger.error('Failed to refresh TMDB columns on requests:', error);
  }

  try {
    counts.rottenTomatoesRowsUpdated = await refreshRottenTomatoesColumns(pool);
  } catch (error) {
    logger.error('Failed to refresh Rotten Tomatoes columns on requests:', error);
  }

  if (counts.tmdbRowsUpdated > 0 || counts.rottenTomatoesRowsUpdated > 0) {
    logger.info(
      `Refreshed request metadata: ${counts.tmdbRowsUpdated} TMDB row(s), ` +
      `${counts.rottenTomatoesRowsUpdated} Rotten Tomatoes row(s)`
    );
  } else {
    logger.debug('Request metadata already up to date');
  }

  return counts;
}
