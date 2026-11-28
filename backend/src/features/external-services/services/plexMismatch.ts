/**
 * "Downloaded, but Plex indexed it as a different movie."
 *
 * The sharper sibling of `plexMissing.ts`. Runner (2026, TMDB 1377237) landed
 * on Plex identified as "The Runner" (2026, TMDB 1386315), a different film.
 * Every availability probe matches by TMDB id, so it correctly never matched,
 * and with put.io parked in SEEDING nothing else ends the request: it sat on
 * "Waiting to start the library download" while the real fix was one Fix Match
 * click in Plex. `plexMissing` would only have said "Not found on Plex", and
 * only after two hours.
 *
 * Rule: a movie request that put.io finished and Plex hasn't confirmed, plus an
 * active `plex_movies` row first synced since the download finished (10-minute
 * slack) with the same normalized title, a year within one, and a KNOWN,
 * DIFFERENT TMDB id. Deliberately strict: a false "wrong match" alarm is worse
 * than falling back to the two-hour `plexMissing` flag. Once the match is fixed
 * in Plex the row's TMDB id equals the request's and the flag clears itself.
 *
 * Two traps this avoids:
 * - A NULL `tmdb_id` is not evidence of a wrong match. The sync's fallback
 *   path stores a correctly matched movie with no id when its detail fetch
 *   fails, so treating NULL as "different" would alarm on a good download.
 * - The time gate uses `created_at`, not `added_at`. Both are naive, but
 *   `added_at` is written from Node (its local wall clock, i.e. the app's TZ),
 *   while `putio_transfer_completed_at` and `created_at` are written by
 *   Postgres in the DB session's zone. With the app on TZ=America/New_York and
 *   the DB on UTC, an `added_at` comparison silently never matched.
 *
 * Known limit: two in-flight requests with the same normalized title ("Runner"
 * and "The Runner") can flag each other once one lands; the data can't tell
 * them apart.
 */

export interface PlexMismatch {
  title: string;
  year: number | null;
  tmdbId: number | null;
}

/** Lower-case, drop a leading article, then everything but letters and digits. */
const normalizedTitleSql = (expr: string): string =>
  `regexp_replace(regexp_replace(lower(${expr}), '^(the|a|an)\\s+', ''), '[^[:alnum:]]+', '', 'g')`;

/**
 * A `LEFT JOIN LATERAL` clause over the `requests` row aliased `alias`, adding
 * `mismatch_title`, `mismatch_year` and `mismatch_tmdb_id` under `joinAlias`.
 * All three are NULL when the row is not a mismatch, so it never drops rows.
 */
export const plexMismatchJoinSql = (alias = 'r', joinAlias = 'pmm'): string => `
  LEFT JOIN LATERAL (
    SELECT pm.title AS mismatch_title, pm.year AS mismatch_year, pm.tmdb_id AS mismatch_tmdb_id
    FROM plex_movies pm
    WHERE (${alias}.content_type IS NULL OR ${alias}.content_type = 'movie')
      AND ${alias}.putio_transfer_completed_at IS NOT NULL
      AND (
        ${alias}.status IN ('acquiring', 'approved')
        OR (${alias}.status = 'available' AND ${alias}.plex_available IS NOT TRUE)
      )
      AND pm.is_active
      AND pm.created_at >= ${alias}.putio_transfer_completed_at - INTERVAL '10 minutes'
      AND abs(pm.year - ${alias}.year) <= 1
      AND pm.tmdb_id IS NOT NULL
      AND pm.tmdb_id <> ${alias}.tmdb_id
      AND ${normalizedTitleSql('pm.title')} = ${normalizedTitleSql(`${alias}.title`)}
    ORDER BY pm.created_at DESC
    LIMIT 1
  ) ${joinAlias} ON true`;

/** Reads the columns `plexMismatchJoinSql` adds; null when nothing matched. */
export function toPlexMismatch(row: {
  mismatch_title?: string | null;
  mismatch_year?: number | null;
  mismatch_tmdb_id?: number | null;
}): PlexMismatch | null {
  if (row.mismatch_title == null) return null;
  return {
    title: row.mismatch_title,
    year: row.mismatch_year ?? null,
    tmdbId: row.mismatch_tmdb_id ?? null,
  };
}
