import { pool } from '../../../shared/database/db';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { createServiceLogger } from '../../../utils/logger';
import plexService from '../../plex/services/plexService';
import plexAuthService from '../../plex/services/plexAuthService';
import configHelper from '../../../shared/utils/configHelper';
import { MediaData } from './deletionScoringService';
import rottenTomatoesService from '../../movies/services/rottenTomatoesService';

 
// Many 'any' types are necessary here due to external API responses (Plex, TMDB, OMDb)
// that don't have TypeScript definitions

const logger = createServiceLogger('MediaDataAggregation');

export interface AggregatedMediaData extends MediaData {
  plexRatingKey: string;
  tmdbId: number | null;
  title: string;
  year: number | null;
  fileSize: number | null; // Total file size in bytes
}

/** Pre-fetched lookups passed into a batch run (e.g. ScoringJob) so the
 * per-item watch aggregation doesn't re-fetch the Plex user list and
 * re-query plex_token N times. */
export interface WatchAggregationContext {
  plexUsers: unknown[];
  /** plex_id (string) → plex_token */
  userTokensByPlexId: Map<string, string>;
}

class MediaDataAggregationService {
  /** Build the context once per batch. Callers pass the result back into
   * aggregateMediaData to skip the per-item Plex/SQL fan-out. */
  async buildWatchAggregationContext(): Promise<WatchAggregationContext> {
    const plexUsers = await plexAuthService.getServerUsers();
    const tokenRows = await pool.query<{ plex_id: string; plex_token: string }>(
      'SELECT plex_id, plex_token FROM users WHERE plex_token IS NOT NULL'
    );
    const userTokensByPlexId = new Map<string, string>();
    for (const row of tokenRows.rows) {
      if (row.plex_id) userTokensByPlexId.set(row.plex_id, row.plex_token);
    }
    return { plexUsers, userTokensByPlexId };
  }

  /**
   * Aggregate all data sources for a media item
   * Primary: Match by TMDB ID from Plex metadata
   * Fallback: Match by title/year if TMDB ID missing
   */
  async aggregateMediaData(
    plexRatingKey: string,
    mediaType: 'movie' | 'tv',
    context?: WatchAggregationContext
  ): Promise<AggregatedMediaData | null> {
    try {
      // Get base data from Plex sync tables
      const baseData = await this.getPlexBaseData(plexRatingKey, mediaType);
      if (!baseData) {
        logger.warn(`No base data found for ${mediaType} ${plexRatingKey}`);
        return null;
      }

      // Get watch history directly from Plex API (always fresh, reflects ANY user's watch data)
      logger.debug(`Fetching watch data for ${mediaType} ${plexRatingKey} (title: ${baseData.title})`);
      const watchData = await this.getPlexWatchData(plexRatingKey, mediaType, context);
      logger.debug(`Received watch data for ${mediaType} ${plexRatingKey}: viewCount=${watchData.viewCount}, lastViewedAt=${watchData.lastViewedAt}`);

      // Get rating data from requests table (RT, TMDB)
      // Pass mediaType and imdbId from sync table to handle TV shows differently
      const ratingData = await this.getRatingData(baseData.tmdbId, baseData.imdbId, baseData.title, baseData.year, mediaType);

      // Get request history (pass mediaType for proper table lookup)
      const requestData = await this.getRequestHistory(baseData.tmdbId, baseData.title, baseData.year, mediaType);

      // Get curated list membership
      const listData = await this.getListMembership(baseData.tmdbId, mediaType);

      // Get video quality and file size from Plex API (if not in sync table)
      // Always try to fetch from Plex API since sync tables don't store quality or size
      let videoQuality = baseData.videoQuality;
      let fileSize: number | null = null;
      if (!videoQuality) {
        const qualityAndSize = await this.getVideoQualityAndSizeFromPlex(plexRatingKey);
        videoQuality = qualityAndSize.videoQuality;
        fileSize = qualityAndSize.fileSize;
        if (!videoQuality) {
          logger.debug(`Could not determine video quality for ${mediaType} ${plexRatingKey}, will use 'Unknown'`);
        }
      } else {
        // If we have video quality from base data, still fetch file size
        const qualityAndSize = await this.getVideoQualityAndSizeFromPlex(plexRatingKey);
        fileSize = qualityAndSize.fileSize;
      }

      return {
        plexRatingKey,
        tmdbId: baseData.tmdbId,
        title: baseData.title,
        year: baseData.year,
        fileSize,
        mediaType,
        // Rating data
        rottenTomatoesCritics: ratingData.rottenTomatoesCritics,
        rottenTomatoesAudience: ratingData.rottenTomatoesAudience,
        tmdbRating: ratingData.tmdbRating,
        // Watch history
        viewCount: watchData.viewCount,
        lastViewedAt: watchData.lastViewedAt,
        // Video quality
        videoQuality,
        // Request history
        requestedAt: requestData.requestedAt,
        requestCount: requestData.requestCount,
        // Curated lists
        listCount: listData.listCount
      };
    } catch (error) {
      logger.error(`Failed to aggregate data for ${mediaType} ${plexRatingKey}:`, error);
      return null;
    }
  }

