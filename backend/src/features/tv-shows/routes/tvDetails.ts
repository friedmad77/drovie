import { Router } from 'express';
import { createServiceLogger } from '../../../utils/logger';
import axios from 'axios';
import { traktGet } from '../../../shared/trakt/traktClient';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import configHelper from '../../../shared/utils/configHelper';
import { passesLanguageNotability } from '../../../shared/utils/notabilityFilter';
import ApiResponseCacheService from '../../admin/services/apiResponseCacheService';
import { pool } from '../../../shared/database/db';
import plexSearchService from '../../plex/services/plexSearchService';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { handleExternalAPIError } from '../../../shared/utils/apiErrorHandler';
import { filterBlockedMedia } from '../../../shared/utils/blockedContentFilter';
import tvShowEnrichmentService from '../services/tvShowEnrichmentService';

const logger = createServiceLogger('TVDetails');
const router = Router();
const apiCacheService = new ApiResponseCacheService(pool);

// Get TV show videos/trailers by TMDB ID
router.get('/:id/videos', async (req, res) => {
  const { id } = req.params;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    // Check cache first using database
    let videosData = await apiCacheService.getCachedResponse('tv-videos', id) as { results: Array<{ id: string; key: string; name: string; site: string; type: string; size: number; iso_639_1: string; iso_3166_1: string; published_at: string }> } | null;

    if (!videosData) {
      const response = await tmdbGet(`/tv/${id}/videos`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US'
        }
      });
      videosData = response.data as { results: Array<{ id: string; key: string; name: string; site: string; type: string; size: number; iso_639_1: string; iso_3166_1: string; published_at: string }> };

      // Cache the videos data in database
      await apiCacheService.setCachedResponse('tv-videos', videosData, id);
    }

    // Filter for trailers and YouTube videos
    const trailers = videosData.results.filter(video =>
      video.type === 'Trailer' && video.site === 'YouTube'
    );

    // Sort by size (quality) and published date
    trailers.sort((a, b) => {
      // First sort by size (higher is better quality)
      if (b.size !== a.size) {
        return b.size - a.size;
      }
      // Then by published date (newer is better)
      return new Date(b.published_at).getTime() - new Date(a.published_at).getTime();
    });

    res.json({
      results: trailers
    });

  } catch (error: unknown) {
    logger.error('📺 Error fetching TV show videos:', error);

    const axiosError = error as { response?: { status?: number }; code?: string; message?: string };

    if (axiosError.response?.status === 401) {
      return res.status(401).json({
        error: 'TMDB API authentication failed',
        details: 'Please check your TMDB API key configuration'
      });
    }

    if (axiosError.response?.status === 404) {
      return res.status(404).json({
        error: 'TV show not found',
        details: 'The specified TV show was not found in TMDB'
      });
    }

    if (axiosError.code === 'ECONNABORTED' || axiosError.message?.includes('timeout')) {
      return res.status(503).json({
        error: 'Service temporarily unavailable',
        details: 'TMDB API timeout. Please try again later.'
      });
    }

    return res.status(500).json({ error: 'Failed to fetch TV show videos' });
  }
});

