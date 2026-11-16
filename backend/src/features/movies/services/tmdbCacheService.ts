/**
 * TMDB Cache Service
 *
 * Provides caching for individual TMDB movie and TV show responses.
 * Supports batch operations for efficient list item loading.
 *
 * Pattern follows tvShowCacheService for consistency.
 */

import { tmdbGet, isRateLimitError } from '../../../shared/tmdb/tmdbClient';
import { pool } from '../../../shared/database/db';
import settingsService from '../../admin/services/settingsService';
import { createServiceLogger } from '../../../utils/logger';
import { processWithConcurrencyLimit } from '../../../shared/utils/concurrency';

const logger = createServiceLogger('TMDBCache');

// ============================================================================
// Types
// ============================================================================

export type MediaType = 'movie' | 'tv';

export interface TMDBCacheItem {
  id: number;
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  original_title?: string;
  overview?: string;
  poster_path?: string;
  backdrop_path?: string;
  /** A string from a fresh TMDB fetch, a Date when read back from `tmdb_cache` (a `date` column). */
  release_date?: string | Date;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  genre_ids?: number[];
  tmdb_response: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
  expires_at: Date;
}

export interface TMDBCacheQuery {
  tmdb_id: number;
  media_type: MediaType;
}

export interface TMDBBatchResult {
  /** Map of cached items, keyed by `${media_type}_${tmdb_id}` */
  cached: Map<string, TMDBCacheItem>;
  /** Queries that were not found in cache */
  missing: TMDBCacheQuery[];
}

export interface TMDBCacheStats {
  total: number;
  expired: number;
  movies: number;
  tvShows: number;
  oldestEntry: Date | null;
  newestEntry: Date | null;
}

export interface GetOrFetchOptions {
  /** Maximum concurrent TMDB API requests (default: 5) */
  concurrency?: number;
  /** Force refresh from TMDB even if cached (default: false) */
  forceRefresh?: boolean;
  /** Delay between batches in ms (default: 50) */
  delayBetweenBatches?: number;
}

export interface GetOrFetchResult {
  /** Items found in cache or successfully fetched from TMDB, keyed by `${media_type}_${tmdb_id}` */
  cached: Map<string, TMDBCacheItem>;
  /**
   * Cache keys for items that TMDB definitively reported as missing (HTTP 404).
   * Safe for callers to add to blocked_media. Transient failures (429, 5xx, timeouts,
   * network errors) are NOT included here — those items are simply absent from `cached`
   * and should be retried on the next request, never permanently blocked.
   */
  notFound: Set<string>;
}

// ============================================================================
// Errors
// ============================================================================

/**
 * Thrown by `fetchFromTMDB` when TMDB returns a status code that indicates a
 * permanent, non-retriable problem (revoked/invalid API key, region/IP block,
 * malformed request). The retry loop in `getOrFetchItems` detects this type
 * and stops retrying immediately, so we don't waste 3× retries × N items
 * pounding TMDB while a config issue is real.
 */
class TMDBFatalError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'TMDBFatalError';
  }
}

// ============================================================================
// Service Implementation
// ============================================================================

class TMDBCacheService {
  /**
   * In-flight request deduplication map
   * Prevents duplicate TMDB API calls when multiple requests for the same item arrive simultaneously
   * Key: `${mediaType}_${tmdbId}`, Value: Promise resolving to the TMDB response
   */
  private inFlightRequests: Map<string, Promise<Record<string, unknown> | null>> = new Map();

  /**
   * Generate cache key from TMDB ID and media type
   */
  private generateCacheKey(tmdbId: number, mediaType: MediaType): string {
    return `${mediaType}_${tmdbId}`;
  }

  /**
   * Get cache duration from settings (in milliseconds)
   */
  private async getCacheDuration(): Promise<number> {
    try {
      const setting = await settingsService.getSetting('cache_movie_data_hours');
      const hours = parseInt(setting?.value || '24', 10);
      return hours * 60 * 60 * 1000; // Convert hours to milliseconds
    } catch (error) {
      logger.warn('Failed to get cache duration setting, using default 24 hours:', error);
      return 24 * 60 * 60 * 1000; // Default 24 hours in milliseconds
    }
  }

