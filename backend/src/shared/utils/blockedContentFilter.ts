/**
 * Shared blocked content filtering utilities
 * Extracted from movies.ts (~7 inline copies) and tv-shows.ts (~3 inline copies)
 */

import { pool } from '../database/db';
import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('BlockedContent');

/**
 * Filter out blocked movies from a list
 * Queries the blocked_movies table and removes matching items by TMDB ID
 */
export async function filterBlockedMovies<T extends { id: number }>(movies: T[], context?: string): Promise<T[]> {
  try {
    const blockedMoviesResult = await pool.query('SELECT tmdb_id FROM blocked_movies');
    const blockedIds = new Set(blockedMoviesResult.rows.map(row => row.tmdb_id));

    if (blockedIds.size > 0) {
      const originalCount = movies.length;
      const filtered = movies.filter(movie => !blockedIds.has(movie.id));
      const filteredCount = originalCount - filtered.length;
      if (filteredCount > 0) {
        logger.info(`🚫 Filtered out ${filteredCount} blocked movies${context ? ` from ${context}` : ''}`);
      }
      return filtered;
    }
    return movies;
  } catch (error) {
    logger.error(`Error filtering blocked movies${context ? ` from ${context}` : ''}:`, error);
    return movies;
  }
}

/**
 * Filter out blocked TV shows from a list
 * Queries the blocked_tv_shows table and removes matching items by TMDB ID
 */
export async function filterBlockedTVShows<T extends { id: number }>(shows: T[], context?: string): Promise<T[]> {
  try {
    const blockedShowsResult = await pool.query(
      'SELECT tmdb_id FROM blocked_tv_shows WHERE tmdb_id IS NOT NULL'
    ).catch(() => ({ rows: [] }));
    const blockedIds = new Set(blockedShowsResult.rows.map(row => row.tmdb_id));

    if (blockedIds.size > 0) {
      const originalCount = shows.length;
      const filtered = shows.filter(show => !blockedIds.has(show.id));
      const filteredCount = originalCount - filtered.length;
      if (filteredCount > 0) {
        logger.info(`🚫 Filtered out ${filteredCount} blocked TV shows${context ? ` from ${context}` : ''}`);
      }
      return filtered;
    }
    return shows;
  } catch (error) {
    logger.error(`Error filtering blocked TV shows${context ? ` from ${context}` : ''}:`, error);
    return shows;
  }
}

/**
 * Filter out blocked media from a list using the unified blocked_media table
 * Used for recommendations where media_type distinguishes movies vs TV shows
 */
export async function filterBlockedMedia<T extends { id: number }>(items: T[], mediaType: 'movie' | 'tv', context?: string): Promise<T[]> {
  try {
    const blockedResult = await pool.query(
      'SELECT tmdb_id FROM blocked_media WHERE media_type = $1',
      [mediaType]
    );
    const blockedIds = new Set(blockedResult.rows.map(row => row.tmdb_id));

    if (blockedIds.size > 0) {
      const originalCount = items.length;
      const filtered = items.filter(item => !blockedIds.has(item.id));
      const filteredCount = originalCount - filtered.length;
      if (filteredCount > 0) {
        logger.info(`🚫 Filtered out ${filteredCount} blocked ${mediaType} items${context ? ` from ${context}` : ''}`);
      }
      return filtered;
    }
    return items;
  } catch (error) {
    logger.error(`Error filtering blocked ${mediaType} items${context ? ` from ${context}` : ''}:`, error);
    return items;
  }
}