  /**
   * Get base data from Plex sync tables (plex_movies or plex_tv_shows)
   */
  private async getPlexBaseData(
    plexRatingKey: string,
    mediaType: 'movie' | 'tv'
  ): Promise<{
    tmdbId: number | null;
    imdbId: string | null;
    title: string;
    year: number | null;
    videoQuality?: string | null;
  } | null> {
    try {
      if (mediaType === 'movie') {
        const result = await pool.query(`
          SELECT tmdb_id, imdb_id, title, year
          FROM plex_movies
          WHERE plex_rating_key = $1 AND is_active = true
          LIMIT 1
        `, [plexRatingKey]);

        if (result.rows.length === 0) {
          return null;
        }

        const row = result.rows[0];
        return {
          tmdbId: row.tmdb_id,
          imdbId: row.imdb_id,
          title: row.title,
          year: row.year,
          videoQuality: null // Will fetch from Plex API if needed
        };
      } else {
        // TV show
        const result = await pool.query(`
          SELECT tmdb_id, imdb_id, title, year
          FROM plex_tv_shows
          WHERE plex_rating_key = $1 AND is_active = true
          LIMIT 1
        `, [plexRatingKey]);

        if (result.rows.length === 0) {
          return null;
        }

        const row = result.rows[0];
        return {
          tmdbId: row.tmdb_id,
          imdbId: row.imdb_id,
          title: row.title,
          year: row.year,
          videoQuality: null // Will fetch from Plex API if needed
        };
      }
    } catch (error) {
      logger.error(`Failed to get base data for ${mediaType} ${plexRatingKey}:`, error);
      return null;
    }
  }

