import { createServiceLogger } from '../../../utils/logger';
import { toIsoDateString } from '../../../shared/utils/dateUtils';

const logger = createServiceLogger('PlexEpisodeSyncLookup');

/** Minimal pg surface so callers can pass either a Pool or a PoolClient. */
type Queryable = { query: (text: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> };

export interface EpisodeAvailabilityResult {
  isAvailable: boolean;
  ratingKey?: string;
  libraryKey?: string;
  /** True when the lookup could not produce an answer (database error, or no
   * show tmdb id to match on). `isAvailable: false` then carries no
   * information — persisting it as `plex_available = false` re-arms the
   * notification guard in `updateRequestToAvailable` and produces a duplicate
   * push + email on the next scheduler tick. Mirrors `probeFailed` on
   * `plexSearchService.getMovieAvailabilityWithRatingKey`. */
  probeFailed: boolean;
}

/**
 * SQL that matches a requested episode to a synced Plex episode, shared by
 * the per-request lookup below and the bulk `tvRequestReconciler`.
 *
 * A row of `plex_tv_episodes` (alias `pe`) matches when it has the request's
 * season and episode number, or when it is the show's only episode that
 * aired on the request's TMDB air date. The date arm is what finds anime and
 * renumbered shows, where Plex's numbering (often TVDB's) differs from
 * TMDB's. "Only" counts distinct (season, episode) pairs, so a double-episode
 * premiere never matches by date. Order by `rank` and take the first row:
 * a date match wins over a number match pointing at a different episode.
 *
 * The number arm is kept as it was, so an episode that already matched still
 * does; it can still pick the wrong episode of an anime whose numbering
 * differs, which the date arm alone cannot rule out.
 */
export function plexEpisodeMatchSql(expr: { showRatingKey: string; season: string; episode: string; airDate: string }): {
  where: string;
  rank: string;
} {
  const { showRatingKey, season, episode, airDate } = expr;
  return {
    where: `pe.show_rating_key = ${showRatingKey}
      AND pe.is_active = true
      AND (
        (pe.season_number = ${season} AND pe.episode_number = ${episode})
        OR (
          ${airDate} IS NOT NULL
          AND pe.air_date = ${airDate}
          AND (
            SELECT COUNT(DISTINCT (same_day.season_number, same_day.episode_number))
              FROM plex_tv_episodes same_day
             WHERE same_day.show_rating_key = ${showRatingKey}
               AND same_day.is_active = true
               AND same_day.air_date = ${airDate}
          ) = 1
        )
      )`,
    rank: `CASE WHEN ${airDate} IS NOT NULL AND pe.air_date = ${airDate} THEN 0 ELSE 1 END`,
  };
}

/**
 * Resolve TV episode availability from the synced Plex tables by
 * (show tmdb id + season + episode, or air date; see `plexEpisodeMatchSql`), the TV analog of the movie sync-DB
 * match (`AvailabilityCheckService.checkMovieInSyncDatabase`).
 *
 * This is authoritative and title-independent: `PlexSync` keeps
 * `plex_tv_shows` / `plex_tv_episodes` current, so a hit means the episode
 * is on the server and a miss means it isn't — no live Plex title search
 * (which breaks when the Plex title diverges from the TMDB title, e.g.
 * "Schitt$ Creek" vs "Schitt's Creek"). O(1) per episode, no live-Plex call.
 *
 * Returns `pe.plex_rating_key` as `ratingKey` and `pe.show_rating_key` as
 * `libraryKey` to satisfy the existing `updatePlexAvailability(...)` contract.
 */
export async function resolveEpisodeAvailabilityByTmdbId(
  pool: Queryable,
  showTmdbId: number,
  seasonNumber: number,
  episodeNumber: number,
  /** TMDB air date of the request ("YYYY-MM-DD" or a pg Date), when known. */
  airDate?: string | Date | null
): Promise<EpisodeAvailabilityResult> {
  // Guard: no show tmdb id means we cannot do an id-based match. Callers
  // fall back to the title-based path in that (today never) case.
  if (!showTmdbId) {
    return { isAvailable: false, probeFailed: true };
  }

  try {
    const match = plexEpisodeMatchSql({ showRatingKey: 'ps.plex_rating_key', season: '$2', episode: '$3', airDate: '$4::date' });
    const result = await pool.query(
      `SELECT pe.plex_rating_key, pe.show_rating_key
       FROM plex_tv_shows ps
       JOIN plex_tv_episodes pe ON ${match.where}
       WHERE ps.tmdb_id = $1
         AND ps.is_active = true
       ORDER BY ${match.rank}
       LIMIT 1`,
      [showTmdbId, seasonNumber, episodeNumber, toIsoDateString(airDate) ?? null]
    );

    if (result.rows.length === 0) {
      logger.serviceDebug?.(
        'plex',
        `Episode not in sync DB: tmdb=${showTmdbId} S${seasonNumber}E${episodeNumber}`
      );
      // An authoritative miss: the sync tables answered and have no active row
      // for this episode.
      return { isAvailable: false, probeFailed: false };
    }

    const row = result.rows[0];
    return {
      isAvailable: true,
      ratingKey: row.plex_rating_key as string,
      libraryKey: row.show_rating_key as string,
      probeFailed: false,
    };
  } catch (error) {
    logger.error(
      `Error resolving episode availability for tmdb=${showTmdbId} S${seasonNumber}E${episodeNumber}:`,
      error
    );
    return { isAvailable: false, probeFailed: true };
  }
}

