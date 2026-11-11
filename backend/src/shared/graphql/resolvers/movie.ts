/**
 * Movie GraphQL Resolvers
 * Phase 2: Composed Movie Detail Reads
 *
 * Aggregates data from multiple sources:
 * - TMDB API (movie details, credits, genres)
 * - Plex (availability, watch status, images)
 * - Fanart.tv (clearLogo, background images)
 * - OMDb (Rotten Tomatoes ratings)
 * - Database (requests, blocked status)
 */

import { tmdbGet } from '../../tmdb/tmdbClient';
import { GraphQLContext } from '../context';
import { pool } from '../../database/db';
import { backdropUrl } from '../../tmdb/imageUrls';
import plexSearchService from '../../../features/plex/services/plexSearchService';
import fanartService from '../../../features/external-services/services/fanartService';
import rottenTomatoesService from '../../../features/movies/services/rottenTomatoesService';
import configHelper from '../../utils/configHelper';
import { extractYearFromRequest } from '../../utils/dateUtils';
import { createServiceLogger } from '../../../utils/logger';
import { convertHttpToHttps } from '../../utils/httpUtils';

const logger = createServiceLogger('GraphQL:Movie');


// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Fetch watch status for a movie from Plex
 * Looks up the Plex rating key from database and then checks watch status
 */
async function getMovieWatchStatus(
  tmdbId: number,
  _title: string,
  _year: string | null,
  plexToken: string
): Promise<{ isWatched: boolean; progressPercent?: number; lastViewedAt?: Date } | null> {
  try {
    // First, look up the Plex rating key from plex_movies database
    const plexMovieResult = await pool.query(
      `SELECT plex_rating_key FROM plex_movies WHERE tmdb_id = $1 AND is_active = true LIMIT 1`,
      [tmdbId]
    );

    if (plexMovieResult.rows.length > 0) {
      const ratingKey = plexMovieResult.rows[0].plex_rating_key;
      const watchStatus = await plexSearchService.getUserMovieWatchStatus(ratingKey, plexToken);
      return {
        isWatched: watchStatus.isWatched,
        lastViewedAt: watchStatus.lastViewedAt ? new Date(watchStatus.lastViewedAt * 1000) : undefined,
      };
    }

    // Fallback: try requests table
    const requestResult = await pool.query(
      `SELECT plex_movie_key FROM requests WHERE tmdb_id = $1 AND plex_available = true AND plex_movie_key IS NOT NULL LIMIT 1`,
      [tmdbId]
    );

    if (requestResult.rows.length > 0) {
      const ratingKey = requestResult.rows[0].plex_movie_key;
      const watchStatus = await plexSearchService.getUserMovieWatchStatus(ratingKey, plexToken);
      return {
        isWatched: watchStatus.isWatched,
        lastViewedAt: watchStatus.lastViewedAt ? new Date(watchStatus.lastViewedAt * 1000) : undefined,
      };
    }

    return null;
  } catch (error) {
    logger.debug(`Failed to get watch status for movie ${tmdbId}:`, error);
    return null;
  }
}

/**
 * Fetch Rotten Tomatoes ratings from OMDb
 */
async function getRottenTomatoesRatings(
  imdbId: string
): Promise<{ criticsScore?: number; audienceScore?: number } | null> {
  try {
    // Delegates to rottenTomatoesService instead of calling OMDb directly. The
    // previous inline axios call shared nothing with the REST path: no cache, no
    // dedup, no retry — so it burned the same daily OMDb quota independently.
    //
    // It also reported a *different number* for the same film. It mapped OMDb's
    // `Metascore` (Metacritic, 0-100) into `audienceScore`, which is neither
    // Rotten Tomatoes nor an audience figure, while the REST path always leaves
    // audience_score undefined (OMDb does not expose one). That mismapping is
    // dropped rather than reproduced.
    const ratings = await rottenTomatoesService.fetchRatings(imdbId);
    if (!ratings || ratings.critics_score === undefined) return null;

    return {
      criticsScore: ratings.critics_score,
      audienceScore: ratings.audience_score,
    };
  } catch (error) {
    logger.debug(`Failed to get RT ratings for ${imdbId}:`, error);
    return null;
  }
}

// ============================================================================
// Type Definitions for Internal Use
// ============================================================================

interface TMDBMovieResponse {
  id: number;
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
  vote_average: number;
  genre_ids?: number[];
  genres?: Array<{ id: number; name: string }>;
  runtime?: number;
  tagline?: string;
  imdb_id?: string;
  popularity?: number;
  production_companies?: Array<{
    id: number;
    name: string;
    logo_path: string | null;
    origin_country: string;
  }>;
}

