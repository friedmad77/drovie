/**
 * TV Show GraphQL Resolvers
 * Phase 2: Composed TV Show Detail Reads
 *
 * Aggregates data from multiple sources:
 * - TMDB API (TV show details, seasons, episodes, credits)
 * - Plex (availability, watch status, images)
 * - Fanart.tv (clearLogo, background images)
 * - Database (requests, blocked status)
 */

import { tmdbGet } from '../../tmdb/tmdbClient';
import { GraphQLContext } from '../context';
import { pool } from '../../database/db';
import { backdropUrl } from '../../tmdb/imageUrls';
import plexSearchService from '../../../features/plex/services/plexSearchService';
import fanartService from '../../../features/external-services/services/fanartService';
import configHelper from '../../utils/configHelper';
import { createServiceLogger } from '../../../utils/logger';
import { convertHttpToHttps } from '../../utils/httpUtils';

const logger = createServiceLogger('GraphQL:TVShow');


// ============================================================================
// Type Definitions
// ============================================================================

interface TMDBTVShowResponse {
  id: number;
  name: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  first_air_date: string;
  last_air_date?: string;
  vote_average: number;
  genre_ids?: number[];
  genres?: Array<{ id: number; name: string }>;
  tagline?: string;
  popularity?: number;
  number_of_seasons?: number;
  number_of_episodes?: number;
  episode_run_time?: number[];
  status?: string;
  type?: string;
  in_production?: boolean;
  origin_country?: string[];
  original_language?: string;
  original_name?: string;
  languages?: string[];
  homepage?: string;
  created_by?: Array<{
    id: number;
    name: string;
    profile_path: string | null;
    gender?: number;
    credit_id?: string;
  }>;
  networks?: Array<{
    id: number;
    name: string;
    logo_path: string | null;
    origin_country: string;
  }>;
  production_companies?: Array<{
    id: number;
    name: string;
    logo_path: string | null;
    origin_country: string;
  }>;
  seasons?: Array<{
    id: number;
    name: string;
    overview: string;
    poster_path: string | null;
    season_number: number;
    episode_count: number;
    air_date: string;
    vote_average?: number;
  }>;
  next_episode_to_air?: {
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
  } | null;
  last_episode_to_air?: {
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
  } | null;
  external_ids?: {
    imdb_id?: string;
    tvdb_id?: number;
  };
}

interface TMDBCreditsResponse {
  cast: Array<{
    id: number;
    name: string;
    character: string;
    profile_path: string | null;
    order: number;
    total_episode_count?: number;
  }>;
  crew: Array<{
    id: number;
    name: string;
    job: string;
    department: string;
    profile_path: string | null;
  }>;
}

interface TVShowParent {
  id: number;
  name: string;
  overview?: string;
  posterPath?: string;
  backdropPath?: string;
  firstAirDate?: string;
  lastAirDate?: string;
  voteAverage?: number;
  genreIds?: number[];
  genres?: Array<{ id: number; name: string }>;
  tagline?: string;
  imdbId?: string;
  popularity?: number;
  contentRating?: string;
  numberOfSeasons?: number;
  numberOfEpisodes?: number;
  episodeRunTime?: number[];
  status?: string;
  type?: string;
  inProduction?: boolean;
  originCountry?: string[];
  originalLanguage?: string;
  originalName?: string;
  languages?: string[];
  homepage?: string;
  productionCompanies?: Array<{
    id: number;
    name: string;
    logoPath: string | null;
    originCountry: string;
  }>;
  networks?: Array<{
    id: number;
    name: string;
    logoPath: string | null;
    originCountry: string;
  }>;
  creators?: Array<{
    id: number;
    name: string;
    profilePath: string | null;
    gender?: number;
    creditId?: string;
  }>;
  creatorNames?: string[];
  seasons?: Array<{
    id: number;
    name: string;
    overview: string;
    posterPath: string | null;
    seasonNumber: number;
    episodeCount: number;
    airDate: string;
    voteAverage?: number;
  }>;
  nextEpisodeToAir?: {
    id: number;
    name: string;
    overview: string;
    voteAverage: number;
    voteCount: number;
    airDate: string;
    episodeNumber: number;
    seasonNumber: number;
    stillPath: string | null;
    runtime: number | null;
  } | null;
  lastEpisodeToAir?: {
    id: number;
    name: string;
    overview: string;
    voteAverage: number;
    voteCount: number;
    airDate: string;
    episodeNumber: number;
    seasonNumber: number;
    stillPath: string | null;
    runtime: number | null;
  } | null;
  // Internal data for sub-resolvers
  _credits?: TMDBCreditsResponse;
  _plexData?: {
    isAvailable: boolean;
    isManualOverride: boolean;
    backgroundSquare: string | null;
    clearLogo: string | null;
  };
}

