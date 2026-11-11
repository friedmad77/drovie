/**
 * List GraphQL Operations
 * Phase 4: Lists / Browse / Discover consolidation
 *
 * These operations provide queries for curated lists and list items,
 * enabling efficient composed reads for browse/discover pages.
 */

import { gql } from '../../../shared/graphql';

// =============================================================================
// Fragments - Reusable field selections
// =============================================================================

/**
 * Core curated list fields for list summaries
 */
export const CURATED_LIST_FIELDS = gql`
  fragment CuratedListFields on CuratedList {
    id
    name
    description
    category
    mediaType
    sourceType
    traktSlug
    tmdbListId
    isActive
    isPinned
    pinnedAt
    sortOrder
    itemCount
    movieCount
    tvCount
    syncIntervalHours
    nextSyncAt
    lastSyncedAt
    createdAt
    updatedAt
    sampleItems {
      tmdbId
      mediaType
      title
      posterPath
    }
  }
`;

/**
 * List summary fields (lighter weight, for list-of-lists views)
 */
export const LIST_SUMMARY_FIELDS = gql`
  fragment ListSummaryFields on ListSummary {
    id
    name
    description
    category
    mediaType
    isPinned
    position
    itemCount
    movieCount
    tvCount
    sampleItems {
      tmdbId
      mediaType
      title
      posterPath
    }
  }
`;

/**
 * Movie item fields for list items
 * Note: __typename is required for union type resolution on the frontend
 */
export const LIST_MOVIE_ITEM_FIELDS = gql`
  fragment ListMovieItemFields on ListMovieItem {
    __typename
    id
    title
    overview
    posterPath
    backdropPath
    releaseDate
    year
    voteAverage
    popularity
    genreIds
    imdbId
    contentRating
    rottenTomatoes {
      criticsScore
      audienceScore
    }
    listPosition
    requestStatus
    requestId
  }
`;

/**
 * TV show item fields for list items
 * Note: __typename is required for union type resolution on the frontend
 */
export const LIST_TV_SHOW_ITEM_FIELDS = gql`
  fragment ListTVShowItemFields on ListTVShowItem {
    __typename
    id
    name
    overview
    posterPath
    backdropPath
    firstAirDate
    year
    voteAverage
    popularity
    genreIds
    numberOfSeasons
    numberOfEpisodes
    contentRating
    listPosition
    requestStatus
    requestedEpisodeCount
  }
`;

// =============================================================================
// Queries
// =============================================================================

/**
 * Get all curated lists with optional filtering
 */
export const GET_CURATED_LISTS = gql`
  ${CURATED_LIST_FIELDS}
  query GetCuratedLists(
    $filter: CuratedListFilter
    $pagination: PaginationInput
    $sort: CuratedListSortInput
    $includeInactive: Boolean
  ) {
    curatedLists(
      filter: $filter
      pagination: $pagination
      sort: $sort
      includeInactive: $includeInactive
    ) {
      nodes {
        ...CuratedListFields
      }
      totalCount
      hasMore
    }
  }
`;

/**
 * Get pinned lists for homepage sections
 */
export const GET_PINNED_LISTS = gql`
  ${CURATED_LIST_FIELDS}
  query GetPinnedLists {
    pinnedLists {
      ...CuratedListFields
    }
  }
`;

/**
 * Get a single curated list by ID
 */
export const GET_CURATED_LIST = gql`
  ${CURATED_LIST_FIELDS}
  query GetCuratedList($id: ID!) {
    curatedList(id: $id) {
      ...CuratedListFields
    }
  }
`;

/**
 * Get items in a curated list (paginated, with full TMDB data)
 */
export const GET_LIST_ITEMS = gql`
  ${LIST_MOVIE_ITEM_FIELDS}
  ${LIST_TV_SHOW_ITEM_FIELDS}
  query GetListItems($listId: ID!, $options: ListItemsInput) {
    listItems(listId: $listId, options: $options) {
      items {
        ... on ListMovieItem {
          ...ListMovieItemFields
        }
        ... on ListTVShowItem {
          ...ListTVShowItemFields
        }
      }
      pagination {
        page
        perPage
        totalCount
        totalPages
        hasNext
        hasPrev
      }
    }
  }
`;

/**
 * Get lists containing a specific media item
 */
export const GET_LISTS_CONTAINING_MEDIA = gql`
  ${LIST_SUMMARY_FIELDS}
  query GetListsContainingMedia($tmdbId: Int!, $mediaType: MediaType!) {
    listsContainingMedia(tmdbId: $tmdbId, mediaType: $mediaType) {
      ...ListSummaryFields
    }
  }
`;
