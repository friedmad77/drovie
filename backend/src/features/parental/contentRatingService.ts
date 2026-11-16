import { pool } from '../../shared/database/db';
import { tmdbGet } from '../../shared/tmdb/tmdbClient';
import { extractUSContentRating } from '../../shared/tmdb/contentRating';
import configHelper from '../../shared/utils/configHelper';
import { processWithConcurrencyLimit } from '../../shared/utils/concurrency';
import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('ContentRatings');

/**
 * US age ratings for titles, for kid accounts (PLX-291).
 *
 * Most shelf and search payloads carry no rating, so ratings are looked up
 * per title and kept in `content_ratings` (migration 221): a known rating for
 * 30 days, "TMDB has no US rating" for 7. A failed lookup is not stored and
 * reads as unknown, which a capped account treats as hidden.
 */

export type RatedMediaType = 'movie' | 'tv';

export interface MediaRef {
  mediaType: RatedMediaType;
  tmdbId: number;
}

export const refKey = (ref: MediaRef) => `${ref.mediaType}-${ref.tmdbId}`;

/** At most this many TMDB lookups per call; the rest read as unknown until a later call fills them in. */
const MAX_LOOKUPS_PER_CALL = 80;

async function lookup(ref: MediaRef, apiKey: string): Promise<string | null> {
  if (ref.mediaType === 'movie') {
    const { data } = await tmdbGet(`/movie/${ref.tmdbId}/release_dates`, { params: { api_key: apiKey }, timeout: 5000 });
    return extractUSContentRating(data ?? {}) ?? null;
  }
  const { data } = await tmdbGet(`/tv/${ref.tmdbId}/content_ratings`, { params: { api_key: apiKey }, timeout: 5000 });
  const us = (data?.results ?? []).find((r: { iso_3166_1?: string; rating?: string }) => r.iso_3166_1 === 'US' && r.rating);
  return us?.rating?.trim() || null;
}

/**
 * Ratings for these titles, keyed by `refKey`. A key is missing when the
 * rating is unknown (lookup failed or over the per-call budget); its value is
 * null when TMDB has no US rating.
 */
export async function getContentRatings(refs: MediaRef[]): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  const unique = new Map<string, MediaRef>();
  for (const ref of refs) {
    if (Number.isInteger(ref.tmdbId) && ref.tmdbId > 0) unique.set(refKey(ref), ref);
  }
  if (unique.size === 0) return result;

  const list = [...unique.values()];
  try {
    const { rows } = await pool.query(
      `SELECT media_type, tmdb_id, rating
         FROM content_ratings
        WHERE (media_type, tmdb_id) IN (SELECT * FROM UNNEST($1::text[], $2::int[]))
          AND fetched_at > CURRENT_TIMESTAMP - CASE WHEN rating IS NULL THEN INTERVAL '7 days' ELSE INTERVAL '30 days' END`,
      [list.map(r => r.mediaType), list.map(r => r.tmdbId)],
    );
    for (const row of rows) result.set(`${row.media_type}-${row.tmdb_id}`, row.rating);
  } catch (error) {
    logger.warn('Could not read cached content ratings:', error);
  }

  const missing = list.filter(r => !result.has(refKey(r))).slice(0, MAX_LOOKUPS_PER_CALL);
  if (missing.length === 0) return result;

  const apiKey = await configHelper.getTmdbApiKey();
  if (!apiKey) return result;

  const fetched = await processWithConcurrencyLimit(
    missing,
    async (ref) => {
      try {
        return { ref, rating: await lookup(ref, apiKey), ok: true as const };
      } catch (error) {
        logger.debug(`Content rating lookup failed for ${refKey(ref)}: ${(error as Error).message}`);
        return { ref, rating: null, ok: false as const };
      }
    },
    { concurrency: 5, retries: 0, delayBetweenBatches: 0 },
  );

  const found = fetched.filter(f => f.ok);
  for (const f of found) result.set(refKey(f.ref), f.rating);
  if (found.length > 0) {
    try {
      await pool.query(
        `INSERT INTO content_ratings (media_type, tmdb_id, rating, fetched_at)
         SELECT * , CURRENT_TIMESTAMP FROM UNNEST($1::text[], $2::int[], $3::text[])
         ON CONFLICT (media_type, tmdb_id) DO UPDATE SET rating = EXCLUDED.rating, fetched_at = EXCLUDED.fetched_at`,
        [found.map(f => f.ref.mediaType), found.map(f => f.ref.tmdbId), found.map(f => f.rating)],
      );
    } catch (error) {
      logger.warn('Could not cache content ratings:', error);
    }
  }
  return result;
}

/** One title's rating; undefined when unknown. */
export async function getContentRating(ref: MediaRef): Promise<string | null | undefined> {
  const ratings = await getContentRatings([ref]);
  const key = refKey(ref);
  return ratings.has(key) ? ratings.get(key) : undefined;
}
