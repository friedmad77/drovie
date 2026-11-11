/**
 * TV Show Enrichment Service
 * Handles TV show enrichment with TMDB data, Plex availability, watch status,
 * and content ratings. Also provides batch content rating fetching for discovery endpoints.
 * Extracted from tv-shows.ts enrich route and content rating patterns.
 */

import axios from 'axios';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { pool } from '../../../shared/database/db';
import plexSearchService from '../../plex/services/plexSearchService';
import fanartService from '../../external-services/services/fanartService';
import tvShowCacheService from './tvShowCacheService';
import tvWatchStatusService from './tvWatchStatusService';
import backdropColorService from '../../movies/services/backdropColorService';
import configHelper from '../../../shared/utils/configHelper';
import { computeFullyAvailableOnPlex } from '../utils/computeFullyAvailableOnPlex';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('TVShowEnrichment');

class TVShowEnrichmentService {
  /**
   * Batch fetch US content ratings for multiple TV shows from TMDB in parallel.
   * This pattern is used in trending and streaming discovery endpoints.
   *
   * @param showIds - Array of TMDB TV show IDs
   * @param tmdbApiKey - TMDB API key
   * @returns Map of show ID to content rating (or null if not found)
   */
  async batchFetchContentRatings(
    showIds: number[],
    tmdbApiKey: string
  ): Promise<Map<number, string | null>> {
    const contentRatingPromises = showIds.map((showId) => {
      // Key goes in `params`, never the URL string: tmdbGet logs the URL on a
      // 429, and that log is forwarded to Sentry.
      return tmdbGet(`/tv/${showId}/content_ratings`, {
        params: { api_key: tmdbApiKey },
        timeout: 5000
      })
      .then(response => {
        const usRating = response.data.results?.find((rating: { iso_3166_1: string }) => rating.iso_3166_1 === 'US');
        return { showId, rating: usRating?.rating || null };
      })
      .catch(() => {
        logger.debug(`Could not fetch content rating for TV show ${showId}`);
        return { showId, rating: null };
      });
    });

    const contentRatings = await Promise.all(contentRatingPromises);
    return new Map(contentRatings.map(r => [r.showId, r.rating]));
  }

