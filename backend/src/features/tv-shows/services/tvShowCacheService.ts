import { pool } from '../../../shared/database/db';
import settingsService from '../../admin/services/settingsService';
import { stringifyForJsonb } from '../../../shared/utils/jsonbSafe';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('TVShowCache');

export interface TVShowCacheEntry {
  tmdb_id: number;
  name: string;
  first_air_date?: string;
  imdb_id?: string;
  content_rating?: string;
  backdrop_path?: string;
  is_available_on_plex: boolean;
  is_manual_override: boolean;
  plex_availability_data?: unknown;
  enriched_data: unknown;
  created_at: Date;
  updated_at: Date;
  expires_at: Date;
}

class TVShowCacheService {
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
   * Get cached TV show enrichment data
   */
  async getCachedTVShow(tmdbId: number): Promise<TVShowCacheEntry | null> {
    try {
      const result = await pool.query(
        'SELECT * FROM tv_show_cache WHERE tmdb_id = $1 AND expires_at > NOW()',
        [tmdbId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return result.rows[0] as TVShowCacheEntry;
    } catch (error) {
      logger.error('Error getting cached TV show:', error);
      return null;
    }
  }

  /**
   * Batch-fetch cached TV shows. Mirrors `apiCacheService.getCachedResponsesBatch`
   * so callers scoring or enriching lists of TV shows pay one query, not N.
   *
   * Pass `allowExpired: true` for read-only display use cases where stale
   * data is acceptable (e.g. taste-profile title enrichment).
   */
  async getCachedTVShowsBatch(
    tmdbIds: number[],
    options: { allowExpired?: boolean } = {}
  ): Promise<Map<number, TVShowCacheEntry>> {
    const map = new Map<number, TVShowCacheEntry>();
    if (tmdbIds.length === 0) return map;
    try {
      const expiryClause = options.allowExpired ? '' : ' AND expires_at > NOW()';
      const result = await pool.query(
        `SELECT * FROM tv_show_cache WHERE tmdb_id = ANY($1)${expiryClause}`,
        [tmdbIds]
      );
      for (const row of result.rows as TVShowCacheEntry[]) {
        map.set(row.tmdb_id, row);
      }
    } catch (error) {
      logger.error('Error getting cached TV shows batch:', error);
    }
    return map;
  }

  /**
   * Cache TV show enrichment data
   */
  async cacheTVShow(data: {
    tmdb_id: number;
    name: string;
    first_air_date?: string;
    imdb_id?: string;
    content_rating?: string;
    backdrop_path?: string;
    is_available_on_plex: boolean;
    is_manual_override?: boolean;
    plex_availability_data?: unknown;
    enriched_data: unknown;
  }): Promise<void> {
    try {
      const cacheDuration = await this.getCacheDuration();
      const expiresAt = new Date(Date.now() + cacheDuration);

      await pool.query(`
        INSERT INTO tv_show_cache (
          tmdb_id, name, first_air_date, imdb_id, content_rating, backdrop_path,
          is_available_on_plex, is_manual_override, plex_availability_data, 
          enriched_data, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (tmdb_id) 
        DO UPDATE SET 
          name = EXCLUDED.name,
          first_air_date = EXCLUDED.first_air_date,
          imdb_id = EXCLUDED.imdb_id,
          content_rating = EXCLUDED.content_rating,
          backdrop_path = EXCLUDED.backdrop_path,
          is_available_on_plex = EXCLUDED.is_available_on_plex,
          is_manual_override = EXCLUDED.is_manual_override,
          plex_availability_data = EXCLUDED.plex_availability_data,
          enriched_data = EXCLUDED.enriched_data,
          expires_at = EXCLUDED.expires_at,
          updated_at = CURRENT_TIMESTAMP
      `, [
        data.tmdb_id,
        data.name,
        data.first_air_date || null,
        data.imdb_id || null,
        data.content_rating || null,
        data.backdrop_path || null,
        data.is_available_on_plex,
        data.is_manual_override || false,
        data.plex_availability_data ? stringifyForJsonb(data.plex_availability_data) : null,
        stringifyForJsonb(data.enriched_data),
        expiresAt
      ]);

      logger.debug(`📺 Cached enrichment data for TV show "${data.name}" (ID: ${data.tmdb_id})`);
    } catch (error) {
      logger.error('Error caching TV show:', error);
      throw error;
    }
  }

  /**
   * Clean up expired cache entries
   */
  async cleanupExpiredEntries(): Promise<number> {
    try {
      const result = await pool.query(
        'DELETE FROM tv_show_cache WHERE expires_at <= NOW()'
      );
      
      if (result.rowCount && result.rowCount > 0) {
        logger.debug(`🗑️ Cleaned up ${result.rowCount} expired TV show cache entries`);
      }
      
      return result.rowCount || 0;
    } catch (error) {
      logger.error('Error cleaning up expired TV show cache:', error);
      return 0;
    }
  }

  /**
   * Get cache statistics
   */
  async getCacheStats(): Promise<{
    total: number;
    expired: number;
    availableShows: number;
    unavailableShows: number;
  }> {
    try {
      const totalResult = await pool.query('SELECT COUNT(*) as count FROM tv_show_cache');
      const expiredResult = await pool.query('SELECT COUNT(*) as count FROM tv_show_cache WHERE expires_at <= NOW()');
      const availableResult = await pool.query('SELECT COUNT(*) as count FROM tv_show_cache WHERE is_available_on_plex = true AND expires_at > NOW()');
      const unavailableResult = await pool.query('SELECT COUNT(*) as count FROM tv_show_cache WHERE is_available_on_plex = false AND expires_at > NOW()');

      return {
        total: parseInt(totalResult.rows[0].count),
        expired: parseInt(expiredResult.rows[0].count),
        availableShows: parseInt(availableResult.rows[0].count),
        unavailableShows: parseInt(unavailableResult.rows[0].count)
      };
    } catch (error) {
      logger.error('Error getting cache stats:', error);
      return { total: 0, expired: 0, availableShows: 0, unavailableShows: 0 };
    }
  }

  /**
   * Invalidate cache for a specific TV show
   */
  async invalidateTVShow(tmdbId: number): Promise<void> {
    try {
      await pool.query('DELETE FROM tv_show_cache WHERE tmdb_id = $1', [tmdbId]);
      logger.debug(`🗑️ Invalidated cache for TV show ID: ${tmdbId}`);
    } catch (error) {
      logger.error('Error invalidating TV show cache:', error);
    }
  }

  /**
   * Force refresh cache for a TV show (delete existing entry to trigger re-enrichment)
   */
  async forceRefresh(tmdbId: number): Promise<void> {
    await this.invalidateTVShow(tmdbId);
  }
}

export default new TVShowCacheService();