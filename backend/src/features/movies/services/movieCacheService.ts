/**
 * Movie Cache Service
 * Owns all in-memory caches and cache management for movies
 * Extracted from movies.ts lines 136-487
 */

import { pool } from '../../../shared/database/db';
import settingsService from '../../admin/services/settingsService';
import ApiResponseCacheService, { CacheType } from '../../admin/services/apiResponseCacheService';
import { createServiceLogger } from '../../../utils/logger';
import tmdbCacheService from './tmdbCacheService';

const logger = createServiceLogger('MovieCache');

export interface TMDBMovieCreditPerson {
  id?: number;
  name?: string;
  job?: string;
  known_for_department?: string;
  [key: string]: unknown;
}

export interface TMDBMovieCredits {
  cast: TMDBMovieCreditPerson[];
  crew: TMDBMovieCreditPerson[];
}

// Cache interfaces
interface RTCache {
  [imdbId: string]: {
    data: { critics_score?: number; audience_score?: number } | null;
    timestamp: number;
  };
}

interface TMDBSearchCache {
  [cacheKey: string]: {
    data: unknown;
    timestamp: number;
    expiresAt: number;
  };
}

interface TMDBMovieCache {
  [movieId: string]: {
    data: unknown;
    timestamp: number;
    expiresAt: number;
  };
}

interface TraktCache {
  [cacheKey: string]: {
    data: unknown;
    timestamp: number;
    expiresAt: number;
  };
}

interface PersonCreditsFastCache {
  [cacheKey: string]: {
    data: unknown;
    timestamp: number;
    expiresAt: number;
  };
}

class MovieCacheService {
  private rottenTomatoesCache: RTCache = {};
  private tmdbSearchCache: TMDBSearchCache = {};
  private tmdbMovieCache: TMDBMovieCache = {};
  private traktCache: TraktCache = {};
  private personCreditsFastCache: PersonCreditsFastCache = {};
  readonly apiCacheService: ApiResponseCacheService;

  constructor() {
    this.apiCacheService = new ApiResponseCacheService(pool);

    // Run cleanup every hour (only in non-test environments)
    if (process.env.NODE_ENV !== 'test') {
      setInterval(() => this.cleanupExpiredCache(), 60 * 60 * 1000);
    }
  }

  // Helper function to get cache duration from settings
  async getCacheDuration(): Promise<number> {
    try {
      const setting = await settingsService.getSetting('cache_movie_data_hours');
      const hours = parseInt(setting?.value || '24', 10);
      return hours * 60 * 60 * 1000; // Convert hours to milliseconds
    } catch (error) {
      logger.warn('Failed to get cache duration setting, using default 24 hours:', error);
      return 24 * 60 * 60 * 1000; // Default 24 hours in milliseconds
    }
  }

  // Helper function to get next 1 AM timestamp
  getNext1AMTimestamp(): number {
    const now = new Date();
    const next1AM = new Date();

    // Set to 1 AM today
    next1AM.setHours(1, 0, 0, 0);

    // If it's already past 1 AM today, set to 1 AM tomorrow
    if (now.getTime() >= next1AM.getTime()) {
      next1AM.setDate(next1AM.getDate() + 1);
    }

    return next1AM.getTime();
  }

  // Helper function to create cache key for TMDB search
  createSearchCacheKey(params: Record<string, unknown>): string {
    const keys = Object.keys(params).sort();
    return keys.map(key => `${key}:${params[key]}`).join('|');
  }

  // Clean up expired cache entries periodically
  async cleanupExpiredCache(): Promise<void> {
    const now = Date.now();
    const cacheDuration = await this.getCacheDuration();

    // Clean RT cache
    Object.keys(this.rottenTomatoesCache).forEach(imdbId => {
      if (now - this.rottenTomatoesCache[imdbId].timestamp >= cacheDuration) {
        delete this.rottenTomatoesCache[imdbId];
      }
    });

    // Clean TMDB search cache
    Object.keys(this.tmdbSearchCache).forEach(cacheKey => {
      if (now >= this.tmdbSearchCache[cacheKey].expiresAt) {
        delete this.tmdbSearchCache[cacheKey];
      }
    });

    // Clean TMDB movie cache
    Object.keys(this.tmdbMovieCache).forEach(movieId => {
      if (now >= this.tmdbMovieCache[movieId].expiresAt) {
        delete this.tmdbMovieCache[movieId];
      }
    });

    // Clean Trakt cache
    Object.keys(this.traktCache).forEach(cacheKey => {
      if (now >= this.traktCache[cacheKey].expiresAt) {
        delete this.traktCache[cacheKey];
      }
    });

    // Clean person credits fast cache
    Object.keys(this.personCreditsFastCache).forEach(cacheKey => {
      if (now >= this.personCreditsFastCache[cacheKey].expiresAt) {
        delete this.personCreditsFastCache[cacheKey];
      }
    });
  }

