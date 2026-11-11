/**
 * Person Cache Service
 *
 * Provides caching for TMDB person data (actors, directors, crew).
 * Supports selective fetching with 'include' parameter for performance.
 *
 * Pattern follows tmdbCacheService for consistency.
 */

import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { pool } from '../../../shared/database/db';
import settingsService from '../../admin/services/settingsService';
import configHelper from '../../../shared/utils/configHelper';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('PersonCache');

// ============================================================================
// Types
// ============================================================================

export interface PersonCacheItem {
  id: number;
  tmdb_id: number;
  name: string;
  known_for_department?: string;
  profile_path?: string;
  biography?: string;
  birthday?: string;
  deathday?: string;
  place_of_birth?: string;
  gender?: number;
  popularity?: number;
  also_known_as?: string[];
  imdb_id?: string;
  tmdb_response: Record<string, unknown>;
  movie_credits?: PersonCredits;
  tv_credits?: PersonCredits;
  combined_credits?: CombinedCredits;
  images?: PersonImages;
  created_at: Date;
  updated_at: Date;
  expires_at: Date;
}

export interface PersonCredit {
  id: number;
  title?: string;
  name?: string;
  media_type: 'movie' | 'tv';
  character?: string;
  job?: string;
  department?: string;
  poster_path?: string;
  backdrop_path?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  episode_count?: number;
  credit_id?: string;
  order?: number;
}

export interface PersonCredits {
  cast: PersonCredit[];
  crew: PersonCredit[];
}

export interface CombinedCredits {
  cast: PersonCredit[];
  crew: PersonCredit[];
}

export interface PersonImages {
  profiles: Array<{
    file_path: string;
    aspect_ratio?: number;
    height?: number;
    width?: number;
    vote_average?: number;
    vote_count?: number;
  }>;
}

export interface PersonDetails {
  id: number;
  name: string;
  known_for_department?: string;
  profile_path?: string;
  biography?: string;
  birthday?: string;
  deathday?: string;
  place_of_birth?: string;
  gender?: number;
  popularity?: number;
  also_known_as?: string[];
  imdb_id?: string;
  combined_credits?: CombinedCredits;
  known_for?: PersonCredit[];
  images?: PersonImages;
}

export type PersonIncludeType = 'bio' | 'credits' | 'images';

export interface GetPersonOptions {
  /** Fields to include in the response (default: ['bio']) */
  include?: PersonIncludeType[];
  /** Force refresh from TMDB even if cached (default: false) */
  forceRefresh?: boolean;
}

export interface PersonCacheStats {
  total: number;
  expired: number;
  oldestEntry: Date | null;
  newestEntry: Date | null;
}

// Default cache duration: 7 days
const DEFAULT_CACHE_DURATION_HOURS = 7 * 24; // 168 hours

// ============================================================================
// Service Implementation
// ============================================================================

class PersonCacheService {
  /**
   * Get cache duration in milliseconds (7 days default for person data)
   */
  private async getCacheDuration(): Promise<number> {
    try {
      // Person data changes less frequently, so we use a longer default TTL
      const setting = await settingsService.getSetting('cache_person_data_hours');
      const hours = parseInt(setting?.value || String(DEFAULT_CACHE_DURATION_HOURS), 10);
      return hours * 60 * 60 * 1000;
    } catch (error) {
      logger.warn('Failed to get cache duration setting, using default 7 days:', error);
      return DEFAULT_CACHE_DURATION_HOURS * 60 * 60 * 1000;
    }
  }

  /**
   * Fetch person basic details from TMDB
   */
  private async fetchPersonFromTMDB(
    tmdbId: number,
    apiKey: string
  ): Promise<Record<string, unknown> | null> {
    try {
      const response = await tmdbGet(`/person/${tmdbId}`,
        {
          params: {
            api_key: apiKey,
            language: 'en-US',
          },
          timeout: 10000,
        }
      );
      return response.data;
    } catch (error) {
      const statusCode = (error as { response?: { status?: number } })?.response?.status;
      logger.error(`Failed to fetch TMDB person ${tmdbId}: status ${statusCode}`);
      return null;
    }
  }