// Get all video extras for a TV show (trailers, clips, featurettes, behind the scenes, etc.)
router.get('/:id/extras', async (req, res) => {
  const { id } = req.params;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    // Reuse existing 'tv-videos' cache - same data, different filtering
    let videosData = await apiCacheService.getCachedResponse('tv-videos', id) as { results: Array<{ id: string; key: string; name: string; site: string; type: string; size: number; iso_639_1: string; iso_3166_1: string; published_at: string }> } | null;

    if (!videosData) {
      const response = await tmdbGet(`/tv/${id}/videos`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US'
        }
      });
      videosData = response.data as { results: Array<{ id: string; key: string; name: string; site: string; type: string; size: number; iso_639_1: string; iso_3166_1: string; published_at: string }> };

      // Cache the videos data in database
      await apiCacheService.setCachedResponse('tv-videos', videosData, id);
    }

    // Filter for YouTube only but include ALL video types (not just Trailer)
    const extras = videosData.results.filter(video => video.site === 'YouTube');

    // Sort: Trailers first, then by type priority, then by date (newest first)
    const typeOrder = ['Trailer', 'Teaser', 'Clip', 'Featurette', 'Behind the Scenes', 'Bloopers'];
    extras.sort((a, b) => {
      const aOrder = typeOrder.indexOf(a.type) === -1 ? 999 : typeOrder.indexOf(a.type);
      const bOrder = typeOrder.indexOf(b.type) === -1 ? 999 : typeOrder.indexOf(b.type);
      if (aOrder !== bOrder) return aOrder - bOrder;
      return new Date(b.published_at || '').getTime() - new Date(a.published_at || '').getTime();
    });

    // Filter out videos known to be unavailable (cached failures)
    const availableExtras = await Promise.all(
      extras.map(async (video) => {
        const cached = await apiCacheService.getCachedResponse('youtube_stream', video.key) as { unavailable?: boolean } | null;
        return cached?.unavailable ? null : video;
      })
    );
    const filteredExtras = availableExtras.filter((v): v is NonNullable<typeof v> => v !== null);

    res.json({
      results: filteredExtras.map(video => ({
        id: video.id,
        key: video.key,
        name: video.name,
        site: video.site,
        type: video.type,
        size: video.size,
        iso_639_1: video.iso_639_1,
        iso_3166_1: video.iso_3166_1,
        published_at: video.published_at
      }))
    });
  } catch (error: unknown) {
    logger.error('📺 Error fetching TV show extras:', error);

    const axiosError = error as { response?: { status?: number }; code?: string; message?: string };

    if (axiosError.response?.status === 401) {
      return res.status(401).json({
        error: 'TMDB API authentication failed',
        details: 'Please check your TMDB API key configuration'
      });
    }

    if (axiosError.response?.status === 404) {
      return res.status(404).json({
        error: 'TV show not found',
        details: 'The specified TV show was not found in TMDB'
      });
    }

    if (axiosError.code === 'ECONNABORTED' || axiosError.message?.includes('timeout')) {
      return res.status(503).json({
        error: 'Service temporarily unavailable',
        details: 'TMDB API timeout. Please try again later.'
      });
    }

    return res.status(500).json({ error: 'Failed to fetch TV show extras' });
  }
});