  // --- TMDB Search Cache ---

  getCachedTMDBSearch(cacheKey: string): unknown | null {
    const cached = this.tmdbSearchCache[cacheKey];
    if (cached && Date.now() < cached.expiresAt) {
      return cached.data;
    }
    return null;
  }

  cacheTMDBSearch(cacheKey: string, data: unknown): void {
    const expiresAt = this.getNext1AMTimestamp();
    this.tmdbSearchCache[cacheKey] = {
      data,
      timestamp: Date.now(),
      expiresAt
    };
  }

  // --- TMDB Movie Cache (basic, for enrich endpoint) ---

  getCachedTMDBMovie(movieId: string): unknown | null {
    const cached = this.tmdbMovieCache[`basic_${movieId}`];
    if (cached && Date.now() < cached.expiresAt) {
      return cached.data;
    }
    return null;
  }

  cacheTMDBMovie(movieId: string, data: unknown): void {
    const expiresAt = this.getNext1AMTimestamp();
    this.tmdbMovieCache[`basic_${movieId}`] = {
      data,
      timestamp: Date.now(),
      expiresAt
    };
  }

  // --- TMDB Movie Details Cache (detailed, for details endpoint, DB-backed) ---

  async getCachedTMDBMovieDetails(movieId: string): Promise<unknown | null> {
    return await this.apiCacheService.getCachedResponse('tmdb_movie_details', movieId);
  }

  async cacheTMDBMovieDetails(movieId: string, data: unknown): Promise<void> {
    await this.apiCacheService.setCachedResponse('tmdb_movie_details', data, movieId);
  }

  async getCachedTMDBMovieCredits(movieId: string | number): Promise<TMDBMovieCredits | null> {
    const cached = await this.apiCacheService.getCachedResponse(CacheType.TMDB_MOVIE_CREDITS, movieId);
    return (cached as TMDBMovieCredits | null) ?? null;
  }

  async cacheTMDBMovieCredits(movieId: string | number, credits: TMDBMovieCredits, ttlSeconds?: number): Promise<void> {
    await this.apiCacheService.setCachedResponse(CacheType.TMDB_MOVIE_CREDITS, credits, movieId, undefined, ttlSeconds);
  }

  // --- Person Credits Fast Cache ---
  //
  // Bypasses TMDB on the iOS detail page's "More from {actor}" shelves
  // (a single tap fans out two of these calls and they've been observed
  // to take 2-7s on cold-cache TMDB runs). 1-hour TTL — actor
  // filmographies grow monotonically, so staleness is always missing
  // a brand-new credit, never showing a wrong one.

  private static readonly PERSON_CREDITS_FAST_TTL_MS = 60 * 60 * 1000;

  getCachedPersonCreditsFast(cacheKey: string): unknown | null {
    const cached = this.personCreditsFastCache[cacheKey];
    if (cached && Date.now() < cached.expiresAt) {
      return cached.data;
    }
    return null;
  }

  cachePersonCreditsFast(cacheKey: string, data: unknown): void {
    this.personCreditsFastCache[cacheKey] = {
      data,
      timestamp: Date.now(),
      expiresAt: Date.now() + MovieCacheService.PERSON_CREDITS_FAST_TTL_MS
    };
  }

  async getCachedTMDBMovieCreditsBatch(movieIds: (string | number)[]): Promise<Map<string, TMDBMovieCredits>> {
    const out = new Map<string, TMDBMovieCredits>();
    if (movieIds.length === 0) return out;

    const cached = await this.apiCacheService.getCachedResponsesBatch(CacheType.TMDB_MOVIE_CREDITS, movieIds, { allowExpired: true });
    for (const [movieId, payload] of cached) {
      if (payload) out.set(movieId, payload as TMDBMovieCredits);
    }
    return out;
  }

  // --- TMDB TV Credits Cache (DB-backed, mirrors tmdb_movie_credits) ---

  async getCachedTMDBTVCredits(tvId: string | number): Promise<TMDBMovieCredits | null> {
    const cached = await this.apiCacheService.getCachedResponse(CacheType.TMDB_TV_CREDITS, tvId);
    return (cached as TMDBMovieCredits | null) ?? null;
  }