// ============================================================================
// Query Resolvers
// ============================================================================

export const tvShowQueryResolvers = {
  /**
   * Get complete TV show details
   */
  tvShow: async (
    _parent: unknown,
    args: { id: number },
    context: GraphQLContext
  ): Promise<TVShowParent | null> => {
    context.requireAuth();
    const { id: tvShowId } = args;

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      throw new Error('TMDB API key not configured');
    }

    try {
      // Fetch TV show details and credits in parallel
      const [tvShowResponse, creditsResponse, externalIdsResponse, contentRatingsResponse] = await Promise.all([
        tmdbGet<TMDBTVShowResponse>(`/tv/${tvShowId}`, {
          params: {
            api_key: TMDB_API_KEY,
            language: 'en-US',
          },
          timeout: 10000,
        }),
        tmdbGet<TMDBCreditsResponse>(`/tv/${tvShowId}/credits`, {
          params: {
            api_key: TMDB_API_KEY,
            language: 'en-US',
          },
          timeout: 10000,
        }).catch(() => ({ data: { cast: [], crew: [] } })),
        tmdbGet(`/tv/${tvShowId}/external_ids`, {
          params: { api_key: TMDB_API_KEY },
          timeout: 5000,
        }).catch(() => ({ data: {} })),
        tmdbGet(`/tv/${tvShowId}/content_ratings`, {
          params: { api_key: TMDB_API_KEY },
          timeout: 5000,
        }).catch(() => ({ data: { results: [] } })),
      ]);

      const tvShow = tvShowResponse.data;
      const credits = creditsResponse.data;
      const externalIds = externalIdsResponse.data;

      // Extract US content rating
      let contentRating: string | undefined;
      const usRating = contentRatingsResponse.data.results?.find(
        (r: { iso_3166_1: string }) => r.iso_3166_1 === 'US'
      );
      if (usRating?.rating) {
        contentRating = usRating.rating;
      }

      // Check Plex availability
      let isAvailable = false;
      let isManualOverride = false;
      let backgroundSquare: string | null = null;
      let clearLogo: string | null = null;

      try {
        // Check for manual override
        const plexCheck = await pool.query(
          'SELECT is_available FROM plex_tv_availability WHERE tmdb_id = $1',
          [tvShowId]
        );
        if (plexCheck.rows.length > 0) {
          isAvailable = plexCheck.rows[0].is_available;
          isManualOverride = true;
        } else {
          // Check Plex for TV show availability
          isAvailable = await plexSearchService.isTVShowAvailable(
            tvShow.name,
            tvShow.first_air_date?.substring(0, 4) || undefined
          );
        }

        // Get Plex images if available
        const plexTVShowResult = await pool.query(
          'SELECT background_square_url, clearlogo_url FROM plex_tv_shows WHERE tmdb_id = $1 AND is_active = true LIMIT 1',
          [tvShowId]
        );
        if (plexTVShowResult.rows.length > 0) {
          // Get request host for auto-detecting correct proxy URL (mobile device support)
          const requestHost = context.req.get('host');
          backgroundSquare = convertHttpToHttps(plexTVShowResult.rows[0].background_square_url, requestHost);
          clearLogo = convertHttpToHttps(plexTVShowResult.rows[0].clearlogo_url, requestHost);
        }

        // Fallback to Fanart.tv / TMDB logos if needed. getTVShowImages takes
        // the TMDB id and resolves the TVDB id itself; passing tvdb_id here
        // looked up (and cached against) an unrelated title.
        if (!clearLogo || !backgroundSquare) {
          const fanartImages = await fanartService.getTVShowImages(tvShowId);
          if (fanartImages) {
            if (!clearLogo && fanartImages.clearLogo) {
              clearLogo = fanartImages.clearLogo;
            }
            if (!backgroundSquare && fanartImages.background) {
              backgroundSquare = fanartImages.background;
            }
          }
        }

        // Final fallback: Use TMDB backdrop
        if (clearLogo && !backgroundSquare && tvShow.backdrop_path) {
          backgroundSquare = backdropUrl(tvShow.backdrop_path, 'w1280')!;
        }
      } catch (error) {
        logger.debug(`Plex check failed for TV show ${tvShowId}:`, error);
      }

      // Transform episode data
      const transformEpisode = (ep: TMDBTVShowResponse['next_episode_to_air']) => {
        if (!ep) return null;
        return {
          id: ep.id,
          name: ep.name,
          overview: ep.overview,
          voteAverage: ep.vote_average,
          voteCount: ep.vote_count,
          airDate: ep.air_date,
          episodeNumber: ep.episode_number,
          seasonNumber: ep.season_number,
          stillPath: ep.still_path,
          runtime: ep.runtime,
        };
      };

      return {
        id: tvShow.id,
        name: tvShow.name,
        overview: tvShow.overview,
        posterPath: tvShow.poster_path || undefined,
        backdropPath: tvShow.backdrop_path || undefined,
        firstAirDate: tvShow.first_air_date,
        lastAirDate: tvShow.last_air_date,
        voteAverage: tvShow.vote_average,
        genreIds: tvShow.genre_ids,
        genres: tvShow.genres,
        tagline: tvShow.tagline,
        imdbId: externalIds.imdb_id,
        popularity: tvShow.popularity,
        contentRating,
        numberOfSeasons: tvShow.number_of_seasons,
        numberOfEpisodes: tvShow.number_of_episodes,
        episodeRunTime: tvShow.episode_run_time,
        status: tvShow.status,
        type: tvShow.type,
        inProduction: tvShow.in_production,
        originCountry: tvShow.origin_country,
        originalLanguage: tvShow.original_language,
        originalName: tvShow.original_name,
        languages: tvShow.languages,
        homepage: tvShow.homepage,
        productionCompanies: tvShow.production_companies?.map((c) => ({
          id: c.id,
          name: c.name,
          logoPath: c.logo_path,
          originCountry: c.origin_country,
        })),
        networks: tvShow.networks?.map((n) => ({
          id: n.id,
          name: n.name,
          logoPath: n.logo_path,
          originCountry: n.origin_country,
        })),
        creators: tvShow.created_by?.map((c) => ({
          id: c.id,
          name: c.name,
          profilePath: c.profile_path,
          gender: c.gender,
          creditId: c.credit_id,
        })),
        creatorNames: tvShow.created_by?.map((c) => c.name),
        seasons: tvShow.seasons?.map((s) => ({
          id: s.id,
          name: s.name,
          overview: s.overview,
          posterPath: s.poster_path,
          seasonNumber: s.season_number,
          episodeCount: s.episode_count,
          airDate: s.air_date,
          voteAverage: s.vote_average,
        })),
        nextEpisodeToAir: transformEpisode(tvShow.next_episode_to_air),
        lastEpisodeToAir: transformEpisode(tvShow.last_episode_to_air),
        _credits: credits,
        _plexData: {
          isAvailable,
          isManualOverride,
          backgroundSquare,
          clearLogo,
        },
      };
    } catch (error) {
      logger.error(`Failed to fetch TV show ${tvShowId}:`, error);
      throw new Error('Failed to fetch TV show details');
    }
  },

  /**
   * Get detailed season information with episodes
   */
  tvShowSeason: async (
    _parent: unknown,
    args: { tvShowId: number; seasonNumber: number },
    context: GraphQLContext
  ) => {
    context.requireAuth();
    const { tvShowId, seasonNumber } = args;

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      throw new Error('TMDB API key not configured');
    }

    try {
      const response = await tmdbGet(`/tv/${tvShowId}/season/${seasonNumber}`,
        {
          params: {
            api_key: TMDB_API_KEY,
            language: 'en-US',
          },
          timeout: 10000,
        }
      );

      const season = response.data;

      return {
        id: season.id,
        name: season.name,
        overview: season.overview,
        posterPath: season.poster_path,
        seasonNumber: season.season_number,
        episodeCount: season.episodes?.length || 0,
        airDate: season.air_date,
        voteAverage: season.vote_average,
        episodes: season.episodes?.map((ep: {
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
        }) => ({
          id: ep.id,
          name: ep.name,
          overview: ep.overview,
          voteAverage: ep.vote_average,
          voteCount: ep.vote_count,
          airDate: ep.air_date,
          episodeNumber: ep.episode_number,
          seasonNumber: ep.season_number,
          stillPath: ep.still_path,
          runtime: ep.runtime,
        })),
      };
    } catch (error) {
      logger.error(`Failed to fetch season ${seasonNumber} for TV show ${tvShowId}:`, error);
      throw new Error('Failed to fetch season details');
    }
  },

  /**
   * Search for TV shows
   */
  searchTVShows: async (
    _parent: unknown,
    args: { query: string; page?: number },
    context: GraphQLContext
  ) => {
    context.requireAuth();
    const { query, page = 1 } = args;

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      throw new Error('TMDB API key not configured');
    }

    try {
      const response = await tmdbGet(`/search/tv`, {
        params: {
          api_key: TMDB_API_KEY,
          query,
          page,
          language: 'en-US',
          include_adult: false,
        },
        timeout: 10000,
      });

      return {
        results: response.data.results.map((s: TMDBTVShowResponse) => ({
          id: s.id,
          name: s.name,
          overview: s.overview,
          posterPath: s.poster_path,
          backdropPath: s.backdrop_path,
          firstAirDate: s.first_air_date,
          voteAverage: s.vote_average,
          genreIds: s.genre_ids,
          popularity: s.popularity,
        })),
        totalResults: response.data.total_results,
        totalPages: response.data.total_pages,
        page: response.data.page,
      };
    } catch (error) {
      logger.error('TV show search failed:', error);
      throw new Error('Failed to search TV shows');
    }
  },

  /**
   * Get related TV shows
   */
  relatedTVShows: async (
    _parent: unknown,
    args: { tvShowId: number },
    context: GraphQLContext
  ) => {
    context.requireAuth();
    const { tvShowId } = args;

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      throw new Error('TMDB API key not configured');
    }

    try {
      const response = await tmdbGet(`/tv/${tvShowId}/recommendations`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US',
          page: 1,
        },
        timeout: 10000,
      });

      return response.data.results.slice(0, 20).map((s: TMDBTVShowResponse) => ({
        id: s.id,
        name: s.name,
        overview: s.overview,
        posterPath: s.poster_path,
        backdropPath: s.backdrop_path,
        firstAirDate: s.first_air_date,
        voteAverage: s.vote_average,
        genreIds: s.genre_ids,
        popularity: s.popularity,
      }));
    } catch (error) {
      logger.error(`Failed to get related TV shows for ${tvShowId}:`, error);
      return [];
    }
  },
};

