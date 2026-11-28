import { Pool } from 'pg';
import settingsService from '../../admin/services/settingsService';
import { POPULAR_PEOPLE_CACHE_KEY } from '../../../shared/cache/cacheKeys';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('ApiCache');

export const CacheType = {
  TMDB_MOVIE_DETAILS: 'tmdb_movie_details',
  TMDB_MOVIE_CREDITS: 'tmdb_movie_credits',
  TMDB_TV_CREDITS: 'tmdb_tv_credits',
} as const;

export interface CacheEntry {
  id: number;
  cacheKey: string;
  cacheType: string;
  responseData: unknown;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
  metadata?: unknown;
  version: number;
}

export interface CacheStats {
  total: number;
  expired: number;
  byType: Record<string, { total: number; expired: number }>;
}

class ApiResponseCacheService {
  private pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  /**
   * Get cache duration from settings (in milliseconds)
   */
  private async getCacheDuration(): Promise<number> {
    try {
      // All API responses use the global setting (default 24 hours)
      // Recently added Plex cache is invalidated by the Plex availability service
      const setting = await settingsService.getSetting('cache_movie_data_hours');
      const hours = parseInt(setting?.value || '24', 10);
      return hours * 60 * 60 * 1000; // Convert hours to milliseconds
    } catch (error) {
      logger.warn(`Failed to get cache duration setting, using defaults:`, error);
      // Default fallback: 24 hours for all cache types
      return 24 * 60 * 60 * 1000;
    }
  }

  /**
   * Generate cache key for API responses
   */
  private generateCacheKey(cacheType: string, identifier?: string | number): string {
    switch (cacheType) {
      // Global caches (no identifier needed)
      case 'trending':
      case 'trending_enriched':
      case 'in_theaters':
      case 'in_theaters_enriched':
      case POPULAR_PEOPLE_CACHE_KEY:
      case 'streaming-movies':
      case 'streaming_movies_enriched':
      case 'streaming-tv':
      case 'streaming_tv_enriched':
      case 'featured-tv':
      case 'recently_added_plex':
      case 'recently_added_plex_enriched':
      case 'recently-added-plex-tv':
      case 'recently_added_plex_tv_enriched':
        return cacheType;
      // Per-item caches (require identifier)
      case 'related_movies':
      case 'related_movies_enriched':
      case 'movie_collection_enriched':
      case 'movie_universe_match':
      case 'universe_shelf_enriched':
      case 'related_tv_shows':
      case 'related_tv_shows_enriched':
      case 'tv_franchise_enriched':
      case 'actor_movies':
      case 'videos':
      case 'tv-videos':
      case 'rotten_tomatoes':
      case CacheType.TMDB_MOVIE_DETAILS:
      case CacheType.TMDB_MOVIE_CREDITS:
      case CacheType.TMDB_TV_CREDITS:
      case 'youtube_stream':
        return `${cacheType}_${identifier}`;
      default:
        throw new Error(`Unknown cache type: ${cacheType}`);
    }
  }

