import { createServiceLogger } from '../../../utils/logger';
import { plexEpisodeMatchSql } from '../../plex/services/plexEpisodeSyncLookup';

const logger = createServiceLogger('TVRequestReconciler');

/** Minimal pg surface so callers can pass a Pool or PoolClient. */
type Queryable = { query: (text: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> };

/** The episode request shape passed to the availability updater. Matches the
 * required fields of AvailabilityCheckService's RequestRow. */
interface ReconciledEpisodeRequest {
  id: string;
  tmdb_id: number;
  title: string;
  status: string;
  content_type: 'episode';
  season_number?: number;
  episode_number?: number;
  show_title?: string;
}

/** The subset of AvailabilityCheckService used here — flips a request to
 * 'available' and fires TV-aware notifications + SSE + cache busting. */
interface RequestAvailabilityUpdater {
  updateRequestToAvailable: (
    request: ReconciledEpisodeRequest,
    context: string,
    options?: { plexMovieKey?: string; plexLibraryKey?: string }
  ) => Promise<void>;
}

/**
 * Given a Plex `library.new` metadata payload, return the ratingKey to sync and
 * match against. For TV the event fires at episode/season/show level; climb to
 * the owning SHOW ratingKey so syncSingleItem('show') populates plex_tv_shows +
 * plex_tv_episodes (a /children fetch on an episode/season ratingKey yields no
 * episodes). Movies and show-level events sync their own ratingKey.
 */
export function resolveSyncRatingKeyForEvent(metadata: {
  type?: string;
  ratingKey?: string;
  parentRatingKey?: string;
  grandparentRatingKey?: string;
}): string | undefined {
  if (!metadata?.ratingKey) return undefined;
  if (metadata.type === 'episode' && metadata.grandparentRatingKey) {
    return metadata.grandparentRatingKey;
  }
  if (metadata.type === 'season' && metadata.parentRatingKey) {
    return metadata.parentRatingKey;
  }
  return metadata.ratingKey;
}

/**
 * Resolve the owning show's TMDB id from a Plex `library.new` ratingKey.
 *
 * The event ratingKey can be a show, season, or episode. We only sync shows
 * and episodes, so:
 *   1. Try `plex_tv_shows` directly (ratingKey is a show).
 *   2. Fall back to `plex_tv_episodes` → owning show (ratingKey is an episode).
 * Season ratingKeys aren't stored; those resolve via the show/episode rows that
 * the same sync surfaces, or are covered by the scheduler backstop (WS1).
 */
export async function resolveShowTmdbIdFromRatingKey(
  pool: Queryable,
  ratingKey: string
): Promise<number | null> {
  try {
    const showResult = await pool.query(
      'SELECT tmdb_id FROM plex_tv_shows WHERE plex_rating_key = $1 AND tmdb_id IS NOT NULL AND is_active = true LIMIT 1',
      [ratingKey]
    );
    if (showResult.rows.length > 0) {
      return Number(showResult.rows[0].tmdb_id);
    }

    const episodeResult = await pool.query(
      `SELECT ps.tmdb_id
       FROM plex_tv_episodes pe
       JOIN plex_tv_shows ps ON ps.plex_rating_key = pe.show_rating_key
       WHERE pe.plex_rating_key = $1
         AND ps.tmdb_id IS NOT NULL
         AND pe.is_active = true
         AND ps.is_active = true
       LIMIT 1`,
      [ratingKey]
    );
    if (episodeResult.rows.length > 0) {
      return Number(episodeResult.rows[0].tmdb_id);
    }

    return null;
  } catch (error) {
    logger.error(`Error resolving show tmdb id from ratingKey ${ratingKey}:`, error);
    return null;
  }
}

/**
 * For a given show TMDB id, flip every matchable episode request whose
 * episode now exists active in `plex_tv_episodes` (same season and episode,
 * or the only episode aired on the request's air date; see
 * `plexEpisodeMatchSql`) to 'available'.
 *
 * Mirrors the movie webhook path but matches by id (show tmdb + s/e) rather
 * than title, so it is robust to Plex/TMDB title mismatches. Naturally covers
 * both single-episode and season-pack adds (a pack scan surfaces many episodes;
 * each matching request flips).
 *
 * @returns the number of requests transitioned to 'available'.
 */
export async function reconcileEpisodeRequestsForShow(
  pool: Queryable,
  availabilityCheckService: RequestAvailabilityUpdater,
  showTmdbId: number,
  matchableStatuses: string[],
  context: string
): Promise<number> {
  if (!showTmdbId) {
    return 0;
  }

  const match = plexEpisodeMatchSql({
    showRatingKey: 'ps.plex_rating_key',
    season: 'r.season_number',
    episode: 'r.episode_number',
    airDate: 'r.episode_air_date',
  });
  const result = await pool.query(
    `SELECT DISTINCT ON (r.id)
            r.id, r.title, r.status, r.tmdb_id, r.content_type, r.user_id,
            r.season_number, r.episode_number, tv.show_title,
            pe.plex_rating_key, ps.plex_rating_key AS show_rating_key
     FROM requests r
     JOIN tv_shows tv ON r.show_id = tv.id
     JOIN plex_tv_shows ps ON ps.tmdb_id = tv.tmdb_id AND ps.is_active = true
     JOIN LATERAL (
       SELECT pe.plex_rating_key
         FROM plex_tv_episodes pe
        WHERE ${match.where}
        ORDER BY ${match.rank}
        LIMIT 1
     ) pe ON true
     WHERE r.content_type = 'episode'
       AND (
         r.status = ANY($1)
         OR (r.status = 'available' AND r.plex_available = false)
       )
       AND r.archived_at IS NULL
       AND tv.tmdb_id = $2
     ORDER BY r.id`,
    [matchableStatuses, showTmdbId]
  );

  if (result.rows.length === 0) {
    logger.debug(`No matchable episode requests now available for show tmdb ${showTmdbId}`);
    return 0;
  }

  logger.info(
    `Found ${result.rows.length} episode request(s) now available on Plex for show tmdb ${showTmdbId}`
  );

  let updatedCount = 0;
  for (const row of result.rows) {
    const request: ReconciledEpisodeRequest = {
      id: String(row.id),
      tmdb_id: Number(row.tmdb_id),
      title: (row.show_title as string) || (row.title as string),
      status: row.status as string,
      content_type: 'episode',
      season_number: row.season_number as number | undefined,
      episode_number: row.episode_number as number | undefined,
      show_title: row.show_title as string | undefined,
    };
    try {
      await availabilityCheckService.updateRequestToAvailable(request, context, {
        plexMovieKey: row.plex_rating_key as string,
        plexLibraryKey: row.show_rating_key as string,
      });
      updatedCount++;
    } catch (error) {
      logger.error(`Failed to flip episode request ${request.id} to available:`, error);
    }
  }

  return updatedCount;
}
