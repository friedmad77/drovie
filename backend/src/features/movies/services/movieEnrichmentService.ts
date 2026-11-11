/**
 * Movie Enrichment Service
 * Handles image enrichment (Fanart.tv) and downloading request updates.
 * Extracted from movies.ts
 *
 * Content-rating extraction used to live here; it moved to
 * `shared/tmdb/contentRating.ts` so `shared/tmdb/` could stop importing this
 * module. Import `extractUSContentRating` from there.
 */

import { pool } from '../../../shared/database/db';
import fanartService from '../../external-services/services/fanartService';
import { STAMP_AVAILABLE_AT } from '../../../shared/utils/requestSql';
import { backdropUrl } from '../../../shared/tmdb/imageUrls';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('MovieEnrichment');

class MovieEnrichmentService {
  /**
   * Update downloading requests when movie is found in Plex
   * Changes status from 'acquiring' to 'available'
   */
  async updateDownloadingRequestsIfAvailable(title: string, year: string, isAvailable: boolean): Promise<void> {
    if (!isAvailable) {
      return;
    }

    try {
      // Find any requests with status 'acquiring' for this movie
      const result = await pool.query(
        `UPDATE requests
         SET status = 'available',
             ${STAMP_AVAILABLE_AT}
         WHERE status = 'acquiring'
         AND (
           title ILIKE $1
           OR (title ILIKE $2 AND EXTRACT(YEAR FROM release_date::date) = $3)
         )
         RETURNING id, title`,
        [`%${title}%`, title, parseInt(year)]
      );

      if (result.rows.length > 0) {
        logger.info(`🎬 Updated ${result.rows.length} downloading request(s) to 'available' for "${title}" (${year})`);
        result.rows.forEach(row => {
          logger.info(`  - Request ID ${row.id}: ${row.title}`);
        });
      }
    } catch (error) {
      logger.error('Error updating downloading requests:', error);
    }
  }

  /**
   * Fallback to Fanart.tv for clearLogo and backgroundSquare images
   * Used when Plex doesn't have these images
   */
  async enrichWithFanartImages(
    movieId: number,
    currentClearLogo: string | null,
    currentBackgroundSquare: string | null,
    backdropPath?: string | null
  ): Promise<{ clearLogo: string | null; backgroundSquare: string | null }> {
    let clearLogo = currentClearLogo;
    let backgroundSquare = currentBackgroundSquare;

    if (!clearLogo || !backgroundSquare) {
      try {
        const fanartImages = await fanartService.getMovieImages(movieId);
        if (fanartImages) {
          if (!clearLogo && fanartImages.clearLogo) {
            clearLogo = fanartImages.clearLogo;
            logger.debug(`✅ Found clearLogo from Fanart.tv for movie ${movieId}`);
          }
          if (!backgroundSquare && fanartImages.background) {
            backgroundSquare = fanartImages.background;
            logger.debug(`✅ Found backgroundSquare from Fanart.tv for movie ${movieId}`);
          }
        }
      } catch (fanartError) {
        logger.debug(`Fanart.tv fallback failed for movie ${movieId}:`, fanartError);
        // Non-critical - continue without Fanart.tv images
      }
    }

    // Final fallback: Use TMDB backdrop_path as backgroundSquare when we have a clearLogo but no background
    if (clearLogo && !backgroundSquare && backdropPath) {
      backgroundSquare = backdropUrl(backdropPath, 'w1280')!;
    }

    return { clearLogo, backgroundSquare };
  }

}

export default new MovieEnrichmentService();