// Get TV show recommendations using Trakt.tv API (better than TMDB similar)
router.get('/:id/recommendations', async (req, res) => {
  const { id } = req.params;
  const TRAKT_CLIENT_ID = await configHelper.getTraktClientId();
  const TMDB_API_KEY = await configHelper.getTmdbApiKey();

  // Type for enriched TV show results
  interface EnrichedTVShow {
    id: number;
    name?: string;
    first_air_date?: string;
    isAvailableOnPlex?: boolean;
    isManualOverride?: boolean;
    [key: string]: unknown; // Allow additional properties
  }

  // Helper function to refresh Plex availability for cached TV shows (fast DB lookups)
  const refreshPlexAvailability = async (shows: EnrichedTVShow[]): Promise<EnrichedTVShow[]> => {
    return Promise.all(shows.map(async (show) => {
      try {
        const plexCheck = await pool.query(
          'SELECT is_available FROM plex_availability WHERE tmdb_id = $1',
          [show.id]
        );
        if (plexCheck.rows.length > 0) {
          return {
            ...show,
            isAvailableOnPlex: plexCheck.rows[0].is_available,
            isManualOverride: true
          };
        }
        // Fallback to PlexService if not in database
        const firstAirYear = show.first_air_date ? new Date(show.first_air_date).getFullYear() : undefined;
        const isAvailable = await plexSearchService.isTVShowAvailable(show.name || '', firstAirYear, show.id);
        return {
          ...show,
          isAvailableOnPlex: isAvailable,
          isManualOverride: false
        };
      } catch {
        return show;
      }
    }));
  };

  // Check for enriched cache first (fast path)
  const cachedEnriched = await apiCacheService.getCachedResponse('related_tv_shows_enriched', id) as EnrichedTVShow[] | null;
  if (cachedEnriched && Array.isArray(cachedEnriched) && cachedEnriched.length > 0) {
    logger.info(`📦 Serving enriched cached TV recommendations for ${id} - refreshing Plex availability`);
    const withFreshPlex = await refreshPlexAvailability(cachedEnriched);
    const filteredShows = await filterBlockedMedia(withFreshPlex, 'tv', 'recommendations');
    return res.json({
      results: filteredShows,
      source: 'trakt',
      total_results: filteredShows.length,
      cached: true
    });
  }

  if (!TRAKT_CLIENT_ID) {
    // Fallback to TMDB similar TV shows if Trakt not configured
    logger.info('🔄 Trakt not configured, falling back to TMDB similar TV shows');
    try {
      const similarResponse = await tmdbGet(`/tv/${id}/similar`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US'
        },
        timeout: 10000
      });

      const tvShows = (similarResponse.data.results || []).slice(0, 12).map((show: {
        id: number;
        name: string;
        overview: string;
        poster_path: string | null;
        backdrop_path: string | null;
        first_air_date: string;
        vote_average: number;
        popularity: number;
      }) => ({
        id: show.id,
        name: show.name,
        overview: show.overview,
        poster_path: show.poster_path,
        backdrop_path: show.backdrop_path,
        first_air_date: show.first_air_date,
        vote_average: show.vote_average,
        popularity: show.popularity,
        isAvailableOnPlex: false
      }));

      return res.json({
        results: tvShows,
        source: 'tmdb',
        total_results: tvShows.length
      });
    } catch (error) {
      logger.error('Error fetching TMDB similar TV shows:', error);
      return res.status(500).json({ error: 'Failed to fetch TV show recommendations' });
    }
  }

  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured (required for TV show data)'
    });
  }

  try {
    // First, get external IDs to get IMDB ID for Trakt
    const externalIdsResponse = await tmdbGet(`/tv/${id}/external_ids`, {
      params: {
        api_key: TMDB_API_KEY
      },
      timeout: 10000
    });

    const externalIds = externalIdsResponse.data;
    const imdbId = externalIds.imdb_id;

    if (!imdbId) {
      logger.info(`⚠️ No IMDB ID found for TMDB TV show ${id}, falling back to TMDB similar`);
      try {
        const similarResponse = await tmdbGet(`/tv/${id}/similar`, {
          params: {
            api_key: TMDB_API_KEY,
            language: 'en-US'
          },
          timeout: 10000
        });

        const tvShows = (similarResponse.data.results || []).slice(0, 12).map((show: {
          id: number;
          name: string;
          overview: string;
          poster_path: string | null;
          backdrop_path: string | null;
          first_air_date: string;
          vote_average: number;
          popularity: number;
        }) => ({
          id: show.id,
          name: show.name,
          overview: show.overview,
          poster_path: show.poster_path,
          backdrop_path: show.backdrop_path,
          first_air_date: show.first_air_date,
          vote_average: show.vote_average,
          popularity: show.popularity,
          isAvailableOnPlex: false
        }));

        return res.json({
          results: tvShows,
          source: 'tmdb',
          total_results: tvShows.length
        });
      } catch (error) {
        logger.error('Error fetching TMDB similar TV shows:', error);
        return res.status(500).json({ error: 'Failed to fetch TV show recommendations' });
      }
    }

    // Check cache first using database
    let traktData = await apiCacheService.getCachedResponse('related_tv_shows', id) as Array<{
      title: string;
      year: number;
      ids: { trakt: number; slug: string; imdb: string; tmdb: number };
      rating: number;
      votes: number;
    }> | null;

    if (!traktData) {
      logger.info(`📺 Trakt API call for recommendations based on ${imdbId}`);

      // Get related TV shows from Trakt.tv
      const traktResponse = await traktGet(`/shows/${imdbId}/related`, {
        clientId: TRAKT_CLIENT_ID,
        timeout: 10000
      });

      traktData = traktResponse.data;

      // Cache the Trakt recommendations in database
      await apiCacheService.setCachedResponse('related_tv_shows', traktData, id);
    }

    // Ensure we have data from Trakt
    if (!traktData || traktData.length === 0) {
      logger.info(`⚠️ No Trakt recommendations found for ${imdbId}, falling back to TMDB similar`);
      try {
        const similarResponse = await tmdbGet(`/tv/${id}/similar`, {
          params: {
            api_key: TMDB_API_KEY,
            language: 'en-US'
          },
          timeout: 10000
        });

        const tvShows = (similarResponse.data.results || []).slice(0, 12).map((show: {
          id: number;
          name: string;
          overview: string;
          poster_path: string | null;
          backdrop_path: string | null;
          first_air_date: string;
          vote_average: number;
          popularity: number;
        }) => ({
          id: show.id,
          name: show.name,
          overview: show.overview,
          poster_path: show.poster_path,
          backdrop_path: show.backdrop_path,
          first_air_date: show.first_air_date,
          vote_average: show.vote_average,
          popularity: show.popularity,
          isAvailableOnPlex: false
        }));

        return res.json({
          results: tvShows,
          source: 'tmdb',
          total_results: tvShows.length
        });
      } catch (error) {
        logger.error('Error fetching TMDB similar TV shows:', error);
        return res.status(500).json({ error: 'Failed to fetch TV show recommendations' });
      }
    }

    // Convert Trakt TV show data to our TVShow format with TMDB data
    const tvShows = await Promise.all(
      traktData.slice(0, 12).map(async (traktShow: {
        title: string;
        year: number;
        ids: { trakt: number; slug: string; imdb: string; tmdb: number };
        rating: number;
        votes: number;
      }) => {
        try {
          // Get TMDB data for each recommended TV show using its TMDB ID
          const tmdbShowResponse = await tmdbGet(`/tv/${traktShow.ids.tmdb}`, {
            params: {
              api_key: TMDB_API_KEY,
              language: 'en-US'
            },
            timeout: 5000
          });

          const tmdbShowData = tmdbShowResponse.data;

          // Check Plex availability
          let isAvailable = false;
          let isManualOverride = false;
          try {
            const plexCheck = await pool.query(
              'SELECT is_available FROM plex_availability WHERE tmdb_id = $1',
              [tmdbShowData.id]
            );
            if (plexCheck.rows.length > 0) {
              isAvailable = plexCheck.rows[0].is_available;
              isManualOverride = true;
            } else {
              const firstAirYear = tmdbShowData.first_air_date ? new Date(tmdbShowData.first_air_date).getFullYear() : undefined;
              isAvailable = await plexSearchService.isTVShowAvailable(tmdbShowData.name, firstAirYear, tmdbShowData.id);
              isManualOverride = false;
            }
          } catch (error) {
            logger.error('Error checking Plex availability for Trakt recommendation:', error);
            isAvailable = false;
          }

          // Get content rating
          let contentRating: string | undefined;
          try {
            const contentRatingsResponse = await tmdbGet(`/tv/${tmdbShowData.id}/content_ratings`, {
              params: { api_key: TMDB_API_KEY },
              timeout: 5000
            });

            const usRating = contentRatingsResponse.data.results?.find((rating: { iso_3166_1: string }) => rating.iso_3166_1 === 'US');
            if (usRating) {
              contentRating = usRating.rating || undefined;
            }
          } catch (error) {
            logger.warn(`Could not fetch content rating for TV show ${tmdbShowData.id}:`, error);
          }

          return {
            ...tmdbShowData,
            isAvailableOnPlex: isAvailable,
            isManualOverride,
            content_rating: contentRating,
            traktRating: traktShow.rating || null,
            traktVotes: traktShow.votes || null,
            traktSlug: traktShow.ids.slug || null
          };
        } catch (error) {
          logger.warn(`Could not fetch TMDB data for Trakt TV show ${traktShow.ids.imdb}:`, error);
          return null;
        }
      })
    );

    // Filter out null results
    const validTVShows = tvShows.filter(show => show !== null) as EnrichedTVShow[];

    // Cache the enriched results (before filtering blocked shows - filter dynamically on cache hit)
    await apiCacheService.setCachedResponse('related_tv_shows_enriched', validTVShows, id);

    logger.info(`✅ Successfully enriched ${validTVShows.length} Trakt-powered recommendations for ${id}`);

    // Filter out blocked TV shows dynamically
    const filteredShows = await filterBlockedMedia(validTVShows, 'tv', 'recommendations');

    res.json({
      results: filteredShows,
      source: 'trakt',
      total_results: filteredShows.length
    });
  } catch (error) {
    logger.error('Error fetching Trakt recommendations:', error);

    // Fallback to TMDB similar TV shows on error
    logger.info('🔄 Trakt failed, falling back to TMDB similar TV shows');
    try {
      const similarResponse = await tmdbGet(`/tv/${id}/similar`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US'
        },
        timeout: 10000
      });

      const tvShows = (similarResponse.data.results || []).slice(0, 12).map((show: {
        id: number;
        name: string;
        overview: string;
        poster_path: string | null;
        backdrop_path: string | null;
        first_air_date: string;
        vote_average: number;
        popularity: number;
      }) => ({
        id: show.id,
        name: show.name,
        overview: show.overview,
        poster_path: show.poster_path,
        backdrop_path: show.backdrop_path,
        first_air_date: show.first_air_date,
        vote_average: show.vote_average,
        popularity: show.popularity,
        isAvailableOnPlex: false
      }));

      return res.json({
        results: tvShows,
        source: 'tmdb',
        total_results: tvShows.length
      });
    } catch (fallbackError) {
      logger.error('Error fetching TMDB similar TV shows:', fallbackError);
      return res.status(500).json({ error: 'Failed to fetch TV show recommendations' });
    }
  }
});