interface TMDBCreditsResponse {
  cast: Array<{
    id: number;
    name: string;
    character: string;
    profile_path: string | null;
    order: number;
  }>;
  crew: Array<{
    id: number;
    name: string;
    job: string;
    department: string;
    profile_path: string | null;
  }>;
}

interface MovieParent {
  id: number;
  title: string;
  overview?: string;
  posterPath?: string;
  backdropPath?: string;
  releaseDate?: string;
  voteAverage?: number;
  genreIds?: number[];
  genres?: Array<{ id: number; name: string }>;
  runtime?: number;
  tagline?: string;
  imdbId?: string;
  popularity?: number;
  contentRating?: string;
  productionCompanies?: Array<{
    id: number;
    name: string;
    logoPath: string | null;
    originCountry: string;
  }>;
  watchProviders?: Array<{
    id: number;
    name: string;
    logoPath: string | null;
  }>;
  // Internal data for sub-resolvers
  _credits?: TMDBCreditsResponse;
  _plexData?: {
    isAvailable: boolean;
    isManualOverride: boolean;
    backgroundSquare: string | null;
    clearLogo: string | null;
  };
  _releaseYear?: string | null;
}

// ============================================================================
// Query Resolvers
// ============================================================================

export const movieQueryResolvers = {
  /**
   * Get complete movie details
   * Aggregates data from TMDB, Plex, and database
   */
  movie: async (
    _parent: unknown,
    args: { id: number },
    context: GraphQLContext
  ): Promise<MovieParent | null> => {
    context.requireAuth();
    const { id: movieId } = args;

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      throw new Error('TMDB API key not configured');
    }

    try {
      // Fetch movie details and credits in parallel from TMDB
      const [movieResponse, creditsResponse] = await Promise.all([
        // release_dates is appended here rather than fetched separately —
        // same data, one request instead of two.
        tmdbGet<TMDBMovieResponse & {
          release_dates?: { results?: Array<{ iso_3166_1: string; release_dates: Array<{ certification: string }> }> };
        }>(`/movie/${movieId}`, {
          params: {
            api_key: TMDB_API_KEY,
            language: 'en-US',
            append_to_response: 'release_dates',
          },
          timeout: 10000,
        }),
        tmdbGet<TMDBCreditsResponse>(`/movie/${movieId}/credits`, {
          params: {
            api_key: TMDB_API_KEY,
            language: 'en-US',
          },
          timeout: 10000,
        }).catch(() => ({ data: { cast: [], crew: [] } })),
      ]);

      const movie = movieResponse.data;
      const credits = creditsResponse.data;
      const releaseYear = extractYearFromRequest(movie);

      // Check Plex availability
      let isAvailable = false;
      let isManualOverride = false;
      let backgroundSquare: string | null = null;
      let clearLogo: string | null = null;

      try {
        // Check for manual override first
        const plexCheck = await pool.query(
          'SELECT is_available FROM plex_availability WHERE tmdb_id = $1',
          [movieId]
        );
        if (plexCheck.rows.length > 0) {
          isAvailable = plexCheck.rows[0].is_available;
          isManualOverride = true;
        } else {
          isAvailable = await plexSearchService.isMovieAvailable(movie.title, releaseYear, movieId);
        }

        // Get Plex images if available
        // Also use as definitive availability fallback - if movie exists in plex_movies with is_active=true, it's on Plex
        const plexMovieResult = await pool.query(
          'SELECT background_square_url, clearlogo_url FROM plex_movies WHERE tmdb_id = $1 AND is_active = true LIMIT 1',
          [movieId]
        );
        if (!isAvailable && !isManualOverride && plexMovieResult.rows.length > 0) {
          isAvailable = true;
          logger.info(`Plex availability detected via plex_movies table for movie ${movieId}`);
        }
        if (plexMovieResult.rows.length > 0) {
          // Get request host for auto-detecting correct proxy URL (mobile device support)
          const requestHost = context.req.get('host');
          backgroundSquare = convertHttpToHttps(plexMovieResult.rows[0].background_square_url, requestHost);
          clearLogo = convertHttpToHttps(plexMovieResult.rows[0].clearlogo_url, requestHost);
        }

        // Fallback to Fanart.tv if Plex doesn't have images
        if (!clearLogo || !backgroundSquare) {
          const fanartImages = await fanartService.getMovieImages(movieId);
          if (fanartImages) {
            if (!clearLogo && fanartImages.clearLogo) {
              clearLogo = fanartImages.clearLogo;
            }
            if (!backgroundSquare && fanartImages.background) {
              backgroundSquare = fanartImages.background;
            }
          }
        }

        // Final fallback: Use TMDB backdrop as background
        if (clearLogo && !backgroundSquare && movie.backdrop_path) {
          backgroundSquare = backdropUrl(movie.backdrop_path, 'w1280')!;
        }
      } catch (error) {
        logger.debug(`Plex check failed for movie ${movieId}:`, error);
      }

      // Content rating comes from the release dates appended to the movie
      // response above — no second request.
      let contentRating: string | undefined;
      try {
        const usRelease = movie.release_dates?.results?.find(
          (r: { iso_3166_1: string }) => r.iso_3166_1 === 'US'
        );
        if (usRelease && usRelease.release_dates.length > 0) {
          const certifiedRelease = usRelease.release_dates.find(
            (rd: { certification: string }) => rd.certification?.trim()
          );
          contentRating = certifiedRelease?.certification;
        }
      } catch (error) {
        logger.debug(`Failed to get content rating for movie ${movieId}:`, error);
      }

      // Fetch watch providers (streaming services)
      let watchProviders: Array<{ id: number; name: string; logoPath: string | null }> = [];
      try {
        const watchProvidersResponse = await tmdbGet(`/movie/${movieId}/watch/providers`,
          {
            params: { api_key: TMDB_API_KEY },
            timeout: 5000,
          }
        );
        const usProviders = watchProvidersResponse.data.results?.US?.flatrate;
        if (usProviders) {
          watchProviders = usProviders.map((p: { provider_id: number; provider_name: string; logo_path: string | null }) => ({
            id: p.provider_id,
            name: p.provider_name,
            logoPath: p.logo_path,
          }));
        }
      } catch (error) {
        logger.debug(`Failed to get watch providers for movie ${movieId}:`, error);
      }

      // Return movie with data for sub-resolvers
      return {
        id: movie.id,
        title: movie.title,
        overview: movie.overview,
        posterPath: movie.poster_path || undefined,
        backdropPath: movie.backdrop_path || undefined,
        releaseDate: movie.release_date,
        voteAverage: movie.vote_average,
        genreIds: movie.genre_ids,
        genres: movie.genres,
        runtime: movie.runtime,
        tagline: movie.tagline,
        imdbId: movie.imdb_id,
        popularity: movie.popularity,
        contentRating,
        productionCompanies: movie.production_companies?.map((c) => ({
          id: c.id,
          name: c.name,
          logoPath: c.logo_path,
          originCountry: c.origin_country,
        })),
        watchProviders,
        // Internal data for sub-resolvers
        _credits: credits,
        _plexData: {
          isAvailable,
          isManualOverride,
          backgroundSquare,
          clearLogo,
        },
        _releaseYear: releaseYear?.toString() || null,
      };
    } catch (error) {
      logger.error(`Failed to fetch movie ${movieId}:`, error);
      throw new Error(`Failed to fetch movie details`);
    }
  },

  /**
   * Search for movies by title
   */
  searchMovies: async (
    _parent: unknown,
    args: { query: string; page?: number },
    context: GraphQLContext
  ): Promise<{ results: MovieParent[]; totalResults: number; totalPages: number; page: number }> => {
    context.requireAuth();
    const { query, page = 1 } = args;

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      throw new Error('TMDB API key not configured');
    }

    try {
      const response = await tmdbGet(`/search/movie`, {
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
        results: response.data.results.map((m: TMDBMovieResponse) => ({
          id: m.id,
          title: m.title,
          overview: m.overview,
          posterPath: m.poster_path,
          backdropPath: m.backdrop_path,
          releaseDate: m.release_date,
          voteAverage: m.vote_average,
          genreIds: m.genre_ids,
          popularity: m.popularity,
        })),
        totalResults: response.data.total_results,
        totalPages: response.data.total_pages,
        page: response.data.page,
      };
    } catch (error) {
      logger.error('Movie search failed:', error);
      throw new Error('Failed to search movies');
    }
  },

  /**
   * Get related/similar movies
   */
  relatedMovies: async (
    _parent: unknown,
    args: { movieId: number },
    context: GraphQLContext
  ): Promise<MovieParent[]> => {
    context.requireAuth();
    const { movieId } = args;

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      throw new Error('TMDB API key not configured');
    }

    try {
      const response = await tmdbGet(`/movie/${movieId}/recommendations`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US',
          page: 1,
        },
        timeout: 10000,
      });

      return response.data.results.slice(0, 20).map((m: TMDBMovieResponse) => ({
        id: m.id,
        title: m.title,
        overview: m.overview,
        posterPath: m.poster_path,
        backdropPath: m.backdrop_path,
        releaseDate: m.release_date,
        voteAverage: m.vote_average,
        genreIds: m.genre_ids,
        popularity: m.popularity,
      }));
    } catch (error) {
      logger.error(`Failed to get related movies for ${movieId}:`, error);
      return [];
    }
  },
};

