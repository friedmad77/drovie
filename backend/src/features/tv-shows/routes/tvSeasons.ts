import { Router } from 'express';
import { createServiceLogger } from '../../../utils/logger';
import axios from 'axios';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import configHelper from '../../../shared/utils/configHelper';
import { pool } from '../../../shared/database/db';
import plexSearchService from '../../plex/services/plexSearchService';
import type { TVShowAvailability } from '../../plex/services/plexUtils';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { handleExternalAPIError } from '../../../shared/utils/apiErrorHandler';
import tvWatchStatusService from '../services/tvWatchStatusService';

const logger = createServiceLogger('TVSeasons');
const router = Router();

// Get TV show season details
router.get('/:id/season/:season_number', authenticateToken, async (req, res) => {
  const { id, season_number } = req.params;
  const user = (req as AuthenticatedRequest).user;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    // Get season data and credits in parallel from TMDB
    const [seasonResponse, creditsResponse] = await Promise.all([
      tmdbGet(`/tv/${id}/season/${season_number}`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US'
        }
      }),
      tmdbGet(`/tv/${id}/season/${season_number}/credits`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US'
        }
      }).catch((error) => {
        logger.warn(`Could not fetch season ${season_number} credits for TV show ${id}:`, error);
        return { data: { cast: [] } }; // Return empty cast if credits fail
      })
    ]);

    const seasonData = seasonResponse.data;
    const creditsData = creditsResponse.data;

    // Get TV show details to get the title for Plex lookup
    let tvShowAvailability: TVShowAvailability | null = null;
    try {
      const tvShowResponse = await tmdbGet(`/tv/${id}`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US'
        }
      });

      const tvShowData = tvShowResponse.data;
      const year = tvShowData.first_air_date ? new Date(tvShowData.first_air_date).getFullYear() : undefined;

      // Check Plex availability for this TV show
      tvShowAvailability = await plexSearchService.getTVShowAvailability(tvShowData.name, year, tvShowData.id);
    } catch (plexError) {
      logger.warn('Could not check Plex availability for TV show:', plexError);
    }

    // Get episode request statuses from database to include episodes detected as available
    const episodeRequestStatuses: Map<string, {status: string, plex_available: boolean}> = new Map();
    try {
      const episodeStatusQuery = `
        SELECT r.season_number, r.episode_number, r.status, r.plex_available
        FROM requests r
        JOIN tv_shows tv ON r.show_id = tv.id
        WHERE tv.tmdb_id = $1
          AND r.content_type = 'episode'
          AND r.season_number = $2
      `;
      const episodeStatusResult = await pool.query(episodeStatusQuery, [parseInt(id), parseInt(season_number)]);

      for (const row of episodeStatusResult.rows) {
        const key = `${row.season_number}:${row.episode_number}`;
        episodeRequestStatuses.set(key, {
          status: row.status,
          plex_available: row.plex_available
        });
      }
    } catch (dbError) {
      logger.warn('Could not fetch episode request statuses from database:', dbError);
    }

    // Process cast data - limit to first 20 cast members for performance
    const cast = creditsData.cast?.slice(0, 20).map((member: {
      id: number;
      name: string;
      character: string;
      profile_path: string | null;
      order: number;
    }) => ({
      id: member.id,
      name: member.name,
      character: member.character,
      profile_path: member.profile_path,
      order: member.order
    })) || [];

    // Transform to our Season format with episode availability
    const season = {
      id: seasonData.id,
      name: seasonData.name,
      overview: seasonData.overview,
      poster_path: seasonData.poster_path,
      season_number: seasonData.season_number,
      episode_count: seasonData.episodes?.length || 0,
      air_date: seasonData.air_date,
      cast: cast,
      episodes: await Promise.all(seasonData.episodes?.map(async (episode: {
        id: number;
        name: string;
        overview: string;
        vote_average: number;
        vote_count: number;
        air_date: string;
        episode_number: number;
        season_number: number;
        still_path: string | null;
        runtime: number | null;
        guest_stars?: Array<{
          id: number;
          name: string;
          character: string;
          profile_path: string | null;
          order: number;
        }>;
      }) => {
        // Check if this specific episode is available on Plex
        let isAvailableOnPlex = false;

        // First check real-time Plex availability
        if (tvShowAvailability?.availableSeasons?.[seasonData.season_number]?.availableEpisodes?.[episode.episode_number]) {
          isAvailableOnPlex = tvShowAvailability.availableSeasons[seasonData.season_number].availableEpisodes[episode.episode_number].isAvailable;
        }

        // Only fall back to DB plex_available flag if real-time Plex check was unavailable.
        // When Plex is reachable, its data is authoritative - stale DB flags should not override.
        if (!tvShowAvailability) {
          const episodeKey = `${episode.season_number}:${episode.episode_number}`;
          const dbEpisodeStatus = episodeRequestStatuses.get(episodeKey);
          if (dbEpisodeStatus && dbEpisodeStatus.plex_available) {
            isAvailableOnPlex = true;
          }
        }

        // Get watch status if user has Plex token and episode is available
        let watchStatus = null;
        if (user?.plexToken && isAvailableOnPlex) {
          watchStatus = await tvWatchStatusService.getTVEpisodeWatchStatus(parseInt(id), seasonData.season_number, episode.episode_number, user.plexToken);
        }

        return {
          id: episode.id,
          name: episode.name,
          overview: episode.overview,
          vote_average: episode.vote_average,
          vote_count: episode.vote_count,
          air_date: episode.air_date,
          episode_number: episode.episode_number,
          season_number: episode.season_number,
          still_path: episode.still_path,
          runtime: episode.runtime,
          isAvailableOnPlex,
          watchStatus: watchStatus ? {
            isWatched: watchStatus.isWatched,
            viewCount: watchStatus.viewCount || 0,
            plexRatingKey: watchStatus.plexRatingKey,
            viewOffset: watchStatus.viewOffset,
            duration: watchStatus.duration
          } : null,
          guest_stars: episode.guest_stars?.slice(0, 20).map(gs => ({
            id: gs.id,
            name: gs.name,
            character: gs.character,
            profile_path: gs.profile_path,
            order: gs.order
          })) || []
        };
      }) || []) || []
    };

    res.json(season);
  } catch (error) {
    logger.error('Error fetching TV show season details:', error);
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      return res.status(404).json({ error: 'TV show season not found' });
    }
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});

// Get TV show episode details
router.get('/:id/season/:season_number/episode/:episode_number', async (req, res) => {
  const { id, season_number, episode_number } = req.params;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    const response = await tmdbGet(`/tv/${id}/season/${season_number}/episode/${episode_number}`, {
      params: {
        api_key: TMDB_API_KEY,
        language: 'en-US'
      }
    });

    const episodeData = response.data;

    // Transform to our Episode format
    const episode = {
      id: episodeData.id,
      name: episodeData.name,
      overview: episodeData.overview,
      vote_average: episodeData.vote_average,
      vote_count: episodeData.vote_count,
      air_date: episodeData.air_date,
      episode_number: episodeData.episode_number,
      season_number: episodeData.season_number,
      still_path: episodeData.still_path,
      runtime: episodeData.runtime,
      // Additional episode details
      crew: episodeData.crew,
      guest_stars: episodeData.guest_stars,
      production_code: episodeData.production_code
    };

    res.json(episode);
  } catch (error) {
    logger.error('Error fetching TV show episode details:', error);
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      return res.status(404).json({ error: 'TV show episode not found' });
    }
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});

export default router;