  /**
   * Get watch history directly from Plex API (always fresh, reflects ANY user's watch data)
   * For movies: fetch movie metadata from Plex API
   * For TV shows: fetch show metadata and aggregate episode watch data from Plex API
   * 
   * IMPORTANT: Uses server token (not user token) to get server-wide watch data for all users.
   * This ensures scoring reflects engagement across all Plex users, not just one user.
   */
  private async getPlexWatchData(
    plexRatingKey: string,
    mediaType: 'movie' | 'tv',
    context?: WatchAggregationContext
  ): Promise<{
    viewCount: number;
    lastViewedAt: number | null;
  }> {
    try {
      await plexService.initialize();
      const hasToken = await plexService.hasPlexToken();
      
      if (!hasToken) {
        logger.warn(`No Plex token available for fetching watch data for ${mediaType} ${plexRatingKey}`);
        return { viewCount: 0, lastViewedAt: null };
      }

      // Get the server token (not user token) to get overall watch data for all users
      // This ensures scoring reflects engagement across all Plex users, not just one user
      const token = (plexService as any).token;
      const baseUrl = await plexService.getPlexServerUrl();
      
      if (!token || !baseUrl) {
        logger.warn(`Plex token or base URL not available for ${mediaType} ${plexRatingKey}`);
        return { viewCount: 0, lastViewedAt: null };
      }

      if (mediaType === 'movie') {
        // Try using Plex history endpoint to get aggregated watch data
        // This endpoint returns play history for all users
        try {
          const historyUrl = `${baseUrl}/status/sessions/history/all?X-Plex-Token=${token}&ratingKey=${plexRatingKey}`;
          logger.debug(`Querying Plex history endpoint: ${historyUrl.replace(token, '[TOKEN]')}`);
          
          const historyResponse = await fetch(historyUrl, {
            headers: { 'Accept': 'application/json' },
            signal: AbortSignal.timeout(10000)
          });
          
          if (historyResponse.ok) {
            const historyData = await historyResponse.json() as any;
            const allHistoryItems = historyData?.MediaContainer?.Metadata || [];
            
            // Debug: Log sample items to understand the data format
            if (allHistoryItems.length > 0) {
              // Find a movie item (not episode) to log as sample
              const sampleItem = allHistoryItems.find((item: any) => item.type === 'movie') || allHistoryItems[0];
              logger.debug(`Sample history item structure: ratingKey=${sampleItem.ratingKey}, key=${sampleItem.key}, type=${sampleItem.type}, viewedAt=${sampleItem.viewedAt}`);
            }
            
            // Filter to only items matching this ratingKey
            // The API parameter might not work, so filter client-side
            const historyItems = allHistoryItems.filter((item: any) => {
              // Check both ratingKey and key fields (key might contain the ratingKey)
              // For movies, we want to match the exact ratingKey
              const itemRatingKey = item.ratingKey;
              const keyRatingKey = item.key ? item.key.split('/').pop() : null;
              
              // Match if ratingKey matches (as string or number) OR if key ends with the ratingKey
              const matches = 
                (itemRatingKey && (itemRatingKey === plexRatingKey || String(itemRatingKey) === String(plexRatingKey))) ||
                (keyRatingKey && (keyRatingKey === plexRatingKey || String(keyRatingKey) === String(plexRatingKey)));
              
              if (matches) {
                logger.debug(`Matched history item: ratingKey=${item.ratingKey}, key=${item.key}, type=${item.type}, viewedAt=${item.viewedAt}`);
              }
              return matches;
            });
            
            logger.debug(`History endpoint returned ${allHistoryItems.length} total items, ${historyItems.length} matching ratingKey ${plexRatingKey}`);
            
            if (historyItems.length > 0) {
              // Aggregate view count and find most recent view
              const viewCount = historyItems.length;
              const viewedAtTimestamps = historyItems
                .map((item: any) => {
                  const viewedAt = item.viewedAt;
                  if (!viewedAt) return null;
                  return typeof viewedAt === 'string'
                    ? parseInt(viewedAt, 10) * 1000
                    : viewedAt * 1000;
                })
                .filter((ts: number | null) => ts !== null) as number[];
              
              const lastViewedAt = viewedAtTimestamps.length > 0
                ? Math.max(...viewedAtTimestamps)
                : null;
              
              logger.debug(`Filtered history: ${viewCount} views, lastViewedAt=${lastViewedAt ? new Date(lastViewedAt).toISOString() : 'null'}`);
              return { viewCount, lastViewedAt };
            } else {
              logger.debug(`No history items found for ratingKey ${plexRatingKey} after filtering`);
            }
          } else {
            logger.debug(`History endpoint returned ${historyResponse.status}, trying metadata endpoint`);
          }
        } catch (historyError) {
          logger.debug(`History endpoint failed, trying metadata endpoint: ${historyError}`);
        }
        
        // Fallback: Try metadata endpoint with server token
        // According to Plex API docs, viewCount should be aggregated when using server token
        const url = `${baseUrl}/library/metadata/${plexRatingKey}?X-Plex-Token=${token}`;
        const response = await fetch(url, {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(10000)
        });

        if (!response.ok) {
          logger.debug(`Failed to fetch watch data from Plex API for movie ${plexRatingKey}: ${response.status}`);
          return { viewCount: 0, lastViewedAt: null };
        }

        const data = await response.json() as any;
        const metadata = data?.MediaContainer?.Metadata?.[0];
        
        if (!metadata) {
          logger.debug(`No metadata found in Plex API response for movie ${plexRatingKey}`);
          return { viewCount: 0, lastViewedAt: null };
        }

        // Debug: Log what we actually get from Plex API
        logger.debug(`Metadata endpoint response for movie ${plexRatingKey}:`);
        logger.debug(`  - metadata.viewCount: ${metadata.viewCount} (type: ${typeof metadata.viewCount})`);
        logger.debug(`  - metadata.lastViewedAt: ${metadata.lastViewedAt} (type: ${typeof metadata.lastViewedAt})`);
        logger.debug(`  - All keys with 'view' or 'watch': ${Object.keys(metadata).filter(k => k.toLowerCase().includes('view') || k.toLowerCase().includes('watch')).join(', ')}`);
        
        // Try to extract viewCount and lastViewedAt
        let viewCount = 0;
        let lastViewedAt: number | null = null;
        
        // Check standard fields
        if (metadata.viewCount !== undefined && metadata.viewCount !== null) {
          viewCount = parseInt(String(metadata.viewCount), 10) || 0;
        }
        if (metadata.lastViewedAt !== undefined && metadata.lastViewedAt !== null) {
          lastViewedAt = typeof metadata.lastViewedAt === 'string'
            ? parseInt(metadata.lastViewedAt, 10) * 1000
            : metadata.lastViewedAt * 1000;
        }
        
        // If no data found, try querying all users and aggregating
        if (viewCount === 0 && lastViewedAt === null) {
          logger.debug(`No watch data in metadata, querying all users...`);
          try {
            const plexUsers = context?.plexUsers ?? await plexAuthService.getServerUsers();
            logger.debug(`Found ${plexUsers.length} Plex users to query`);

            // Per-user fetch in parallel. Plex serves many concurrent clients
            // routinely; ~tens of metadata calls per movie are fine. Each task
            // returns this user's contribution to the aggregate, or null if
            // we skipped (no id, no token, network error).
            const perUser = await Promise.all(plexUsers.map(async (user): Promise<{ viewCount: number; lastViewedAt: number | null } | null> => {
              const userObj = user as { id?: string };
              if (!userObj.id) return null;

              let userToken: string | undefined;
              if (context) {
                userToken = context.userTokensByPlexId.get(userObj.id);
              } else {
                try {
                  const userResult = await pool.query(
                    'SELECT plex_token FROM users WHERE plex_id = $1 AND plex_token IS NOT NULL',
                    [userObj.id]
                  );
                  userToken = userResult.rows[0]?.plex_token;
                } catch {
                  logger.debug(`User ${userObj.id} not in database or no token`);
                  return null;
                }
              }

              if (!userToken) return null;

              try {
                const userUrl = `${baseUrl}/library/metadata/${plexRatingKey}?X-Plex-Token=${userToken}`;
                const userResponse = await fetch(userUrl, {
                  headers: { 'Accept': 'application/json' },
                  signal: AbortSignal.timeout(5000)
                });

                if (!userResponse.ok) return null;
                const userData = await userResponse.json() as any;
                const userMetadata = userData?.MediaContainer?.Metadata?.[0];
                if (!userMetadata) return null;

                const userViewCount = userMetadata.viewCount || 0;
                const userLastViewed = userMetadata.lastViewedAt
                  ? (typeof userMetadata.lastViewedAt === 'string'
                      ? parseInt(userMetadata.lastViewedAt, 10) * 1000
                      : userMetadata.lastViewedAt * 1000)
                  : null;

                if (userViewCount === 0 && userLastViewed === null) return null;
                return { viewCount: userViewCount, lastViewedAt: userLastViewed };
              } catch (userError) {
                logger.debug(`Failed to get watch data for user ${userObj.id}: ${userError}`);
                return null;
              }
            }));

            let totalViewCount = 0;
            let maxLastViewedAt: number | null = null;
            let usersWithData = 0;
            for (const result of perUser) {
              if (!result) continue;
              totalViewCount += result.viewCount;
              if (result.lastViewedAt && (!maxLastViewedAt || result.lastViewedAt > maxLastViewedAt)) {
                maxLastViewedAt = result.lastViewedAt;
              }
              usersWithData++;
            }

            if (totalViewCount > 0 || maxLastViewedAt !== null) {
              logger.debug(`Aggregated from ${usersWithData} users: viewCount=${totalViewCount}, lastViewedAt=${maxLastViewedAt}`);
              return {
                viewCount: totalViewCount,
                lastViewedAt: maxLastViewedAt
              };
            }
          } catch (aggregationError) {
            logger.warn(`User aggregation failed: ${aggregationError}`);
          }
        }
        
        logger.debug(`Final watch data: viewCount=${viewCount}, lastViewedAt=${lastViewedAt ? new Date(lastViewedAt).toISOString() : 'null'}`);
        return { viewCount, lastViewedAt };
      } else {
        // TV show: fetch show metadata and aggregate episode watch data
        // First get the show metadata to access episodes
        const showUrl = `${baseUrl}/library/metadata/${plexRatingKey}/children?X-Plex-Token=${token}`;
        const showResponse = await fetch(showUrl, {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(15000)
        });

        if (!showResponse.ok) {
          logger.debug(`Failed to fetch TV show data from Plex API for ${plexRatingKey}: ${showResponse.status}`);
          return { viewCount: 0, lastViewedAt: null };
        }

        const showData = await showResponse.json() as any;
        const seasons = showData?.MediaContainer?.Metadata || [];
        
        let totalWatchedEpisodes = 0;
        let maxLastViewedAt: number | null = null;

        // Iterate through seasons and episodes to aggregate watch data
        for (const season of seasons) {
          const seasonKey = season.ratingKey;
          if (!seasonKey) continue;

          // Get episodes for this season
          const episodesUrl = `${baseUrl}/library/metadata/${seasonKey}/children?X-Plex-Token=${token}`;
          const episodesResponse = await fetch(episodesUrl, {
            headers: { 'Accept': 'application/json' },
            signal: AbortSignal.timeout(15000)
          });

          if (!episodesResponse.ok) {
            logger.debug(`Failed to fetch episodes for season ${seasonKey}: ${episodesResponse.status}`);
            continue;
          }

          const episodesData = await episodesResponse.json() as any;
          const episodes = episodesData?.MediaContainer?.Metadata || [];

          for (const episode of episodes) {
            const episodeViewCount = episode.viewCount || 0;
            if (episodeViewCount > 0) {
              totalWatchedEpisodes++;
              
              const episodeLastViewed = episode.lastViewedAt
                ? (typeof episode.lastViewedAt === 'string'
                    ? parseInt(episode.lastViewedAt, 10) * 1000
                    : episode.lastViewedAt * 1000)
                : null;
              
              if (episodeLastViewed && (!maxLastViewedAt || episodeLastViewed > maxLastViewedAt)) {
                maxLastViewedAt = episodeLastViewed;
              }
            }
          }
        }

        logger.debug(`Fetched watch data from Plex API for TV show ${plexRatingKey}: watchedEpisodes=${totalWatchedEpisodes}, lastViewedAt=${maxLastViewedAt}`);
        return {
          viewCount: totalWatchedEpisodes,
          lastViewedAt: maxLastViewedAt
        };
      }
    } catch (error) {
      logger.error(`Failed to get watch data from Plex API for ${mediaType} ${plexRatingKey}:`, error);
      return { viewCount: 0, lastViewedAt: null };
    }
  }

