import { Router } from 'express';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { createServiceLogger } from '../../../utils/logger';
import configHelper from '../../../shared/utils/configHelper';
import settingsService from '../../admin/services/settingsService';
import ApiResponseCacheService from '../../admin/services/apiResponseCacheService';
import { pool } from '../../../shared/database/db';
import plexLibraryService from '../../plex/services/plexLibraryService';
import { filterBlockedTVShows } from '../../../shared/utils/blockedContentFilter';
import { filterByNotability, passesLanguageNotability, getNotabilityThreshold } from '../../../shared/utils/notabilityFilter';
import { fetchTmdbListWithBackfill } from '../../../shared/utils/tmdbListBackfill';
import tvShowEnrichmentService from '../services/tvShowEnrichmentService';
import plexSearchService from '../../plex/services/plexSearchService';

const logger = createServiceLogger('TVDiscovery');
const router = Router();
const apiCacheService = new ApiResponseCacheService(pool);

// Get trending TV shows from TMDB
router.get('/trending', async (req, res) => {
  // Check if refresh is requested (bypasses cache)
  const forceRefresh = req.query.refresh === 'true';

  try {
    // Check cache first - skip if refresh requested
    if (!forceRefresh) {
      const cachedData = await apiCacheService.getCachedResponse('featured-tv') as Array<{ original_language?: string }> | null;
      if (cachedData) {
        logger.info('📦 Serving cached trending TV shows');
        // Foreign-language filter applied dynamically so setting changes apply on hit.
        const filteredShows = await filterByNotability(cachedData, 'tv', 'trending TV');
        return res.json(filteredShows);
      }
    } else {
      logger.info('🔄 Force refresh requested for trending TV shows');
    }

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    logger.info('📺 Trending TV endpoint - TMDB API key:', TMDB_API_KEY ? 'CONFIGURED' : 'NOT FOUND');

    if (!TMDB_API_KEY) {
      logger.info('📺 TMDB API not configured, returning empty trending TV shows list');
      return res.json([]);
    }

    logger.info('📺 Fetching trending TV shows from TMDB API');

    // trending/tv/week has no source-side filter, so page through and apply the
    // notability gate BEFORE slicing to keep the shelf full.
    const minForeignTvVoteCount = await getNotabilityThreshold('tv');
    const trendingTvResults = await fetchTmdbListWithBackfill<Record<string, unknown> & { original_language?: string; vote_count?: number }>(
      '/trending/tv/week',
      { api_key: TMDB_API_KEY },
      { target: 20, maxPages: 3, passes: (s) => passesLanguageNotability(s, minForeignTvVoteCount) }
    );
    const tvShows = await filterByNotability(trendingTvResults, 'tv', 'trending TV');
    logger.info(`📺 Received ${tvShows.length} trending TV shows from TMDB`);

    if (tvShows.length === 0) {
      logger.info('📺 No trending TV shows received from TMDB');
      return res.json([]);
    }

    // Process TV shows - first prepare all shows for batch processing
    const showsToProcess = tvShows.slice(0, 20);

    // Batch fetch content ratings and Plex availability in parallel
    logger.info(`📺 Fetching content ratings and Plex availability for ${showsToProcess.length} TV shows in parallel...`);
    const showIds = showsToProcess.map((show: Record<string, unknown>) => show.id as number);
    const [ratingsMap, ...plexResults] = await Promise.all([
      tvShowEnrichmentService.batchFetchContentRatings(showIds, TMDB_API_KEY),
      ...showsToProcess.map(async (show: Record<string, unknown>) => {
        try {
          const showName = show.name as string;
          const showFirstAirDate = show.first_air_date as string | undefined;
          const year = showFirstAirDate ? new Date(showFirstAirDate).getFullYear() : undefined;
          return await plexSearchService.isTVShowAvailable(showName, year, show.id as number);
        } catch {
          return false;
        }
      })
    ]);

    // Now enrich all shows with their ratings and Plex availability
    const enrichedTVShows = showsToProcess.map((show: Record<string, unknown>, index: number) => {
      const showId = show.id as number;
      const showName = show.name as string;
      const showFirstAirDate = show.first_air_date as string;

      return {
        ...show,
        isAvailableOnPlex: plexResults[index] ?? false,
        plexMetadata: null,
        tmdbId: showId,
        content_rating: ratingsMap.get(showId) || null,
        // Normalize field names for TV shows
        title: showName, // TV shows use 'name' instead of 'title'
        release_date: showFirstAirDate, // TV shows use 'first_air_date'
      };
    });

    // Cache the results for 6 hours
    await apiCacheService.setCachedResponse('featured-tv', enrichedTVShows, 21600);

    logger.info(`📺 Successfully processed ${enrichedTVShows.length} trending TV shows with Plex availability`);
    const filteredShows = await filterByNotability(enrichedTVShows as Array<{ original_language?: string }>, 'tv', 'trending TV');
    res.json(filteredShows);

  } catch (error: unknown) {
    logger.error('📺 Error fetching trending TV shows:', error);

    const axiosError = error as { response?: { status?: number }; code?: string; message?: string };

    if (axiosError.response?.status === 401) {
      return res.status(401).json({
        error: 'TMDB API authentication failed',
        details: 'Please check your TMDB API key configuration'
      });
    }

    if (axiosError.response?.status === 404) {
      logger.info('📺 TMDB trending TV shows endpoint not available, returning empty list');
      return res.json([]);
    }

    if (axiosError.code === 'ECONNABORTED' || axiosError.message?.includes('timeout')) {
      return res.status(503).json({
        error: 'Service temporarily unavailable',
        details: 'TMDB API timeout. Please try again later.'
      });
    }

    return res.status(500).json({ error: 'Failed to fetch trending TV shows' });
  }
});