  /**
   * Enrich a TV show with complete TMDB data, Plex availability, watch status, and more.
   * This is the core business logic extracted from the /enrich/:tvShowId route.
   *
   * @param tmdbId - TMDB TV show ID
   * @param userPlexToken - User's Plex token (undefined if not authenticated with Plex)
   * @param tmdbApiKey - TMDB API key
   * @returns Enriched TV show data object
   * @throws Error if TMDB API fails or show not found
   */
  async enrichTVShow(
    tmdbId: number,
    userPlexToken: string | undefined,
    tmdbApiKey: string
  ): Promise<Record<string, unknown>> {
    logger.info(`📺 Starting enrichment for TV show ${tmdbId}...`);

    // Check cache first
    const cached = await tvShowCacheService.getCachedTVShow(tmdbId);
    if (cached) {
      logger.info(`📺 Cache hit for TV show ${tmdbId}: "${cached.name}"`);

      // Debug: Check the type and content of enriched_data
      logger.debug(`🔍 Raw enriched_data type: ${typeof cached.enriched_data}`);
      logger.debug(`🔍 Raw enriched_data sample:`, JSON.stringify(cached.enriched_data).substring(0, 200) + '...');

      // Parse enriched_data if it's a string, otherwise use as-is
      let enrichedCachedData;
      if (typeof cached.enriched_data === 'string') {
        try {
          enrichedCachedData = JSON.parse(cached.enriched_data);
          logger.debug(`✅ Successfully parsed enriched_data from JSON string`);
        } catch (e) {
          logger.error(`❌ Failed to parse enriched_data JSON:`, e);
          enrichedCachedData = {};
        }
      } else {
        enrichedCachedData = cached.enriched_data as Record<string, unknown> || {};
        logger.debug(`✅ Using enriched_data as object directly`);
      }

      // Get plexRatingKey from plex_tv_shows table for play button functionality
      let plexRatingKey: string | null = null;
      if (cached.is_available_on_plex) {
        try {
          const plexTVShowResult = await pool.query(
            'SELECT plex_rating_key FROM plex_tv_shows WHERE tmdb_id = $1 AND is_active = true LIMIT 1',
            [tmdbId]
          );
          if (plexTVShowResult.rows.length > 0) {
            plexRatingKey = plexTVShowResult.rows[0].plex_rating_key;
          }
        } catch (plexKeyError) {
          logger.debug(`Could not fetch plexRatingKey for TV show ${tmdbId}:`, plexKeyError);
        }
      }

      // Fetch ultrablur colors if not already cached in enriched data
      let ultrablurColors = enrichedCachedData.ultrablurColors || null;
      if (!ultrablurColors) {
        logger.info(`🎨 UltraBlur: not in cache for TV show ${tmdbId}, fetching... (onPlex=${cached.is_available_on_plex}, backdrop=${enrichedCachedData.backdrop_path ? 'yes' : 'no'})`);
        // Try Plex UltraBlur
        if (cached.is_available_on_plex) {
          try {
            const plexTVResult = await pool.query(
              'SELECT art_url, thumb_url, background_square_url FROM plex_tv_shows WHERE tmdb_id = $1 AND is_active = true LIMIT 1',
              [tmdbId]
            );
            const dbSourceUrl = plexTVResult.rows[0]?.art_url || plexTVResult.rows[0]?.thumb_url || plexTVResult.rows[0]?.background_square_url;
            let ultrablurSourcePath: string | null = null;
            if (dbSourceUrl) {
              ultrablurSourcePath = new URL(dbSourceUrl, 'http://localhost').pathname;
            } else if (plexRatingKey) {
              ultrablurSourcePath = `/library/metadata/${plexRatingKey}/thumb`;
            }
            if (ultrablurSourcePath) {
              const plexServerUrl = await configHelper.getPlexServerUrl();
              const plexToken = await configHelper.getPlexToken();
              if (plexServerUrl && plexToken) {
                const ultrablurResponse = await axios.get(`${plexServerUrl}/services/ultrablur/colors`, {
                  params: { url: ultrablurSourcePath, 'X-Plex-Token': plexToken },
                  timeout: 3000
                });
                const colors = ultrablurResponse.data?.MediaContainer?.UltraBlurColors?.[0];
                if (colors) {
                  ultrablurColors = {
                    topLeft: colors.topLeft,
                    topRight: colors.topRight,
                    bottomRight: colors.bottomRight,
                    bottomLeft: colors.bottomLeft
                  };
                }
              }
            }
          } catch (e: any) {
            logger.info(`🎨 UltraBlur: Plex fetch FAILED for cached TV show ${tmdbId}: ${e.message || e}`);
          }
        }
        // Fallback: TMDB backdrop
        if (!ultrablurColors && enrichedCachedData.backdrop_path) {
          logger.info(`🎨 UltraBlur: trying TMDB backdrop fallback for TV show ${tmdbId}`);
          ultrablurColors = await backdropColorService.getColors(tmdbId, enrichedCachedData.backdrop_path, 'tv');
          if (ultrablurColors) {
            logger.info(`🎨 UltraBlur: backdrop fallback SUCCESS for TV show ${tmdbId}`);
          } else {
            logger.info(`🎨 UltraBlur: backdrop fallback returned null for TV show ${tmdbId}`);
          }
        }
      } else {
        logger.info(`🎨 UltraBlur: already in cached enrichment for TV show ${tmdbId}`);
      }

      const fullTVShowData = Object.assign({}, enrichedCachedData, {
        isAvailableOnPlex: cached.is_available_on_plex,
        isManualOverride: cached.is_manual_override,
        plexAvailability: cached.plex_availability_data,
        // Recompute from cached data so the flag stays consistent with
        // plex_availability_data and backfills entries cached before this field existed.
        fullyAvailableOnPlex: computeFullyAvailableOnPlex(
          (enrichedCachedData as { seasons?: Parameters<typeof computeFullyAvailableOnPlex>[0] }).seasons,
          cached.plex_availability_data as Parameters<typeof computeFullyAvailableOnPlex>[1]
        ),
        plexRatingKey: plexRatingKey,
        ultrablurColors
      });

      logger.info(`📦 Cache hit for TV show ${cached.name}: ${fullTVShowData.seasons?.length || 0} seasons, ${JSON.stringify(fullTVShowData).length} bytes`);

      return fullTVShowData;
    }

    logger.info(`📺 Cache miss for TV show ${tmdbId}, fetching complete data...`);

    // Get COMPLETE TV show details with all seasons/episodes
    const showResponse = await tmdbGet(`/tv/${tmdbId}`, {
      params: {
        api_key: tmdbApiKey,
        language: 'en-US'
      },
      timeout: 10000 // 10 second timeout
    });
    const show = showResponse.data;

    // Get all seasons for display, but only load episode details for first 3 seasons to prevent timeouts.
    // TMDB occasionally returns shows with no seasons array (e.g. in-development titles); treat that as
    // empty so enrichment can still complete and the UI gracefully renders zero seasons.
    const allSeasons: Array<{ season_number: number }> = show.seasons ?? [];

    if (!show.seasons) {
      logger.warn(`📺 TV show ${tmdbId} ("${show.name}") returned no seasons array from TMDB — treating as empty`);
    } else if (allSeasons.length > 3) {
      logger.info(`📺 TV show ${tmdbId} has ${allSeasons.length} seasons, loading episode details for first 3 seasons only. Remaining seasons will be lazy-loaded.`);
    }

    // Process all seasons, but only fetch detailed episode data for the first 3
    const seasonsWithEpisodes = await Promise.all(
      allSeasons.map(async (season: { season_number: number }, index: number) => {
        // Only fetch episode details for first 3 seasons
        if (index < 3) {
          try {
            const seasonResponse = await tmdbGet(`/tv/${tmdbId}/season/${season.season_number}`, {
              params: {
                api_key: tmdbApiKey,
                language: 'en-US'
              },
              timeout: 15000 // 15 second timeout for season data (can be large)
            });

            return {
              ...season,
              ...seasonResponse.data,
              episodes: seasonResponse.data.episodes?.map((episode: unknown) => {
                const ep = episode as {
                  id: number; episode_number: number; season_number: number;
                  name: string; overview: string; still_path: string | null;
                  air_date: string; vote_average: number; vote_count: number;
                  runtime: number | null;
                };
                return {
                  id: ep.id,
                  episode_number: ep.episode_number,
                  season_number: ep.season_number,
                  name: ep.name,
                  overview: ep.overview,
                  still_path: ep.still_path,
                  air_date: ep.air_date,
                  vote_average: ep.vote_average,
                  vote_count: ep.vote_count,
                  runtime: ep.runtime,
                  isAvailableOnPlex: false // Will be updated with Plex data
                };
              }) || []
            };
          } catch (error) {
            logger.warn(`Could not fetch episodes for season ${season.season_number} (continuing without episode details):`, error);
            // Return season with basic info but no episodes
            return {
              ...season,
              episodes: []
            };
          }
        } else {
          // For seasons beyond the first 3, return basic season info without episodes
          // Episodes will be loaded on-demand via separate API call
          return {
            ...season,
            episodes: [], // Empty episodes array - will be populated on-demand
            episodesLazyLoaded: false // Flag to indicate episodes need to be loaded
          };
        }
      })
    );

    // Get external IDs and credits in parallel with timeout (critical data)
    let externalIds = { imdb_id: null };
    let credits = { cast: [] };

    try {
      const [externalIdsResponse, creditsResponse] = await Promise.all([
        tmdbGet(`/tv/${tmdbId}/external_ids`, {
          params: { api_key: tmdbApiKey },
          timeout: 8000 // 8 second timeout
        }),
        tmdbGet(`/tv/${tmdbId}/credits`, {
          params: { api_key: tmdbApiKey },
          timeout: 8000 // 8 second timeout
        })
      ]);
      externalIds = externalIdsResponse.data;
      credits = creditsResponse.data;
    } catch (error) {
      logger.warn(`Could not fetch external IDs or credits for TV show ${tmdbId} (continuing with defaults):`, error);
      // Continue with default values
    }

    // Process cast data - limit to first 20 cast members for performance
    const cast = credits.cast?.slice(0, 20).map((member: {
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

    // Get content rating from US releases (optional, non-critical)
    let contentRating = undefined;
    try {
      const contentRatingsResponse = await tmdbGet(`/tv/${tmdbId}/content_ratings`, {
        params: { api_key: tmdbApiKey },
        timeout: 5000 // 5 second timeout for optional data
      });

      if (contentRatingsResponse.data?.results) {
        const usRating = contentRatingsResponse.data.results.find((rating: { iso_3166_1: string }) => rating.iso_3166_1 === 'US');
        contentRating = usRating?.rating;
      }
    } catch (contentRatingError) {
      logger.warn(`Could not fetch content ratings for TV show ${tmdbId} (non-critical):`, contentRatingError);
      // Content rating is optional, continue without it
    }

    // Check comprehensive Plex availability
    let isAvailableOnPlex = false;
    let tvShowAvailability = null;
    let showPlexRatingKey: string | null = null;
    try {
      const year = show.first_air_date ? new Date(show.first_air_date).getFullYear() : undefined;
      tvShowAvailability = await plexSearchService.getTVShowAvailability(show.name, year, tmdbId);
      isAvailableOnPlex = tvShowAvailability.isAvailable;

      // Get plexRatingKey from plex_tv_shows table for play button functionality
      if (isAvailableOnPlex) {
        const plexTVShowResult = await pool.query(
          'SELECT plex_rating_key FROM plex_tv_shows WHERE tmdb_id = $1 AND is_active = true LIMIT 1',
          [tmdbId]
        );
        if (plexTVShowResult.rows.length > 0) {
          showPlexRatingKey = plexTVShowResult.rows[0].plex_rating_key;
        }
      }
    } catch (error) {
      logger.warn(`Could not check Plex availability for TV show ${tmdbId}:`, error);
    }

    // Fetch UltraBlur colors
    let ultrablurColors: { topLeft: string; topRight: string; bottomRight: string; bottomLeft: string } | null = null;

    // Try Plex UltraBlur first (from plex_tv_shows DB or ratingKey)
    if (isAvailableOnPlex) {
      let ultrablurSourcePath: string | null = null;
      try {
        const plexTVResult = await pool.query(
          'SELECT art_url, thumb_url, background_square_url FROM plex_tv_shows WHERE tmdb_id = $1 AND is_active = true LIMIT 1',
          [tmdbId]
        );
        const dbSourceUrl = plexTVResult.rows[0]?.art_url || plexTVResult.rows[0]?.thumb_url || plexTVResult.rows[0]?.background_square_url;
        if (dbSourceUrl) {
          ultrablurSourcePath = new URL(dbSourceUrl, 'http://localhost').pathname;
        } else if (showPlexRatingKey) {
          ultrablurSourcePath = `/library/metadata/${showPlexRatingKey}/thumb`;
        }
      } catch (dbError) {
        logger.debug(`Could not fetch Plex image URL for TV show ${tmdbId}`);
      }

      if (ultrablurSourcePath) {
        try {
          const plexServerUrl = await configHelper.getPlexServerUrl();
          const plexToken = await configHelper.getPlexToken();
          if (plexServerUrl && plexToken) {
            const ultrablurResponse = await axios.get(`${plexServerUrl}/services/ultrablur/colors`, {
              params: { url: ultrablurSourcePath, 'X-Plex-Token': plexToken },
              timeout: 3000
            });
            const colors = ultrablurResponse.data?.MediaContainer?.UltraBlurColors?.[0];
            if (colors) {
              ultrablurColors = {
                topLeft: colors.topLeft,
                topRight: colors.topRight,
                bottomRight: colors.bottomRight,
                bottomLeft: colors.bottomLeft
              };
              logger.debug(`🎨 UltraBlur: SUCCESS for TV show ${tmdbId}`);
            }
          }
        } catch (ultrablurError: any) {
          logger.debug(`🎨 UltraBlur: FAILED for TV show ${tmdbId}: ${ultrablurError.message || ultrablurError}`);
        }
      }
    }

    // Fallback: extract colors from TMDB backdrop
    if (!ultrablurColors && show.backdrop_path) {
      logger.info(`🎨 UltraBlur: trying TMDB backdrop fallback for TV show ${tmdbId} (fresh fetch)`);
      ultrablurColors = await backdropColorService.getColors(tmdbId, show.backdrop_path, 'tv');
      if (ultrablurColors) {
        logger.info(`🎨 UltraBlur: backdrop fallback SUCCESS for TV show ${tmdbId}`);
      }
    }

    // Get episode request statuses from database for ALL seasons
    // This allows us to show episodes that were detected as available by the scheduler
    const episodeRequestStatuses: Map<string, {status: string, plex_available: boolean}> = new Map();
    try {
      const episodeStatusQuery = `
        SELECT r.season_number, r.episode_number, r.status, r.plex_available
        FROM requests r
        JOIN tv_shows tv ON r.show_id = tv.id
        WHERE tv.tmdb_id = $1
          AND r.content_type = 'episode'
      `;
      const episodeStatusResult = await pool.query(episodeStatusQuery, [tmdbId]);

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

    // Fetch Fanart.tv images (cached in media_image_cache table)
    let clearLogo: string | null = null;
    let backgroundSquare: string | null = null;
    try {
      const fanartImages = await fanartService.getTVShowImages(tmdbId);
      if (fanartImages) {
        clearLogo = fanartImages.clearLogo;
        backgroundSquare = fanartImages.background;
        if (clearLogo || backgroundSquare) {
          logger.debug(`✅ Found Fanart.tv images for TV show ${tmdbId}: clearLogo=${!!clearLogo}, background=${!!backgroundSquare}`);
        }
      }
    } catch (fanartError) {
      logger.debug(`Fanart.tv fetch failed for TV show ${tmdbId}:`, fanartError);
      // Non-critical - continue without Fanart.tv images
    }

    // Whole-show availability: true iff every aired episode of every non-specials
    // season is on Plex. Lets clients show a Play CTA instead of Request.
    const fullyAvailableOnPlex = computeFullyAvailableOnPlex(allSeasons, tvShowAvailability);

    // Create enriched TV show data with Plex availability and watch status merged into episodes
    const enrichedTVShow = {
      ...show,
      clearLogo,
      backgroundSquare,
      seasons: await Promise.all(seasonsWithEpisodes.map(async (season) => {
        // Get season-level Plex availability
        const seasonAvailability = tvShowAvailability?.availableSeasons?.[season.season_number];
        const isSeasonAvailableOnPlex = seasonAvailability?.isAvailable || false;

        return {
          ...season,
          // Add season-level availability for seasons with no episode data
          isAvailableOnPlex: isSeasonAvailableOnPlex,
          episodes: await Promise.all((season.episodes || []).map(async (episode: unknown) => {
            const ep = episode as { episode_number: number; season_number: number };
            const episodeObj = episode as Record<string, unknown>;

            // Check if this specific episode is available on Plex
            let isAvailableOnPlex = false;

            // First check real-time Plex availability
            if (seasonAvailability?.availableEpisodes?.[ep.episode_number]) {
              isAvailableOnPlex = seasonAvailability.availableEpisodes[ep.episode_number].isAvailable;
            }

            // Only fall back to DB plex_available flag if real-time Plex check was unavailable.
            // When Plex is reachable, its data is authoritative - stale DB flags should not override.
            if (!tvShowAvailability) {
              const episodeKey = `${ep.season_number}:${ep.episode_number}`;
              const dbEpisodeStatus = episodeRequestStatuses.get(episodeKey);
              if (dbEpisodeStatus && dbEpisodeStatus.plex_available) {
                isAvailableOnPlex = true;
              }
            }

            // Get watch status if user has Plex token and episode is available
            let watchStatus = null;
            if (userPlexToken && isAvailableOnPlex) {
              watchStatus = await tvWatchStatusService.getTVEpisodeWatchStatus(tmdbId, season.season_number, ep.episode_number, userPlexToken);
            }

            return {
              ...episodeObj,
              isAvailableOnPlex,
              watchStatus: watchStatus ? {
                isWatched: watchStatus.isWatched,
                viewCount: watchStatus.viewCount || 0,
                plexRatingKey: watchStatus.plexRatingKey,
                viewOffset: watchStatus.viewOffset,
                duration: watchStatus.duration
              } : null
            };
          }))
        };
      })),
      isAvailableOnPlex,
      fullyAvailableOnPlex,
      isManualOverride: false,
      imdb_id: externalIds.imdb_id,
      rotten_tomatoes: undefined,
      content_rating: contentRating,
      backdrop_path: show.backdrop_path,
      cast,
      plexRatingKey: showPlexRatingKey,
      ultrablurColors
    };

    // Cache the complete enriched data
    await tvShowCacheService.cacheTVShow({
      tmdb_id: tmdbId,
      name: show.name,
      first_air_date: show.first_air_date || undefined,
      imdb_id: externalIds.imdb_id || undefined,
      content_rating: contentRating,
      backdrop_path: show.backdrop_path,
      is_available_on_plex: isAvailableOnPlex,
      is_manual_override: false,
      plex_availability_data: tvShowAvailability,
      enriched_data: enrichedTVShow
    });

    logger.info(`✅ Successfully enriched TV show ${tmdbId}: "${show.name}" with ${seasonsWithEpisodes.length} seasons`);

    // Return the enriched TV show data directly (not wrapped in enrichmentResult)
    // This matches what the frontend TV show details page expects
    return enrichedTVShow;
  }
}

export default new TVShowEnrichmentService();
