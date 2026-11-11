/**
 * TV Watch Status Service
 * Handles TV episode watch status lookups from Plex with database fallback
 * Extracted from tv-shows.ts getTVEpisodeWatchStatus helper
 */

import { pool } from '../../../shared/database/db';
import plexSearchService from '../../plex/services/plexSearchService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('TVWatchStatus');

export interface TVEpisodeWatchStatus {
  isWatched: boolean;
  viewCount?: number;
  plexRatingKey?: string;
  lastViewedAt?: number;
  viewOffset?: number;
  duration?: number;
}

class TVWatchStatusService {
  async getTVEpisodeWatchStatus(
    tvShowId: number,
    seasonNumber: number,
    episodeNumber: number,
    userPlexToken: string
  ): Promise<TVEpisodeWatchStatus | null> {
    try {
      // Look up the episode rating key from the plex_tv_episodes table
      const episodeQuery = `
        SELECT pte.plex_rating_key
        FROM plex_tv_episodes pte
        JOIN plex_tv_shows pts ON pte.show_rating_key = pts.plex_rating_key
        WHERE pts.tmdb_id = $1
          AND pte.season_number = $2
          AND pte.episode_number = $3
          AND pte.is_active = true
        LIMIT 1
      `;

      const episodeResult = await pool.query(episodeQuery, [tvShowId, seasonNumber, episodeNumber]);

      if (episodeResult.rows.length > 0) {
        const episode = episodeResult.rows[0];

        try {
          // Try to get watch status from Plex first
          const watchStatus = await plexSearchService.getUserEpisodeWatchStatus(episode.plex_rating_key, userPlexToken);
          return {
            ...watchStatus,
            plexRatingKey: episode.plex_rating_key
          };
        } catch (error) {
          logger.warn(`Failed to get watch status from Plex for episode ${episode.plex_rating_key}, using database data:`, error);

          // Fallback to database watch data (useful for testing and when Plex is unavailable)
          const dbEpisodeQuery = `
            SELECT view_count, last_viewed_at FROM plex_tv_episodes
            WHERE plex_rating_key = $1 AND is_active = true
          `;
          const dbEpisodeResult = await pool.query(dbEpisodeQuery, [episode.plex_rating_key]);

          if (dbEpisodeResult.rows.length > 0) {
            const dbEpisode = dbEpisodeResult.rows[0];
            return {
              isWatched: (dbEpisode.view_count || 0) > 0,
              viewCount: dbEpisode.view_count || 0,
              lastViewedAt: dbEpisode.last_viewed_at ? Math.floor(dbEpisode.last_viewed_at.getTime() / 1000) : undefined,
              plexRatingKey: episode.plex_rating_key
            };
          }

          // Return default if no data available
          return {
            isWatched: false,
            viewCount: 0,
            plexRatingKey: episode.plex_rating_key
          };
        }
      }

      return null;
    } catch (error) {
      logger.error(`❌ Error getting TV episode watch status for enrichment ${tvShowId} S${seasonNumber}E${episodeNumber}:`, error);
      return null;
    }
  }
}

export default new TVWatchStatusService();