  /**
   * Get TMDB API key from settings
   */
  private async getTMDBApiKey(): Promise<string | null> {
    try {
      const setting = await settingsService.getSetting('tmdb_api_key');
      return setting?.value || null;
    } catch (error) {
      logger.error('Failed to get TMDB API key:', error);
      return null;
    }
  }

  /**
   * Fetch a single item from TMDB API with request deduplication.
   *
   * Returns:
   * - `Record<string, unknown>` when TMDB returned the item
   * - `null` when TMDB definitively reported the item as missing (HTTP 404)
   *
   * Throws on transient failures (HTTP 429/5xx, network errors, timeouts) so
   * callers can retry. Returning `null` for transient failures would cause the
   * caller to misinterpret them as "item does not exist" and permanently block
   * valid TMDB IDs.
   */
  private async fetchFromTMDB(
    tmdbId: number,
    mediaType: MediaType,
    apiKey: string
  ): Promise<Record<string, unknown> | null> {
    const cacheKey = this.generateCacheKey(tmdbId, mediaType);

    // Check for in-flight request
    const existingRequest = this.inFlightRequests.get(cacheKey);
    if (existingRequest) {
      logger.debug(`🔄 Deduplicating TMDB request for ${mediaType} ${tmdbId}`);
      return existingRequest;
    }

    // Create the actual fetch promise
    const fetchPromise = (async (): Promise<Record<string, unknown> | null> => {
      try {
        const endpoint = mediaType === 'tv' ? 'tv' : 'movie';
        const response = await tmdbGet(`/${endpoint}/${tmdbId}`,
          {
            params: {
              api_key: apiKey,
              // Note: We fetch basic details without credits/videos for cache
              // The full append_to_response can be used by callers if needed
            },
            timeout: 10000,
          }
        );
        return response.data;
      } catch (error) {
        const statusCode = (error as { response?: { status?: number } })?.response?.status;
        if (statusCode === 404) {
          logger.debug(`TMDB ${mediaType} ${tmdbId} returned 404 — confirmed missing`);
          return null;
        }
        if (statusCode === 401 || statusCode === 403 || statusCode === 422) {
          // Permanent: revoked/invalid key (401), region/IP block (403), or
          // malformed request (422). Retrying won't help; surface fast.
          throw new TMDBFatalError(
            statusCode,
            `TMDB rejected request with ${statusCode} — check API key/region/request shape`
          );
        }
        logger.debug(
          `TMDB ${mediaType} ${tmdbId} fetch failed transiently (status=${statusCode ?? 'network'}) — will retry`
        );
        throw error;
      } finally {
        // Clean up the in-flight request after completion (success or failure)
        this.inFlightRequests.delete(cacheKey);
      }
    })();

    // Store in map before awaiting
    this.inFlightRequests.set(cacheKey, fetchPromise);

    return fetchPromise;
  }

  /**
   * Transform TMDB response to cache item format
   */
  private transformTMDBResponse(
    tmdbResponse: Record<string, unknown>,
    mediaType: MediaType
  ): Omit<TMDBCacheItem, 'id' | 'created_at' | 'updated_at' | 'expires_at'> {
    // Handle different field names for movies vs TV shows
    const title =
      mediaType === 'tv'
        ? (tmdbResponse.name as string) || 'Unknown'
        : (tmdbResponse.title as string) || 'Unknown';

    const originalTitle =
      mediaType === 'tv'
        ? (tmdbResponse.original_name as string)
        : (tmdbResponse.original_title as string);

    const releaseDate =
      mediaType === 'tv'
        ? (tmdbResponse.first_air_date as string)
        : (tmdbResponse.release_date as string);

    return {
      tmdb_id: tmdbResponse.id as number,
      media_type: mediaType,
      title,
      original_title: originalTitle,
      overview: tmdbResponse.overview as string,
      poster_path: tmdbResponse.poster_path as string,
      backdrop_path: tmdbResponse.backdrop_path as string,
      release_date: releaseDate,
      vote_average: tmdbResponse.vote_average as number,
      vote_count: tmdbResponse.vote_count as number,
      popularity: tmdbResponse.popularity as number,
      genre_ids: (tmdbResponse.genres as Array<{ id: number }>)?.map((g) => g.id) ||
        (tmdbResponse.genre_ids as number[]) || [],
      tmdb_response: tmdbResponse,
    };
  }