// TV Show enrichment endpoint
router.get('/enrich/:tvShowId', authenticateToken, async (req, res) => {
  const { tvShowId } = req.params;
  const user = (req as AuthenticatedRequest).user;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    logger.error('❌ Backend: TMDB API key not configured for TV show enrichment');
    return res.status(500).json({ error: 'TMDB API key not configured' });
  }

  try {
    const tmdbId = parseInt(tvShowId);
    const enrichedTVShow = await tvShowEnrichmentService.enrichTVShow(tmdbId, user?.plexToken, TMDB_API_KEY);
    res.json(enrichedTVShow);
  } catch (error) {
    // Handle 404s gracefully - these are expected when IDs don't exist or are wrong media type
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      logger.warn(`⚠️ TV show ${tvShowId} not found in TMDB (may be invalid ID or wrong media type)`);
      return res.status(404).json({ error: 'TV show not found in TMDB' });
    }

    // For other errors, log as error
    const errorMessage = axios.isAxiosError(error)
      ? `TMDB API error: ${error.response?.status} ${error.response?.statusText || error.message}`
      : error instanceof Error ? error.message : 'Unknown error';
    logger.error(`❌ Backend: Error enriching TV show ${tvShowId}:`, errorMessage);
    return res.status(500).json({ error: 'Failed to enrich TV show data' });
  }
});