  /**
   * Get rating data from requests table (RT, TMDB)
   * If not found in requests, fetch from TMDB API directly
   * Uses imdbId from sync table if available to avoid extra API calls
   * Match by TMDB ID first, fallback to title/year, then TMDB API
   */
  private async getRatingData(
    tmdbId: number | null,
    imdbId: string | null,
    title: string,
    year: number | null,
    mediaType: 'movie' | 'tv' = 'movie'
  ): Promise<{
    rottenTomatoesCritics: number | null;
    rottenTomatoesAudience: number | null;
    tmdbRating: number | null;
  }> {
    try {
      let result;

      // Try TMDB ID match first in requests table
      if (tmdbId) {
        result = await pool.query(`
          SELECT 
            rotten_tomatoes_critics,
            rotten_tomatoes_audience,
            vote_average
          FROM requests
          WHERE tmdb_id = $1
          ORDER BY requested_at DESC
          LIMIT 1
        `, [tmdbId]);

        if (result.rows.length > 0) {
          const row = result.rows[0];
          // If we have ratings in requests table, use them
          if (row.rotten_tomatoes_critics !== null || row.rotten_tomatoes_audience !== null || row.vote_average) {
            return {
              rottenTomatoesCritics: row.rotten_tomatoes_critics,
              rottenTomatoesAudience: row.rotten_tomatoes_audience,
              tmdbRating: row.vote_average ? parseFloat(row.vote_average) : null
            };
          }
        }

        // Check enrichment cache tables (tv_show_cache for TV, movie_cache for movies if it exists)
        if (mediaType === 'tv') {
          const cacheResult = await pool.query(`
            SELECT enriched_data
            FROM tv_show_cache
            WHERE tmdb_id = $1 AND expires_at > NOW()
            LIMIT 1
          `, [tmdbId]);

          if (cacheResult.rows.length > 0) {
            try {
              const enrichedData = cacheResult.rows[0].enriched_data;
              // enriched_data is JSONB, extract vote_average if available
              if (enrichedData && typeof enrichedData === 'object') {
                const voteAverage = enrichedData.vote_average;
                if (voteAverage !== null && voteAverage !== undefined) {
                  // TV shows don't typically have RT ratings, but we can return TMDB rating
                  return {
                    rottenTomatoesCritics: null,
                    rottenTomatoesAudience: null,
                    tmdbRating: parseFloat(String(voteAverage))
                  };
                }
              }
            } catch (parseError) {
              logger.debug(`Failed to parse enriched_data from tv_show_cache for ${tmdbId}:`, parseError);
            }
          }
        } else if (mediaType === 'movie') {
          // Check api_response_cache for tmdb_movie_details (where movie enrichment data is cached)
          try {
            const cacheResult = await pool.query(`
              SELECT response_data
              FROM api_response_cache
              WHERE cache_key = $1 AND cache_type = 'tmdb_movie_details' AND expires_at > CURRENT_TIMESTAMP
              LIMIT 1
            `, [`tmdb_movie_details_${tmdbId}`]);

            if (cacheResult.rows.length > 0) {
              try {
                const movieData = cacheResult.rows[0].response_data;
                // response_data is JSONB, extract vote_average if available
                if (movieData && typeof movieData === 'object') {
                  const voteAverage = (movieData as any).vote_average;
                  if (voteAverage !== null && voteAverage !== undefined) {
                    // Also check for rotten_tomatoes in response_data if available
                    const rtData = (movieData as any).rotten_tomatoes;
                    return {
                      rottenTomatoesCritics: rtData?.critics_score || null,
                      rottenTomatoesAudience: rtData?.audience_score || null,
                      tmdbRating: parseFloat(String(voteAverage))
                    };
                  }
                }
              } catch (parseError) {
                logger.debug(`Failed to parse response_data from api_response_cache for movie ${tmdbId}:`, parseError);
              }
            }
          } catch (cacheError) {
            logger.debug(`Failed to check api_response_cache for movie ${tmdbId}:`, cacheError);
          }
        }
      }

      // Fallback: match by title/year in requests table
      if (year) {
        result = await pool.query(`
          SELECT 
            rotten_tomatoes_critics,
            rotten_tomatoes_audience,
            vote_average
          FROM requests
          WHERE title = $1 AND year = $2
          ORDER BY requested_at DESC
          LIMIT 1
        `, [title, year]);
      } else {
        result = await pool.query(`
          SELECT 
            rotten_tomatoes_critics,
            rotten_tomatoes_audience,
            vote_average
          FROM requests
          WHERE title = $1
          ORDER BY requested_at DESC
          LIMIT 1
        `, [title]);
      }

      if (result.rows.length > 0) {
        const row = result.rows[0];
        // If we have ratings in requests table, use them
        if (row.rotten_tomatoes_critics !== null || row.rotten_tomatoes_audience !== null || row.vote_average) {
          return {
            rottenTomatoesCritics: row.rotten_tomatoes_critics,
            rottenTomatoesAudience: row.rotten_tomatoes_audience,
            tmdbRating: row.vote_average ? parseFloat(row.vote_average) : null
          };
        }
      }

      // Not found in requests table - fetch from TMDB API if we have TMDB ID
      if (tmdbId) {
        try {
          const TMDB_API_KEY = await configHelper.getTmdbApiKey();
          if (TMDB_API_KEY) {
            // Use appropriate TMDB endpoint based on media type
            const endpoint = mediaType === 'tv'
              ? `/tv/${tmdbId}`
              : `/movie/${tmdbId}`;

            const tmdbResponse = await tmdbGet(endpoint, {
              params: {
                api_key: TMDB_API_KEY,
                language: 'en-US'
              },
              timeout: 5000
            });

            const tmdbRating = tmdbResponse.data?.vote_average || null;
            
            // Try to get Rotten Tomatoes from OMDb if we have IMDB ID
            // Use imdbId from sync table if available, otherwise from TMDB response
            // Note: OMDb works better for movies, TV shows may not have RT ratings
            let rottenTomatoesCritics: number | null = null;
            
            const imdbIdToUse = imdbId || tmdbResponse.data?.imdb_id;
            if (imdbIdToUse && mediaType === 'movie') {
              try {
                // Goes through rottenTomatoesService — this was a direct axios GET
                // against OMDb over *plaintext HTTP*, i.e. the API key sent in the
                // clear, once per movie, across a whole-library scoring run. It also
                // had no cache, dedup or retry, so it was a third independent drain
                // on the shared daily quota.
                const ratings = await rottenTomatoesService.fetchRatings(imdbIdToUse);
                rottenTomatoesCritics = ratings?.critics_score ?? null;
              } catch (omdbError) {
                // OMDb fetch failed, continue without RT rating
                logger.debug(`Failed to fetch RT rating from OMDb for ${imdbIdToUse}:`, omdbError);
              }
            }

            return {
              rottenTomatoesCritics,
              rottenTomatoesAudience: null, // OMDb doesn't provide audience score separately
              tmdbRating: tmdbRating ? parseFloat(String(tmdbRating)) : null
            };
          }
        } catch (tmdbError) {
          logger.debug(`Failed to fetch rating from TMDB API for ${mediaType} TMDB ID ${tmdbId}:`, tmdbError);
        }
      }

      // No rating data found anywhere
      return {
        rottenTomatoesCritics: null,
        rottenTomatoesAudience: null,
        tmdbRating: null
      };
    } catch (error) {
      logger.error(`Failed to get rating data for ${title}:`, error);
      return {
        rottenTomatoesCritics: null,
        rottenTomatoesAudience: null,
        tmdbRating: null
      };
    }
  }

