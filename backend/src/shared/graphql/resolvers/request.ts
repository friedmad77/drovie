/**
 * Request GraphQL Resolvers
 * Phase 3: Core CRUD for movie and TV show requests
 *
 * Provides GraphQL interface for:
 * - Movie request queries and mutations
 * - TV show/episode request queries and mutations
 * - Request statistics
 * - Download management
 */

import { GraphQLError } from 'graphql';
import { assertRequestAllowedForCap, ContentRestrictedError, type MediaRef } from '../../../features/parental';
import { GraphQLContext } from '../context';
import { pool } from '../../database/db';
import { createServiceLogger } from '../../../utils/logger';
import { sseManager } from '../../services/sseManager';
import { approveEpisodeRequests, approveMovieRequest, assertWithinRequestLimit, autoPickNewRequests, episodeRequestAdmission, movieRequestAdmission, releaseDeletedRequests, RequestLimitError, seasonsInEpisodeRequest } from '../../../features/acquisition';
import { TMDB_GENRES } from '../../utils/tmdbGenres';

/** Kid accounts (PLX-291): a title above the person's rating cap can't be requested. */
async function assertCapForGraphQL(userId: number, ref: MediaRef): Promise<void> {
  try {
    await assertRequestAllowedForCap(userId, ref);
  } catch (error) {
    if (error instanceof ContentRestrictedError) {
      throw new GraphQLError(error.message, {
        extensions: { code: 'CONTENT_RATING_RESTRICTED', maxContentRating: error.cap, contentRating: error.rating ?? null },
      });
    }
    throw error;
  }
}

/** Weekly request limits (PLX-291) as a GraphQL error clients can tell apart. */
async function assertLimitForGraphQL(...args: Parameters<typeof assertWithinRequestLimit>): Promise<void> {
  try {
    await assertWithinRequestLimit(...args);
  } catch (error) {
    if (error instanceof RequestLimitError) {
      throw new GraphQLError(error.message, {
        extensions: { code: 'REQUEST_LIMIT_REACHED', requestLimit: error.status },
      });
    }
    throw error;
  }
}

const logger = createServiceLogger('GraphQL:Request');

// ============================================================================
// Types
// ============================================================================

interface MovieRequestRow {
  id: number;
  user_id: number;
  tmdb_id: number;
  title: string;
  overview: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  year: number | null;
  vote_average: number | null;
  genre_ids: number[] | string | null;
  content_rating: string | null;
  imdb_id: string | null;
  rotten_tomatoes_critics: number | null;
  rotten_tomatoes_audience: number | null;
  popularity: number | null;
  requested_at: Date;
  status: string;
  notes: string | null;
  rejection_reason: string | null;
  putio_transfer_id: number | null;
  putio_transfer_status: string | null;
  putio_transfer_progress: number | null;
  putio_transfer_speed: number | null;
  putio_transfer_eta: number | null;
  putio_transfer_added_at: Date | null;
  putio_transfer_completed_at: Date | null;
  notification_sent: boolean | null;
  notification_sent_at: Date | null;
  archived_at: Date | null;
  available_at: Date | null;
  is_screener: boolean | null;
  torrent_count: number | null;
  torrent_best_quality: string | null;
  torrent_best_seeders: number | null;
  torrent_health_score: number | null;
  torrent_last_checked: Date | null;
  username: string;
}