  /**
   * Fetch person combined credits from TMDB
   */
  private async fetchPersonCredits(
    tmdbId: number,
    apiKey: string
  ): Promise<CombinedCredits | null> {
    try {
      const response = await tmdbGet(`/person/${tmdbId}/combined_credits`,
        {
          params: {
            api_key: apiKey,
            language: 'en-US',
          },
          timeout: 10000,
        }
      );
      return {
        cast: response.data.cast || [],
        crew: response.data.crew || [],
      };
    } catch {
      logger.debug(`Failed to fetch credits for person ${tmdbId}`);
      return null;
    }
  }

  /**
   * Fetch person images from TMDB
   */
  private async fetchPersonImages(
    tmdbId: number,
    apiKey: string
  ): Promise<PersonImages | null> {
    try {
      const response = await tmdbGet(`/person/${tmdbId}/images`,
        {
          params: {
            api_key: apiKey,
          },
          timeout: 10000,
        }
      );
      return {
        profiles: response.data.profiles || [],
      };
    } catch {
      logger.debug(`Failed to fetch images for person ${tmdbId}`);
      return null;
    }
  }

  // ==========================================================================
  // Cache Operations
  // ==========================================================================

  /**
   * Get cached person data
   */
  async getCachedPerson(tmdbId: number): Promise<PersonCacheItem | null> {
    try {
      const result = await pool.query(
        `SELECT * FROM person_cache
         WHERE tmdb_id = $1 AND expires_at > NOW()`,
        [tmdbId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      return this.transformDatabaseRow(row);
    } catch (error) {
      logger.error('Error getting cached person:', error);
      return null;
    }
  }

  /**
   * Transform database row to PersonCacheItem
   */
  private transformDatabaseRow(row: Record<string, unknown>): PersonCacheItem {
    // Helper to convert DATE values to YYYY-MM-DD string format
    const formatDate = (value: unknown): string | undefined => {
      if (!value) return undefined;
      if (typeof value === 'string') return value;
      if (value instanceof Date) {
        return value.toISOString().split('T')[0];
      }
      // Handle timestamp (number in milliseconds)
      if (typeof value === 'number') {
        return new Date(value).toISOString().split('T')[0];
      }
      return undefined;
    };

    return {
      id: row.id as number,
      tmdb_id: row.tmdb_id as number,
      name: row.name as string,
      known_for_department: row.known_for_department as string | undefined,
      profile_path: row.profile_path as string | undefined,
      biography: row.biography as string | undefined,
      birthday: formatDate(row.birthday),
      deathday: formatDate(row.deathday),
      place_of_birth: row.place_of_birth as string | undefined,
      gender: row.gender as number | undefined,
      popularity: row.popularity ? parseFloat(String(row.popularity)) : undefined,
      also_known_as:
        typeof row.also_known_as === 'string'
          ? JSON.parse(row.also_known_as)
          : (row.also_known_as as string[] | undefined),
      imdb_id: row.imdb_id as string | undefined,
      tmdb_response:
        typeof row.tmdb_response === 'string'
          ? JSON.parse(row.tmdb_response)
          : (row.tmdb_response as Record<string, unknown>),
      movie_credits:
        row.movie_credits
          ? typeof row.movie_credits === 'string'
            ? JSON.parse(row.movie_credits)
            : row.movie_credits
          : undefined,
      tv_credits:
        row.tv_credits
          ? typeof row.tv_credits === 'string'
            ? JSON.parse(row.tv_credits)
            : row.tv_credits
          : undefined,
      combined_credits:
        row.combined_credits
          ? typeof row.combined_credits === 'string'
            ? JSON.parse(row.combined_credits)
            : row.combined_credits
          : undefined,
      images:
        row.images
          ? typeof row.images === 'string'
            ? JSON.parse(row.images)
            : row.images
          : undefined,
      created_at: row.created_at as Date,
      updated_at: row.updated_at as Date,
      expires_at: row.expires_at as Date,
    } as PersonCacheItem;
  }

  /**
   * Cache person data
   */
  async cachePerson(
    data: Omit<PersonCacheItem, 'id' | 'created_at' | 'updated_at' | 'expires_at'>
  ): Promise<void> {
    try {
      const cacheDuration = await this.getCacheDuration();
      const expiresAt = new Date(Date.now() + cacheDuration);

      await pool.query(
        `INSERT INTO person_cache (
          tmdb_id, name, known_for_department, profile_path, biography,
          birthday, deathday, place_of_birth, gender, popularity,
          also_known_as, imdb_id, tmdb_response, movie_credits, tv_credits,
          combined_credits, images, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
        ON CONFLICT (tmdb_id)
        DO UPDATE SET
          name = EXCLUDED.name,
          known_for_department = EXCLUDED.known_for_department,
          profile_path = EXCLUDED.profile_path,
          biography = EXCLUDED.biography,
          birthday = EXCLUDED.birthday,
          deathday = EXCLUDED.deathday,
          place_of_birth = EXCLUDED.place_of_birth,
          gender = EXCLUDED.gender,
          popularity = EXCLUDED.popularity,
          also_known_as = EXCLUDED.also_known_as,
          imdb_id = EXCLUDED.imdb_id,
          tmdb_response = EXCLUDED.tmdb_response,
          movie_credits = COALESCE(EXCLUDED.movie_credits, person_cache.movie_credits),
          tv_credits = COALESCE(EXCLUDED.tv_credits, person_cache.tv_credits),
          combined_credits = COALESCE(EXCLUDED.combined_credits, person_cache.combined_credits),
          images = COALESCE(EXCLUDED.images, person_cache.images),
          expires_at = EXCLUDED.expires_at,
          updated_at = CURRENT_TIMESTAMP`,
        [
          data.tmdb_id,
          data.name,
          data.known_for_department || null,
          data.profile_path || null,
          data.biography || null,
          data.birthday || null,
          data.deathday || null,
          data.place_of_birth || null,
          data.gender || null,
          data.popularity || null,
          JSON.stringify(data.also_known_as || []),
          data.imdb_id || null,
          JSON.stringify(data.tmdb_response),
          data.movie_credits ? JSON.stringify(data.movie_credits) : null,
          data.tv_credits ? JSON.stringify(data.tv_credits) : null,
          data.combined_credits ? JSON.stringify(data.combined_credits) : null,
          data.images ? JSON.stringify(data.images) : null,
          expiresAt,
        ]
      );

      logger.debug(`📦 Cached person "${data.name}" (ID: ${data.tmdb_id})`);
    } catch (error) {
      logger.error('Error caching person:', error);
      throw error;
    }
  }

  /**
   * Update specific fields of cached person (credits, images)
   */
  async updateCachedPersonFields(
    tmdbId: number,
    updates: {
      movie_credits?: PersonCredits;
      tv_credits?: PersonCredits;
      combined_credits?: CombinedCredits;
      images?: PersonImages;
    }
  ): Promise<void> {
    try {
      const setClauses: string[] = ['updated_at = CURRENT_TIMESTAMP'];
      const params: unknown[] = [];
      let paramIndex = 1;

      if (updates.movie_credits !== undefined) {
        setClauses.push(`movie_credits = $${paramIndex++}`);
        params.push(JSON.stringify(updates.movie_credits));
      }
      if (updates.tv_credits !== undefined) {
        setClauses.push(`tv_credits = $${paramIndex++}`);
        params.push(JSON.stringify(updates.tv_credits));
      }
      if (updates.combined_credits !== undefined) {
        setClauses.push(`combined_credits = $${paramIndex++}`);
        params.push(JSON.stringify(updates.combined_credits));
      }
      if (updates.images !== undefined) {
        setClauses.push(`images = $${paramIndex++}`);
        params.push(JSON.stringify(updates.images));
      }

      params.push(tmdbId);

      await pool.query(
        `UPDATE person_cache SET ${setClauses.join(', ')} WHERE tmdb_id = $${paramIndex}`,
        params
      );

      logger.debug(`📦 Updated cached person fields for ID: ${tmdbId}`);
    } catch (error) {
      logger.error('Error updating cached person fields:', error);
    }
  }

  // ==========================================================================
  // Main API: Get or Fetch Person
  // ==========================================================================

  /**
   * Get person data from cache or fetch from TMDB if missing
   *
   * @param tmdbId - TMDB person ID
   * @param options - Fetch options including which data to include
   * @returns PersonDetails with requested fields
   */
  async getOrFetchPerson(
    tmdbId: number,
    options: GetPersonOptions = {}
  ): Promise<PersonDetails | null> {
    const { include = ['bio'], forceRefresh = false } = options;

    // Step 1: Check cache (unless force refresh)
    let cached: PersonCacheItem | null = null;
    if (!forceRefresh) {
      cached = await this.getCachedPerson(tmdbId);
    }

    // Step 2: Get API key for any TMDB fetches
    const apiKey = await configHelper.getTmdbApiKey();
    if (!apiKey) {
      logger.warn('TMDB API key not configured');
      // Return cached data if available even without API key
      if (cached) {
        return this.transformCacheToPersonDetails(cached, include);
      }
      return null;
    }

    // Step 3: Fetch basic person data if not cached
    let personData: Record<string, unknown> | null = null;
    if (!cached) {
      personData = await this.fetchPersonFromTMDB(tmdbId, apiKey);
      if (!personData) {
        logger.debug(`Person ${tmdbId} not found on TMDB`);
        return null;
      }

      // Cache the basic person data
      const cacheItem: Omit<PersonCacheItem, 'id' | 'created_at' | 'updated_at' | 'expires_at'> = {
        tmdb_id: personData.id as number,
        name: personData.name as string,
        known_for_department: personData.known_for_department as string | undefined,
        profile_path: personData.profile_path as string | undefined,
        biography: personData.biography as string | undefined,
        birthday: personData.birthday as string | undefined,
        deathday: personData.deathday as string | undefined,
        place_of_birth: personData.place_of_birth as string | undefined,
        gender: personData.gender as number | undefined,
        popularity: personData.popularity as number | undefined,
        also_known_as: personData.also_known_as as string[] | undefined,
        imdb_id: personData.imdb_id as string | undefined,
        tmdb_response: personData,
      };

      await this.cachePerson(cacheItem);
      cached = {
        ...cacheItem,
        id: 0,
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      };
    }

    // Step 4: Fetch additional data based on include options
    const updates: {
      combined_credits?: CombinedCredits;
      images?: PersonImages;
    } = {};

    // Fetch credits if requested and not already cached
    if (include.includes('credits') && !cached.combined_credits) {
      const credits = await this.fetchPersonCredits(tmdbId, apiKey);
      if (credits) {
        updates.combined_credits = credits;
        cached.combined_credits = credits;
      }
    }

    // Fetch images if requested and not already cached
    if (include.includes('images') && !cached.images) {
      const images = await this.fetchPersonImages(tmdbId, apiKey);
      if (images) {
        updates.images = images;
        cached.images = images;
      }
    }

    // Step 5: Update cache with additional data if fetched
    if (Object.keys(updates).length > 0) {
      await this.updateCachedPersonFields(tmdbId, updates);
    }

    // Step 6: Return transformed response
    return this.transformCacheToPersonDetails(cached, include);
  }

  /**
   * Transform cached data to PersonDetails response
   */
  private transformCacheToPersonDetails(
    cached: PersonCacheItem,
    include: PersonIncludeType[]
  ): PersonDetails {
    const result: PersonDetails = {
      id: cached.tmdb_id,
      name: cached.name,
      known_for_department: cached.known_for_department,
      profile_path: cached.profile_path,
      popularity: cached.popularity,
    };

    // Always include basic bio fields
    if (include.includes('bio')) {
      result.biography = cached.biography;
      result.birthday = cached.birthday;
      result.deathday = cached.deathday;
      result.place_of_birth = cached.place_of_birth;
      result.gender = cached.gender;
      result.also_known_as = cached.also_known_as;
      result.imdb_id = cached.imdb_id;
    }

    // Include credits if requested
    if (include.includes('credits') && cached.combined_credits) {
      result.combined_credits = cached.combined_credits;
      // Generate known_for from most popular credits
      result.known_for = this.generateKnownFor(cached.combined_credits);
    }

    // Include images if requested
    if (include.includes('images') && cached.images) {
      result.images = cached.images;
    }

    return result;
  }

  /**
   * Generate "known for" list from combined credits
   *
   * Uses a scoring algorithm that prioritizes:
   * 1. Lead roles (low billing order for movies, high episode count for TV)
   * 2. Well-known content (high vote count) - indicates cultural recognition
   * 3. Popularity - secondary factor
   *
   * Returns top 15 most recognizable credits for a fuller carousel display
   */
  private generateKnownFor(credits: CombinedCredits): PersonCredit[] {
    // Focus on cast credits (acting roles) for "known for"
    // Crew credits rarely make someone "known for" a project
    const castCredits = credits.cast;

    // Dedupe by id + media_type (same credit can appear multiple times)
    const seen = new Set<string>();
    const unique: PersonCredit[] = [];

    for (const credit of castCredits) {
      const key = `${credit.media_type}_${credit.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(credit);
      }
    }

    // Score each credit based on prominence and recognition
    const scored = unique.map(credit => {
      let billingScore: number;

      if (credit.media_type === 'tv') {
        // For TV: use episode count as proxy for prominence
        // 50+ episodes = main cast (100 pts), 10+ = recurring (50 pts), guest = low
        const episodes = credit.episode_count ?? 1;
        billingScore = Math.min(100, episodes * 2);
      } else {
        // For movies: billing order (0 = lead, 10+ = minor)
        const order = credit.order ?? 100;
        billingScore = Math.max(0, 100 - (order * 10));
      }

      // Vote count indicates cultural recognition
      // Normalize: 10000 votes = 100 points, logarithmic scale
      const votes = credit.vote_count ?? 0;
      const voteScore = Math.min(100, Math.log10(Math.max(1, votes)) * 25);

      // Popularity is a secondary factor (current trending)
      const popScore = Math.min(50, (credit.popularity ?? 0) * 2);

      // Combined score: prominence (50%) + recognition (35%) + popularity (15%)
      const totalScore = (billingScore * 0.5) + (voteScore * 0.35) + (popScore * 0.15);

      return { credit, score: totalScore };
    });

    // Sort by score (descending) and return top 15
    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, 15)
      .map(item => item.credit);
  }

  // ==========================================================================
  // TV Credit Enrichment
  // ==========================================================================

  /**
   * Fetch TV show details to get actual air dates
   */
  private async fetchTVShowDetails(
    tvId: number,
    apiKey: string
  ): Promise<{
    first_air_date?: string;
    last_air_date?: string;
    last_episode_to_air?: { air_date?: string; season_number?: number; episode_number?: number };
    status?: string;
  } | null> {
    try {
      const response = await tmdbGet(`/tv/${tvId}`,
        {
          params: {
            api_key: apiKey,
            language: 'en-US',
          },
          timeout: 10000,
        }
      );
      return {
        first_air_date: response.data.first_air_date,
        last_air_date: response.data.last_air_date,
        last_episode_to_air: response.data.last_episode_to_air,
        status: response.data.status,
      };
    } catch {
      logger.debug(`Failed to fetch TV show details for ${tvId}`);
      return null;
    }
  }

  /**
   * Enrich TV credits with actual episode air dates
   *
   * For each TV credit, fetches the show details to determine a more accurate
   * air date than just the show's premiere date.
   *
   * Returns credits with an additional `enriched_air_date` field.
   */
  async enrichTVCreditsWithAirDates(
    credits: PersonCredit[],
    birthYear?: number | null // Kept for API compatibility, not used for filtering
  ): Promise<PersonCredit[]> {
    // Silence unused parameter warning - kept for API compatibility
    void birthYear;

    const apiKey = await configHelper.getTmdbApiKey();
    if (!apiKey) {
      logger.warn('TMDB API key not configured for TV credit enrichment');
      return credits;
    }

    // Filter to only TV credits that need enrichment
    const tvCredits = credits.filter(c => c.media_type === 'tv');
    const movieCredits = credits.filter(c => c.media_type === 'movie');

    if (tvCredits.length === 0) {
      return credits;
    }

    // Get unique TV show IDs to avoid duplicate fetches
    const uniqueTvIds = [...new Set(tvCredits.map(c => c.id))];

    // Fetch TV show details with concurrency limit
    const tvDetailsMap = new Map<number, {
      first_air_date?: string;
      last_air_date?: string;
      last_episode_to_air?: { air_date?: string };
      status?: string;
    }>();

    const CONCURRENCY_LIMIT = 5;
    for (let i = 0; i < uniqueTvIds.length; i += CONCURRENCY_LIMIT) {
      const batch = uniqueTvIds.slice(i, i + CONCURRENCY_LIMIT);
      const results = await Promise.all(
        batch.map(async (tvId) => {
          const details = await this.fetchTVShowDetails(tvId, apiKey);
          return { tvId, details };
        })
      );

      for (const { tvId, details } of results) {
        if (details) {
          tvDetailsMap.set(tvId, details);
        }
      }
    }

    // Enrich TV credits with better air dates
    const enrichedTvCredits = tvCredits.map(credit => {
      const tvDetails = tvDetailsMap.get(credit.id);
      if (!tvDetails) {
        return credit;
      }

      // Determine the best air date to use:
      // 1. For ended shows: use last_air_date (when the show ended)
      // 2. For running shows: use last_episode_to_air.air_date (most recent episode)
      // 3. Fallback to first_air_date
      let enrichedAirDate: string | undefined;

      const lastEpisodeDate = tvDetails.last_episode_to_air?.air_date;
      const lastAirDate = tvDetails.last_air_date;
      const firstAirDate = tvDetails.first_air_date;

      // For actors who appeared recently, use the most recent date available
      // This assumes they appeared in recent episodes rather than just early ones
      if (lastEpisodeDate) {
        enrichedAirDate = lastEpisodeDate;
      } else if (lastAirDate) {
        enrichedAirDate = lastAirDate;
      } else {
        enrichedAirDate = firstAirDate;
      }

      // If we have a birth year and the enriched date is still before birth,
      // the data might still be wrong - but we'll show it anyway with the enriched date
      // as it's more likely to be accurate than the premiere date

      return {
        ...credit,
        // Store both dates - original first_air_date and enriched date
        first_air_date: enrichedAirDate || credit.first_air_date,
        original_first_air_date: credit.first_air_date,
      };
    });

    // Combine and return
    return [...movieCredits, ...enrichedTvCredits];
  }

  /**
   * Get enriched credits for a person (with TV air date enrichment)
   *
   * Checks cache first, then enriches if needed.
   */
  async getEnrichedCredits(
    tmdbId: number,
    birthYear?: number | null
  ): Promise<CombinedCredits | null> {
    // First get the cached person data
    const cached = await this.getCachedPerson(tmdbId);

    if (!cached?.combined_credits) {
      // Need to fetch credits first
      const person = await this.getOrFetchPerson(tmdbId, { include: ['credits'] });
      if (!person?.combined_credits) {
        return null;
      }
      return this.enrichCreditsObject(person.combined_credits, birthYear);
    }

    // Check if credits are already enriched (have original_first_air_date field)
    const hasEnrichedCredits = cached.combined_credits.cast.some(
      (c: PersonCredit & { original_first_air_date?: string }) =>
        c.media_type === 'tv' && c.original_first_air_date !== undefined
    );

    if (hasEnrichedCredits) {
      return cached.combined_credits;
    }

    // Enrich credits
    return this.enrichCreditsObject(cached.combined_credits, birthYear);
  }

  /**
   * Helper to enrich a CombinedCredits object
   */
  private async enrichCreditsObject(
    credits: CombinedCredits,
    birthYear?: number | null
  ): Promise<CombinedCredits> {
    const allCredits = [...credits.cast, ...credits.crew];
    const enriched = await this.enrichTVCreditsWithAirDates(allCredits, birthYear);

    // Split back into cast and crew
    const enrichedCast = enriched.filter(c =>
      credits.cast.some(original =>
        original.id === c.id &&
        original.media_type === c.media_type &&
        original.character === c.character
      )
    );
    const enrichedCrew = enriched.filter(c =>
      credits.crew.some(original =>
        original.id === c.id &&
        original.media_type === c.media_type &&
        original.job === c.job
      )
    );

    return {
      cast: enrichedCast,
      crew: enrichedCrew,
    };
  }

  // ==========================================================================
  // Maintenance Operations
  // ==========================================================================

  /**
   * Invalidate cached person
   */
  async invalidatePerson(tmdbId: number): Promise<void> {
    try {
      await pool.query('DELETE FROM person_cache WHERE tmdb_id = $1', [tmdbId]);
      logger.debug(`🗑️ Invalidated person cache for ID: ${tmdbId}`);
    } catch (error) {
      logger.error('Error invalidating person cache:', error);
    }
  }

  /**
   * Clean up expired cache entries
   */
  async cleanupExpiredEntries(): Promise<number> {
    try {
      const result = await pool.query(
        'DELETE FROM person_cache WHERE expires_at <= NOW()'
      );

      if (result.rowCount && result.rowCount > 0) {
        logger.debug(`🗑️ Cleaned up ${result.rowCount} expired person cache entries`);
      }

      return result.rowCount || 0;
    } catch (error) {
      logger.error('Error cleaning up expired person cache:', error);
      return 0;
    }
  }

  /**
   * Get cache statistics
   */
  async getCacheStats(): Promise<PersonCacheStats> {
    try {
      const [totalResult, expiredResult, oldestResult, newestResult] =
        await Promise.all([
          pool.query('SELECT COUNT(*) as count FROM person_cache'),
          pool.query('SELECT COUNT(*) as count FROM person_cache WHERE expires_at <= NOW()'),
          pool.query('SELECT MIN(created_at) as oldest FROM person_cache'),
          pool.query('SELECT MAX(created_at) as newest FROM person_cache'),
        ]);

      return {
        total: parseInt(totalResult.rows[0].count),
        expired: parseInt(expiredResult.rows[0].count),
        oldestEntry: oldestResult.rows[0].oldest,
        newestEntry: newestResult.rows[0].newest,
      };
    } catch (error) {
      logger.error('Error getting person cache stats:', error);
      return {
        total: 0,
        expired: 0,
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
      const result = await pool.query('DELETE FROM person_cache');
      const count = result.rowCount || 0;
      logger.info(`🗑️ Cleared all ${count} person cache entries`);
      return count;
    } catch (error) {
      logger.error('Error clearing person cache:', error);
      return 0;
    }
  }
}

// Export singleton instance
export default new PersonCacheService();