// Get streaming TV shows from TMDB discover API (flatrate/streaming filter)
router.get('/streaming', async (req, res) => {
  const forceRefresh = req.query.refresh === 'true';

  try {
    if (!forceRefresh) {
      const cachedData = await apiCacheService.getCachedResponse('streaming_tv_enriched') as Array<{ id: number; original_language?: string }> | null;
      if (cachedData && Array.isArray(cachedData) && cachedData.length > 0) {
        logger.info('📦 Serving cached streaming TV shows (enriched)');
        const notBlocked = await filterBlockedTVShows(cachedData, 'streaming');
        const filteredShows = await filterByNotability(notBlocked, 'tv', 'streaming TV');
        return res.json(filteredShows);
      }
    } else {
      logger.info('🔄 Force refresh requested for streaming TV shows');
    }

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      logger.info('📺 TMDB API not configured, returning empty streaming TV shows list');
      return res.json([]);
    }

    logger.info('📺 Fetching streaming TV shows from TMDB discover API (flatrate)');

    const filterAdultContent = await settingsService.shouldFilterAdultContent();
    const minForeignTvVoteCount = await getNotabilityThreshold('tv');

    const discoverResponse = await tmdbGet('/discover/tv', {
      params: {
        api_key: TMDB_API_KEY,
        language: 'en-US',
        sort_by: 'popularity.desc',
        include_adult: !filterAdultContent,
        'vote_count.gte': 50,
        with_watch_monetization_types: 'flatrate',
        watch_region: 'US',
        page: 1
      },
      timeout: 10000
    });

    // Apply the notability gate at the raw stage so we don't enrich shows that
    // would be filtered out anyway.
    const tmdbResults = (discoverResponse.data.results || [])
      .filter((show: { first_air_date?: string; vote_average: number; original_language?: string; vote_count?: number }) =>
        show.first_air_date && show.first_air_date.trim() !== '' && show.vote_average > 0
        && passesLanguageNotability(show, minForeignTvVoteCount)
      )
      .slice(0, 20);

    logger.info(`📺 TMDB discover returned ${tmdbResults.length} streaming TV shows`);

    if (tmdbResults.length === 0) {
      return res.json([]);
    }

    const showIds = tmdbResults.map((show: { id: number }) => show.id);
    const [ratingsMap, ...plexResults] = await Promise.all([
      tvShowEnrichmentService.batchFetchContentRatings(showIds, TMDB_API_KEY),
      ...tmdbResults.map(async (show: { id: number; name: string; first_air_date?: string }) => {
        try {
          const year = show.first_air_date ? new Date(show.first_air_date).getFullYear() : undefined;
          return await plexSearchService.isTVShowAvailable(show.name, year, show.id);
        } catch {
          return false;
        }
      })
    ]);

    const enrichedShows = tmdbResults.map((show: { id: number; name: string; overview: string; poster_path: string | null; backdrop_path: string | null; first_air_date: string; vote_average: number; vote_count: number; popularity: number; genre_ids: number[]; origin_country: string[]; original_language: string; original_name: string; adult?: boolean }, index: number) => ({
      id: show.id,
      name: show.name,
      title: show.name,
      overview: show.overview,
      poster_path: show.poster_path,
      backdrop_path: show.backdrop_path,
      first_air_date: show.first_air_date,
      vote_average: show.vote_average,
      vote_count: show.vote_count,
      popularity: show.popularity,
      genre_ids: show.genre_ids,
      origin_country: show.origin_country,
      original_language: show.original_language,
      original_name: show.original_name,
      content_rating: ratingsMap.get(show.id) || null,
      isAvailableOnPlex: plexResults[index] ?? false,
      adult: show.adult || false
    }));

    await apiCacheService.setCachedResponse('streaming_tv_enriched', enrichedShows);

    logger.info(`📺 Successfully fetched ${enrichedShows.length} streaming TV shows`);

    const notBlocked = await filterBlockedTVShows(enrichedShows as Array<{ id: number; original_language?: string }>, 'streaming');
    const filteredShows = await filterByNotability(notBlocked, 'tv', 'streaming TV');
    res.json(filteredShows);

  } catch (error: unknown) {
    logger.error('📺 Error fetching streaming TV shows:', error);

    const axiosError = error as { response?: { status?: number }; code?: string; message?: string };

    if (axiosError.response?.status === 401) {
      return res.status(503).json({
        error: 'TMDB authentication failed',
        details: 'Invalid or expired TMDB API key'
      });
    }

    if (axiosError.code === 'ECONNABORTED' || axiosError.message?.includes('timeout')) {
      return res.status(503).json({
        error: 'Service temporarily unavailable',
        details: 'TMDB API timeout. Please try again later.'
      });
    }

    return res.status(500).json({ error: 'Failed to fetch streaming TV shows' });
  }
});