  /**
   * Get request history (most recent request date and count)
   * Match by TMDB ID first, fallback to title/year
   * Includes all requests regardless of status (wanted, acquiring, available, rejected)
   * Handles both movies (content_type = 'movie' or NULL) and TV shows (via tv_shows table)
   */
  private async getRequestHistory(
    tmdbId: number | null,
    title: string,
    year: number | null,
    mediaType: 'movie' | 'tv'
  ): Promise<{
    requestedAt: Date | null;
    requestCount: number;
  }> {
    try {
      let requestCount = 0;
      let mostRecent: Date | null = null;

      // Try TMDB ID match first
      if (tmdbId) {
        if (mediaType === 'tv') {
          // For TV shows, check tv_shows table and link to requests via show_id
          const tvResult = await pool.query(`
            SELECT 
              (SELECT requested_at FROM requests r 
               INNER JOIN tv_shows ts ON r.show_id = ts.id 
               WHERE ts.tmdb_id = $1 AND r.content_type = 'episode' 
               ORDER BY r.requested_at DESC LIMIT 1) as most_recent,
              (SELECT COUNT(*) FROM requests r 
               INNER JOIN tv_shows ts ON r.show_id = ts.id 
               WHERE ts.tmdb_id = $1 AND r.content_type = 'episode') as total_count
          `, [tmdbId]);

          if (tvResult.rows.length > 0) {
            requestCount = parseInt(tvResult.rows[0].total_count, 10) || 0;
            mostRecent = tvResult.rows[0].most_recent ? new Date(tvResult.rows[0].most_recent) : null;
          }
        } else {
          // For movies, check requests table directly
          const movieResult = await pool.query(`
            SELECT 
              (SELECT requested_at FROM requests 
               WHERE tmdb_id = $1 AND (content_type = 'movie' OR content_type IS NULL)
               ORDER BY requested_at DESC LIMIT 1) as most_recent,
              (SELECT COUNT(*) FROM requests 
               WHERE tmdb_id = $1 AND (content_type = 'movie' OR content_type IS NULL)) as total_count
          `, [tmdbId]);

          if (movieResult.rows.length > 0) {
            requestCount = parseInt(movieResult.rows[0].total_count, 10) || 0;
            mostRecent = movieResult.rows[0].most_recent ? new Date(movieResult.rows[0].most_recent) : null;
          }
        }

        if (requestCount > 0) {
          logger.debug(`Found ${requestCount} request(s) for ${mediaType} TMDB ID ${tmdbId} (title: ${title})`);
          return {
            requestedAt: mostRecent,
            requestCount
          };
        }
      }

      // Fallback: match by title/year (case-insensitive, trimmed)
      const normalizedTitle = title.trim();
      if (mediaType === 'tv') {
        // For TV shows, match via tv_shows table
        if (year) {
          const tvResult = await pool.query(`
            SELECT 
              (SELECT r.requested_at FROM requests r 
               INNER JOIN tv_shows ts ON r.show_id = ts.id 
               WHERE LOWER(TRIM(ts.show_title)) = LOWER($1) 
               AND EXTRACT(YEAR FROM ts.first_air_date) = $2 
               AND r.content_type = 'episode'
               ORDER BY r.requested_at DESC LIMIT 1) as most_recent,
              (SELECT COUNT(*) FROM requests r 
               INNER JOIN tv_shows ts ON r.show_id = ts.id 
               WHERE LOWER(TRIM(ts.show_title)) = LOWER($1) 
               AND EXTRACT(YEAR FROM ts.first_air_date) = $2 
               AND r.content_type = 'episode') as total_count
          `, [normalizedTitle, year]);

          if (tvResult.rows.length > 0) {
            requestCount = parseInt(tvResult.rows[0].total_count, 10) || 0;
            mostRecent = tvResult.rows[0].most_recent ? new Date(tvResult.rows[0].most_recent) : null;
            
            if (requestCount > 0) {
              logger.debug(`Found ${requestCount} TV show request(s) for title "${normalizedTitle}" year ${year} (TMDB ID: ${tmdbId || 'N/A'})`);
              return {
                requestedAt: mostRecent,
                requestCount
              };
            }
          }
        } else {
          const tvResult = await pool.query(`
            SELECT 
              (SELECT r.requested_at FROM requests r 
               INNER JOIN tv_shows ts ON r.show_id = ts.id 
               WHERE LOWER(TRIM(ts.show_title)) = LOWER($1) 
               AND r.content_type = 'episode'
               ORDER BY r.requested_at DESC LIMIT 1) as most_recent,
              (SELECT COUNT(*) FROM requests r 
               INNER JOIN tv_shows ts ON r.show_id = ts.id 
               WHERE LOWER(TRIM(ts.show_title)) = LOWER($1) 
               AND r.content_type = 'episode') as total_count
          `, [normalizedTitle]);

          if (tvResult.rows.length > 0) {
            requestCount = parseInt(tvResult.rows[0].total_count, 10) || 0;
            mostRecent = tvResult.rows[0].most_recent ? new Date(tvResult.rows[0].most_recent) : null;
            
            if (requestCount > 0) {
              logger.debug(`Found ${requestCount} TV show request(s) for title "${normalizedTitle}" (year: N/A, TMDB ID: ${tmdbId || 'N/A'})`);
              return {
                requestedAt: mostRecent,
                requestCount
              };
            }
          }
        }
      } else {
        // For movies, match directly in requests table
        if (year) {
          const movieResult = await pool.query(`
            SELECT 
              (SELECT requested_at FROM requests 
               WHERE LOWER(TRIM(title)) = LOWER($1) AND year = $2 
               AND (content_type = 'movie' OR content_type IS NULL)
               ORDER BY requested_at DESC LIMIT 1) as most_recent,
              (SELECT COUNT(*) FROM requests 
               WHERE LOWER(TRIM(title)) = LOWER($1) AND year = $2 
               AND (content_type = 'movie' OR content_type IS NULL)) as total_count
          `, [normalizedTitle, year]);

          if (movieResult.rows.length > 0) {
            requestCount = parseInt(movieResult.rows[0].total_count, 10) || 0;
            mostRecent = movieResult.rows[0].most_recent ? new Date(movieResult.rows[0].most_recent) : null;
            
            if (requestCount > 0) {
              logger.debug(`Found ${requestCount} movie request(s) for title "${normalizedTitle}" year ${year} (TMDB ID: ${tmdbId || 'N/A'})`);
              return {
                requestedAt: mostRecent,
                requestCount
              };
            }
          }
        } else {
          const movieResult = await pool.query(`
            SELECT 
              (SELECT requested_at FROM requests 
               WHERE LOWER(TRIM(title)) = LOWER($1) 
               AND (content_type = 'movie' OR content_type IS NULL)
               ORDER BY requested_at DESC LIMIT 1) as most_recent,
              (SELECT COUNT(*) FROM requests 
               WHERE LOWER(TRIM(title)) = LOWER($1) 
               AND (content_type = 'movie' OR content_type IS NULL)) as total_count
          `, [normalizedTitle]);

          if (movieResult.rows.length > 0) {
            requestCount = parseInt(movieResult.rows[0].total_count, 10) || 0;
            mostRecent = movieResult.rows[0].most_recent ? new Date(movieResult.rows[0].most_recent) : null;
            
            if (requestCount > 0) {
              logger.debug(`Found ${requestCount} movie request(s) for title "${normalizedTitle}" (year: N/A, TMDB ID: ${tmdbId || 'N/A'})`);
              return {
                requestedAt: mostRecent,
                requestCount
              };
            }
          }
        }
      }

      if (requestCount === 0) {
        logger.debug(`No requests found for title "${title}" (year: ${year || 'N/A'}, TMDB ID: ${tmdbId || 'N/A'})`);
      }

      return { requestedAt: null, requestCount: 0 };
    } catch (error) {
      logger.error(`Failed to get request history for ${title} (TMDB ID: ${tmdbId}, year: ${year}):`, error);
      return { requestedAt: null, requestCount: 0 };
    }
  }