  // ==========================================================================
  // Single Item Operations
  // ==========================================================================

  /**
   * Get a single cached item
   */
  async getCachedItem(
    tmdbId: number,
    mediaType: MediaType
  ): Promise<TMDBCacheItem | null> {
    try {
      const result = await pool.query(
        `SELECT * FROM tmdb_cache
         WHERE tmdb_id = $1 AND media_type = $2 AND expires_at > NOW()`,
        [tmdbId, mediaType]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      return {
        ...row,
        genre_ids: row.genre_ids || [],
        tmdb_response:
          typeof row.tmdb_response === 'string'
            ? JSON.parse(row.tmdb_response)
            : row.tmdb_response,
      } as TMDBCacheItem;
    } catch (error) {
      logger.error('Error getting cached TMDB item:', error);
      return null;
    }
  }

  /**
   * Cache a single item
   */
  async cacheItem(
    data: Omit<TMDBCacheItem, 'id' | 'created_at' | 'updated_at' | 'expires_at'>
  ): Promise<void> {
    try {
      const cacheDuration = await this.getCacheDuration();
      const expiresAt = new Date(Date.now() + cacheDuration);

      await pool.query(
        `INSERT INTO tmdb_cache (
          tmdb_id, media_type, title, original_title, overview,
          poster_path, backdrop_path, release_date, vote_average, vote_count,
          popularity, genre_ids, tmdb_response, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        ON CONFLICT (tmdb_id, media_type)
        DO UPDATE SET
          title = EXCLUDED.title,
          original_title = EXCLUDED.original_title,
          overview = EXCLUDED.overview,
          poster_path = EXCLUDED.poster_path,
          backdrop_path = EXCLUDED.backdrop_path,
          release_date = EXCLUDED.release_date,
          vote_average = EXCLUDED.vote_average,
          vote_count = EXCLUDED.vote_count,
          popularity = EXCLUDED.popularity,
          genre_ids = EXCLUDED.genre_ids,
          tmdb_response = EXCLUDED.tmdb_response,
          expires_at = EXCLUDED.expires_at,
          updated_at = CURRENT_TIMESTAMP`,
        [
          data.tmdb_id,
          data.media_type,
          data.title,
          data.original_title || null,
          data.overview || null,
          data.poster_path || null,
          data.backdrop_path || null,
          data.release_date || null,
          data.vote_average || null,
          data.vote_count || null,
          data.popularity || null,
          JSON.stringify(data.genre_ids || []),
          JSON.stringify(data.tmdb_response),
          expiresAt,
        ]
      );

      logger.debug(
        `📦 Cached TMDB ${data.media_type} "${data.title}" (ID: ${data.tmdb_id})`
      );
    } catch (error) {
      logger.error('Error caching TMDB item:', error);
      throw error;
    }
  }

  /**
   * Invalidate a single cached item
   */
  async invalidateItem(tmdbId: number, mediaType: MediaType): Promise<void> {
    try {
      await pool.query(
        'DELETE FROM tmdb_cache WHERE tmdb_id = $1 AND media_type = $2',
        [tmdbId, mediaType]
      );
      logger.debug(`🗑️ Invalidated TMDB cache for ${mediaType} ID: ${tmdbId}`);
    } catch (error) {
      logger.error('Error invalidating TMDB cache item:', error);
    }
  }

  /**
   * Force refresh a single item (alias for invalidateItem)
   */
  async forceRefresh(tmdbId: number, mediaType: MediaType): Promise<void> {
    await this.invalidateItem(tmdbId, mediaType);
  }

  // ==========================================================================
  // Batch Operations (Critical for Performance)
  // ==========================================================================

  /**
   * Get multiple cached items in a single query
   * Returns which items were found and which are missing
   */
  async getCachedItems(queries: TMDBCacheQuery[]): Promise<TMDBBatchResult> {
    if (queries.length === 0) {
      return { cached: new Map(), missing: [] };
    }

    try {
      // Build efficient WHERE clause for batch lookup
      // WHERE (tmdb_id = $1 AND media_type = $2) OR (tmdb_id = $3 AND media_type = $4) ...
      const conditions = queries.map(
        (_, i) => `(tmdb_id = $${i * 2 + 1} AND media_type = $${i * 2 + 2})`
      );
      const params = queries.flatMap((q) => [q.tmdb_id, q.media_type]);

      const result = await pool.query(
        `SELECT * FROM tmdb_cache
         WHERE (${conditions.join(' OR ')})
         AND expires_at > NOW()`,
        params
      );

      // Build result maps
      const cached = new Map<string, TMDBCacheItem>();
      const foundSet = new Set<string>();

      for (const row of result.rows) {
        const key = this.generateCacheKey(row.tmdb_id, row.media_type);
        const item: TMDBCacheItem = {
          ...row,
          genre_ids: row.genre_ids || [],
          tmdb_response:
            typeof row.tmdb_response === 'string'
              ? JSON.parse(row.tmdb_response)
              : row.tmdb_response,
        };
        cached.set(key, item);
        foundSet.add(key);
      }

      // Determine missing items
      const missing = queries.filter(
        (q) => !foundSet.has(this.generateCacheKey(q.tmdb_id, q.media_type))
      );

      logger.debug(
        `📊 Cache batch lookup: ${cached.size} hits, ${missing.length} misses`
      );

      return { cached, missing };
    } catch (error) {
      logger.error('Error getting cached TMDB items:', error);
      // On error, treat all as missing to allow fallback to API
      return { cached: new Map(), missing: queries };
    }
  }

  /**
   * Cache multiple items in a single query
   */
  async cacheItems(
    items: Array<Omit<TMDBCacheItem, 'id' | 'created_at' | 'updated_at' | 'expires_at'>>
  ): Promise<void> {
    if (items.length === 0) return;

    try {
      const cacheDuration = await this.getCacheDuration();
      const expiresAt = new Date(Date.now() + cacheDuration);

      // Deduplicate items by tmdb_id + media_type to avoid
      // "ON CONFLICT DO UPDATE command cannot affect row a second time" error
      const uniqueItems = new Map<string, typeof items[0]>();
      for (const item of items) {
        const key = this.generateCacheKey(item.tmdb_id, item.media_type);
        // Keep the last occurrence (in case of duplicates with different data)
        uniqueItems.set(key, item);
      }
      const deduplicatedItems = Array.from(uniqueItems.values());

      if (deduplicatedItems.length !== items.length) {
        logger.debug(
          `📦 Deduplicated ${items.length} items to ${deduplicatedItems.length} unique items`
        );
      }

      // Build bulk INSERT with ON CONFLICT
      const values: unknown[] = [];
      const placeholders: string[] = [];

      deduplicatedItems.forEach((item, i) => {
        const offset = i * 14;
        placeholders.push(
          `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8}, $${offset + 9}, $${offset + 10}, $${offset + 11}, $${offset + 12}, $${offset + 13}, $${offset + 14})`
        );
        values.push(
          item.tmdb_id,
          item.media_type,
          item.title,
          item.original_title || null,
          item.overview || null,
          item.poster_path || null,
          item.backdrop_path || null,
          item.release_date || null,
          item.vote_average || null,
          item.vote_count || null,
          item.popularity || null,
          JSON.stringify(item.genre_ids || []),
          JSON.stringify(item.tmdb_response),
          expiresAt
        );
      });

      await pool.query(
        `INSERT INTO tmdb_cache (
          tmdb_id, media_type, title, original_title, overview,
          poster_path, backdrop_path, release_date, vote_average, vote_count,
          popularity, genre_ids, tmdb_response, expires_at
        ) VALUES ${placeholders.join(', ')}
        ON CONFLICT (tmdb_id, media_type)
        DO UPDATE SET
          title = EXCLUDED.title,
          original_title = EXCLUDED.original_title,
          overview = EXCLUDED.overview,
          poster_path = EXCLUDED.poster_path,
          backdrop_path = EXCLUDED.backdrop_path,
          release_date = EXCLUDED.release_date,
          vote_average = EXCLUDED.vote_average,
          vote_count = EXCLUDED.vote_count,
          popularity = EXCLUDED.popularity,
          genre_ids = EXCLUDED.genre_ids,
          tmdb_response = EXCLUDED.tmdb_response,
          expires_at = EXCLUDED.expires_at,
          updated_at = CURRENT_TIMESTAMP`,
        values
      );

      logger.debug(`📦 Batch cached ${items.length} TMDB items`);
    } catch (error) {
      logger.error('Error batch caching TMDB items:', error);
      throw error;
    }
  }

  // ==========================================================================
  // Combined Fetch + Cache Operation
  // ==========================================================================

  /**
   * Get items from cache or fetch from TMDB if missing
   *
   * This is the main method for efficient list loading:
   * 1. Check cache for all requested items
   * 2. Fetch missing items from TMDB in parallel (with per-item retry on transient failures)
   * 3. Cache newly fetched items
   * 4. Return `{ cached, notFound }` — `notFound` contains only items TMDB
   *    definitively reported as 404. Transient failures are omitted from both
   *    (treated as "try again next request").
   */
  async getOrFetchItems(
    queries: TMDBCacheQuery[],
    options: GetOrFetchOptions = {}
  ): Promise<GetOrFetchResult> {
    const {
      concurrency = 5,
      forceRefresh = false,
      delayBetweenBatches = 50,
    } = options;

    const notFound = new Set<string>();

    if (queries.length === 0) {
      return { cached: new Map(), notFound };
    }

    // Step 1: Check cache (unless force refresh)
    let cached = new Map<string, TMDBCacheItem>();
    let missing = queries;

    if (!forceRefresh) {
      const cacheResult = await this.getCachedItems(queries);
      cached = cacheResult.cached;
      missing = cacheResult.missing;
    }

    // If all items were cached, return early
    if (missing.length === 0) {
      logger.debug(`📊 All ${queries.length} items served from cache`);
      return { cached, notFound };
    }

    // Step 2: Get API key for TMDB fetches
    const apiKey = await this.getTMDBApiKey();
    if (!apiKey) {
      logger.warn('TMDB API key not configured, returning cached items only');
      return { cached, notFound };
    }

    // Step 3: Fetch missing items in parallel with concurrency limit.
    //
    // We handle retries inside processFn instead of relying on
    // processWithConcurrencyLimit's outer retry, because that outer retry
    // operates on thrown errors — and once retries are exhausted, the throw
    // bubbles up to a Promise.all that nulls the entire batch (see
    // concurrency.ts). Doing retry here lets us catch the final throw at
    // per-item granularity and report a 'failed' outcome without poisoning
    // siblings.
    logger.debug(
      `🔄 Fetching ${missing.length} missing items from TMDB (concurrency: ${concurrency})`
    );

    type FetchOutcome =
      | { kind: 'found'; query: TMDBCacheQuery; data: Omit<TMDBCacheItem, 'id' | 'created_at' | 'updated_at' | 'expires_at'> }
      | { kind: 'not-found'; query: TMDBCacheQuery }
      | { kind: 'failed'; query: TMDBCacheQuery };

    const MAX_ATTEMPTS = 3;
    const BASE_RETRY_DELAY_MS = 500;
    // Jitter +/-25% to avoid synchronized retries from concurrent callers
    // (e.g. two routes touching the same hot TMDB ID during a 429 window)
    // arriving in lockstep and re-triggering the same rate limit.
    const jitter = (baseMs: number) => baseMs + baseMs * 0.5 * (Math.random() - 0.5);

    // Overall deadline so a TMDB outage can't pin one HTTP request for
    // minutes while nginx (proxy_read_timeout=30s) has long since served
    // the client a 504 and zombie work piles up on the backend.
    const OVERALL_DEADLINE_MS = 25_000;
    const deadlineAt = Date.now() + OVERALL_DEADLINE_MS;
    let deadlineExceeded = false;

    const fetchedResponses = await processWithConcurrencyLimit<TMDBCacheQuery, FetchOutcome>(
      missing,
      async (query): Promise<FetchOutcome> => {
        // Short-circuit immediately for items that haven't started yet once
        // we're past the deadline — they'll be retried on the next request.
        if (Date.now() > deadlineAt) {
          deadlineExceeded = true;
          return { kind: 'failed', query };
        }
        let lastError: unknown;
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
          if (Date.now() > deadlineAt) {
            deadlineExceeded = true;
            break;
          }
          try {
            const tmdbData = await this.fetchFromTMDB(
              query.tmdb_id,
              query.media_type,
              apiKey
            );
            if (tmdbData === null) {
              return { kind: 'not-found', query };
            }
            return {
              kind: 'found',
              query,
              data: this.transformTMDBResponse(tmdbData, query.media_type),
            };
          } catch (error) {
            lastError = error;
            if (error instanceof TMDBFatalError) {
              logger.error(
                `TMDB fatal error (${error.statusCode}) on ${query.media_type} ${query.tmdb_id}: ${error.message} — aborting retries`
              );
              break;
            }
            // A 429 reaching here means tmdbGet already spent its full backoff
            // budget and TMDB is still throttling. Looping again would stack
            // this retry on top of that one (3 x 4 = 12 requests for a single
            // item) and make the throttle worse — the same reasoning that
            // removed the local 429 retry from tasteProfileBuilder.
            if (isRateLimitError(error)) {
              break;
            }
            if (attempt < MAX_ATTEMPTS - 1) {
              await new Promise((r) => setTimeout(r, jitter(BASE_RETRY_DELAY_MS * Math.pow(2, attempt))));
            }
          }
        }
        if (!(lastError instanceof TMDBFatalError)) {
          // Fatal errors already logged at error level above; avoid duplicate noise.
          const status = (lastError as { response?: { status?: number } })?.response?.status;
          logger.warn(
            `TMDB fetch failed after ${MAX_ATTEMPTS} attempts for ${query.media_type} ${query.tmdb_id} (last status=${status ?? 'network'}) — leaving unblocked for retry`
          );
        }
        return { kind: 'failed', query };
      },
      { concurrency, delayBetweenBatches, retries: 0 }
    );

    if (deadlineExceeded) {
      logger.warn(
        `getOrFetchItems exceeded ${OVERALL_DEADLINE_MS}ms deadline — remaining items punted to next request`
      );
    }

    // Step 4: Partition outcomes and cache successful fetches
    const foundItems: Array<{ query: TMDBCacheQuery; data: Omit<TMDBCacheItem, 'id' | 'created_at' | 'updated_at' | 'expires_at'> }> = [];
    let failedCount = 0;
    for (const outcome of fetchedResponses) {
      // Defense-in-depth: processWithConcurrencyLimit's batch-level catch
      // nulls every slot in a batch when the inner Promise.all rejects. Our
      // processFn never throws today (it always returns a FetchOutcome), so
      // this branch is unreachable in normal flow — but if a future refactor
      // removes the try/catch around the retry loop, this guard prevents
      // silent batch-wide drops. Leave it.
      if (!outcome) continue;
      if (outcome.kind === 'found') {
        foundItems.push({ query: outcome.query, data: outcome.data });
      } else if (outcome.kind === 'not-found') {
        notFound.add(this.generateCacheKey(outcome.query.tmdb_id, outcome.query.media_type));
      } else {
        failedCount++;
      }
    }

    if (foundItems.length > 0) {
      // Cache all fetched items
      try {
        await this.cacheItems(foundItems.map((item) => item.data));
      } catch (error) {
        // Non-fatal: items will just be fetched again next time
        logger.warn('Failed to cache fetched TMDB items:', error);
      }

      // Add to result map
      for (const item of foundItems) {
        const key = this.generateCacheKey(item.query.tmdb_id, item.query.media_type);
        // Create a full TMDBCacheItem with placeholder dates
        const fullItem: TMDBCacheItem = {
          ...item.data,
          id: 0, // Placeholder, not used
          created_at: new Date(),
          updated_at: new Date(),
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
        };
        cached.set(key, fullItem);
      }
    }

    logger.debug(
      `📊 Completed: ${cached.size - foundItems.length} from cache, ${foundItems.length} fetched, ${notFound.size} confirmed 404, ${failedCount} transient failures`
    );

    return { cached, notFound };
  }