// Get recently added TV shows from Plex
router.get('/plex/recently-added', async (req, res) => {
  try {
    // Check if refresh is requested (bypasses cache)
    const forceRefresh = req.query.refresh === 'true';

    // Check cache first (skip if refresh requested)
    if (!forceRefresh) {
      const cachedData = await apiCacheService.getCachedResponse('recently_added_plex_tv_enriched') as Array<{ id: number }> | null;
      if (cachedData && Array.isArray(cachedData) && cachedData.length > 0) {
        logger.info('📦 Serving cached recently added TV shows from Plex (enriched)');
        const filteredShows = await filterBlockedTVShows(cachedData, 'recently added');
        return res.json({ results: filteredShows });
      }
    } else {
      logger.info('🔄 Force refresh requested for recently added Plex TV shows');
    }

    logger.info('📺 Fetching recently added TV shows from Plex');

    // Get recently added TV shows from Plex
    const limit = parseInt(req.query.limit as string) || 20;
    const plexTVShows = await plexLibraryService.getRecentlyAddedTVShows(limit);

    if (!plexTVShows || plexTVShows.length === 0) {
      logger.info('📺 No recently added TV shows found in Plex');
      return res.json({ results: [] });
    }

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      logger.info('📺 TMDB API not configured, returning Plex data without enrichment');
      // Cache and return the basic Plex data
      await apiCacheService.setCachedResponse('recently_added_plex_tv_enriched', plexTVShows); // Basic Plex data as fallback
      return res.json({ results: plexTVShows });
    }

    // Batch enrich with TMDB data using 3-tier cascading strategy
    logger.info(`📺 Enriching ${plexTVShows.length} Plex TV shows with TMDB data in parallel...`);

    // First, batch fetch all TMDB data in parallel
    const tmdbPromises = plexTVShows.map(async plexShow => {
      try {
        let tmdbShow = null;
        let enrichmentMethod = 'none';

        // TIER 1: For episodes, fetch parent show metadata from Plex (most reliable)
        if (plexShow.showKey && !tmdbShow) {
          try {
            logger.debug(`📺 [Tier 1] Fetching show metadata from Plex for "${plexShow.showTitle || plexShow.title}"`);
            const showMetadata = await plexLibraryService.getShowMetadata(plexShow.showKey);

            if (showMetadata?.tmdbId) {
              logger.debug(`📺 [Tier 1] Found show TMDB ID from Plex metadata: ${showMetadata.tmdbId}`);
              const tmdbResponse = await tmdbGet(`/tv/${showMetadata.tmdbId}`, {
                params: { api_key: TMDB_API_KEY },
                timeout: 5000
              });
              tmdbShow = tmdbResponse.data;
              enrichmentMethod = 'plex-show-metadata';
              logger.info(`📺 [Tier 1] ✅ Successfully enriched "${plexShow.showTitle || plexShow.title}" using Plex show metadata (TMDB ID: ${showMetadata.tmdbId})`);
            } else {
              logger.debug(`📺 [Tier 1] No TMDB ID in Plex show metadata for "${plexShow.showTitle || plexShow.title}"`);
            }
          } catch (tier1Error) {
            logger.debug(`📺 [Tier 1] Failed to fetch show metadata from Plex:`, tier1Error);
          }
        }

        // TIER 2: Try using Plex's TMDB ID directly (validate it's a show, not episode)
        if (plexShow.tmdbId && !tmdbShow) {
          try {
            logger.debug(`📺 [Tier 2] Trying direct TMDB lookup with ID ${plexShow.tmdbId}`);
            const tmdbResponse = await tmdbGet(`/tv/${plexShow.tmdbId}`, {
              params: { api_key: TMDB_API_KEY },
              timeout: 5000
            });
            const tmdbData = tmdbResponse.data;

            // Validate this is a show (has 'name' property, not 'title' which episodes use)
            if (tmdbData && (tmdbData.name || tmdbData.original_name)) {
              tmdbShow = tmdbData;
              enrichmentMethod = 'direct-tmdb-id';
              logger.info(`📺 [Tier 2] ✅ Successfully enriched "${plexShow.showTitle || plexShow.title}" using direct TMDB ID (${plexShow.tmdbId})`);
            } else {
              logger.warn(`📺 [Tier 2] TMDB ID ${plexShow.tmdbId} doesn't appear to be a TV show, skipping`);
            }
          } catch (tier2Error) {
            logger.debug(`📺 [Tier 2] TMDB direct lookup failed for ID ${plexShow.tmdbId}:`, tier2Error);
          }
        }

        // TIER 3: Search TMDB by title (least reliable, log warning)
        if (!tmdbShow) {
          let searchTitle = plexShow.showTitle || plexShow.title;

          // Remove year suffix if present (e.g., "Show Name (2025)" -> "Show Name")
          // This happens when Plex includes the year in the show title
          const yearMatch = searchTitle.match(/^(.+?)\s*\((\d{4})\)$/);
          if (yearMatch) {
            searchTitle = yearMatch[1].trim();
            logger.debug(`📺 [Tier 3] Removed year suffix from title: "${plexShow.showTitle || plexShow.title}" -> "${searchTitle}"`);
          }

          try {
            logger.debug(`📺 [Tier 3] Searching TMDB by title: "${searchTitle}"`);
            const tmdbSearchResponse = await tmdbGet(`/search/tv`, {
              params: { api_key: TMDB_API_KEY, query: searchTitle },
              timeout: 5000
            });
            const tmdbResults = tmdbSearchResponse.data.results;

            if (tmdbResults && tmdbResults.length > 0) {
              // Enhanced matching logic with validation
              if (searchTitle?.includes('Only Murders')) {
                // Special case: hardcoded known show

                const correctShow = tmdbResults.find((show: any) => show.id === 107113);
                if (correctShow) {
                  tmdbShow = correctShow;
                } else {

                  const nameMatch = tmdbResults.find((show: any) =>
                    show.name.toLowerCase().includes('only murders in the building') ||
                    show.original_name?.toLowerCase().includes('only murders in the building')
                  );
                  tmdbShow = nameMatch || tmdbResults[0];
                }
              } else {
                // Default: use first result, with year matching if available
                tmdbShow = tmdbResults[0];

                if (plexShow.year && tmdbResults.length > 1) {

                  const exactYearMatch = tmdbResults.find((show: any) => {
                    const tmdbYear = show.first_air_date ? new Date(show.first_air_date).getFullYear() : null;
                    return tmdbYear === plexShow.year;
                  });

                  if (exactYearMatch) {
                    tmdbShow = exactYearMatch;
                    logger.debug(`📺 [Tier 3] Found year match for "${searchTitle}" (${plexShow.year})`);
                  }
                }
              }

              enrichmentMethod = 'tmdb-search';
              logger.warn(`📺 [Tier 3] ⚠️ Using TMDB search for "${searchTitle}" - may be unreliable (found ${tmdbResults.length} results, using ID: ${tmdbShow.id})`);
            } else {
              logger.info(`📺 [Tier 3] No TMDB results found for "${searchTitle}"`);
            }
          } catch (searchError) {
            logger.error(`📺 [Tier 3] Error searching TMDB for "${searchTitle}":`, searchError);
          }
        }

        // Log final enrichment status
        if (tmdbShow) {
          logger.debug(`📺 Enrichment successful for "${plexShow.showTitle || plexShow.title}" via ${enrichmentMethod} (TMDB ID: ${tmdbShow.id})`);
        } else {
          logger.info(`📺 No TMDB match found for "${plexShow.showTitle || plexShow.title}" - will use Plex data only`);
        }

        return { plexShow, tmdbShow, enrichmentMethod };
      } catch (error) {
        logger.error(`📺 Error enriching TV show "${plexShow.title}":`, error);
        return { plexShow, tmdbShow: null, enrichmentMethod: 'error' };
      }
    });

    const enrichmentResults = await Promise.all(tmdbPromises);

    // Log enrichment statistics
    const stats = {
      total: enrichmentResults.length,
      'plex-show-metadata': 0,
      'direct-tmdb-id': 0,
      'tmdb-search': 0,
      'none': 0,
      'error': 0
    };

    enrichmentResults.forEach(result => {
      if (result.enrichmentMethod) {
        stats[result.enrichmentMethod as keyof typeof stats]++;
      }
    });

    logger.info(`📺 Enrichment statistics: ${JSON.stringify(stats)}`);

    if (stats['tmdb-search'] > 0) {
      logger.warn(`📺 ⚠️ ${stats['tmdb-search']} show(s) enriched via TMDB search - may have incorrect IDs`);
    }

    // Build the enriched shows array
    const enrichedTVShows = enrichmentResults.map(({ plexShow, tmdbShow }) => {
      if (tmdbShow) {
        return {
          id: tmdbShow.id,
          name: plexShow.title, // Episode title
          title: plexShow.title, // Episode title
          overview: plexShow.episodeSummary || plexShow.summary || tmdbShow.overview,
          poster_path: tmdbShow.poster_path,
          backdrop_path: tmdbShow.backdrop_path,
          first_air_date: plexShow.originallyAvailableAt || tmdbShow.first_air_date,
          vote_average: tmdbShow.vote_average,
          vote_count: tmdbShow.vote_count,
          popularity: tmdbShow.popularity,
          genre_ids: tmdbShow.genre_ids,
          origin_country: tmdbShow.origin_country,
          original_language: tmdbShow.original_language,
          original_name: tmdbShow.original_name,
          adult: tmdbShow.adult || false,
          // Episode and Show context
          show_name: plexShow.showTitle || tmdbShow.name,
          season_title: plexShow.seasonTitle,
          episode_index: plexShow.episodeIndex,
          season_index: plexShow.seasonIndex,
          episode_year: plexShow.year,
          episode_air_date: plexShow.originallyAvailableAt,
          // Plex availability flag at top level for frontend
          isAvailableOnPlex: true,
          // Plex rating key at top level for play button functionality
          plexRatingKey: plexShow.ratingKey,
          // Plex metadata
          plex_data: {
            key: plexShow.key,
            ratingKey: plexShow.ratingKey,
            addedAt: plexShow.addedAt,
            updatedAt: plexShow.updatedAt,
            rating: plexShow.rating,
            contentRating: plexShow.contentRating,
            isAvailableOnPlex: true
          }
        };
      } else {
        // No TMDB match found, use basic Plex data
        logger.info(`📺 No TMDB match found for show "${plexShow.showTitle || plexShow.title}"`);
        return {
          id: parseInt(plexShow.ratingKey) || 0,
          name: plexShow.title,
          title: plexShow.title,
          overview: plexShow.episodeSummary || plexShow.summary || '',
          poster_path: null,
          backdrop_path: null,
          first_air_date: plexShow.originallyAvailableAt || (plexShow.year ? `${plexShow.year}-01-01` : ''),
          vote_average: 0,
          vote_count: 0,
          popularity: 0,
          genre_ids: [],
          origin_country: [],
          original_language: 'en',
          original_name: plexShow.originalTitle || plexShow.title,
          adult: false,
          // Episode and Show context
          show_name: plexShow.showTitle || plexShow.title,
          season_title: plexShow.seasonTitle,
          episode_index: plexShow.episodeIndex,
          season_index: plexShow.seasonIndex,
          episode_year: plexShow.year,
          episode_air_date: plexShow.originallyAvailableAt,
          // Plex availability flag at top level for frontend
          isAvailableOnPlex: true,
          // Plex rating key at top level for play button functionality
          plexRatingKey: plexShow.ratingKey,
          plex_data: {
            key: plexShow.key,
            ratingKey: plexShow.ratingKey,
            addedAt: plexShow.addedAt,
            updatedAt: plexShow.updatedAt,
            rating: plexShow.rating,
            contentRating: plexShow.contentRating,
            isAvailableOnPlex: true
          }
        };
      }
    });

    // Cache the enriched results (before filtering blocked shows - filter dynamically on cache hit)
    await apiCacheService.setCachedResponse('recently_added_plex_tv_enriched', enrichedTVShows);

    logger.info(`📺 Successfully fetched and enriched ${enrichedTVShows.length} recently added TV shows from Plex`);

    // Filter out blocked shows dynamically
    const filteredShows = await filterBlockedTVShows(enrichedTVShows as Array<{ id: number }>, 'recently added');
    res.json({ results: filteredShows });

  } catch (error: unknown) {
    logger.error('📺 Error fetching recently added TV shows from Plex:', error);

    const axiosError = error as { response?: { status?: number }; code?: string; message?: string };

    if (axiosError.response?.status === 404) {
      logger.info('📺 Plex recently added endpoint not available, returning empty list');
      return res.json({ results: [] });
    }

    if (axiosError.code === 'ECONNABORTED' || axiosError.message?.includes('timeout')) {
      return res.status(503).json({
        error: 'Service temporarily unavailable',
        details: 'Plex API timeout. Please try again later.'
      });
    }

    return res.status(500).json({ error: 'Failed to fetch recently added TV shows from Plex' });
  }
});

export default router;
