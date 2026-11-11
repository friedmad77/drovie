/**
 * Request GraphQL Operations
 * Phase 3: Core CRUD for movie and TV show requests
 *
 * These operations provide queries and mutations for the request system,
 * replacing REST endpoints with a unified GraphQL interface.
 */

import { gql } from '../../../shared/graphql';

// =============================================================================
// Fragments - Reusable field selections
// =============================================================================

/**
 * Core movie request fields used across all request queries
 */
export const MOVIE_REQUEST_FIELDS = gql`
  fragment MovieRequestFields on MovieRequest {
    id
    movie {
      tmdbId
      title
      overview
      posterPath
      backdropPath
      releaseDate
      year
      voteAverage
      genreIds
      imdbId
      contentRating
      popularity
      rottenTomatoes {
        criticsScore
        audienceScore
      }
    }
    requestedBy {
      id
      username
    }
    requestedAt
    status
    notes
    rejectionReason
    putioTransfer {
      id
      status
      progress
      speed
      eta
      addedAt
      completedAt
    }
    torrentAvailability {
      count
      bestQuality
      bestSeeders
      healthScore
      lastChecked
    }
    isScreener
    notificationSent
    notificationSentAt
    archivedAt
  }
`;

/**
 * Core TV episode request fields
 */
export const TV_EPISODE_REQUEST_FIELDS = gql`
  fragment TVEpisodeRequestFields on TVEpisodeRequest {
    id
    tvShow {
      id
      tmdbId
      name
      overview
      posterPath
      backdropPath
      firstAirDate
      voteAverage
      genreIds
      numberOfSeasons
      numberOfEpisodes
      imdbId
      contentRating
    }
    seasonNumber
    episodeNumber
    episodeTitle
    episodeAirDate
    requestedBy {
      id
      username
    }
    requestedAt
    status
    notes
    rejectionReason
    putioTransfer {
      id
      status
      progress
      speed
      eta
      addedAt
      completedAt
    }
    torrentAvailability {
      count
      bestQuality
      bestSeeders
      healthScore
      lastChecked
    }
    notificationSent
    notificationSentAt
    archivedAt
  }
`;

/**
 * TV show request (aggregated) fields
 */
export const TV_SHOW_REQUEST_FIELDS = gql`
  fragment TVShowRequestFields on TVShowRequest {
    id
    tvShow {
      id
      tmdbId
      name
      overview
      posterPath
      backdropPath
      firstAirDate
      voteAverage
      genreIds
      numberOfSeasons
      numberOfEpisodes
      imdbId
      contentRating
    }
    requestedBy {
      id
      username
    }
    requestedAt
    status
    notes
    availableAt
    requestedSeasons
    requestedEpisodes
    episodeCount
    episodes {
      id
      seasonNumber
      episodeNumber
      episodeTitle
      status
    }
  }
`;

// =============================================================================
// Movie Request Queries
// =============================================================================

/**
 * Get paginated movie requests with optional filtering and sorting
 */
export const GET_MOVIE_REQUESTS = gql`
  query GetMovieRequests(
    $filter: MovieRequestFilter
    $pagination: PaginationInput
    $sort: RequestSortInput
  ) {
    movieRequests(filter: $filter, pagination: $pagination, sort: $sort) {
      nodes {
        ...MovieRequestFields
      }
      totalCount
      hasMore
    }
  }
  ${MOVIE_REQUEST_FIELDS}
`;

/**
 * Get a single movie request by ID
 */
export const GET_MOVIE_REQUEST = gql`
  query GetMovieRequest($id: ID!) {
    movieRequest(id: $id) {
      ...MovieRequestFields
    }
  }
  ${MOVIE_REQUEST_FIELDS}
`;

/**
 * Get movie requests for a specific user
 */
export const GET_USER_MOVIE_REQUESTS = gql`
  query GetUserMovieRequests($username: String!) {
    userMovieRequests(username: $username) {
      ...MovieRequestFields
    }
  }
  ${MOVIE_REQUEST_FIELDS}
`;

/**
 * Get movies currently being downloaded
 */
export const GET_DOWNLOADING_MOVIES = gql`
  query GetDownloadingMovies {
    downloadingMovies {
      ...MovieRequestFields
    }
  }
  ${MOVIE_REQUEST_FIELDS}
`;

/**
 * Get request statistics for the current user
 */
export const GET_MOVIE_REQUEST_STATS = gql`
  query GetMovieRequestStats {
    movieRequestStats {
      statusBreakdown {
        status
        count
      }
      topGenres {
        genreId
        genreName
        count
      }
      monthlyRequests {
        month
        count
      }
      totalRequests
    }
  }
`;

// =============================================================================
// TV Show Request Queries
// =============================================================================

/**
 * Get paginated TV show requests (aggregated by show)
 */
export const GET_TV_SHOW_REQUESTS = gql`
  query GetTVShowRequests(
    $filter: TVShowRequestFilter
    $pagination: PaginationInput
    $sort: RequestSortInput
  ) {
    tvShowRequests(filter: $filter, pagination: $pagination, sort: $sort) {
      nodes {
        ...TVShowRequestFields
      }
      totalCount
      hasMore
    }
  }
  ${TV_SHOW_REQUEST_FIELDS}
`;

