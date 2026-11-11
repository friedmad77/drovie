import { Pool } from 'pg';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('LoginPoster');

export interface PosterData {
  id: number;
  tmdb_id: number;
  poster_path: string;
  title: string;
  content_type: 'movie' | 'tv';
}

export interface LoginPosterResponse {
  rows: PosterData[][];
  totalPosters: number;
  cachedAt: string;
  expiresAt: string;
}

interface CachedPosterData {
  rows: PosterData[][];
  totalPosters: number;
}

class LoginPosterService {
  private pool: Pool;
  private readonly CACHE_TTL_HOURS = 24;
  private readonly POSTERS_PER_ROW = 25;
  private readonly NUM_ROWS = 4;
  private readonly CACHE_KEY = 'login_posters';

  constructor(pool: Pool) {
    this.pool = pool;
  }

  /**
   * Get login posters, using cache if available
   */
  async getLoginPosters(): Promise<LoginPosterResponse> {
    try {
      // Check cache first
      const cached = await this.getCachedPosters();
      if (cached) {
        logger.debug('Returning cached login posters');
        return cached;
      }

      // Fetch fresh posters
      logger.info('Cache miss, fetching fresh posters from database');
      const posters = await this.fetchPostersFromDatabase();

      // Assign to rows
      const rowAssignments = this.assignPostersToRows(posters);

      // Cache the result
      await this.cachePosters(rowAssignments);

      const now = new Date();
      const expiresAt = new Date(now.getTime() + this.CACHE_TTL_HOURS * 60 * 60 * 1000);

      return {
        rows: rowAssignments.rows,
        totalPosters: rowAssignments.totalPosters,
        cachedAt: now.toISOString(),
        expiresAt: expiresAt.toISOString()
      };
    } catch (error) {
      logger.error('Error getting login posters:', error);
      throw error;
    }
  }

