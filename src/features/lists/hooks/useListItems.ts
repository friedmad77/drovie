/**
 * useListItems Hook
 * Phase 4: Lists / Browse / Discover consolidation
 *
 * Provides GraphQL-first data fetching for curated list items
 * with REST API fallback for resilience.
 */

import { useState, useEffect, useCallback } from 'react';
import { sdk } from '../../../shared/graphql';
import { api } from '../../../shared/utils/api';
import type {
  GetListItemsQuery,
  GetCuratedListQuery,
  MediaType,
} from '../../../shared/graphql/generated';

// ============================================
// Types
// ============================================

/** List item in snake_case format (matching existing components) */
export interface ListItem {
  id: number;
  media_type: 'movie' | 'tv';
  list_position: number;
  request_status?: string;
  request_id?: number;
  overview: string;
  poster_path: string | null;
  backdrop_path?: string | null;
  vote_average: number;
  genre_ids: number[];

  // Movie specific
  title?: string;
  release_date?: string;
  runtime?: number;

  // TV show specific
  name?: string;
  first_air_date?: string;
  number_of_seasons?: number;
  number_of_episodes?: number;

  // Optional enrichment
  imdb_id?: string;
  rotten_tomatoes?: {
    critics_score?: number;
    audience_score?: number;
  };
  content_rating?: string;
  popularity?: number;
}

/** Curated list metadata in snake_case format */
export interface CuratedListDetails {
  id: number;
  name: string;
  description: string | null;
  category: string;
  media_type: 'movie' | 'tv' | 'mixed';
  movie_count: number;
  tv_count: number;
  item_count: number;
  last_synced: string | null;
  is_pinned: boolean;
}

/** Pagination info in snake_case format */
export interface ListPagination {
  page: number;
  per_page: number;
  total_count: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}

export interface UseListItemsProps {
  listId: number;
  initialPage?: number;
  perPage?: number;
}

export interface UseListItemsReturn {
  list: CuratedListDetails | null;
  items: ListItem[];
  pagination: ListPagination | null;
  loading: boolean;
  itemsLoading: boolean;
  error: string | null;
  fetchItems: (page: number) => Promise<void>;
  fetchListDetails: () => Promise<void>;
  /** Force refresh list details and items from REST API (bypasses GraphQL) */
  refresh: () => Promise<void>;
  currentPage: number;
}

// ============================================
// GraphQL Response Transformers
// ============================================

type GraphQLListItem = GetListItemsQuery['listItems']['items'][number];
type GraphQLCuratedList = NonNullable<GetCuratedListQuery['curatedList']>;

/** Transform MediaType enum to lowercase string */
function transformMediaType(mediaType: MediaType | string): 'movie' | 'tv' | 'mixed' {
  // Handle both uppercase (legacy) and lowercase (current) enum values
  const normalizedType = String(mediaType).toLowerCase();
  switch (normalizedType) {
    case 'movie':
      return 'movie';
    case 'tv':
      return 'tv';
    case 'mixed':
      return 'mixed';
    default:
      return 'movie';
  }
}

/** Transform GraphQL list item to snake_case format */
function transformListItem(item: GraphQLListItem): ListItem {
  if (item.__typename === 'ListMovieItem') {
    return {
      id: item.id,
      media_type: 'movie',
      list_position: item.listPosition,
      request_status: item.requestStatus || undefined,
      request_id: item.requestId ? Number(item.requestId) : undefined,
      overview: item.overview || '',
      poster_path: item.posterPath || null,
      backdrop_path: item.backdropPath || null,
      vote_average: item.voteAverage || 0,
      genre_ids: item.genreIds || [],
      title: item.title,
      release_date: item.releaseDate || undefined,
      imdb_id: item.imdbId || undefined,
      content_rating: item.contentRating || undefined,
      popularity: item.popularity || undefined,
      rotten_tomatoes: item.rottenTomatoes
        ? {
            critics_score: item.rottenTomatoes.criticsScore || undefined,
            audience_score: item.rottenTomatoes.audienceScore || undefined,
          }
        : undefined,
    };
  } else {
    // ListTVShowItem - use type assertion since TypeScript doesn't narrow union
    // types properly through __typename checks
    const tvItem = item as Extract<GraphQLListItem, { __typename?: 'ListTVShowItem' }>;
    return {
      id: tvItem.id,
      media_type: 'tv',
      list_position: tvItem.listPosition,
      request_status: tvItem.requestStatus || undefined,
      request_id: undefined,
      overview: tvItem.overview || '',
      poster_path: tvItem.posterPath || null,
      backdrop_path: tvItem.backdropPath || null,
      vote_average: tvItem.voteAverage || 0,
      genre_ids: tvItem.genreIds || [],
      name: tvItem.name,
      first_air_date: tvItem.firstAirDate || undefined,
      number_of_seasons: tvItem.numberOfSeasons || undefined,
      number_of_episodes: tvItem.numberOfEpisodes || undefined,
      content_rating: tvItem.contentRating || undefined,
      popularity: tvItem.popularity || undefined,
    };
  }
}

/** Transform GraphQL curated list to snake_case format */
function transformCuratedList(list: GraphQLCuratedList): CuratedListDetails {
  return {
    id: Number(list.id),
    name: list.name,
    description: list.description || null,
    category: list.category,
    media_type: transformMediaType(list.mediaType),
    movie_count: list.movieCount,
    tv_count: list.tvCount,
    item_count: list.itemCount,
    last_synced: list.lastSyncedAt || null,
    is_pinned: list.isPinned,
  };
}

// ============================================
// Hook Implementation
// ============================================