  /**
   * Get curated list membership count
   * Match by TMDB ID and media type
   */
  private async getListMembership(
    tmdbId: number | null,
    mediaType: 'movie' | 'tv'
  ): Promise<{
    listCount: number;
  }> {
    try {
      if (!tmdbId) {
        return { listCount: 0 };
      }

      const result = await pool.query(`
        SELECT COUNT(DISTINCT list_id) as list_count
        FROM list_items
        WHERE tmdb_id = $1 AND media_type = $2
      `, [tmdbId, mediaType]);

      if (result.rows.length > 0) {
        return {
          listCount: parseInt(result.rows[0].list_count || '0', 10)
        };
      }

      return { listCount: 0 };
    } catch (error) {
      logger.error(`Failed to get list membership for TMDB ${tmdbId}:`, error);
      return { listCount: 0 };
    }
  }

  /**
   * Get video quality and file size from Plex API
   * Extracts resolution from Media/Part information
   * Extracts file size from Part.size (sum of all parts)
   * Uses server token (not user token) to get server-wide data
   */
  private async getVideoQualityAndSizeFromPlex(plexRatingKey: string): Promise<{
    videoQuality: string | null;
    fileSize: number | null;
  }> {
    try {
      await plexService.initialize();
      const baseUrl = await plexService.getPlexServerUrl();
      const hasToken = await plexService.hasPlexToken();

      if (!baseUrl || !hasToken) {
        return { videoQuality: null, fileSize: null };
      }

      // Get the server token (not user token) to get server-wide data for all users
      // This ensures video quality reflects the actual file quality, not user-specific data
      const token = (plexService as any).token;
      if (!token) {
        return { videoQuality: null, fileSize: null };
      }

      // Get media details from Plex API
      const response = await fetch(
        `${baseUrl}/library/metadata/${plexRatingKey}?X-Plex-Token=${token}`,
        {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(10000)
        }
      );

      if (!response.ok) {
        return { videoQuality: null, fileSize: null };
      }

      const data = await response.json() as any;
      const metadata = data?.MediaContainer?.Metadata?.[0];
      if (!metadata) {
        logger.debug(`No metadata found in Plex response for ${plexRatingKey}`);
        return { videoQuality: null, fileSize: null };
      }

      // Extract video resolution from Media array
      // Plex API structure: metadata.Media is an array of Media objects
      // Sometimes it's metadata.Media, sometimes it's nested differently
      let mediaArray = metadata.Media;
      
      // Handle different response structures
      if (!mediaArray && metadata.media) {
        mediaArray = metadata.media;
      }
      
      // If still not found, check if MediaContainer has Media directly
      if (!mediaArray && data?.MediaContainer?.Media) {
        mediaArray = data.MediaContainer.Media;
      }

      if (Array.isArray(mediaArray) && mediaArray.length > 0) {
        let videoQuality: string | null = null;
        let totalFileSize: number = 0;

        // Calculate total file size from all Media/Part entries
        for (const media of mediaArray) {
          const parts = media.Part || [];
          for (const part of parts) {
            if (part.size) {
              const partSize = parseInt(String(part.size), 10);
              if (!isNaN(partSize)) {
                totalFileSize += partSize;
              }
            }
          }
        }

        const firstMedia = mediaArray[0];

        // Try videoResolution field first (common Plex API field)
        if (firstMedia.videoResolution) {
          const resolution = String(firstMedia.videoResolution).toLowerCase();
          // Normalize common formats
          if (resolution.includes('4k') || resolution.includes('2160') || resolution === '4k') {
            videoQuality = '4K';
          } else if (resolution.includes('1080') || resolution === '1080') {
            videoQuality = '1080p';
          } else if (resolution.includes('720') || resolution === '720') {
            videoQuality = '720p';
          } else if (resolution.includes('480') || resolution === '480') {
            videoQuality = '480p';
          } else {
            // Return normalized format
            videoQuality = resolution.includes('p') ? resolution : `${resolution}p`;
          }
        }

        // Fallback: calculate from width (most reliable)
        if (!videoQuality && firstMedia.width) {
          const width = parseInt(String(firstMedia.width), 10);
          if (!isNaN(width)) {
            if (width >= 3840) videoQuality = '4K';
            else if (width >= 1920) videoQuality = '1080p';
            else if (width >= 1280) videoQuality = '720p';
            else if (width >= 854) videoQuality = '480p';
            else videoQuality = 'SD';
          }
        }

        return {
          videoQuality,
          fileSize: totalFileSize > 0 ? totalFileSize : null
        };
      } else {
        logger.debug(`No Media array found in Plex response for ${plexRatingKey}. Metadata keys: ${Object.keys(metadata).join(', ')}`);
      }

      logger.debug(`Video quality lookup for ${plexRatingKey}: No quality data found in response`);
      return { videoQuality: null, fileSize: null };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      logger.warn(`Failed to get video quality and size from Plex API for ${plexRatingKey}: ${errorMsg}`);
      return { videoQuality: null, fileSize: null };
    }
  }

  /**
   * Get all media items from Plex sync tables for scoring
   */
  async getAllMediaForScoring(mediaType: 'movie' | 'tv'): Promise<Array<{
    plexRatingKey: string;
    tmdbId: number | null;
    title: string;
    year: number | null;
  }>> {
    try {
      if (mediaType === 'movie') {
        const result = await pool.query(`
          SELECT plex_rating_key, tmdb_id, title, year
          FROM plex_movies
          WHERE is_active = true
          ORDER BY title
        `);

        return result.rows.map(row => ({
          plexRatingKey: row.plex_rating_key,
          tmdbId: row.tmdb_id,
          title: row.title,
          year: row.year
        }));
      } else {
        // TV shows
        const result = await pool.query(`
          SELECT plex_rating_key, tmdb_id, title, year
          FROM plex_tv_shows
          WHERE is_active = true
          ORDER BY title
        `);

        return result.rows.map(row => ({
          plexRatingKey: row.plex_rating_key,
          tmdbId: row.tmdb_id,
          title: row.title,
          year: row.year
        }));
      }
    } catch (error) {
      logger.error(`Failed to get all ${mediaType} for scoring:`, error);
      return [];
    }
  }
}

export default new MediaDataAggregationService();
