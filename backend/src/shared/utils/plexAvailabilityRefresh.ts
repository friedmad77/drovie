/**
 * Shared Plex availability refresh utilities
 * Extracted from movies.ts where two patterns exist:
 * 1. Batch DB-only override check (trending/now-playing) - fast, no Plex API calls
 * 2. DB check + Plex API fallback (streaming/similar/recommendations) - thorough
 */

import { pool } from '../database/db';
import plexSearchService from '../../features/plex/services/plexSearchService';
import { extractYearFromRequest } from './dateUtils';
import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('PlexAvailability');

interface MovieWithPlex {
  id: number;
  title: string;
  release_date?: string;
  isAvailableOnPlex?: boolean;
  isManualOverride?: boolean;
  ratingKey?: string;
}

/**
 * Batch refresh Plex availability using DB-only override check
 * Only checks plex_availability table for manual overrides - does NOT call Plex API
 * The cached isAvailableOnPlex value is trusted; it gets updated by the scheduler
 * Used in: trending/week, now-playing
 */
export async function refreshPlexAvailabilityBatch<T extends MovieWithPlex>(movies: T[]): Promise<T[]> {
  // Batch fetch all manual overrides and rating keys in parallel
  const movieIds = movies.map(m => m.id);
  const [overridesResult, ratingKeysResult] = await Promise.all([
    pool.query(
      'SELECT tmdb_id, is_available FROM plex_availability WHERE tmdb_id = ANY($1)',
      [movieIds]
    ),
    pool.query(
      'SELECT tmdb_id, plex_rating_key FROM plex_movies WHERE tmdb_id = ANY($1) AND is_active = true',
      [movieIds]
    )
  ]);

  // Build maps for O(1) lookups
  const overridesMap = new Map<number, boolean>();
  for (const row of overridesResult.rows) {
    overridesMap.set(row.tmdb_id, row.is_available);
  }

  const ratingKeyMap = new Map<number, string>();
  for (const row of ratingKeysResult.rows) {
    ratingKeyMap.set(row.tmdb_id, row.plex_rating_key);
  }

  // Apply overrides and rating keys to movies
  return movies.map((movie) => {
    const result = { ...movie };
    if (overridesMap.has(movie.id)) {
      result.isAvailableOnPlex = overridesMap.get(movie.id);
      result.isManualOverride = true;
    }
    const ratingKey = ratingKeyMap.get(movie.id);
    if (ratingKey) {
      result.ratingKey = ratingKey;
    }
    return result;
  });
}

/**
 * Refresh Plex availability with DB check + Plex API fallback
 * First checks plex_availability table, then falls back to plexSearchService
 * Used in: streaming, similar, recommendations
 */
export async function refreshPlexAvailabilityWithFallback<T extends MovieWithPlex>(movies: T[]): Promise<T[]> {
  // Batch fetch overrides and rating keys upfront (2 queries total)
  const movieIds = movies.map(m => m.id);
  const [overridesResult, ratingKeysResult] = await Promise.all([
    pool.query(
      'SELECT tmdb_id, is_available FROM plex_availability WHERE tmdb_id = ANY($1)',
      [movieIds]
    ),
    pool.query(
      'SELECT tmdb_id, plex_rating_key FROM plex_movies WHERE tmdb_id = ANY($1) AND is_active = true',
      [movieIds]
    )
  ]);

  const overridesMap = new Map<number, boolean>();
  for (const row of overridesResult.rows) {
    overridesMap.set(row.tmdb_id, row.is_available);
  }
  const ratingKeyMap = new Map<number, string>();
  for (const row of ratingKeysResult.rows) {
    ratingKeyMap.set(row.tmdb_id, row.plex_rating_key);
  }

  return Promise.all(movies.map(async (movie) => {
    try {
      const ratingKey = ratingKeyMap.get(movie.id);
      if (overridesMap.has(movie.id)) {
        return {
          ...movie,
          isAvailableOnPlex: overridesMap.get(movie.id),
          isManualOverride: true,
          ...(ratingKey && { ratingKey })
        };
      }
      // Fallback to PlexService if not in database
      const releaseYear = extractYearFromRequest(movie);
      const isAvailable = await plexSearchService.isMovieAvailable(movie.title, releaseYear, movie.id);
      return {
        ...movie,
        isAvailableOnPlex: isAvailable,
        isManualOverride: false,
        ...(ratingKey && { ratingKey })
      };
    } catch (error) {
      logger.error(`Error refreshing Plex availability for movie ${movie.id}:`, error);
      return movie;
    }
  }));
}