  /**
   * Check if cache is valid and return cached data
   */
  private async getCachedPosters(): Promise<LoginPosterResponse | null> {
    try {
      const result = await this.pool.query(
        `SELECT poster_data, created_at, expires_at
         FROM login_poster_cache
         WHERE cache_key = $1 AND expires_at > CURRENT_TIMESTAMP`,
        [this.CACHE_KEY]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const cached = result.rows[0];
      const posterData = cached.poster_data as CachedPosterData;

      return {
        rows: posterData.rows,
        totalPosters: posterData.totalPosters,
        cachedAt: cached.created_at.toISOString(),
        expiresAt: cached.expires_at.toISOString()
      };
    } catch (error) {
      logger.warn('Error reading from poster cache:', error);
      return null;
    }
  }

  /**
   * Fetch posters from database, prioritizing recently requested content
   */
  private async fetchPostersFromDatabase(): Promise<PosterData[]> {
    try {
      // Fetch from movie requests (content_type IS NULL means movie)
      const movieQuery = `
        SELECT DISTINCT ON (r.poster_path)
          r.id,
          r.tmdb_id,
          r.poster_path,
          r.title,
          'movie' as content_type
        FROM requests r
        WHERE r.poster_path IS NOT NULL
          AND r.poster_path != ''
          AND (r.content_type IS NULL OR r.content_type = 'movie')
        ORDER BY r.poster_path, r.requested_at DESC
        LIMIT 50
      `;

      // Fetch from TV shows (use tmdb_id as the id since tv_shows.id is UUID)
      const tvQuery = `
        SELECT DISTINCT ON (ts.poster_path)
          ts.tmdb_id as id,
          ts.tmdb_id,
          ts.poster_path,
          ts.show_title as title,
          'tv' as content_type
        FROM tv_shows ts
        WHERE ts.poster_path IS NOT NULL
          AND ts.poster_path != ''
        ORDER BY ts.poster_path, ts.created_at DESC
        LIMIT 50
      `;

      const [movieResult, tvResult] = await Promise.all([
        this.pool.query(movieQuery),
        this.pool.query(tvQuery)
      ]);

      const moviePosters: PosterData[] = movieResult.rows.map(row => ({
        id: row.id,
        tmdb_id: row.tmdb_id,
        poster_path: row.poster_path,
        title: row.title,
        content_type: 'movie' as const
      }));

      const tvPosters: PosterData[] = tvResult.rows.map(row => ({
        id: row.id,
        tmdb_id: row.tmdb_id,
        poster_path: row.poster_path,
        title: row.title,
        content_type: 'tv' as const
      }));

      // Combine and shuffle
      const allPosters = [...moviePosters, ...tvPosters];
      this.shuffleArray(allPosters);

      logger.info(`Fetched ${moviePosters.length} movie posters and ${tvPosters.length} TV posters`);

      return allPosters;
    } catch (error) {
      logger.error('Error fetching posters from database:', error);
      throw error;
    }
  }

  /**
   * Assign posters to rows, duplicating if needed
   */
  private assignPostersToRows(posters: PosterData[]): CachedPosterData {
    const totalNeeded = this.POSTERS_PER_ROW * this.NUM_ROWS;
    let availablePosters = [...posters];

    // If not enough posters, duplicate them
    while (availablePosters.length < totalNeeded && availablePosters.length > 0) {
      availablePosters = [...availablePosters, ...posters];
    }

    // Trim to what we need
    availablePosters = availablePosters.slice(0, totalNeeded);

    // Shuffle again after duplication
    this.shuffleArray(availablePosters);

    // Split into rows
    const rows: PosterData[][] = [];
    for (let i = 0; i < this.NUM_ROWS; i++) {
      const start = i * this.POSTERS_PER_ROW;
      const end = start + this.POSTERS_PER_ROW;
      rows.push(availablePosters.slice(start, end));
    }

    return {
      rows,
      totalPosters: posters.length
    };
  }

  /**
   * Cache the poster assignment
   */
  private async cachePosters(data: CachedPosterData): Promise<void> {
    try {
      const expiresAt = new Date(Date.now() + this.CACHE_TTL_HOURS * 60 * 60 * 1000);

      await this.pool.query(
        `INSERT INTO login_poster_cache (cache_key, poster_data, expires_at, updated_at)
         VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
         ON CONFLICT (cache_key)
         DO UPDATE SET
           poster_data = EXCLUDED.poster_data,
           expires_at = EXCLUDED.expires_at,
           updated_at = CURRENT_TIMESTAMP`,
        [this.CACHE_KEY, JSON.stringify(data), expiresAt]
      );

      logger.info('Cached login posters for 24 hours');
    } catch (error) {
      logger.error('Error caching posters:', error);
      // Don't throw - caching failure shouldn't break the response
    }
  }

  /**
   * Invalidate the poster cache (for manual refresh)
   */
  async invalidateCache(): Promise<void> {
    try {
      await this.pool.query(
        `DELETE FROM login_poster_cache WHERE cache_key = $1`,
        [this.CACHE_KEY]
      );
      logger.info('Login poster cache invalidated');
    } catch (error) {
      logger.error('Error invalidating poster cache:', error);
      throw error;
    }
  }

  /**
   * Fisher-Yates shuffle
   */
  private shuffleArray<T>(array: T[]): void {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
  }
}

// Singleton instance - will be initialized when pool is available
let loginPosterServiceInstance: LoginPosterService | null = null;

export const initLoginPosterService = (pool: Pool): LoginPosterService => {
  if (!loginPosterServiceInstance) {
    loginPosterServiceInstance = new LoginPosterService(pool);
  }
  return loginPosterServiceInstance;
};

export const getLoginPosterService = (): LoginPosterService => {
  if (!loginPosterServiceInstance) {
    throw new Error('LoginPosterService not initialized. Call initLoginPosterService first.');
  }
  return loginPosterServiceInstance;
};

export default LoginPosterService;
