/**
 * Person GraphQL Operations
 * Phase 5: Person/Credits GraphQL Migration
 *
 * These operations provide queries for person data (actors, directors, crew),
 * their credits, and images. Replaces multiple REST calls with unified queries.
 */

import { gql } from '../../../shared/graphql';

// =============================================================================
// Fragments - Reusable field selections
// =============================================================================

/**
 * Core person fields for basic person info
 */
export const PERSON_CORE_FIELDS = gql`
  fragment PersonCoreFields on Person {
    id
    name
    profilePath
    knownForDepartment
    popularity
    gender
  }
`;

/**
 * Person biography fields (extended info)
 */
export const PERSON_BIO_FIELDS = gql`
  fragment PersonBioFields on Person {
    biography
    birthday
    deathday
    placeOfBirth
    alsoKnownAs
    imdbId
  }
`;

/**
 * Person credit fields for filmography entries
 */
export const PERSON_CREDIT_FIELDS = gql`
  fragment PersonCreditFields on PersonCredit {
    id
    title
    name
    mediaType
    character
    job
    department
    posterPath
    backdropPath
    releaseDate
    firstAirDate
    originalFirstAirDate
    voteAverage
    voteCount
    popularity
    episodeCount
    creditId
    order
    # Note: isAvailableOnPlex and requestStatus are NOT included here
    # because they trigger expensive per-credit database queries.
    # The frontend uses useFilmographyPlexAvailability hook instead,
    # which fetches availability only for displayed credits (30 at a time).
  }
`;

/**
 * Person image fields
 */
export const PERSON_IMAGE_FIELDS = gql`
  fragment PersonImageFields on PersonImage {
    filePath
    aspectRatio
    height
    width
    voteAverage
    voteCount
  }
`;

// =============================================================================
// Queries
// =============================================================================

/**
 * Get complete person details for the person detail page.
 * Fetches bio, credits, and images in one request.
 */
export const GET_PERSON_DETAILS = gql`
  ${PERSON_CORE_FIELDS}
  ${PERSON_BIO_FIELDS}
  ${PERSON_CREDIT_FIELDS}
  ${PERSON_IMAGE_FIELDS}
  query GetPersonDetails($personId: Int!, $include: [PersonInclude!]) {
    person(id: $personId, options: { include: $include }) {
      ...PersonCoreFields
      ...PersonBioFields
      combinedCredits {
        cast {
          ...PersonCreditFields
        }
        crew {
          ...PersonCreditFields
        }
      }
      knownFor {
        ...PersonCreditFields
      }
      images {
        profiles {
          ...PersonImageFields
        }
      }
    }
  }
`;

/**
 * Get basic person info without credits or images (for cards, search results)
 */
export const GET_PERSON_BASIC = gql`
  ${PERSON_CORE_FIELDS}
  query GetPersonBasic($personId: Int!) {
    person(id: $personId, options: { include: [BIO] }) {
      ...PersonCoreFields
      biography
    }
  }
`;

/**
 * Get enriched credits with TV air date corrections.
 * Use this for accurate filmography sorting by date.
 */
export const GET_PERSON_ENRICHED_CREDITS = gql`
  ${PERSON_CREDIT_FIELDS}
  query GetPersonEnrichedCredits($personId: Int!, $birthYear: Int) {
    personEnrichedCredits(personId: $personId, options: { birthYear: $birthYear }) {
      cast {
        ...PersonCreditFields
      }
      crew {
        ...PersonCreditFields
      }
    }
  }
`;

/**
 * Search for people by name
 */
export const SEARCH_PEOPLE = gql`
  query SearchPeople($query: String!, $page: Int) {
    searchPeople(query: $query, page: $page) {
      results {
        id
        name
        profilePath
        knownForDepartment
        knownFor {
          id
          title
          name
          mediaType
          posterPath
        }
        popularity
        gender
      }
      page
      totalResults
      totalPages
    }
  }
`;

/**
 * Get popular people (for Discover page)
 */
export const GET_POPULAR_PEOPLE = gql`
  query GetPopularPeople($page: Int, $forceRefresh: Boolean) {
    popularPeople(page: $page, forceRefresh: $forceRefresh) {
      id
      name
      profilePath
      knownForDepartment
      knownFor {
        id
        title
        name
        mediaType
        posterPath
      }
      popularity
      gender
    }
  }
`;
