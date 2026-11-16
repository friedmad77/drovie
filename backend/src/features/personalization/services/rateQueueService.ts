// "Sharpen your picks" rate queue (PLX-337).
//
// Titles the user has watched on Plex (an implicit `watched` signal from the
// history warmup or the Plex webhook) but never rated with an explicit thumb.
// A thumb on something they've actually seen is the strongest signal the
// taste vector gets, so the web For You page offers these one tap each.

import { pool } from '../../../shared/database/db';
import tasteProfileBuilder from './tasteProfileBuilder';
import tmdbCacheService from '../../movies/services/tmdbCacheService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Personalization-RateQueue');

export const RATE_QUEUE_DEFAULT_LIMIT = 12;
export const RATE_QUEUE_MAX_LIMIT = 30;

export interface RateQueueItem {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  year: number | null;
  posterPath: string | null;
}

export interface RateQueueResponse {
  items: RateQueueItem[];
}

interface QueueRow {
  tmdb_id: number;
  media_type: 'movie' | 'tv';
}

class RateQueueService {
  /**
   * Most recently watched first. Over-fetches, because a title with no cached
   * metadata is dropped rather than shown untitled, and drops `excluded`
   * keys (`${mediaType}:${tmdbId}`) the client has already skipped.
   */
  async getQueue(
    userId: number,
    limit: number = RATE_QUEUE_DEFAULT_LIMIT,
    excluded: ReadonlySet<string> = new Set(),
  ): Promise<RateQueueResponse> {
    const capped = Math.max(1, Math.min(limit, RATE_QUEUE_MAX_LIMIT));
    const result = await pool.query<QueueRow>(
      `SELECT w.tmdb_id, w.media_type
         FROM taste_signals w
        WHERE w.user_id = $1
          AND w.kind = 'watched'
          AND w.media_type IN ('movie', 'tv')
          AND NOT EXISTS (
            SELECT 1 FROM taste_signals e
             WHERE e.user_id = w.user_id
               AND e.tmdb_id = w.tmdb_id
               AND e.media_type = w.media_type
               AND e.kind IN ('like', 'dislike')
          )
        GROUP BY w.tmdb_id, w.media_type
        ORDER BY MAX(w.occurred_at) DESC
        LIMIT $2`,
      [userId, (capped + excluded.size) * 2],
    );

    const keys = result.rows
      .filter(r => !excluded.has(`${r.media_type}:${r.tmdb_id}`))
      .map(r => ({ tmdbId: Number(r.tmdb_id), mediaType: r.media_type }));
    const resolved = await this.resolve(keys);

    const items: RateQueueItem[] = [];
    for (const key of keys) {
      const item = resolved.get(`${key.mediaType}:${key.tmdbId}`);
      // A card with no poster is a grey box with a title; skip it.
      if (!item || !item.posterPath) continue;
      items.push(item);
      if (items.length >= capped) break;
    }
    return { items };
  }

  /**
   * Title, year and poster for each key. The detail-page caches the taste
   * profile reads (`resolveTitles`) only hold titles someone has opened, and
   * most old Plex watches never were (PLX-341: 23 of Dave's 24 queue
   * candidates had no row, so the shelf hid). Misses fall back to
   * `tmdb_cache`, fetching from TMDB and caching on a miss there too. A
   * TMDB failure just drops the title for this request.
   */
  private async resolve(keys: { tmdbId: number; mediaType: 'movie' | 'tv' }[]): Promise<Map<string, RateQueueItem>> {
    const out = new Map<string, RateQueueItem>();
    if (keys.length === 0) return out;

    const refs = await tasteProfileBuilder.resolveTitles(keys);
    const missing: typeof keys = [];
    for (const key of keys) {
      const ref = refs.get(`${key.mediaType}:${key.tmdbId}`);
      if (ref && ref.posterPath) {
        out.set(`${key.mediaType}:${key.tmdbId}`, {
          tmdbId: ref.tmdbId,
          mediaType: ref.mediaType,
          title: ref.title,
          year: ref.year,
          posterPath: ref.posterPath,
        });
      } else {
        missing.push(key);
      }
    }
    if (missing.length === 0) return out;

    try {
      const { cached } = await tmdbCacheService.getOrFetchItems(
        missing.map(k => ({ tmdb_id: k.tmdbId, media_type: k.mediaType })),
      );
      for (const k of missing) {
        const hit = cached.get(`${k.mediaType}_${k.tmdbId}`);
        if (!hit || !hit.title || !hit.poster_path) continue;
        const year = releaseYear(hit.release_date);
        out.set(`${k.mediaType}:${k.tmdbId}`, {
          tmdbId: k.tmdbId,
          mediaType: k.mediaType,
          title: hit.title,
          year,
          posterPath: hit.poster_path,
        });
      }
    } catch (error) {
      logger.warn('TMDB fallback for rate queue titles failed:', error);
    }
    return out;
  }
}

/**
 * `tmdb_cache.release_date` is a Postgres `date`, which node-postgres hands
 * back as a JS Date at local midnight (so read it in local time); a fresh
 * TMDB fetch gives an ISO string. Calling
 * `.slice` on the Date threw and dropped every fallback title (PLX-344).
 */
export function releaseYear(value: string | Date | null | undefined): number | null {
  if (!value) return null;
  const year = value instanceof Date ? value.getFullYear() : parseInt(String(value).slice(0, 4), 10);
  return Number.isFinite(year) ? year : null;
}

export default new RateQueueService();