// ============================================================================
// Field Resolvers
// ============================================================================

export const tvShowFieldResolvers = {
  TVShow: {
    /**
     * Resolve TV show credits
     */
     
    credits: async (parent: TVShowParent, _args: unknown, _context: GraphQLContext) => {
      if (parent._credits) {
        return {
          cast: parent._credits.cast.map((c) => ({
            id: c.id,
            name: c.name,
            character: c.character,
            profilePath: c.profile_path,
            order: c.order,
            episodeCount: c.total_episode_count,
          })),
          crew: parent._credits.crew.map((c) => ({
            id: c.id,
            name: c.name,
            job: c.job,
            department: c.department,
            profilePath: c.profile_path,
          })),
        };
      }

      // Fetch if not pre-loaded
      const TMDB_API_KEY = await configHelper.getTmdbApiKey();
      if (!TMDB_API_KEY) return { cast: [], crew: [] };

      try {
        const response = await tmdbGet<TMDBCreditsResponse>(`/tv/${parent.id}/credits`,
          {
            params: { api_key: TMDB_API_KEY },
            timeout: 10000,
          }
        );

        return {
          cast: response.data.cast.map((c) => ({
            id: c.id,
            name: c.name,
            character: c.character,
            profilePath: c.profile_path,
            order: c.order,
            episodeCount: c.total_episode_count,
          })),
          crew: response.data.crew.map((c) => ({
            id: c.id,
            name: c.name,
            job: c.job,
            department: c.department,
            profilePath: c.profile_path,
          })),
        };
      } catch (error) {
        logger.debug(`Failed to fetch credits for TV show ${parent.id}:`, error);
        return { cast: [], crew: [] };
      }
    },

    /**
     * Resolve Plex integration data
     */
    plex: async (parent: TVShowParent) => {
      const plexData = parent._plexData || {
        isAvailable: false,
        isManualOverride: false,
        backgroundSquare: null,
        clearLogo: null,
      };

      return {
        isAvailable: plexData.isAvailable,
        isManualOverride: plexData.isManualOverride,
        backgroundSquare: plexData.backgroundSquare,
        clearLogo: plexData.clearLogo,
        // Season availability and watch progress would require additional queries
        seasonAvailability: null,
        watchProgress: null,
      };
    },

    /**
     * Resolve Rotten Tomatoes ratings (not typically available for TV shows via OMDb)
     */
    rottenTomatoes: async () => {
      // OMDb doesn't reliably provide RT ratings for TV shows
      return null;
    },

    /**
     * Resolve user's episode requests for this show
     */
    userRequests: async (
      parent: TVShowParent,
      _args: unknown,
      context: GraphQLContext
    ) => {
      const user = context.user;
      if (!user) return [];

      try {
        // Query the unified requests table with content_type = 'episode'
        const result = await pool.query(
          `SELECT r.id, r.season_number, r.episode_number, r.episode_title,
                  r.episode_air_date, r.status, r.requested_at, r.notes,
                  r.rejection_reason, r.notification_sent, r.notification_sent_at,
                  r.archived_at, r.available_at,
                  r.putio_transfer_id, r.putio_transfer_status, r.putio_transfer_progress,
                  r.putio_transfer_speed, r.putio_transfer_eta, r.putio_transfer_added_at,
                  r.putio_transfer_completed_at,
                  r.torrent_count, r.torrent_best_quality, r.torrent_best_seeders,
                  r.torrent_health_score, r.torrent_last_checked,
                  ts.id as show_db_id, ts.tmdb_id, ts.show_title, ts.show_overview,
                  ts.poster_path, ts.backdrop_path, ts.first_air_date, ts.vote_average,
                  ts.genre_ids, ts.number_of_seasons, ts.number_of_episodes,
                  ts.imdb_id, ts.content_rating,
                  u.id as user_id, u.username
           FROM requests r
           INNER JOIN tv_shows ts ON ts.id = r.show_id
           LEFT JOIN users u ON u.id = r.user_id
           WHERE ts.tmdb_id = $1 AND u.id = $2 AND r.content_type = 'episode'
                 AND r.archived_at IS NULL
           ORDER BY r.season_number, r.episode_number`,
          [parent.id, user.id]
        );

        return result.rows.map((row) => ({
          id: String(row.id),
          tvShow: {
            id: String(row.show_db_id),
            tmdbId: row.tmdb_id,
            name: row.show_title,
            overview: row.show_overview,
            posterPath: row.poster_path,
            backdropPath: row.backdrop_path,
            firstAirDate: row.first_air_date,
            voteAverage: row.vote_average,
            genreIds: row.genre_ids || [],
            numberOfSeasons: row.number_of_seasons,
            numberOfEpisodes: row.number_of_episodes,
            imdbId: row.imdb_id,
            contentRating: row.content_rating,
          },
          seasonNumber: row.season_number,
          episodeNumber: row.episode_number,
          episodeTitle: row.episode_title,
          episodeAirDate: row.episode_air_date,
          requestedBy: {
            id: row.user_id,
            username: row.username,
          },
          requestedAt: row.requested_at,
          status: row.status.toUpperCase(),
          notes: row.notes,
          rejectionReason: row.rejection_reason,
          putioTransfer: row.putio_transfer_id ? {
            id: row.putio_transfer_id,
            status: row.putio_transfer_status,
            progress: row.putio_transfer_progress,
            speed: row.putio_transfer_speed,
            eta: row.putio_transfer_eta,
            addedAt: row.putio_transfer_added_at,
            completedAt: row.putio_transfer_completed_at,
          } : null,
          torrentAvailability: row.torrent_count != null ? {
            count: row.torrent_count,
            bestQuality: row.torrent_best_quality,
            bestSeeders: row.torrent_best_seeders,
            healthScore: row.torrent_health_score,
            lastChecked: row.torrent_last_checked,
          } : null,
          notificationSent: row.notification_sent,
          notificationSentAt: row.notification_sent_at,
          archivedAt: row.archived_at,
          availableAt: row.available_at,
        }));
      } catch (error) {
        logger.debug(`Failed to get user requests for TV show ${parent.id}:`, error);
        return [];
      }
    },

    /**
     * Resolve all requests for this show (admin view)
     */
    allRequests: async (parent: TVShowParent) => {
      try {
        // Query the unified requests table with content_type = 'episode'
        const result = await pool.query(
          `SELECT r.id, r.season_number, r.episode_number, r.episode_title,
                  r.episode_air_date, r.status, r.requested_at, r.notes,
                  r.rejection_reason, r.notification_sent, r.notification_sent_at,
                  r.archived_at,
                  r.putio_transfer_id, r.putio_transfer_status, r.putio_transfer_progress,
                  r.putio_transfer_speed, r.putio_transfer_eta, r.putio_transfer_added_at,
                  r.putio_transfer_completed_at,
                  r.torrent_count, r.torrent_best_quality, r.torrent_best_seeders,
                  r.torrent_health_score, r.torrent_last_checked,
                  ts.id as show_db_id, ts.tmdb_id, ts.show_title, ts.show_overview,
                  ts.poster_path, ts.backdrop_path, ts.first_air_date, ts.vote_average,
                  ts.genre_ids, ts.number_of_seasons, ts.number_of_episodes,
                  ts.imdb_id, ts.content_rating,
                  u.id as user_id, u.username
           FROM requests r
           INNER JOIN tv_shows ts ON ts.id = r.show_id
           LEFT JOIN users u ON u.id = r.user_id
           WHERE ts.tmdb_id = $1 AND r.content_type = 'episode'
                 AND r.archived_at IS NULL
           ORDER BY r.season_number, r.episode_number`,
          [parent.id]
        );

        return result.rows.map((row) => ({
          id: String(row.id),
          tvShow: {
            id: String(row.show_db_id),
            tmdbId: row.tmdb_id,
            name: row.show_title,
            overview: row.show_overview,
            posterPath: row.poster_path,
            backdropPath: row.backdrop_path,
            firstAirDate: row.first_air_date,
            voteAverage: row.vote_average,
            genreIds: row.genre_ids || [],
            numberOfSeasons: row.number_of_seasons,
            numberOfEpisodes: row.number_of_episodes,
            imdbId: row.imdb_id,
            contentRating: row.content_rating,
          },
          seasonNumber: row.season_number,
          episodeNumber: row.episode_number,
          episodeTitle: row.episode_title,
          episodeAirDate: row.episode_air_date,
          requestedBy: {
            id: row.user_id,
            username: row.username,
          },
          requestedAt: row.requested_at,
          status: row.status.toUpperCase(),
          notes: row.notes,
          rejectionReason: row.rejection_reason,
          putioTransfer: row.putio_transfer_id ? {
            id: row.putio_transfer_id,
            status: row.putio_transfer_status,
            progress: row.putio_transfer_progress,
            speed: row.putio_transfer_speed,
            eta: row.putio_transfer_eta,
            addedAt: row.putio_transfer_added_at,
            completedAt: row.putio_transfer_completed_at,
          } : null,
          torrentAvailability: row.torrent_count != null ? {
            count: row.torrent_count,
            bestQuality: row.torrent_best_quality,
            bestSeeders: row.torrent_best_seeders,
            healthScore: row.torrent_health_score,
            lastChecked: row.torrent_last_checked,
          } : null,
          notificationSent: row.notification_sent,
          notificationSentAt: row.notification_sent_at,
          archivedAt: row.archived_at,
        }));
      } catch (error) {
        logger.debug(`Failed to get all requests for TV show ${parent.id}:`, error);
        return [];
      }
    },

    /**
     * Resolve blocked status
     */
    isBlocked: async (parent: TVShowParent) => {
      try {
        const result = await pool.query(
          'SELECT 1 FROM blocked_tv_shows WHERE tmdb_id = $1 LIMIT 1',
          [parent.id]
        );
        return result.rows.length > 0;
      } catch (error) {
        logger.debug(`Failed to check blocked status for TV show ${parent.id}:`, error);
        return false;
      }
    },
  },
};

// ============================================================================
// Export Combined Resolvers
// ============================================================================

export const tvShowResolvers = {
  Query: tvShowQueryResolvers,
  ...tvShowFieldResolvers,
};