/**
 * Get individual TV episode requests
 */
export const GET_TV_EPISODE_REQUESTS = gql`
  query GetTVEpisodeRequests(
    $filter: TVShowRequestFilter
    $pagination: PaginationInput
  ) {
    tvEpisodeRequests(filter: $filter, pagination: $pagination) {
      nodes {
        ...TVEpisodeRequestFields
      }
      totalCount
      hasMore
    }
  }
  ${TV_EPISODE_REQUEST_FIELDS}
`;

/**
 * Get a single TV show request by ID
 */
export const GET_TV_SHOW_REQUEST = gql`
  query GetTVShowRequest($id: ID!) {
    tvShowRequest(id: $id) {
      ...TVShowRequestFields
    }
  }
  ${TV_SHOW_REQUEST_FIELDS}
`;

/**
 * Get TV episodes currently being downloaded
 */
export const GET_DOWNLOADING_EPISODES = gql`
  query GetDownloadingEpisodes {
    downloadingEpisodes {
      ...TVEpisodeRequestFields
    }
  }
  ${TV_EPISODE_REQUEST_FIELDS}
`;

// =============================================================================
// Movie Request Mutations
// =============================================================================

/**
 * Create a new movie request
 */
export const CREATE_MOVIE_REQUEST = gql`
  mutation CreateMovieRequest($input: CreateMovieRequestInput!) {
    createMovieRequest(input: $input) {
      request {
        ...MovieRequestFields
      }
      availabilityChecked
    }
  }
  ${MOVIE_REQUEST_FIELDS}
`;

/**
 * Update a movie request's status
 */
export const UPDATE_MOVIE_REQUEST_STATUS = gql`
  mutation UpdateMovieRequestStatus($id: ID!, $input: UpdateRequestStatusInput!) {
    updateMovieRequestStatus(id: $id, input: $input) {
      ...MovieRequestFields
    }
  }
  ${MOVIE_REQUEST_FIELDS}
`;

/**
 * Update a movie request's notes
 */
export const UPDATE_MOVIE_REQUEST_NOTES = gql`
  mutation UpdateMovieRequestNotes($id: ID!, $notes: String!) {
    updateMovieRequestNotes(id: $id, notes: $notes) {
      message
      success
    }
  }
`;

/**
 * Delete a movie request (admin only)
 */
export const DELETE_MOVIE_REQUEST = gql`
  mutation DeleteMovieRequest($id: ID!) {
    deleteMovieRequest(id: $id) {
      message
      success
      deletedId
    }
  }
`;

/**
 * Start downloading a movie via Put.io (admin only)
 */
export const START_MOVIE_DOWNLOAD = gql`
  mutation StartMovieDownload($id: ID!, $input: StartDownloadInput!) {
    startMovieDownload(id: $id, input: $input) {
      message
      transfer {
        id
        status
        progress
      }
    }
  }
`;

// =============================================================================
// TV Show Request Mutations
// =============================================================================

/**
 * Create a new TV show request with episodes
 */
export const CREATE_TV_SHOW_REQUEST = gql`
  mutation CreateTVShowRequest($input: CreateTVShowRequestInput!) {
    createTVShowRequest(input: $input) {
      request {
        ...TVShowRequestFields
      }
      episodeCount
    }
  }
  ${TV_SHOW_REQUEST_FIELDS}
`;

/**
 * Update all episodes of a TV show request's status (admin only)
 */
export const UPDATE_TV_SHOW_REQUEST_STATUS = gql`
  mutation UpdateTVShowRequestStatus($id: ID!, $input: UpdateRequestStatusInput!) {
    updateTVShowRequestStatus(id: $id, input: $input) {
      ...TVShowRequestFields
    }
  }
  ${TV_SHOW_REQUEST_FIELDS}
`;

/**
 * Update a TV show request's notes
 */
export const UPDATE_TV_SHOW_REQUEST_NOTES = gql`
  mutation UpdateTVShowRequestNotes($id: ID!, $notes: String!) {
    updateTVShowRequestNotes(id: $id, notes: $notes) {
      message
      success
    }
  }
`;

/**
 * Delete all episodes for a TV show request
 */
export const DELETE_TV_SHOW_REQUEST = gql`
  mutation DeleteTVShowRequest($id: ID!) {
    deleteTVShowRequest(id: $id) {
      message
      success
      deletedId
    }
  }
`;

/**
 * Delete a single episode request
 */
export const DELETE_TV_EPISODE_REQUEST = gql`
  mutation DeleteTVEpisodeRequest($id: ID!) {
    deleteTVEpisodeRequest(id: $id) {
      message
      success
      deletedId
    }
  }
`;

/**
 * Start downloading a TV episode via Put.io (admin only)
 */
export const START_TV_EPISODE_DOWNLOAD = gql`
  mutation StartTVEpisodeDownload($id: ID!, $input: StartDownloadInput!) {
    startTVEpisodeDownload(id: $id, input: $input) {
      message
      transfer {
        id
        status
        progress
      }
    }
  }
`;
