/**
 * Movie GraphQL Operations
 * Phase 2: Composed Movie Detail Queries
 *
 * These operations fetch all movie data in a single request,
 * replacing multiple REST calls with a unified GraphQL query.
 */

import { gql } from '../../../shared/graphql';

/**
 * Get complete movie details for the movie detail page.
 * Fetches TMDB data, credits, Plex availability, ratings, and request status in one request.
 */
export const GET_MOVIE_DETAILS = gql`
  query GetMovieDetails($movieId: Int!) {
    movie(id: $movieId) {
      id
      title
      overview
      posterPath
      backdropPath
      releaseDate
      voteAverage
      genres {
        id
        name
      }
      runtime
      tagline
      imdbId
      popularity
      contentRating
      productionCompanies {
        id
        name
        logoPath
        originCountry
      }
      watchProviders {
        id
        name
        logoPath
      }
      credits {
        cast {
          id
          name
          character
          profilePath
          order
        }
        crew {
          id
          name
          job
          department
          profilePath
        }
      }
      director {
        id
        name
        profilePath
      }
      plex {
        isAvailable
        isManualOverride
        backgroundSquare
        clearLogo
        watchStatus {
          isWatched
          progressPercent
          lastViewedAt
        }
      }
      rottenTomatoes {
        criticsScore
        audienceScore
      }
      userRequest {
        id
        status
        requestedAt
        notes
      }
      isBlocked
    }
  }
`;

/**
 * Lightweight movie query for search results and lists.
 * Doesn't fetch credits, ratings, or request status for performance.
 */
export const GET_MOVIE_BASIC = gql`
  query GetMovieBasic($movieId: Int!) {
    movie(id: $movieId) {
      id
      title
      overview
      posterPath
      backdropPath
      releaseDate
      voteAverage
      genres {
        id
        name
      }
      runtime
      tagline
      imdbId
      popularity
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
 * Search for movies by title.
 */
export const SEARCH_MOVIES = gql`
  query SearchMovies($query: String!, $page: Int) {
    searchMovies(query: $query, page: $page) {
      results {
        id
        title
        overview
        posterPath
        backdropPath
        releaseDate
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
 * Get movies related to a specific movie.
 */
export const GET_RELATED_MOVIES = gql`
  query GetRelatedMovies($movieId: Int!) {
    relatedMovies(movieId: $movieId) {
      id
      title
      overview
      posterPath
      backdropPath
      releaseDate
      voteAverage
      popularity
    }
  }
`;
