/**
 * List GraphQL Resolvers
 * Phase 4: Lists / Browse / Discover consolidation
 *
 * Provides GraphQL interface for:
 * - Curated list queries
 * - List items with TMDB data
 * - Lists containing specific media
 */

import { GraphQLError } from 'graphql';
import { GraphQLContext } from '../context';
import { pool } from '../../database/db';
import { createServiceLogger } from '../../../utils/logger';
import settingsService from '../../../features/admin/services/settingsService';
import { resolveListItemsPage } from '../../../features/external-services/services/listItemsResolver';
import auditLogService from '../../../features/admin/services/auditLogService';

const logger = createServiceLogger('GraphQL:List');

// ============================================================================
// Types
// ============================================================================

interface CuratedListRow {
  id: number;
  name: string;
  description: string | null;
  category: string;
  media_type: string;
  source_type: string;
  trakt_slug: string | null;
  tmdb_list_id: number | null;
  is_active: boolean;
  is_pinned: boolean;
  pinned_at: Date | null;
  sort_order: number;
  sync_interval_hours: number | null;
  next_sync_at: Date | null;
  last_synced: Date | null;
  created_at: Date;
  updated_at: Date;
  item_count?: number;
  movie_count?: number;
  tv_count?: number;
}

// ListMovie type is imported from traktService