  // ==========================================================================
  // Maintenance Operations
  // ==========================================================================

  /**
   * Clean up expired cache entries
   */
  async cleanupExpiredEntries(): Promise<number> {
    try {
      const result = await pool.query(
        'DELETE FROM tmdb_cache WHERE expires_at <= NOW()'
      );

      if (result.rowCount && result.rowCount > 0) {
        logger.debug(`🗑️ Cleaned up ${result.rowCount} expired TMDB cache entries`);
      }

      return result.rowCount || 0;
    } catch (error) {
      logger.error('Error cleaning up expired TMDB cache:', error);
      return 0;
    }
  }

  /**
   * Get cache statistics
   */
  async getCacheStats(): Promise<TMDBCacheStats> {
    try {
      const [totalResult, expiredResult, moviesResult, tvResult, oldestResult, newestResult] =
        await Promise.all([
          pool.query('SELECT COUNT(*) as count FROM tmdb_cache'),
          pool.query('SELECT COUNT(*) as count FROM tmdb_cache WHERE expires_at <= NOW()'),
          pool.query(
            "SELECT COUNT(*) as count FROM tmdb_cache WHERE media_type = 'movie' AND expires_at > NOW()"
          ),
          pool.query(
            "SELECT COUNT(*) as count FROM tmdb_cache WHERE media_type = 'tv' AND expires_at > NOW()"
          ),
          pool.query('SELECT MIN(created_at) as oldest FROM tmdb_cache'),
          pool.query('SELECT MAX(created_at) as newest FROM tmdb_cache'),
        ]);

      return {
        total: parseInt(totalResult.rows[0].count),
        expired: parseInt(expiredResult.rows[0].count),
        movies: parseInt(moviesResult.rows[0].count),
        tvShows: parseInt(tvResult.rows[0].count),
        oldestEntry: oldestResult.rows[0].oldest,
        newestEntry: newestResult.rows[0].newest,
      };
    } catch (error) {
      logger.error('Error getting TMDB cache stats:', error);
      return {
        total: 0,
        expired: 0,
        movies: 0,
        tvShows: 0,
        oldestEntry: null,
        newestEntry: null,
      };
    }
  }

  /**
   * Clear all cache entries (admin function)
   */
  async clearAllEntries(): Promise<number> {
    try {
      const result = await pool.query('DELETE FROM tmdb_cache');
      const count = result.rowCount || 0;
      logger.info(`🗑️ Cleared all ${count} TMDB cache entries`);
      return count;
    } catch (error) {
      logger.error('Error clearing TMDB cache:', error);
      return 0;
    }
  }
}

// Export singleton instance
export default new TMDBCacheService();
