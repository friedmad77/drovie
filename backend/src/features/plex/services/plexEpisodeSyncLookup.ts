import { createServiceLogger } from '../../../utils/logger';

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
 * Resolve TV episode availability from the synced Plex tables by
 * (show tmdb id + season + episode), the TV analog of the movie sync-DB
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
  episodeNumber: number
): Promise<EpisodeAvailabilityResult> {
  // Guard: no show tmdb id means we cannot do an id-based match. Callers
  // fall back to the title-based path in that (today never) case.
  if (!showTmdbId) {
    return { isAvailable: false, probeFailed: true };
  }

  try {
    const result = await pool.query(
      `SELECT pe.plex_rating_key, pe.show_rating_key
       FROM plex_tv_shows ps
       JOIN plex_tv_episodes pe
         ON pe.show_rating_key = ps.plex_rating_key
       WHERE ps.tmdb_id = $1
         AND pe.season_number = $2
         AND pe.episode_number = $3
         AND pe.is_active = true
         AND ps.is_active = true
       LIMIT 1`,
      [showTmdbId, seasonNumber, episodeNumber]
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