export const useListItems = ({
  listId,
  initialPage = 1,
  perPage = 20,
}: UseListItemsProps): UseListItemsReturn => {
  const [list, setList] = useState<CuratedListDetails | null>(null);
  const [items, setItems] = useState<ListItem[]>([]);
  const [pagination, setPagination] = useState<ListPagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(initialPage);

  // ----------------------------------------
  // Fetch List Details
  // ----------------------------------------

  const fetchListDetailsGraphQL = useCallback(async (): Promise<CuratedListDetails> => {
    const response = await sdk.GetCuratedList({ id: String(listId) });
    if (!response.curatedList) {
      throw new Error('List not found');
    }
    return transformCuratedList(response.curatedList);
  }, [listId]);

  const fetchListDetailsREST = useCallback(async (): Promise<CuratedListDetails> => {
    const data = await api.getList(listId);
    return {
      id: data.id,
      name: data.name,
      description: data.description || null,
      category: data.category,
      media_type: data.media_type || 'movie',
      movie_count: data.movie_count || 0,
      tv_count: data.tv_count || 0,
      item_count: data.item_count || 0,
      last_synced: data.last_synced || null,
      is_pinned: data.is_pinned || false,
    };
  }, [listId]);

  const fetchListDetails = useCallback(async () => {
    try {
      let listData: CuratedListDetails;
      try {
        listData = await fetchListDetailsGraphQL();
      } catch (graphqlError) {
        console.warn('[useListItems] GraphQL list fetch failed, falling back to REST:', graphqlError);
        listData = await fetchListDetailsREST();
      }
      setList(listData);
    } catch (err) {
      console.error('[useListItems] Failed to fetch list details:', err);
      setError('Failed to load list details');
    }
  }, [fetchListDetailsGraphQL, fetchListDetailsREST]);

  // ----------------------------------------
  // Fetch List Items
  // ----------------------------------------

  const fetchItemsGraphQL = useCallback(
    async (page: number): Promise<{ items: ListItem[]; pagination: ListPagination }> => {
      const response = await sdk.GetListItems({
        listId: String(listId),
        options: { page, perPage },
      });

      const transformedItems = response.listItems.items.map(transformListItem);
      const paginationData = response.listItems.pagination;

      return {
        items: transformedItems,
        pagination: {
          page: paginationData.page,
          per_page: paginationData.perPage,
          total_count: paginationData.totalCount,
          total_pages: paginationData.totalPages,
          has_next: paginationData.hasNext,
          has_prev: paginationData.hasPrev,
        },
      };
    },
    [listId, perPage]
  );

  const fetchItemsREST = useCallback(
    async (page: number): Promise<{ items: ListItem[]; pagination: ListPagination }> => {
      // REST API signature: getListItems(listId, page, refresh)
      // perPage is controlled at backend level
      const response = await api.getListItems(listId, page);

      // REST API returns 'items' or 'movies' for backward compatibility
      const rawItems = response.items || response.movies || [];

      return {
        items: rawItems,
        pagination: response.pagination,
      };
    },
    [listId]
  );

  const fetchItems = useCallback(
    async (page: number) => {
      setItemsLoading(true);

      try {
        let result: { items: ListItem[]; pagination: ListPagination };
        try {
          result = await fetchItemsGraphQL(page);
        } catch (graphqlError) {
          console.warn('[useListItems] GraphQL items fetch failed, falling back to REST:', graphqlError);
          result = await fetchItemsREST(page);
        }

        // Append items for infinite scroll or replace for new page. We dedup
        // by ${media_type}-${id} on append because the backend's refill-on-
        // shortage paging can re-deliver rows across adjacent pages during a
        // TMDB hiccup (see listItemsResolver.ts). Without this filter the
        // user sees the same movie/show card rendered twice.
        if (page === 1) {
          setItems(result.items);
        } else {
          setItems((prev) => {
            const seen = new Set(prev.map((it) => `${it.media_type}-${it.id}`));
            const fresh = result.items.filter(
              (it) => !seen.has(`${it.media_type}-${it.id}`)
            );
            return fresh.length === result.items.length
              ? [...prev, ...result.items]
              : [...prev, ...fresh];
          });
        }

        setPagination(result.pagination);
        setCurrentPage(page);
      } catch (err) {
        console.error('[useListItems] Failed to fetch list items:', err);
        setError('Failed to load list items');
      } finally {
        setItemsLoading(false);
        setLoading(false);
      }
    },
    [fetchItemsGraphQL, fetchItemsREST]
  );

  // ----------------------------------------
  // Initial Load
  // ----------------------------------------

  useEffect(() => {
    if (listId) {
      setLoading(true);
      setError(null);
      fetchListDetails();
      fetchItems(initialPage);
    }
  }, [listId, initialPage, fetchListDetails, fetchItems]);

  // ----------------------------------------
  // Full Refresh (REST-only, bypasses GraphQL)
  // ----------------------------------------

  const refresh = useCallback(async () => {
    try {
      const [listData, itemsResult] = await Promise.all([
        fetchListDetailsREST(),
        fetchItemsREST(1),
      ]);
      setList(listData);
      setItems(itemsResult.items);
      setPagination(itemsResult.pagination);
      setCurrentPage(1);
    } catch (err) {
      console.error('[useListItems] Refresh failed:', err);
    }
  }, [fetchListDetailsREST, fetchItemsREST]);

  return {
    list,
    items,
    pagination,
    loading,
    itemsLoading,
    error,
    fetchItems,
    fetchListDetails,
    refresh,
    currentPage,
  };
};