interface TVEpisodeRequestRow extends MovieRequestRow {
  show_id: string;
  season_number: number;
  episode_number: number;
  episode_title: string | null;
  episode_air_date: string | null;
  show_tmdb_id: number;
  show_title: string;
  show_overview: string | null;
  show_poster_path: string | null;
  show_backdrop_path: string | null;
  first_air_date: string | null;
  show_vote_average: number | null;
  show_genre_ids: number[] | null;
  number_of_seasons: number | null;
  number_of_episodes: number | null;
  show_imdb_id: string | null;
  show_content_rating: string | null;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Convert database row to MovieRequest GraphQL type
 */
function transformMovieRequest(row: MovieRequestRow) {
  // Parse genre_ids if it's a string
  let genreIds: number[] = [];
  if (row.genre_ids) {
    if (typeof row.genre_ids === 'string') {
      try {
        genreIds = JSON.parse(row.genre_ids);
      } catch {
        genreIds = [];
      }
    } else if (Array.isArray(row.genre_ids)) {
      genreIds = row.genre_ids;
    }
  }

  return {
    id: String(row.id),
    movie: {
      tmdbId: row.tmdb_id,
      title: row.title,
      overview: row.overview,
      posterPath: row.poster_path,
      backdropPath: row.backdrop_path,
      releaseDate: row.year ? `${row.year}-01-01` : null,
      year: row.year,
      voteAverage: row.vote_average,
      genreIds,
      imdbId: row.imdb_id,
      contentRating: row.content_rating,
      popularity: row.popularity,
      rottenTomatoes: (row.rotten_tomatoes_critics !== null || row.rotten_tomatoes_audience !== null) ? {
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
    torrentAvailability: row.torrent_last_checked ? {
      count: row.torrent_count || 0,
      bestQuality: row.torrent_best_quality,
      bestSeeders: row.torrent_best_seeders || 0,
      healthScore: row.torrent_health_score || 0,
      lastChecked: row.torrent_last_checked,
    } : null,
    isScreener: row.is_screener ?? false,
    notificationSent: row.notification_sent,
    notificationSentAt: row.notification_sent_at,
    archivedAt: row.archived_at,
    availableAt: row.available_at,
  };
}

/**
 * Convert database row to TVEpisodeRequest GraphQL type
 */
function transformTVEpisodeRequest(row: TVEpisodeRequestRow) {
  return {
    id: String(row.id),
    tvShow: {
      id: row.show_id,
      tmdbId: row.show_tmdb_id,
      name: row.show_title,
      overview: row.show_overview,
      posterPath: row.show_poster_path,
      backdropPath: row.show_backdrop_path,
      firstAirDate: row.first_air_date,
      voteAverage: row.show_vote_average,
      genreIds: row.show_genre_ids || [],
      numberOfSeasons: row.number_of_seasons,
      numberOfEpisodes: row.number_of_episodes,
      imdbId: row.show_imdb_id,
      contentRating: row.show_content_rating,
      rottenTomatoes: null, // TV shows don't typically have RT ratings via OMDb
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
    torrentAvailability: row.torrent_last_checked ? {
      count: row.torrent_count || 0,
      bestQuality: row.torrent_best_quality,
      bestSeeders: row.torrent_best_seeders || 0,
      healthScore: row.torrent_health_score || 0,
      lastChecked: row.torrent_last_checked,
    } : null,
    isScreener: row.is_screener ?? false,
    notificationSent: row.notification_sent,
    notificationSentAt: row.notification_sent_at,
    archivedAt: row.archived_at,
    availableAt: row.available_at,
  };
}

/**
 * Build WHERE clause from filter options
 */
function buildMovieRequestWhereClause(
  filter: {
    status?: string;
    statuses?: string[];
    userId?: number;
    username?: string;
    includeArchived?: boolean;
    search?: string;
  } | null,
  paramOffset = 0
): { clause: string; params: unknown[] } {
  const conditions: string[] = ["(r.content_type IS NULL OR r.content_type = 'movie')"];
  const params: unknown[] = [];
  let paramIndex = paramOffset + 1;

  if (filter) {
    if (filter.status) {
      conditions.push(`r.status = $${paramIndex}`);
      params.push(filter.status.toLowerCase());
      paramIndex++;
    }

    if (filter.statuses && filter.statuses.length > 0) {
      const placeholders = filter.statuses.map((_, i) => `$${paramIndex + i}`).join(', ');
      conditions.push(`r.status IN (${placeholders})`);
      params.push(...filter.statuses.map(s => s.toLowerCase()));
      paramIndex += filter.statuses.length;
    }

    if (filter.userId) {
      conditions.push(`r.user_id = $${paramIndex}`);
      params.push(filter.userId);
      paramIndex++;
    }

    if (filter.username) {
      conditions.push(`u.username = $${paramIndex}`);
      params.push(filter.username);
      paramIndex++;
    }

    if (!filter.includeArchived) {
      conditions.push('r.archived_at IS NULL');
    }

    if (filter.search) {
      conditions.push(`r.title ILIKE $${paramIndex}`);
      params.push(`%${filter.search}%`);
      paramIndex++;
    }
  }

  return {
    clause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
}

// ============================================================================
// Query Resolvers
// ============================================================================

export const requestQueryResolvers = {
  /**
   * Get all movie requests with optional filtering and pagination
   */
  movieRequests: async (
    _parent: unknown,
    args: {
      filter?: {
        status?: string;
        statuses?: string[];
        userId?: number;
        username?: string;
        includeArchived?: boolean;
        search?: string;
      };
      pagination?: { limit?: number; offset?: number };
      sort?: { field?: string; direction?: string };
    },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const { filter, pagination, sort } = args;
    const limit = pagination?.limit || 50;
    const offset = pagination?.offset || 0;

    // Build WHERE clause
    const { clause: whereClause, params: whereParams } = buildMovieRequestWhereClause(filter || null);

    // Build ORDER BY clause
    let orderBy = 'r.requested_at DESC';
    if (sort?.field) {
      const direction = sort.direction === 'ASC' ? 'ASC' : 'DESC';
      switch (sort.field) {
        case 'REQUESTED_AT':
          orderBy = `r.requested_at ${direction}`;
          break;
        case 'STATUS':
          orderBy = `r.status ${direction}`;
          break;
        case 'TITLE':
          orderBy = `r.title ${direction}`;
          break;
        case 'YEAR':
          orderBy = `r.year ${direction}`;
          break;
      }
    }

    // Get total count
    const countQuery = `
      SELECT COUNT(*) as total
      FROM requests r
      LEFT JOIN users u ON r.user_id = u.id
      ${whereClause}
    `;
    const countResult = await pool.query(countQuery, whereParams);
    const totalCount = parseInt(countResult.rows[0].total, 10);

    // Get paginated results
    const dataQuery = `
      SELECT
        r.id, r.user_id, r.tmdb_id, r.title, r.overview, r.poster_path, r.backdrop_path,
        r.year, r.vote_average, r.genre_ids, r.content_rating, r.imdb_id,
        r.rotten_tomatoes_critics, r.rotten_tomatoes_audience, r.popularity,
        r.requested_at, r.status, r.notes, r.rejection_reason,
        r.putio_transfer_id, r.putio_transfer_status, r.putio_transfer_progress,
        r.putio_transfer_speed, r.putio_transfer_eta, r.putio_transfer_added_at,
        r.putio_transfer_completed_at, r.notification_sent, r.notification_sent_at,
        r.archived_at, r.available_at, r.is_screener, r.torrent_count, r.torrent_best_quality,
        r.torrent_best_seeders, r.torrent_health_score, r.torrent_last_checked,
        u.username
      FROM requests r
      LEFT JOIN users u ON r.user_id = u.id
      ${whereClause}
      ORDER BY ${orderBy}
      LIMIT $${whereParams.length + 1} OFFSET $${whereParams.length + 2}
    `;

    const result = await pool.query(dataQuery, [...whereParams, limit, offset]);
    const nodes = result.rows.map(transformMovieRequest);

    logger.debug(`Fetched ${nodes.length} movie requests (total: ${totalCount})`);

    return {
      nodes,
      totalCount,
      hasMore: offset + nodes.length < totalCount,
    };
  },

  /**
   * Get a single movie request by ID
   */
  movieRequest: async (
    _parent: unknown,
    args: { id: string },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const result = await pool.query(
      `SELECT
        r.*, u.username
      FROM requests r
      LEFT JOIN users u ON r.user_id = u.id
      WHERE r.id = $1 AND (r.content_type IS NULL OR r.content_type = 'movie')`,
      [parseInt(args.id, 10)]
    );

    if (result.rows.length === 0) {
      return null;
    }

    return transformMovieRequest(result.rows[0]);
  },

  /**
   * Get movie requests for a specific user
   */
  userMovieRequests: async (
    _parent: unknown,
    args: { username: string },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    // Non-admins can only view their own requests
    if (!context.user.isAdmin && context.user.username !== args.username) {
      throw new GraphQLError('Not authorized to view other users\' requests', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    const result = await pool.query(
      `SELECT
        r.*, u.username
      FROM requests r
      LEFT JOIN users u ON r.user_id = u.id
      WHERE u.username = $1 AND (r.content_type IS NULL OR r.content_type = 'movie')
      ORDER BY r.requested_at DESC`,
      [args.username]
    );

    return result.rows.map(transformMovieRequest);
  },

  /**
   * Get movies currently being downloaded
   */
  downloadingMovies: async (
    _parent: unknown,
    _args: unknown,
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const result = await pool.query(
      `SELECT
        r.*, u.username
      FROM requests r
      LEFT JOIN users u ON r.user_id = u.id
      WHERE r.status = 'acquiring' AND (r.content_type IS NULL OR r.content_type = 'movie')
      ORDER BY r.putio_transfer_added_at DESC NULLS LAST`,
      []
    );

    return result.rows.map(transformMovieRequest);
  },

  /**
   * Get movie request statistics for the current user
   */
  movieRequestStats: async (
    _parent: unknown,
    _args: unknown,
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const userId = context.user.id;

    // Status breakdown
    const statusResult = await pool.query(
      `SELECT status, COUNT(*) as count
       FROM requests
       WHERE user_id = $1 AND (content_type IS NULL OR content_type = 'movie')
       GROUP BY status`,
      [userId]
    );

    // Top genres (flatten genre_ids arrays and count)
    const genreResult = await pool.query(
      `SELECT unnest(
         CASE
           WHEN genre_ids IS NULL THEN '{}'::integer[]
           WHEN pg_typeof(genre_ids) = 'text'::regtype THEN
             ARRAY(SELECT jsonb_array_elements_text(genre_ids::jsonb)::integer)
           ELSE genre_ids::integer[]
         END
       ) as genre_id, COUNT(*) as count
       FROM requests
       WHERE user_id = $1 AND (content_type IS NULL OR content_type = 'movie')
       GROUP BY genre_id
       ORDER BY count DESC
       LIMIT 10`,
      [userId]
    );

    // Monthly requests (last 12 months)
    const monthlyResult = await pool.query(
      `SELECT TO_CHAR(requested_at, 'YYYY-MM') as month, COUNT(*) as count
       FROM requests
       WHERE user_id = $1
         AND (content_type IS NULL OR content_type = 'movie')
         AND requested_at >= NOW() - INTERVAL '12 months'
       GROUP BY month
       ORDER BY month DESC`,
      [userId]
    );

    // Total count
    const totalResult = await pool.query(
      `SELECT COUNT(*) as total FROM requests WHERE user_id = $1 AND (content_type IS NULL OR content_type = 'movie')`,
      [userId]
    );

    // Genre name mapping comes from shared/utils/tmdbGenres.ts. Note this call site
    // keeps its own `|| null` fallback rather than using getGenreNames(), which
    // renders unknown ids as `Genre <id>` — the GraphQL field is nullable and
    // clients expect null, not a synthetic label.

    return {
      statusBreakdown: statusResult.rows.map(row => ({
        status: row.status.toUpperCase(),
        count: parseInt(row.count, 10),
      })),
      topGenres: genreResult.rows.map(row => ({
        genreId: row.genre_id,
        genreName: TMDB_GENRES[row.genre_id] || null,
        count: parseInt(row.count, 10),
      })),
      monthlyRequests: monthlyResult.rows.map(row => ({
        month: row.month,
        count: parseInt(row.count, 10),
      })),
      totalRequests: parseInt(totalResult.rows[0].total, 10),
    };
  },

  /**
   * Get all TV show requests (aggregated by show)
   */
  tvShowRequests: async (
    _parent: unknown,
    args: {
      filter?: {
        status?: string;
        statuses?: string[];
        userId?: number;
        username?: string;
        tmdbId?: number;
        includeArchived?: boolean;
        search?: string;
      };
      pagination?: { limit?: number; offset?: number };
      sort?: { field?: string; direction?: string };
    },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const { filter, pagination } = args;
    const limit = pagination?.limit || 50;
    const offset = pagination?.offset || 0;

    // Build conditions
    const conditions: string[] = ["r.content_type = 'episode'"];
    const params: unknown[] = [];
    let paramIndex = 1;

    if (filter) {
      if (filter.status) {
        conditions.push(`r.status = $${paramIndex}`);
        params.push(filter.status.toLowerCase());
        paramIndex++;
      }

      if (filter.statuses && filter.statuses.length > 0) {
        const placeholders = filter.statuses.map((_, i) => `$${paramIndex + i}`).join(', ');
        conditions.push(`r.status IN (${placeholders})`);
        params.push(...filter.statuses.map(s => s.toLowerCase()));
        paramIndex += filter.statuses.length;
      }

      if (filter.userId) {
        conditions.push(`r.user_id = $${paramIndex}`);
        params.push(filter.userId);
        paramIndex++;
      }

      if (filter.username) {
        conditions.push(`u.username = $${paramIndex}`);
        params.push(filter.username);
        paramIndex++;
      }

      if (filter.tmdbId) {
        conditions.push(`ts.tmdb_id = $${paramIndex}`);
        params.push(filter.tmdbId);
        paramIndex++;
      }

      if (!filter.includeArchived) {
        conditions.push('r.archived_at IS NULL');
      }

      if (filter.search) {
        conditions.push(`ts.show_title ILIKE $${paramIndex}`);
        params.push(`%${filter.search}%`);
        paramIndex++;
      }
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    // Get aggregated shows with episode counts
    const dataQuery = `
      WITH episode_data AS (
        SELECT
          ts.id as show_id,
          ts.tmdb_id as show_tmdb_id,
          ts.show_title,
          ts.show_overview,
          ts.poster_path as show_poster_path,
          ts.backdrop_path as show_backdrop_path,
          ts.first_air_date,
          ts.vote_average as show_vote_average,
          ts.genre_ids as show_genre_ids,
          ts.number_of_seasons,
          ts.number_of_episodes as total_episodes,
          ts.imdb_id as show_imdb_id,
          ts.content_rating as show_content_rating,
          r.user_id,
          u.username,
          MIN(r.requested_at) as first_requested_at,
          MAX(r.status) as worst_status,
          MAX(r.notes) as notes,
          COUNT(r.id) as episode_count,
          MIN(r.available_at) as available_at,
          array_agg(DISTINCT r.season_number ORDER BY r.season_number) as seasons,
          jsonb_object_agg(
            r.season_number::text,
            ARRAY(
              SELECT DISTINCT ep.episode_number
              FROM requests ep
              WHERE ep.show_id = ts.id
                AND ep.user_id = r.user_id
                AND ep.season_number = r.season_number
              ORDER BY ep.episode_number
            )
          ) as episodes_by_season
        FROM requests r
        JOIN tv_shows ts ON r.show_id = ts.id
        LEFT JOIN users u ON r.user_id = u.id
        ${whereClause}
        GROUP BY ts.id, ts.tmdb_id, ts.show_title, ts.show_overview, ts.poster_path,
                 ts.backdrop_path, ts.first_air_date, ts.vote_average, ts.genre_ids,
                 ts.number_of_seasons, ts.number_of_episodes, ts.imdb_id, ts.content_rating,
                 r.user_id, u.username
      )
      SELECT * FROM episode_data
      ORDER BY first_requested_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const result = await pool.query(dataQuery, [...params, limit, offset]);

    // Get total count
    const countQuery = `
      SELECT COUNT(DISTINCT (ts.id, r.user_id)) as total
      FROM requests r
      JOIN tv_shows ts ON r.show_id = ts.id
      LEFT JOIN users u ON r.user_id = u.id
      ${whereClause}
    `;
    const countResult = await pool.query(countQuery, params);
    const totalCount = parseInt(countResult.rows[0].total, 10);

    const nodes = result.rows.map(row => ({
      id: `${row.show_tmdb_id}-${row.user_id}`,
      tvShow: {
        id: row.show_id,
        tmdbId: row.show_tmdb_id,
        name: row.show_title,
        overview: row.show_overview,
        posterPath: row.show_poster_path,
        backdropPath: row.show_backdrop_path,
        firstAirDate: row.first_air_date,
        voteAverage: row.show_vote_average,
        genreIds: row.show_genre_ids || [],
        numberOfSeasons: row.number_of_seasons,
        numberOfEpisodes: row.total_episodes,
        imdbId: row.show_imdb_id,
        contentRating: row.show_content_rating,
        rottenTomatoes: null, // TV shows don't typically have RT ratings via OMDb
      },
      requestedBy: {
        id: row.user_id,
        username: row.username,
      },
      requestedAt: row.first_requested_at,
      status: row.worst_status.toUpperCase(),
      notes: row.notes,
      availableAt: row.available_at,
      requestedSeasons: row.seasons || [],
      requestedEpisodes: row.episodes_by_season || {},
      episodes: [], // Loaded separately if needed
      episodeCount: parseInt(row.episode_count, 10),
    }));

    return {
      nodes,
      totalCount,
      hasMore: offset + nodes.length < totalCount,
    };
  },

  /**
   * Get individual TV episode requests
   */
  tvEpisodeRequests: async (
    _parent: unknown,
    args: {
      filter?: {
        status?: string;
        statuses?: string[];
        userId?: number;
        username?: string;
        tmdbId?: number;
        includeArchived?: boolean;
        search?: string;
      };
      pagination?: { limit?: number; offset?: number };
    },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const { filter, pagination } = args;
    const limit = pagination?.limit || 50;
    const offset = pagination?.offset || 0;

    // Build conditions
    const conditions: string[] = ["r.content_type = 'episode'"];
    const params: unknown[] = [];
    let paramIndex = 1;

    if (filter) {
      if (filter.status) {
        conditions.push(`r.status = $${paramIndex}`);
        params.push(filter.status.toLowerCase());
        paramIndex++;
      }

      if (filter.statuses && filter.statuses.length > 0) {
        const placeholders = filter.statuses.map((_, i) => `$${paramIndex + i}`).join(', ');
        conditions.push(`r.status IN (${placeholders})`);
        params.push(...filter.statuses.map(s => s.toLowerCase()));
        paramIndex += filter.statuses.length;
      }

      if (filter.userId) {
        conditions.push(`r.user_id = $${paramIndex}`);
        params.push(filter.userId);
        paramIndex++;
      }

      if (filter.username) {
        conditions.push(`u.username = $${paramIndex}`);
        params.push(filter.username);
        paramIndex++;
      }

      if (filter.tmdbId) {
        conditions.push(`ts.tmdb_id = $${paramIndex}`);
        params.push(filter.tmdbId);
        paramIndex++;
      }

      if (!filter.includeArchived) {
        conditions.push('r.archived_at IS NULL');
      }

      if (filter.search) {
        conditions.push(`ts.show_title ILIKE $${paramIndex}`);
        params.push(`%${filter.search}%`);
        paramIndex++;
      }
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const dataQuery = `
      SELECT
        r.*, u.username,
        ts.id as show_id, ts.tmdb_id as show_tmdb_id, ts.show_title,
        ts.show_overview, ts.poster_path as show_poster_path,
        ts.backdrop_path as show_backdrop_path, ts.first_air_date,
        ts.vote_average as show_vote_average, ts.genre_ids as show_genre_ids,
        ts.number_of_seasons, ts.number_of_episodes,
        ts.imdb_id as show_imdb_id, ts.content_rating as show_content_rating,
        r.available_at
      FROM requests r
      JOIN tv_shows ts ON r.show_id = ts.id
      LEFT JOIN users u ON r.user_id = u.id
      ${whereClause}
      ORDER BY r.requested_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const result = await pool.query(dataQuery, [...params, limit, offset]);

    // Get total count
    const countQuery = `
      SELECT COUNT(*) as total
      FROM requests r
      JOIN tv_shows ts ON r.show_id = ts.id
      LEFT JOIN users u ON r.user_id = u.id
      ${whereClause}
    `;
    const countResult = await pool.query(countQuery, params);
    const totalCount = parseInt(countResult.rows[0].total, 10);

    const nodes = result.rows.map(transformTVEpisodeRequest);

    return {
      nodes,
      totalCount,
      hasMore: offset + nodes.length < totalCount,
    };
  },

  /**
   * Get a single TV show request by ID
   */
  tvShowRequest: async (
    _parent: unknown,
    args: { id: string },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    // ID format: tmdbId-userId
    const [tmdbIdStr, userIdStr] = args.id.split('-');
    const tmdbId = parseInt(tmdbIdStr, 10);
    const userId = parseInt(userIdStr, 10);

    if (isNaN(tmdbId) || isNaN(userId)) {
      return null;
    }

    const result = await pool.query(
      `SELECT
        ts.id as show_id, ts.tmdb_id as show_tmdb_id, ts.show_title,
        ts.show_overview, ts.poster_path as show_poster_path,
        ts.backdrop_path as show_backdrop_path, ts.first_air_date,
        ts.vote_average as show_vote_average, ts.genre_ids as show_genre_ids,
        ts.number_of_seasons, ts.number_of_episodes as total_episodes,
        ts.imdb_id as show_imdb_id, ts.content_rating as show_content_rating,
        r.user_id, u.username,
        MIN(r.requested_at) as first_requested_at,
        MAX(r.status) as worst_status,
        MAX(r.notes) as notes,
        COUNT(r.id) as episode_count
      FROM requests r
      JOIN tv_shows ts ON r.show_id = ts.id
      LEFT JOIN users u ON r.user_id = u.id
      WHERE ts.tmdb_id = $1 AND r.user_id = $2 AND r.content_type = 'episode'
      GROUP BY ts.id, ts.tmdb_id, ts.show_title, ts.show_overview, ts.poster_path,
               ts.backdrop_path, ts.first_air_date, ts.vote_average, ts.genre_ids,
               ts.number_of_seasons, ts.number_of_episodes, ts.imdb_id, ts.content_rating,
               r.user_id, u.username`,
      [tmdbId, userId]
    );

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];

    // Get episodes for this show/user
    const episodesResult = await pool.query(
      `SELECT r.*, u.username,
        ts.id as show_id, ts.tmdb_id as show_tmdb_id, ts.show_title,
        ts.show_overview, ts.poster_path as show_poster_path,
        ts.backdrop_path as show_backdrop_path, ts.first_air_date,
        ts.vote_average as show_vote_average, ts.genre_ids as show_genre_ids,
        ts.number_of_seasons, ts.number_of_episodes,
        ts.imdb_id as show_imdb_id, ts.content_rating as show_content_rating
      FROM requests r
      JOIN tv_shows ts ON r.show_id = ts.id
      LEFT JOIN users u ON r.user_id = u.id
      WHERE ts.tmdb_id = $1 AND r.user_id = $2 AND r.content_type = 'episode'
      ORDER BY r.season_number, r.episode_number`,
      [tmdbId, userId]
    );

    const episodes = episodesResult.rows.map(transformTVEpisodeRequest);

    // Build requestedSeasons and requestedEpisodes
    const requestedSeasons = [...new Set(episodesResult.rows.map(r => r.season_number))].sort((a, b) => a - b);
    const requestedEpisodes: { [key: string]: number[] } = {};
    for (const ep of episodesResult.rows) {
      const seasonKey = String(ep.season_number);
      if (!requestedEpisodes[seasonKey]) {
        requestedEpisodes[seasonKey] = [];
      }
      requestedEpisodes[seasonKey].push(ep.episode_number);
    }
    // Sort episode arrays
    for (const key of Object.keys(requestedEpisodes)) {
      requestedEpisodes[key].sort((a, b) => a - b);
    }

    return {
      id: `${row.show_tmdb_id}-${row.user_id}`,
      tvShow: {
        id: row.show_id,
        tmdbId: row.show_tmdb_id,
        name: row.show_title,
        overview: row.show_overview,
        posterPath: row.show_poster_path,
        backdropPath: row.show_backdrop_path,
        firstAirDate: row.first_air_date,
        voteAverage: row.show_vote_average,
        genreIds: row.show_genre_ids || [],
        numberOfSeasons: row.number_of_seasons,
        numberOfEpisodes: row.total_episodes,
        imdbId: row.show_imdb_id,
        contentRating: row.show_content_rating,
        rottenTomatoes: null, // TV shows don't typically have RT ratings via OMDb
      },
      requestedBy: {
        id: row.user_id,
        username: row.username,
      },
      requestedAt: row.first_requested_at,
      status: row.worst_status.toUpperCase(),
      notes: row.notes,
      availableAt: episodesResult.rows.length > 0 
        ? episodesResult.rows
            .map(r => r.available_at)
            .filter((d): d is Date => d !== null)
            .sort((a, b) => a.getTime() - b.getTime())[0] || null
        : null,
      requestedSeasons,
      requestedEpisodes,
      episodes,
      episodeCount: parseInt(row.episode_count, 10),
    };
  },

  /**
   * Get TV episodes currently being downloaded
   */
  downloadingEpisodes: async (
    _parent: unknown,
    _args: unknown,
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const result = await pool.query(
      `SELECT
        r.*, u.username,
        ts.id as show_id, ts.tmdb_id as show_tmdb_id, ts.show_title,
        ts.show_overview, ts.poster_path as show_poster_path,
        ts.backdrop_path as show_backdrop_path, ts.first_air_date,
        ts.vote_average as show_vote_average, ts.genre_ids as show_genre_ids,
        ts.number_of_seasons, ts.number_of_episodes,
        ts.imdb_id as show_imdb_id, ts.content_rating as show_content_rating
      FROM requests r
      JOIN tv_shows ts ON r.show_id = ts.id
      LEFT JOIN users u ON r.user_id = u.id
      WHERE r.status = 'acquiring' AND r.content_type = 'episode'
      ORDER BY r.putio_transfer_added_at DESC NULLS LAST`,
      []
    );

    return result.rows.map(transformTVEpisodeRequest);
  },
};

// ============================================================================
// Mutation Resolvers
// ============================================================================

export const requestMutationResolvers = {
  /**
   * Create a new movie request
   */
  createMovieRequest: async (
    _parent: unknown,
    args: {
      input: {
        tmdbId: number;
        title: string;
        overview?: string;
        posterPath?: string;
        backdropPath?: string;
        releaseDate?: string;
        voteAverage?: number;
        genreIds?: number[];
        imdbId?: string;
        contentRating?: string;
        popularity?: number;
        notes?: string;
        checkAvailability?: boolean;
      };
    },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const { input } = args;

    // Check for existing non-rejected, non-archived request
    const existingRequest = await pool.query(
      "SELECT id FROM requests WHERE tmdb_id = $1 AND status != 'rejected' AND archived_at IS NULL",
      [input.tmdbId]
    );

    if (existingRequest.rows.length > 0) {
      throw new GraphQLError('This movie has already been requested', {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }

    // Extract year from release date
    let year: number | null = null;
    if (input.releaseDate) {
      const match = input.releaseDate.match(/^(\d{4})/);
      if (match) {
        year = parseInt(match[1], 10);
      }
    }

    await assertCapForGraphQL(context.user.id, { mediaType: 'movie', tmdbId: Number(input.tmdbId) });
    await assertLimitForGraphQL(context.user.id, 'movie');

    // Radarr mode: wait for an admin unless auto-approved (PLX-220).
    const admission = await movieRequestAdmission(context.user.id);

    // Insert the request
    const result = await pool.query(
      `INSERT INTO requests (
        user_id, tmdb_id, title, overview, poster_path, backdrop_path,
        year, vote_average, genre_ids, content_rating, imdb_id, popularity,
        status, notes, content_type, requested_at, requestor_email
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW(), $16)
      RETURNING *`,
      [
        context.user.id,
        input.tmdbId,
        input.title,
        input.overview || null,
        input.posterPath || null,
        input.backdropPath || null,
        year,
        input.voteAverage || null,
        input.genreIds ? JSON.stringify(input.genreIds) : null,
        input.contentRating || null,
        input.imdbId || null,
        input.popularity || null,
        admission.status,
        input.notes || null,
        'movie',
        context.user.email || null,
      ]
    );

    const row = result.rows[0];
    if (admission.autoApprove) {
      try {
        const approved = await approveMovieRequest(row.id, { source: 'AutoApprove' });
        row.status = approved.status;
        row.acquisition_provider = 'radarr';
      } catch (approvalError) {
        logger.warn(`Auto-approve for "${input.title}" failed; left pending: ${(approvalError as Error).message}`);
      }
    } else if (admission.status === 'wanted') {
      autoPickNewRequests([row.id]);
    }

    // Get username for response
    const userResult = await pool.query('SELECT username FROM users WHERE id = $1', [context.user.id]);
    const user = userResult.rows[0];

    logger.info(`Movie request created: ${input.title} (TMDB: ${input.tmdbId}) by ${user.username}`);

    // Broadcast SSE event
    sseManager.broadcast('request:changed', {
      changeType: 'create',
      requestId: row.id,
      contentType: 'movie',
      title: input.title,
      status: row.status,
      timestamp: Date.now(),
    });

    return {
      request: transformMovieRequest({
        ...row,
        username: user.username,
      }),
      availabilityChecked: false, // TODO: Implement availability check
    };
  },

  /**
   * Update a movie request's status
   */
  updateMovieRequestStatus: async (
    _parent: unknown,
    args: { id: string; input: { status: string; rejectionReason?: string } },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const requestId = parseInt(args.id, 10);
    const newStatus = args.input.status.toLowerCase();

    // Get current request
    const currentResult = await pool.query(
      `SELECT r.*, u.username FROM requests r
       LEFT JOIN users u ON r.user_id = u.id
       WHERE r.id = $1`,
      [requestId]
    );

    if (currentResult.rows.length === 0) {
      throw new GraphQLError('Request not found', {
        extensions: { code: 'NOT_FOUND' },
      });
    }

    const currentRequest = currentResult.rows[0];

    // Non-admins can only reject their own requests
    if (!context.user.isAdmin) {
      if (currentRequest.user_id !== context.user.id) {
        throw new GraphQLError('Not authorized to update this request', {
          extensions: { code: 'FORBIDDEN' },
        });
      }
      if (newStatus !== 'rejected') {
        throw new GraphQLError('Users can only cancel (reject) their own requests', {
          extensions: { code: 'FORBIDDEN' },
        });
      }
    }

    // Update the request
    const result = await pool.query(
      `UPDATE requests
       SET status = $1, rejection_reason = $2
       WHERE id = $3
       RETURNING *`,
      [newStatus, args.input.rejectionReason || null, requestId]
    );

    const row = result.rows[0];

    // Get user info
    const userResult = await pool.query('SELECT username FROM users WHERE id = $1', [row.user_id]);
    const user = userResult.rows[0];

    logger.info(`Movie request ${requestId} status updated: ${currentRequest.status} → ${newStatus}`);

    // Broadcast SSE event
    sseManager.broadcast('request:changed', {
      changeType: 'update',
      requestId: row.id,
      tmdbId: row.tmdb_id,
      contentType: 'movie',
      title: row.title,
      previousStatus: currentRequest.status,
      newStatus: newStatus,
      timestamp: Date.now(),
    });

    return transformMovieRequest({
      ...row,
      username: user.username,
    });
  },

  /**
   * Update a movie request's notes
   */
  updateMovieRequestNotes: async (
    _parent: unknown,
    args: { id: string; notes: string },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const requestId = parseInt(args.id, 10);

    // Get current request
    const currentResult = await pool.query(
      'SELECT user_id FROM requests WHERE id = $1',
      [requestId]
    );

    if (currentResult.rows.length === 0) {
      throw new GraphQLError('Request not found', {
        extensions: { code: 'NOT_FOUND' },
      });
    }

    // Non-admins can only update their own requests
    if (!context.user.isAdmin && currentResult.rows[0].user_id !== context.user.id) {
      throw new GraphQLError('Not authorized to update this request', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    await pool.query(
      'UPDATE requests SET notes = $1 WHERE id = $2',
      [args.notes, requestId]
    );

    return {
      message: 'Notes updated successfully',
      success: true,
    };
  },

  /**
   * Delete a movie request (admin only)
   */
  deleteMovieRequest: async (
    _parent: unknown,
    args: { id: string },
    context: GraphQLContext
  ) => {
    if (!context.user || !context.user.isAdmin) {
      throw new GraphQLError('Admin access required', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    const requestId = parseInt(args.id, 10);

    const result = await pool.query(
      'DELETE FROM requests WHERE id = $1 RETURNING id, title, status, putio_transfer_id, acquisition_provider, provider_item_id',
      [requestId]
    );

    if (result.rows.length === 0) {
      throw new GraphQLError('Request not found', {
        extensions: { code: 'NOT_FOUND' },
      });
    }

    await releaseDeletedRequests(result.rows);

    logger.info(`Movie request ${requestId} deleted by admin ${context.user.username}`);

    // Broadcast SSE event
    sseManager.broadcast('request:changed', {
      changeType: 'delete',
      requestId: requestId,
      contentType: 'movie',
      title: result.rows[0].title,
      timestamp: Date.now(),
    });

    return {
      message: 'Request deleted successfully',
      success: true,
      deletedId: String(requestId),
    };
  },

  /**
   * Start downloading a movie via Put.io (admin only)
   */
  startMovieDownload: async (
    _parent: unknown,
    args: { id: string; input: { magnetUri: string } },
    context: GraphQLContext
  ) => {
    if (!context.user || !context.user.isAdmin) {
      throw new GraphQLError('Admin access required', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    // This would integrate with Put.io service
    // For now, just update the status
    const requestId = parseInt(args.id, 10);

    await pool.query(
      "UPDATE requests SET status = 'acquiring' WHERE id = $1",
      [requestId]
    );

    logger.info(`Movie download started for request ${requestId}`);

    return {
      message: 'Download started',
      transfer: null, // Would contain Put.io transfer info
    };
  },

  /**
   * Create a new TV show request with episodes
   */
  createTVShowRequest: async (
    _parent: unknown,
    args: {
      input: {
        tmdbId: number;
        showTitle: string;
        requestedEpisodes: { [season: string]: number[] };
        episodeMetadata?: Array<{
          seasonNumber: number;
          episodeNumber: number;
          title?: string;
          airDate?: string;
        }>;
        notes?: string;
      };
    },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const { input } = args;

    await assertCapForGraphQL(context.user.id, { mediaType: 'tv', tmdbId: Number(input.tmdbId) });
    await assertLimitForGraphQL(context.user.id, 'tv', seasonsInEpisodeRequest(input.tmdbId, input.requestedEpisodes));

    // Ensure TV show exists in our database
    const showResult = await pool.query(
      'SELECT id FROM tv_shows WHERE tmdb_id = $1',
      [input.tmdbId]
    );

    let showId: string;
    if (showResult.rows.length === 0) {
      // Create TV show record
      const insertResult = await pool.query(
        `INSERT INTO tv_shows (tmdb_id, show_title, created_at, updated_at)
         VALUES ($1, $2, NOW(), NOW())
         RETURNING id`,
        [input.tmdbId, input.showTitle]
      );
      showId = insertResult.rows[0].id;
    } else {
      showId = showResult.rows[0].id;
    }

    // Create episode metadata lookup
    const metadataMap = new Map<string, { title?: string; airDate?: string }>();
    if (input.episodeMetadata) {
      for (const ep of input.episodeMetadata) {
        metadataMap.set(`${ep.seasonNumber}-${ep.episodeNumber}`, {
          title: ep.title,
          airDate: ep.airDate,
        });
      }
    }

    // With Sonarr as "Download with", requests wait for an admin unless the
    // requester is auto-approved (PLX-221).
    const admission = await episodeRequestAdmission(context.user.id);
    const insertedIds: number[] = [];

    // Insert episode requests
    let episodeCount = 0;
    for (const [seasonStr, episodes] of Object.entries(input.requestedEpisodes)) {
      const seasonNumber = parseInt(seasonStr, 10);
      for (const episodeNumber of episodes) {
        const metadata = metadataMap.get(`${seasonNumber}-${episodeNumber}`) || {};

        // Check for existing episode request
        const existing = await pool.query(
          `SELECT id FROM requests
           WHERE show_id = $1 AND season_number = $2 AND episode_number = $3
             AND user_id = $4 AND status != 'rejected'`,
          [showId, seasonNumber, episodeNumber, context.user.id]
        );

        if (existing.rows.length === 0) {
          const inserted = await pool.query(
            `INSERT INTO requests (
              user_id, show_id, season_number, episode_number, episode_title,
              episode_air_date, status, notes, content_type, requested_at, requestor_email, tmdb_id
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'episode', NOW(), $9, $10)
            RETURNING id`,
            [
              context.user.id,
              showId,
              seasonNumber,
              episodeNumber,
              metadata.title || null,
              metadata.airDate || null,
              admission.status,
              input.notes || null,
              context.user.email || null,
              input.tmdbId,
            ]
          );
          insertedIds.push(inserted.rows[0].id);
          episodeCount++;
        }
      }
    }

    logger.info(`TV show request created: ${input.showTitle} (${episodeCount} episodes) by ${context.user.username}`);

    // Auto-approved: send to Sonarr now. A failure leaves them pending.
    if (admission.autoApprove && insertedIds.length > 0) {
      try {
        const [result] = await approveEpisodeRequests(insertedIds, { source: 'AutoApprove' });
        if (result?.error) logger.warn(`Auto-approve for "${input.showTitle}" failed; left pending: ${result.error}`);
      } catch (approvalError) {
        logger.warn(`Auto-approve for "${input.showTitle}" failed; left pending: ${(approvalError as Error).message}`);
      }
    } else if (admission.status === 'wanted') {
      autoPickNewRequests(insertedIds);
    }

    // Return the aggregated request
    const request = await requestQueryResolvers.tvShowRequest(
      null,
      { id: `${input.tmdbId}-${context.user.id}` },
      context
    );

    return {
      request,
      episodeCount,
    };
  },

  /**
   * Update all episodes of a TV show request's status (admin only)
   */
  updateTVShowRequestStatus: async (
    _parent: unknown,
    args: { id: string; input: { status: string; rejectionReason?: string } },
    context: GraphQLContext
  ) => {
    if (!context.user || !context.user.isAdmin) {
      throw new GraphQLError('Admin access required', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    // ID format: tmdbId-userId
    const [tmdbIdStr, userIdStr] = args.id.split('-');
    const tmdbId = parseInt(tmdbIdStr, 10);
    const userId = parseInt(userIdStr, 10);
    const newStatus = args.input.status.toLowerCase();

    // Get show ID
    const showResult = await pool.query(
      'SELECT id FROM tv_shows WHERE tmdb_id = $1',
      [tmdbId]
    );

    if (showResult.rows.length === 0) {
      throw new GraphQLError('TV show not found', {
        extensions: { code: 'NOT_FOUND' },
      });
    }

    const showId = showResult.rows[0].id;

    // Update all episodes for this show/user
    await pool.query(
      `UPDATE requests
       SET status = $1, rejection_reason = $2
       WHERE show_id = $3 AND user_id = $4 AND content_type = 'episode'`,
      [newStatus, args.input.rejectionReason || null, showId, userId]
    );

    logger.info(`TV show request ${args.id} status updated to ${newStatus}`);

    // Return the updated request
    return requestQueryResolvers.tvShowRequest(null, { id: args.id }, context);
  },

  /**
   * Update a TV show request's notes
   */
  updateTVShowRequestNotes: async (
    _parent: unknown,
    args: { id: string; notes: string },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    // ID format: tmdbId-userId
    const [tmdbIdStr, userIdStr] = args.id.split('-');
    const tmdbId = parseInt(tmdbIdStr, 10);
    const userId = parseInt(userIdStr, 10);

    // Non-admins can only update their own requests
    if (!context.user.isAdmin && userId !== context.user.id) {
      throw new GraphQLError('Not authorized to update this request', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    // Get show ID
    const showResult = await pool.query(
      'SELECT id FROM tv_shows WHERE tmdb_id = $1',
      [tmdbId]
    );

    if (showResult.rows.length === 0) {
      throw new GraphQLError('TV show not found', {
        extensions: { code: 'NOT_FOUND' },
      });
    }

    const showId = showResult.rows[0].id;

    // Update notes for all episodes
    await pool.query(
      `UPDATE requests
       SET notes = $1
       WHERE show_id = $2 AND user_id = $3 AND content_type = 'episode'`,
      [args.notes, showId, userId]
    );

    return {
      message: 'Notes updated successfully',
      success: true,
    };
  },

  /**
   * Delete all episodes for a TV show request
   */
  deleteTVShowRequest: async (
    _parent: unknown,
    args: { id: string },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    // ID format: tmdbId-userId
    const [tmdbIdStr, userIdStr] = args.id.split('-');
    const tmdbId = parseInt(tmdbIdStr, 10);
    const userId = parseInt(userIdStr, 10);

    // Non-admins can only delete their own requests
    if (!context.user.isAdmin && userId !== context.user.id) {
      throw new GraphQLError('Not authorized to delete this request', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    // Get show ID
    const showResult = await pool.query(
      'SELECT id, show_title FROM tv_shows WHERE tmdb_id = $1',
      [tmdbId]
    );

    if (showResult.rows.length === 0) {
      throw new GraphQLError('TV show not found', {
        extensions: { code: 'NOT_FOUND' },
      });
    }

    const showId = showResult.rows[0].id;
    const showTitle = showResult.rows[0].show_title;

    // Delete all episodes for this show/user
    const result = await pool.query(
      `DELETE FROM requests
       WHERE show_id = $1 AND user_id = $2 AND content_type = 'episode'
       RETURNING id, status, putio_transfer_id, acquisition_provider, provider_item_id`,
      [showId, userId]
    );
    await releaseDeletedRequests(result.rows);

    logger.info(`TV show request ${args.id} deleted (${result.rowCount} episodes)`);

    return {
      message: `Deleted ${result.rowCount} episode requests for ${showTitle}`,
      success: true,
      deletedId: args.id,
    };
  },

  /**
   * Delete a single episode request
   */
  deleteTVEpisodeRequest: async (
    _parent: unknown,
    args: { id: string },
    context: GraphQLContext
  ) => {
    if (!context.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const requestId = parseInt(args.id, 10);

    // Get current request
    const currentResult = await pool.query(
      'SELECT user_id FROM requests WHERE id = $1',
      [requestId]
    );

    if (currentResult.rows.length === 0) {
      throw new GraphQLError('Request not found', {
        extensions: { code: 'NOT_FOUND' },
      });
    }

    // Non-admins can only delete their own requests
    if (!context.user.isAdmin && currentResult.rows[0].user_id !== context.user.id) {
      throw new GraphQLError('Not authorized to delete this request', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    const deleted = await pool.query(
      'DELETE FROM requests WHERE id = $1 RETURNING status, putio_transfer_id, acquisition_provider, provider_item_id',
      [requestId]
    );
    await releaseDeletedRequests(deleted.rows);

    logger.info(`TV episode request ${requestId} deleted`);

    return {
      message: 'Episode request deleted successfully',
      success: true,
      deletedId: args.id,
    };
  },

  /**
   * Start downloading a TV episode via Put.io (admin only)
   */
  startTVEpisodeDownload: async (
    _parent: unknown,
    args: { id: string; input: { magnetUri: string } },
    context: GraphQLContext
  ) => {
    if (!context.user || !context.user.isAdmin) {
      throw new GraphQLError('Admin access required', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    const requestId = parseInt(args.id, 10);

    await pool.query(
      "UPDATE requests SET status = 'acquiring' WHERE id = $1",
      [requestId]
    );

    logger.info(`TV episode download started for request ${requestId}`);

    return {
      message: 'Download started',
      transfer: null,
    };
  },
};

// ============================================================================
// Export Combined Resolvers
// ============================================================================

export const requestResolvers = {
  Query: requestQueryResolvers,
  Mutation: requestMutationResolvers,
};