// Search TV shows via TMDB
router.get('/search', async (req, res) => {
  const {
    query,
    page,
    first_air_date_year
  } = req.query;

  if (!query) {
    return res.status(400).json({ error: 'Search query is required' });
  }

  const settingsService = (await import('../../admin/services/settingsService')).default;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    // Get adult content filtering setting
    const filterAdultContent = await settingsService.shouldFilterAdultContent();

    const searchParams: Record<string, string | number | boolean> = {
      api_key: TMDB_API_KEY,
      query: query as string,
      include_adult: !filterAdultContent,
      language: 'en-US',
      page: (page as string) || 1
    };

    if (first_air_date_year) {
      searchParams.first_air_date_year = first_air_date_year as string;
    }

    const response = await tmdbGet(`/search/tv`, {
      params: searchParams
    });

    interface TMDBTVHit {
      id: number;
      name: string;
      overview: string;
      poster_path: string | null;
      backdrop_path: string | null;
      first_air_date: string;
      vote_average: number;
      vote_count: number;
      genre_ids: number[];
      popularity: number;
      origin_country: string[];
      original_language: string;
      original_name: string;
    }

    // Apply the same foreign-language notability gate as discovery / For You /
    // federated search, so web TV search doesn't show ungated low-vote foreign
    // titles. See notabilityFilter.passesLanguageNotability.
    const minForeignTvVoteCount = await configHelper.getMinForeignTvVoteCount();
    const filteredShows: TMDBTVHit[] = response.data.results.filter((show: TMDBTVHit) =>
      show.first_air_date && show.first_air_date.trim() !== '' &&
      show.vote_average > 0 &&
      passesLanguageNotability(show, minForeignTvVoteCount)
    );

    // Pre-fetch all manual-override rows in one query — otherwise this fans out
    // to one DB round-trip per result.
    const overrideTmdbIds = filteredShows.map((s) => s.id);
    const overrides = new Map<number, boolean>();
    if (overrideTmdbIds.length > 0) {
      try {
        const result = await pool.query(
          'SELECT tmdb_id, is_available FROM plex_tv_availability WHERE tmdb_id = ANY($1::int[])',
          [overrideTmdbIds]
        );
        for (const row of result.rows) {
          overrides.set(row.tmdb_id, row.is_available);
        }
      } catch (error) {
        logger.error('Error loading plex_tv_availability overrides:', error);
      }
    }

    const tvShows = await Promise.all(filteredShows.map(async (show) => {
      const releaseYear = show.first_air_date ? parseInt(show.first_air_date.slice(0, 4), 10) : undefined;
      const override = overrides.get(show.id);

      let isAvailable = override ?? false;
      const isManualOverride = override !== undefined;
      if (!isManualOverride) {
        try {
          isAvailable = await plexSearchService.isTVShowAvailable(show.name, releaseYear, show.id);
        } catch (error) {
          logger.error(`Error checking Plex availability for TV show "${show.name}":`, error);
        }
      }

      return {
        id: show.id,
        name: show.name,
        overview: show.overview,
        poster_path: show.poster_path,
        backdrop_path: show.backdrop_path,
        first_air_date: show.first_air_date,
        vote_average: show.vote_average,
        genre_ids: show.genre_ids,
        popularity: show.popularity,
        origin_country: show.origin_country,
        original_language: show.original_language,
        original_name: show.original_name,
        isAvailableOnPlex: isAvailable,
        isManualOverride
      };
    }));

    res.json({
      page: response.data.page,
      results: tvShows,
      total_pages: response.data.total_pages,
      total_results: response.data.total_results
    });
  } catch (error) {
    logger.error('Error searching TV shows:', error);
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});

// DEBUG: Check Plex availability
router.get('/debug/:id/plex-availability', async (req, res) => {
  const { id } = req.params;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    // Get TV show details from TMDB
    const tvShowResponse = await tmdbGet(`/tv/${id}`, {
      params: {
        api_key: TMDB_API_KEY,
        language: 'en-US'
      }
    });

    const tvShowData = tvShowResponse.data;
    const year = tvShowData.first_air_date ? new Date(tvShowData.first_air_date).getFullYear() : undefined;

    // Check what Plex finds
    const tvShowAvailability = await plexSearchService.getTVShowAvailability(tvShowData.name, year, tvShowData.id);

    res.json({
      tmdb: {
        id: tvShowData.id,
        name: tvShowData.name,
        year: year,
        seasons: tvShowData.seasons?.length || 0
      },
      plex: tvShowAvailability,
      debug: {
        searchTitle: tvShowData.name,
        searchYear: year
      }
    });

  } catch (error) {
    // Log full error server-side for debugging, send generic message to client
    logger.error('Debug error:', error);
    res.status(500).json({ error: 'Debug operation failed' });
  }
});

export default router;