// ============================================================================
// Field Resolvers (Sub-resolvers)
// ============================================================================

export const movieFieldResolvers = {
  Movie: {
    /**
     * Resolve movie credits (cast and crew)
     */
     
    credits: async (parent: MovieParent, _args: unknown, _context: GraphQLContext) => {
      // Use pre-fetched credits if available
      if (parent._credits) {
        return {
          cast: parent._credits.cast.map((c) => ({
            id: c.id,
            name: c.name,
            character: c.character,
            profilePath: c.profile_path,
            order: c.order,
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

      // Fetch credits if not pre-loaded
      const TMDB_API_KEY = await configHelper.getTmdbApiKey();
      if (!TMDB_API_KEY) return { cast: [], crew: [] };

      try {
        const response = await tmdbGet<TMDBCreditsResponse>(`/movie/${parent.id}/credits`,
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
        logger.debug(`Failed to fetch credits for movie ${parent.id}:`, error);
        return { cast: [], crew: [] };
      }
    },

    /**
     * Resolve director (convenience field)
     */
    director: async (parent: MovieParent) => {
      // Get credits (may be pre-fetched)
      const credits = parent._credits;
      if (!credits) return null;

      const directorCrew = credits.crew.find((c) => c.job === 'Director');
      if (!directorCrew) return null;

      return {
        id: directorCrew.id,
        name: directorCrew.name,
        profilePath: directorCrew.profile_path,
      };
    },

    /**
     * Resolve Plex integration data
     */
    plex: async (
      parent: MovieParent,
      _args: unknown,
      context: GraphQLContext
    ) => {
      const user = context.user;
      const plexData = parent._plexData || {
        isAvailable: false,
        isManualOverride: false,
        backgroundSquare: null,
        clearLogo: null,
      };

      // Get watch status if user has Plex token and movie is available
      let watchStatus = null;
      if (user?.plexToken && plexData.isAvailable) {
        watchStatus = await getMovieWatchStatus(
          parent.id,
          parent.title,
          parent._releaseYear || null,
          user.plexToken
        );
      }

      return {
        isAvailable: plexData.isAvailable,
        isManualOverride: plexData.isManualOverride,
        backgroundSquare: plexData.backgroundSquare,
        clearLogo: plexData.clearLogo,
        watchStatus: watchStatus ? {
          isWatched: watchStatus.isWatched,
          progressPercent: watchStatus.progressPercent,
          lastViewedAt: watchStatus.lastViewedAt,
        } : null,
      };
    },

    /**
     * Resolve Rotten Tomatoes ratings
     */
    rottenTomatoes: async (parent: MovieParent) => {
      if (!parent.imdbId) return null;
      return getRottenTomatoesRatings(parent.imdbId);
    },

    /**
     * Resolve current user's request for this movie
     */
    userRequest: async (
      parent: MovieParent,
      _args: unknown,
      context: GraphQLContext
    ) => {
      const user = context.user;
      if (!user) return null;

      try {
        const result = await pool.query(
          `SELECT r.id, r.tmdb_id, r.title, r.overview, r.poster_path, r.backdrop_path,
                  r.year, r.vote_average, r.genre_ids, r.content_rating, r.imdb_id,
                  r.rotten_tomatoes_critics, r.rotten_tomatoes_audience, r.popularity,
                  r.status, r.requested_at, r.notes, r.rejection_reason,
                  r.notification_sent, r.notification_sent_at, r.archived_at,
                  r.putio_transfer_id, r.putio_transfer_status, r.putio_transfer_progress,
                  r.putio_transfer_speed, r.putio_transfer_eta, r.putio_transfer_added_at,
                  r.putio_transfer_completed_at,
                  r.torrent_count, r.torrent_best_quality, r.torrent_best_seeders,
                  r.torrent_health_score, r.torrent_last_checked,
                  u.id as user_id, u.username
           FROM requests r
           LEFT JOIN users u ON r.user_id = u.id
           WHERE r.tmdb_id = $1 AND u.username = $2 AND r.archived_at IS NULL
                 AND (r.content_type IS NULL OR r.content_type = 'movie')
           ORDER BY r.requested_at DESC LIMIT 1`,
          [parent.id, user.username]
        );

        if (result.rows.length === 0) return null;

        const row = result.rows[0];
        // Parse genre_ids from various formats
        let genreIds: number[] = [];
        if (row.genre_ids) {
          if (Array.isArray(row.genre_ids)) {
            genreIds = row.genre_ids;
          } else if (typeof row.genre_ids === 'string') {
            try {
              genreIds = JSON.parse(row.genre_ids);
            } catch {
              genreIds = [];
            }
          }
        }

        return {
          id: String(row.id),
          movie: {
            tmdbId: row.tmdb_id,
            title: row.title || parent.title,
            overview: row.overview,
            posterPath: row.poster_path || parent.posterPath,
            backdropPath: row.backdrop_path || parent.backdropPath,
            releaseDate: null,
            year: row.year,
            voteAverage: row.vote_average,
            genreIds,
            imdbId: row.imdb_id,
            contentRating: row.content_rating,
            popularity: row.popularity,
            rottenTomatoes: row.rotten_tomatoes_critics || row.rotten_tomatoes_audience ? {
              criticsScore: row.rotten_tomatoes_critics,
              audienceScore: row.rotten_tomatoes_audience,
            } : null,
          },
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
        };
      } catch (error) {
        logger.debug(`Failed to get user request for movie ${parent.id}:`, error);
        return null;
      }
    },

    /**
     * Resolve any active request for this movie (admin use)
     */
    anyRequest: async (parent: MovieParent) => {
      try {
        const result = await pool.query(
          `SELECT r.id, r.tmdb_id, r.title, r.overview, r.poster_path, r.backdrop_path,
                  r.year, r.vote_average, r.genre_ids, r.content_rating, r.imdb_id,
                  r.rotten_tomatoes_critics, r.rotten_tomatoes_audience, r.popularity,
                  r.status, r.requested_at, r.notes, r.rejection_reason,
                  r.notification_sent, r.notification_sent_at, r.archived_at,
                  r.putio_transfer_id, r.putio_transfer_status, r.putio_transfer_progress,
                  r.putio_transfer_speed, r.putio_transfer_eta, r.putio_transfer_added_at,
                  r.putio_transfer_completed_at,
                  r.torrent_count, r.torrent_best_quality, r.torrent_best_seeders,
                  r.torrent_health_score, r.torrent_last_checked,
                  u.id as user_id, u.username
           FROM requests r
           LEFT JOIN users u ON r.user_id = u.id
           WHERE r.tmdb_id = $1 AND r.archived_at IS NULL
                 AND (r.content_type IS NULL OR r.content_type = 'movie')
           ORDER BY r.requested_at DESC LIMIT 1`,
          [parent.id]
        );

        if (result.rows.length === 0) return null;

        const row = result.rows[0];
        // Parse genre_ids from various formats
        let genreIds: number[] = [];
        if (row.genre_ids) {
          if (Array.isArray(row.genre_ids)) {
            genreIds = row.genre_ids;
          } else if (typeof row.genre_ids === 'string') {
            try {
              genreIds = JSON.parse(row.genre_ids);
            } catch {
              genreIds = [];
            }
          }
        }

        return {
          id: String(row.id),
          movie: {
            tmdbId: row.tmdb_id,
            title: row.title || parent.title,
            overview: row.overview,
            posterPath: row.poster_path || parent.posterPath,
            backdropPath: row.backdrop_path || parent.backdropPath,
            releaseDate: null,
            year: row.year,
            voteAverage: row.vote_average,
            genreIds,
            imdbId: row.imdb_id,
            contentRating: row.content_rating,
            popularity: row.popularity,
            rottenTomatoes: row.rotten_tomatoes_critics || row.rotten_tomatoes_audience ? {
              criticsScore: row.rotten_tomatoes_critics,
              audienceScore: row.rotten_tomatoes_audience,
            } : null,
          },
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
        };
      } catch (error) {
        logger.debug(`Failed to get any request for movie ${parent.id}:`, error);
        return null;
      }
    },

    /**
     * Resolve blocked status
     */
    isBlocked: async (parent: MovieParent) => {
      try {
        const result = await pool.query(
          'SELECT 1 FROM blocked_movies WHERE tmdb_id = $1 LIMIT 1',
          [parent.id]
        );
        return result.rows.length > 0;
      } catch (error) {
        logger.debug(`Failed to check blocked status for movie ${parent.id}:`, error);
        return false;
      }
    },
  },
};

// ============================================================================
// Export Combined Resolvers
// ============================================================================

export const movieResolvers = {
  Query: movieQueryResolvers,
  ...movieFieldResolvers,
};
