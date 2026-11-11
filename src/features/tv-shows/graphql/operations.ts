/**
 * TV Show GraphQL Operations
 * Phase 2: Composed TV Show Detail Queries
 *
 * These operations fetch all TV show data in a single request,
 * replacing multiple REST calls with a unified GraphQL query.
 */

import { gql } from '../../../shared/graphql';

/**
 * Get complete TV show details for the TV show detail page.
 * Fetches TMDB data, seasons, Plex availability, and request status in one request.
 */
export const GET_TV_SHOW_DETAILS = gql`
  query GetTVShowDetails($tvShowId: Int!) {
    tvShow(id: $tvShowId) {
      id
      name
      overview
      posterPath
      backdropPath
      firstAirDate
      lastAirDate
      voteAverage
      genres {
        id
        name
      }
      tagline
      imdbId
      popularity
      contentRating
      numberOfSeasons
      numberOfEpisodes
      episodeRunTime
      status
      type
      inProduction
      originCountry
      networks {
        id
        name
        logoPath
        originCountry
      }
      creators {
        id
        name
        profilePath
      }
      creatorNames
      seasons {
        id
        name
        overview
        posterPath
        seasonNumber
        episodeCount
        airDate
        voteAverage
      }
      nextEpisodeToAir {
        id
        name
        airDate
        episodeNumber
        seasonNumber
      }
      lastEpisodeToAir {
        id
        name
        airDate
        episodeNumber
        seasonNumber
      }
      credits {
        cast {
          id
          name
          character
          profilePath
          order
          episodeCount
        }
      }
      plex {
        isAvailable
        isManualOverride
        backgroundSquare
        clearLogo
      }
      userRequests {
        id
        seasonNumber
        episodeNumber
        status
        requestedAt
      }
      isBlocked
    }
  }
`;

/**
 * Get season details with episodes.
 * Called when user expands a season on the TV show detail page.
 */
export const GET_TV_SHOW_SEASON = gql`
  query GetTVShowSeason($tvShowId: Int!, $seasonNumber: Int!) {
    tvShowSeason(tvShowId: $tvShowId, seasonNumber: $seasonNumber) {
      id
      name
      overview
      posterPath
      seasonNumber
      episodeCount
      airDate
      voteAverage
      episodes {
        id
        name
        overview
        voteAverage
        airDate
        episodeNumber
        seasonNumber
        stillPath
        runtime
        isAvailableOnPlex
        watchStatus {
          isWatched
          progressPercent
        }
      }
    }
  }
`;

/**
 * Lightweight TV show query for search results and lists.
 */
export const GET_TV_SHOW_BASIC = gql`
  query GetTVShowBasic($tvShowId: Int!) {
    tvShow(id: $tvShowId) {
      id
      name
      overview
      posterPath
      backdropPath
      firstAirDate
      voteAverage
      genres {
        id
        name
      }
      numberOfSeasons
      status
      contentRating
      plex {
        isAvailable
        backgroundSquare
        clearLogo
      }
    }
  }
`;

/**
 * Search for TV shows by title.
 */
export const SEARCH_TV_SHOWS = gql`
  query SearchTVShows($query: String!, $page: Int) {
    searchTVShows(query: $query, page: $page) {
      results {
        id
        name
        overview
        posterPath
        backdropPath
        firstAirDate
        voteAverage
        popularity
      }
      totalResults
      totalPages
      page
    }
  }
`;

/**
 * Get TV shows related to a specific show.
 */
export const GET_RELATED_TV_SHOWS = gql`
  query GetRelatedTVShows($tvShowId: Int!) {
    relatedTVShows(tvShowId: $tvShowId) {
      id
      name
      overview
      posterPath
      backdropPath
      firstAirDate
      voteAverage
      popularity
    }
  }
`;