  async cacheTMDBTVCredits(tvId: string | number, credits: TMDBMovieCredits, ttlSeconds?: number): Promise<void> {
    await this.apiCacheService.setCachedResponse(CacheType.TMDB_TV_CREDITS, credits, tvId, undefined, ttlSeconds);
  }

  async getCachedTMDBTVCreditsBatch(tvIds: (string | number)[]): Promise<Map<string, TMDBMovieCredits>> {
    const out = new Map<string, TMDBMovieCredits>();
    if (tvIds.length === 0) return out;

    const cached = await this.apiCacheService.getCachedResponsesBatch(CacheType.TMDB_TV_CREDITS, tvIds, { allowExpired: true });
    for (const [tvId, payload] of cached) {
      if (payload) out.set(tvId, payload as TMDBMovieCredits);
    }
    return out;
  }

  // --- Admin Cache Management ---

  async clearAllCaches(): Promise<{
    cleared: {
      memoryCache: { tmdbSearch: number; trakt: number };
      databaseCache: number;
      total: number;
    };
    timestamp: string;
  }> {
    // Count remaining memory caches
    const searchCount = Object.keys(this.tmdbSearchCache).length;
    const traktCount = Object.keys(this.traktCache).length;

    // Clear remaining memory caches
    Object.keys(this.tmdbSearchCache).forEach(key => delete this.tmdbSearchCache[key]);
    Object.keys(this.traktCache).forEach(key => delete this.traktCache[key]);

    // Clear database API response cache
    let dbCacheCount = 0;
    try {
      dbCacheCount = await this.apiCacheService.clearAllCache();
    } catch (error) {
      logger.error('Error clearing database cache:', error);
    }

    logger.info('🧹 Manual cache clear:', {
      memoryCache: {
        tmdbSearch: searchCount,
        trakt: traktCount
      },
      databaseCache: dbCacheCount,
      note: 'Rotten Tomatoes and TMDB movie details are now in database cache',
      timestamp: new Date().toISOString()
    });

    return {
      cleared: {
        memoryCache: {
          tmdbSearch: searchCount,
          trakt: traktCount
        },
        databaseCache: dbCacheCount,
        total: searchCount + traktCount + dbCacheCount
      },
      timestamp: new Date().toISOString()
    };
  }

  clearMovieCache(movieId: string): {
    movieId: string;
    wasInCache: boolean;
    timestamp: string;
  } {
    const wasInCache = this.tmdbMovieCache[movieId] !== undefined;

    if (wasInCache) {
      delete this.tmdbMovieCache[movieId];
      logger.info(`🧹 Movie cache cleared for ID: ${movieId}`);
    }

    return {
      movieId,
      wasInCache,
      timestamp: new Date().toISOString()
    };
  }

  async getCacheStats(): Promise<{
    apiResponseCache: unknown;
    tmdbCache: unknown;
    legacyCache: unknown;
    totalEntries: number;
    totalExpired: number;
    lastCleanup: string;
  }> {
    // Get database cache statistics
    const dbCacheStats = await this.apiCacheService.getCacheStats();

    // Get TMDB cache statistics (new unified movie/TV cache)
    const tmdbCacheStats = await tmdbCacheService.getCacheStats();

    // Get memory cache statistics for remaining legacy caches
    const now = Date.now();

    const searchStats = {
      total: Object.keys(this.tmdbSearchCache).length,
      expired: Object.values(this.tmdbSearchCache).filter(entry => now >= entry.expiresAt).length
    };

    // Legacy memory cache stats (only TMDB search still uses memory cache)
    const legacyMemoryCache = {
      tmdbSearch: searchStats,
      totalEntries: searchStats.total,
      totalExpired: searchStats.expired
    };

    return {
      // New database-backed API response cache
      apiResponseCache: dbCacheStats,

      // TMDB individual item cache (movies + TV shows)
      tmdbCache: tmdbCacheStats,

      // Legacy memory cache (for search, movie details, ratings)
      legacyCache: legacyMemoryCache,

      // Combined totals
      totalEntries: (dbCacheStats as { total: number }).total + (tmdbCacheStats as { total: number }).total + legacyMemoryCache.totalEntries,
      totalExpired: (dbCacheStats as { expired: number }).expired + (tmdbCacheStats as { expired: number }).expired + legacyMemoryCache.totalExpired,
      lastCleanup: new Date(Date.now()).toISOString()
    };
  }
}

export default new MovieCacheService();
