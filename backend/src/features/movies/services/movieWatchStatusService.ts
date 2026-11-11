/**
 * Movie Watch Status Service
 * Handles watch status lookups from Plex with multi-tier fallback
 * Extracted from movies.ts getMovieWatchStatus helper (lines 1031-1152)
 */

import { pool } from '../../../shared/database/db';
import plexSearchService from '../../plex/services/plexSearchService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('MovieWatchStatus');

export interface MovieWatchStatus {
  isWatched: boolean;
  viewCount?: number;
  plexRatingKey?: string;
  lastViewedAt?: number;
}

class MovieWatchStatusService {
  /**
   * Get watch status for a movie using multi-tier lookup:
   * 1. Check requests database for stored Plex rating key
   * 2. Check plex_movies sync database by TMDB ID
   * 3. Fallback: title + year search in plex_movies
   * 4. Final fallback: live Plex API search and cache result
   */
  async getMovieWatchStatus(
    tmdbId: number,
    movieTitle: string,
    movieYear: string | null,
    userPlexToken: string
  ): Promise<MovieWatchStatus | null> {
    try {
      const movieDisplayName = movieYear ? `${movieTitle} (${movieYear})` : movieTitle;

      // Tier 1: Try to find using stored rating key from requests database
      const requestQuery = `
        SELECT plex_movie_key, title, year
        FROM requests
        WHERE tmdb_id = $1
          AND plex_available = true
          AND plex_movie_key IS NOT NULL
        LIMIT 1
      `;
      const requestResult = await pool.query(requestQuery, [tmdbId]);

      if (requestResult.rows.length > 0) {
        const request = requestResult.rows[0];
        const watchStatus = await plexSearchService.getUserMovieWatchStatus(request.plex_movie_key, userPlexToken);
        return {
          ...watchStatus,
          plexRatingKey: request.plex_movie_key
        };
      }

      // Tier 2: Check plex_movies sync database by TMDB ID
      const plexMovieQuery = `
        SELECT plex_rating_key, title, year
        FROM plex_movies
        WHERE tmdb_id = $1
          AND is_active = true
        ORDER BY synced_at DESC
        LIMIT 1
      `;
      const plexMovieResult = await pool.query(plexMovieQuery, [tmdbId]);

      if (plexMovieResult.rows.length > 0) {
        const plexMovie = plexMovieResult.rows[0];
        const watchStatus = await plexSearchService.getUserMovieWatchStatus(plexMovie.plex_rating_key, userPlexToken);
        return {
          ...watchStatus,
          plexRatingKey: plexMovie.plex_rating_key
        };
      }

      // Tier 3: TMDB ID lookup failed, try title + year fallback search
      if (movieYear) {
        const titleYearQuery = `
          SELECT plex_rating_key, title, year, tmdb_id
          FROM plex_movies
          WHERE LOWER(title) = LOWER($1)
            AND year = $2
            AND is_active = true
          ORDER BY synced_at DESC
          LIMIT 1
        `;
        const titleYearResult = await pool.query(titleYearQuery, [movieTitle, parseInt(movieYear)]);

        if (titleYearResult.rows.length > 0) {
          const plexMovie = titleYearResult.rows[0];

          // Update the TMDB ID in the sync database if it's missing
          if (!plexMovie.tmdb_id) {
            try {
              await pool.query(
                'UPDATE plex_movies SET tmdb_id = $1 WHERE plex_rating_key = $2',
                [tmdbId, plexMovie.plex_rating_key]
              );
            } catch (updateError) {
              logger.warn(`⚠️ Failed to update TMDB ID for movie "${movieDisplayName}":`, updateError);
            }
          }

          const watchStatus = await plexSearchService.getUserMovieWatchStatus(plexMovie.plex_rating_key, userPlexToken);
          return {
            ...watchStatus,
            plexRatingKey: plexMovie.plex_rating_key
          };
        }
      }

      // Tier 4: Final fallback - search live Plex API and cache the result
      try {
        const plexAvailability = await plexSearchService.getMovieAvailabilityWithRatingKey(movieTitle, movieYear || undefined, tmdbId);

        if (plexAvailability.isAvailable && plexAvailability.ratingKey) {
          // Cache this movie in our sync database for future lookups
          try {
            await pool.query(`
              INSERT INTO plex_movies (plex_rating_key, plex_library_key, title, year, tmdb_id, is_active, synced_at)
              VALUES ($1, $2, $3, $4, $5, true, CURRENT_TIMESTAMP)
              ON CONFLICT (plex_rating_key) DO UPDATE SET
                plex_library_key = EXCLUDED.plex_library_key,
                tmdb_id = EXCLUDED.tmdb_id,
                synced_at = CURRENT_TIMESTAMP
            `, [plexAvailability.ratingKey, plexAvailability.libraryKey, movieTitle, parseInt(movieYear || '0'), tmdbId]);
          } catch (cacheError) {
            logger.warn(`⚠️ Failed to cache movie "${movieDisplayName}" in sync database:`, cacheError);
          }

          // Get the watch status
          const watchStatus = await plexSearchService.getUserMovieWatchStatus(plexAvailability.ratingKey, userPlexToken);
          return {
            ...watchStatus,
            plexRatingKey: plexAvailability.ratingKey
          };
        }
      } catch (plexError) {
        logger.warn(`⚠️ Live Plex API fallback failed for "${movieDisplayName}":`, plexError);
      }

      // No movie found anywhere
      return null;

    } catch (error) {
      logger.error('Error getting movie watch status for enrichment:', error);
      return null;
    }
  }
}

export default new MovieWatchStatusService();