interface ListSampleItem {
  tmdb_id: number;
  media_type: string;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Convert database row to CuratedList GraphQL type
 */
function transformCuratedList(row: CuratedListRow, sampleItems?: ListSampleItem[]) {
  return {
    id: String(row.id),
    name: row.name,
    description: row.description,
    category: row.category,
    mediaType: row.media_type.toLowerCase(),
    sourceType: row.source_type.toLowerCase(),
    traktSlug: row.trakt_slug,
    tmdbListId: row.tmdb_list_id,
    isActive: row.is_active,
    isPinned: row.is_pinned,
    pinnedAt: row.pinned_at,
    sortOrder: row.sort_order,
    itemCount: row.item_count || 0,
    movieCount: row.movie_count || 0,
    tvCount: row.tv_count || 0,
    syncIntervalHours: row.sync_interval_hours,
    nextSyncAt: row.next_sync_at,
    lastSyncedAt: row.last_synced,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sampleItems: sampleItems?.map(item => ({
      tmdbId: item.tmdb_id,
      mediaType: item.media_type.toLowerCase(),
      title: null, // Could be enriched if needed
      posterPath: null,
    })),
  };
}

/**
 * Transform a TMDB movie response to ListMovieItem
 */
function transformMovieItem(
  tmdbResponse: Record<string, unknown>,
  position: number,
  requestStatus?: string,
  requestId?: number
) {
  // Extract year from release_date
  const releaseDate = tmdbResponse.release_date as string | undefined;
  const year = releaseDate ? parseInt(releaseDate.split('-')[0], 10) : null;

  return {
    __typename: 'ListMovieItem',
    id: tmdbResponse.id as number,
    title: tmdbResponse.title as string,
    overview: tmdbResponse.overview as string | null,
    posterPath: tmdbResponse.poster_path as string | null,
    backdropPath: tmdbResponse.backdrop_path as string | null,
    releaseDate: releaseDate || null,
    year: isNaN(year!) ? null : year,
    voteAverage: tmdbResponse.vote_average as number | null,
    popularity: tmdbResponse.popularity as number | null,
    genreIds: tmdbResponse.genre_ids as number[] | null,
    imdbId: tmdbResponse.imdb_id as string | null,
    contentRating: tmdbResponse.content_rating as string | null,
    rottenTomatoes: tmdbResponse.rotten_tomatoes
      ? {
          criticsScore: (tmdbResponse.rotten_tomatoes as Record<string, number>).critics_score,
          audienceScore: (tmdbResponse.rotten_tomatoes as Record<string, number>).audience_score,
        }
      : null,
    listPosition: position,
    requestStatus: requestStatus?.toUpperCase() || null,
    requestId: requestId ? String(requestId) : null,
  };
}

/**
 * Transform a TMDB TV show response to ListTVShowItem
 */
function transformTVShowItem(
  tmdbResponse: Record<string, unknown>,
  position: number,
  requestStatus?: string,
  requestedEpisodeCount?: number
) {
  // Extract year from first_air_date
  const firstAirDate = tmdbResponse.first_air_date as string | undefined;
  const year = firstAirDate ? parseInt(firstAirDate.split('-')[0], 10) : null;

  return {
    __typename: 'ListTVShowItem',
    id: tmdbResponse.id as number,
    name: (tmdbResponse.name || tmdbResponse.title) as string,
    overview: tmdbResponse.overview as string | null,
    posterPath: tmdbResponse.poster_path as string | null,
    backdropPath: tmdbResponse.backdrop_path as string | null,
    firstAirDate: firstAirDate || null,
    year: isNaN(year!) ? null : year,
    voteAverage: tmdbResponse.vote_average as number | null,
    popularity: tmdbResponse.popularity as number | null,
    genreIds: tmdbResponse.genre_ids as number[] | null,
    numberOfSeasons: tmdbResponse.number_of_seasons as number | null,
    numberOfEpisodes: tmdbResponse.number_of_episodes as number | null,
    contentRating: tmdbResponse.content_rating as string | null,
    listPosition: position,
    requestStatus: requestStatus?.toUpperCase() || null,
    requestedEpisodeCount: requestedEpisodeCount || 0,
  };
}

// ============================================================================
// Query Resolvers
// ============================================================================

const queryResolvers = {
  /**
   * Get all curated lists with optional filtering
   */
  curatedLists: async (
    _parent: unknown,
    args: {
      filter?: {
        category?: string;
        mediaType?: string;
        sourceType?: string;
        activeOnly?: boolean;
        pinnedOnly?: boolean;
        search?: string;
      };
      pagination?: { limit?: number; offset?: number };
      sort?: { field?: string; direction?: string };
      includeInactive?: boolean;
    },
    context: GraphQLContext
  ) => {
    context.requireAuth();

    const { filter, pagination, sort, includeInactive } = args;
    const limit = Math.min(pagination?.limit || 50, 100);
    const offset = pagination?.offset || 0;

    // Build WHERE clause
    const conditions: string[] = [];
    const params: unknown[] = [];
    let paramIndex = 1;

    // Only admins can see inactive lists
    if (!includeInactive || !context.user?.isAdmin) {
      conditions.push('cl.is_active = true');
    }

    if (filter?.category) {
      conditions.push(`cl.category = $${paramIndex++}`);
      params.push(filter.category);
    }

    if (filter?.mediaType) {
      conditions.push(`cl.media_type = $${paramIndex++}`);
      params.push(filter.mediaType.toLowerCase());
    }

    if (filter?.sourceType) {
      conditions.push(`cl.source_type = $${paramIndex++}`);
      params.push(filter.sourceType.toLowerCase());
    }

    if (filter?.pinnedOnly) {
      conditions.push('cl.is_pinned = true');
    }

    if (filter?.search) {
      conditions.push(`cl.name ILIKE $${paramIndex++}`);
      params.push(`%${filter.search}%`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Build ORDER BY clause
    let orderBy = 'cl.sort_order ASC, cl.name ASC';
    if (sort?.field) {
      const direction = sort.direction?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
      const fieldMap: Record<string, string> = {
        NAME: 'cl.name',
        SORT_ORDER: 'cl.sort_order',
        ITEM_COUNT: 'item_count',
        CREATED_AT: 'cl.created_at',
        UPDATED_AT: 'cl.updated_at',
      };
      const field = fieldMap[sort.field] || 'cl.sort_order';
      orderBy = `${field} ${direction}`;
    }

    // Get total count
    const countResult = await pool.query(
      `SELECT COUNT(*) FROM curated_lists cl ${whereClause}`,
      params
    );
    const totalCount = parseInt(countResult.rows[0].count, 10);

    // Get lists with item counts
    const result = await pool.query(
      `SELECT
        cl.*,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id) as item_count,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id AND media_type = 'movie') as movie_count,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id AND media_type = 'tv') as tv_count,
        (
          SELECT json_agg(json_build_object('tmdb_id', sub.tmdb_id, 'media_type', sub.media_type))
          FROM (
            SELECT tmdb_id, media_type
            FROM list_items
            WHERE list_id = cl.id
            ORDER BY position
            LIMIT 4
          ) sub
        ) as sample_items
      FROM curated_lists cl
      ${whereClause}
      ORDER BY ${orderBy}
      LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...params, limit, offset]
    );

    const nodes = result.rows.map((row) =>
      transformCuratedList(row as CuratedListRow, row.sample_items)
    );

    logger.debug(`Fetched ${nodes.length} curated lists`);

    return {
      nodes,
      totalCount,
      hasMore: offset + nodes.length < totalCount,
    };
  },

  /**
   * Get pinned lists (for homepage sections)
   */
  pinnedLists: async (_parent: unknown, _args: unknown, context: GraphQLContext) => {
    context.requireAuth();

    const result = await pool.query(
      `SELECT
        cl.*,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id) as item_count,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id AND media_type = 'movie') as movie_count,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id AND media_type = 'tv') as tv_count,
        (
          SELECT json_agg(json_build_object('tmdb_id', sub.tmdb_id, 'media_type', sub.media_type))
          FROM (
            SELECT tmdb_id, media_type
            FROM list_items
            WHERE list_id = cl.id
            ORDER BY position
            LIMIT 4
          ) sub
        ) as sample_items
      FROM curated_lists cl
      WHERE cl.is_pinned = true AND cl.is_active = true
      ORDER BY cl.sort_order ASC, cl.name ASC`
    );

    return result.rows.map((row) =>
      transformCuratedList(row as CuratedListRow, row.sample_items)
    );
  },

  /**
   * Get a single curated list by ID
   */
  curatedList: async (
    _parent: unknown,
    args: { id: string },
    context: GraphQLContext
  ) => {
    context.requireAuth();

    // Check if curated lists are enabled
    const enabledSetting = await settingsService.getSetting('curated_lists_enabled');
    if (enabledSetting?.value !== 'true') {
      throw new GraphQLError('Curated lists feature is disabled', {
        extensions: { code: 'FEATURE_DISABLED' },
      });
    }

    const listId = parseInt(args.id, 10);
    if (isNaN(listId)) {
      throw new GraphQLError('Invalid list ID', {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }

    const result = await pool.query(
      `SELECT
        cl.*,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id) as item_count,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id AND media_type = 'movie') as movie_count,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id AND media_type = 'tv') as tv_count
      FROM curated_lists cl
      WHERE cl.id = $1`,
      [listId]
    );

    if (result.rows.length === 0) {
      return null;
    }

    const list = result.rows[0] as CuratedListRow;

    // Only show inactive lists to admins
    if (!list.is_active && !context.user?.isAdmin) {
      return null;
    }

    // Log list browse event
    if (context.user) {
      await auditLogService.logEventDirect({
        user_id: context.user.id,
        username: context.user.username,
        event_type: 'list_browse',
        event_category: 'content',
        event_data: {
          list_id: listId,
          list_name: list.name,
          list_type: list.tmdb_list_id ? 'tmdb' : 'trakt',
          via: 'graphql',
        },
      });
    }

    return transformCuratedList(list);
  },

  /**
   * Get items in a curated list (paginated, with TMDB data)
   */
  listItems: async (
    _parent: unknown,
    args: {
      listId: string;
      options?: {
        page?: number;
        perPage?: number;
        offset?: number;
        forceRefresh?: boolean;
      };
    },
    context: GraphQLContext
  ) => {
    context.requireAuth();

    // Check if curated lists are enabled
    const enabledSetting = await settingsService.getSetting('curated_lists_enabled');
    if (enabledSetting?.value !== 'true') {
      throw new GraphQLError('Curated lists feature is disabled', {
        extensions: { code: 'FEATURE_DISABLED' },
      });
    }

    const listId = parseInt(args.listId, 10);
    if (isNaN(listId)) {
      throw new GraphQLError('Invalid list ID', {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }

    // Parse pagination parameters
    const page = Math.max(1, args.options?.page || 1);
    const perPageSetting = await settingsService.getSetting('curated_lists_per_page');
    const perPage = Math.min(100, Math.max(1, args.options?.perPage || parseInt(perPageSetting?.value || '20', 10)));
    // Prefer the explicit cursor over the page-derived offset; see the REST
    // route for the rationale.
    const startOffset = typeof args.options?.offset === 'number' && args.options.offset >= 0
      ? args.options.offset
      : (page - 1) * perPage;
    const forceRefresh = args.options?.forceRefresh || false;

    const resolved = await resolveListItemsPage(listId, startOffset, perPage, {
      forceRefresh,
      blockedBySource: 'graphql-serving',
    });

    const items = resolved.items.map(({ listItem, cached }) => {
      const tmdbResponse = cached.tmdb_response as Record<string, unknown>;
      if (listItem.media_type === 'movie') {
        return transformMovieItem(
          tmdbResponse,
          listItem.position,
          listItem.request_status,
          listItem.request_id
        );
      }
      return transformTVShowItem(
        tmdbResponse,
        listItem.position,
        listItem.request_status,
        undefined
      );
    });

    const itemsToBlock = resolved.itemsToBlock;
    for (const blocked of itemsToBlock) {
      logger.info(
        `🚫 Blocking invalid TMDB ID ${blocked.tmdb_id} (${blocked.media_type}) — confirmed 404 during GraphQL serving`
      );
    }

    // Batch insert blocked items (async, don't wait)
    if (itemsToBlock.length > 0) {
      pool
        .query(
          `INSERT INTO blocked_media (tmdb_id, media_type, title, reason, blocked_by)
          VALUES ${itemsToBlock.map((_, i) => `($${i * 5 + 1}, $${i * 5 + 2}, $${i * 5 + 3}, $${i * 5 + 4}, $${i * 5 + 5})`).join(', ')}
          ON CONFLICT (tmdb_id, media_type) DO NOTHING`,
          itemsToBlock.flatMap((item) => [
            item.tmdb_id,
            item.media_type,
            'Unknown Title',
            item.reason,
            item.blocked_by,
          ])
        )
        .catch((err) => logger.error('Failed to batch insert blocked items:', err));
    }

    // Get total count for pagination
    const countResult = await pool.query(
      `SELECT COUNT(*) FROM list_items li
      LEFT JOIN blocked_media bm ON li.tmdb_id = bm.tmdb_id AND li.media_type = bm.media_type
      WHERE li.list_id = $1 AND bm.tmdb_id IS NULL`,
      [listId]
    );
    const totalCount = parseInt(countResult.rows[0].count, 10);
    const totalPages = Math.ceil(totalCount / perPage);

    logger.debug(`Fetched ${items.length} items for list ${listId}`);

    return {
      items,
      pagination: {
        page,
        perPage,
        totalCount,
        totalPages,
        hasNext: !resolved.exhausted && resolved.nextOffset < totalCount,
        hasPrev: startOffset > 0,
        nextOffset: resolved.nextOffset,
      },
    };
  },

  /**
   * Get lists containing a specific media item
   */
  listsContainingMedia: async (
    _parent: unknown,
    args: { tmdbId: number; mediaType: string },
    context: GraphQLContext
  ) => {
    context.requireAuth();

    const { tmdbId, mediaType } = args;
    const mediaTypeLower = mediaType.toLowerCase();

    if (!['movie', 'tv'].includes(mediaTypeLower)) {
      throw new GraphQLError('Media type must be MOVIE or TV', {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }

    const result = await pool.query(
      `SELECT
        cl.id,
        cl.name,
        cl.description,
        cl.category,
        cl.media_type,
        cl.is_pinned,
        cl.sort_order,
        li.position,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id AND media_type = 'movie') as movie_count,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id AND media_type = 'tv') as tv_count,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id) as item_count,
        (
          SELECT json_agg(json_build_object('tmdb_id', sub.tmdb_id, 'media_type', sub.media_type))
          FROM (
            SELECT tmdb_id, media_type
            FROM list_items
            WHERE list_id = cl.id
            ORDER BY position
            LIMIT 4
          ) sub
        ) as sample_items
      FROM list_items li
      JOIN curated_lists cl ON li.list_id = cl.id
      WHERE li.tmdb_id = $1
        AND li.media_type = $2
        AND cl.is_active = true
      ORDER BY cl.sort_order, cl.name`,
      [tmdbId, mediaTypeLower]
    );

    return result.rows.map((row) => ({
      id: String(row.id),
      name: row.name,
      description: row.description,
      category: row.category,
      mediaType: row.media_type.toLowerCase(),
      isPinned: row.is_pinned,
      position: row.position,
      itemCount: parseInt(row.item_count, 10) || 0,
      movieCount: parseInt(row.movie_count, 10) || 0,
      tvCount: parseInt(row.tv_count, 10) || 0,
      sampleItems: row.sample_items?.map((item: ListSampleItem) => ({
        tmdbId: item.tmdb_id,
        mediaType: item.media_type.toLowerCase(),
        title: null,
        posterPath: null,
      })),
    }));
  },
};

// ============================================================================
// Type Resolvers
// ============================================================================

/**
 * Union type resolver for ListItem
 * Determines whether an item is a movie or TV show
 */
const listItemTypeResolver = {
  __resolveType(obj: { __typename: string }) {
    return obj.__typename;
  },
};

// ============================================================================
// Export Combined Resolvers
// ============================================================================

export const listResolvers = {
  Query: queryResolvers,
  ListItem: listItemTypeResolver,
};