  /**
   * Get cached API response
   */
  async getCachedResponse(cacheType: string, identifier?: string | number): Promise<unknown | null> {
    try {
      const cacheKey = this.generateCacheKey(cacheType, identifier);
      
      const result = await this.pool.query(
        `SELECT response_data, expires_at, metadata 
         FROM api_response_cache 
         WHERE cache_key = $1 AND expires_at > CURRENT_TIMESTAMP`,
        [cacheKey]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const cached = result.rows[0];
      return cached.response_data;
    } catch (error) {
      logger.error(`Error getting cached response for ${cacheType}:`, error);
      return null;
    }
  }

  /**
   * Batch variant of getCachedResponse — fetches many identifiers of the
   * same cache type in one query. Returns a Map keyed by the identifier
   * (as string) so callers can look up their inputs uniformly.
   *
   * Pass `allowExpired: true` for read-only display use cases where stale
   * data is acceptable (e.g. taste-profile title enrichment — titles,
   * posters, and release dates don't change). The default filters to
   * unexpired entries to preserve freshness semantics for cache-as-store
   * callers (TMDB trending, related lookups, etc.).
   */
  async getCachedResponsesBatch(
    cacheType: string,
    identifiers: (string | number)[],
    options: { allowExpired?: boolean } = {}
  ): Promise<Map<string, unknown>> {
    const out = new Map<string, unknown>();
    if (identifiers.length === 0) return out;

    try {
      const cacheKeys = identifiers.map(id => this.generateCacheKey(cacheType, id));
      const expiryClause = options.allowExpired ? '' : ' AND expires_at > CURRENT_TIMESTAMP';
      const result = await this.pool.query(
        `SELECT cache_key, response_data
         FROM api_response_cache
         WHERE cache_key = ANY($1::text[])${expiryClause}`,
        [cacheKeys]
      );

      // Map cache_key → identifier so callers don't need to know the
      // generateCacheKey convention.
      const keyToIdentifier = new Map<string, string>();
      for (let i = 0; i < cacheKeys.length; i++) {
        keyToIdentifier.set(cacheKeys[i], String(identifiers[i]));
      }
      for (const row of result.rows) {
        const id = keyToIdentifier.get(row.cache_key);
        if (id != null) out.set(id, row.response_data);
      }
    } catch (error) {
      logger.error(`Error getting cached responses (batch) for ${cacheType}:`, error);
    }
    return out;
  }

  /**
   * Get cached response with explicit cache hit/miss indication
   */
  async getCachedResponseWithStatus(cacheType: string, identifier?: string | number): Promise<{ exists: boolean; data: unknown }> {
    try {
      const cacheKey = this.generateCacheKey(cacheType, identifier);
      
      const result = await this.pool.query(
        `SELECT response_data, expires_at, metadata 
         FROM api_response_cache 
         WHERE cache_key = $1 AND expires_at > CURRENT_TIMESTAMP`,
        [cacheKey]
      );

      if (result.rows.length === 0) {
        return { exists: false, data: null };
      }

      const cached = result.rows[0];
      return { exists: true, data: cached.response_data };
    } catch (error) {
      logger.error(`Error getting cached response for ${cacheType}:`, error);
      return { exists: false, data: null };
    }
  }

  /**
   * Store API response in cache
   * @param cacheType - Type of cache entry (e.g., 'trending', 'recently-added-plex-tv')
   * @param responseData - Data to cache
   * @param ttlOrIdentifier - Either TTL in seconds (number) or identifier (string), or undefined
   * @param metadata - Optional metadata to store with the cache entry
   */
  async setCachedResponse(
    cacheType: string,
    responseData: unknown,
    ttlOrIdentifier?: string | number,
    metadata?: unknown,
    customTtlSeconds?: number
  ): Promise<void> {
    try {
      // Determine if ttlOrIdentifier is a TTL (seconds) or an identifier
      // For cache types that require identifiers (related_movies, videos, etc.), identifiers are strings or large numbers (movie IDs)
      // For cache types that don't require identifiers (trending, featured-tv, etc.), numbers are TTL in seconds
      const requiresIdentifier = ['related_movies', 'related_movies_enriched', 'movie_collection_enriched', 'movie_universe_match', 'universe_shelf_enriched', 'related_tv_shows', 'related_tv_shows_enriched', 'tv_franchise_enriched', 'actor_movies', 'videos', 'tv-videos', 'rotten_tomatoes', CacheType.TMDB_MOVIE_DETAILS, CacheType.TMDB_MOVIE_CREDITS, CacheType.TMDB_TV_CREDITS, 'youtube_stream'].includes(cacheType);

      let identifier: string | number | undefined;
      let ttlSeconds: number | undefined = customTtlSeconds;

      if (requiresIdentifier) {
        // For these cache types, the parameter is always an identifier
        identifier = ttlOrIdentifier;
      } else if (typeof ttlOrIdentifier === 'number' && ttlOrIdentifier < 86400) {
        // For non-identifier cache types, if it's a number less than 24 hours (86400 seconds), treat it as TTL
        ttlSeconds = ttlOrIdentifier;
      } else {
        // Otherwise treat as identifier (should not happen for these cache types, but handle gracefully)
        identifier = ttlOrIdentifier;
      }

      const cacheKey = this.generateCacheKey(cacheType, identifier);

      // Use provided TTL if available, otherwise use global setting
      const cacheDuration = ttlSeconds
        ? ttlSeconds * 1000  // Convert seconds to milliseconds
        : await this.getCacheDuration();

      const expiresAt = new Date(Date.now() + cacheDuration);

      await this.pool.query(
        `INSERT INTO api_response_cache (cache_key, cache_type, response_data, expires_at, metadata)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (cache_key) DO UPDATE SET
           response_data = EXCLUDED.response_data,
           expires_at = EXCLUDED.expires_at,
           metadata = EXCLUDED.metadata,
           updated_at = CURRENT_TIMESTAMP,
           version = api_response_cache.version + 1`,
        [cacheKey, cacheType, JSON.stringify(responseData), expiresAt, JSON.stringify(metadata || {})]
      );

      const ttlInfo = ttlSeconds ? ` with custom TTL ${ttlSeconds}s` : '';
      logger.debug(`Cache SET for ${cacheType} (key: ${cacheKey}, expires: ${expiresAt.toISOString()}${ttlInfo})`);
    } catch (error) {
      logger.error(`Error caching response for ${cacheType}:`, error);
      // Don't throw - caching failure shouldn't break the API
    }
  }

  /**
   * Invalidate specific cache entries
   */
  async invalidateCache(cacheType: string, identifier?: string | number): Promise<void> {
    try {
      const cacheKey = this.generateCacheKey(cacheType, identifier);
      
      const result = await this.pool.query(
        'DELETE FROM api_response_cache WHERE cache_key = $1',
        [cacheKey]
      );

      if (result.rowCount && result.rowCount > 0) {
        logger.debug(`Cache INVALIDATED for ${cacheType} (key: ${cacheKey})`);
      }
    } catch (error) {
      logger.error(`Error invalidating cache for ${cacheType}:`, error);
    }
  }

  /**
   * Invalidate cache by type (useful for bulk operations)
   */
  async invalidateCacheByType(cacheType: string): Promise<number> {
    try {
      const result = await this.pool.query(
        'DELETE FROM api_response_cache WHERE cache_type = $1',
        [cacheType]
      );

      const deletedCount = result.rowCount || 0;
      if (deletedCount > 0) {
        logger.info(`Cache BULK INVALIDATED for ${cacheType}: ${deletedCount} entries`);
      }
      return deletedCount;
    } catch (error) {
      logger.error(`Error bulk invalidating cache for ${cacheType}:`, error);
      return 0;
    }
  }

  /**
   * Clean up expired cache entries
   */
  async cleanupExpiredCache(): Promise<number> {
    try {
      const result = await this.pool.query('SELECT cleanup_expired_api_cache()');
      const deletedCount = result.rows[0].cleanup_expired_api_cache;

      if (deletedCount > 0) {
        logger.info(`Cleaned up ${deletedCount} expired API cache entries`);
      }

      return deletedCount;
    } catch (error) {
      logger.error('Error cleaning up expired cache:', error);
      return 0;
    }
  }

  /**
   * Get cache statistics
   */
  async getCacheStats(): Promise<CacheStats> {
    try {

      // Get overall stats
      const totalResult = await this.pool.query(
        'SELECT COUNT(*) as total FROM api_response_cache'
      );
      
      const expiredResult = await this.pool.query(
        'SELECT COUNT(*) as expired FROM api_response_cache WHERE expires_at < CURRENT_TIMESTAMP'
      );

      // Get stats by type
      const byTypeResult = await this.pool.query(`
        SELECT 
          cache_type,
          COUNT(*) as total,
          COUNT(CASE WHEN expires_at < CURRENT_TIMESTAMP THEN 1 END) as expired
        FROM api_response_cache 
        GROUP BY cache_type
      `);

      const byType: Record<string, { total: number; expired: number }> = {};
      byTypeResult.rows.forEach(row => {
        byType[row.cache_type] = {
          total: parseInt(row.total),
          expired: parseInt(row.expired)
        };
      });

      return {
        total: parseInt(totalResult.rows[0].total),
        expired: parseInt(expiredResult.rows[0].expired),
        byType
      };
    } catch (error) {
      logger.error('Error getting cache stats:', error);
      return { total: 0, expired: 0, byType: {} };
    }
  }

  /**
   * Clear all cache entries (admin function)
   */
  async clearAllCache(): Promise<number> {
    try {
      const result = await this.pool.query('DELETE FROM api_response_cache');
      const deletedCount = result.rowCount || 0;

      logger.info(`ALL CACHE CLEARED: ${deletedCount} entries deleted`);
      return deletedCount;
    } catch (error) {
      logger.error('Error clearing all cache:', error);
      return 0;
    }
  }
}

export default ApiResponseCacheService;