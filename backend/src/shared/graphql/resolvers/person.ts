/**
 * Person GraphQL Resolvers
 * Phase 5: Person/Credits GraphQL Migration
 *
 * Provides GraphQL resolvers for person data (actors, directors, crew),
 * their credits, and images. Uses personCacheService for efficient caching.
 */

import { tmdbGet } from '../../tmdb/tmdbClient';
import { GraphQLContext } from '../context';
import personCacheService, {
  PersonDetails,
  PersonIncludeType,
  CombinedCredits,
  PersonCredit,
} from '../../../features/movies/services/personCacheService';
import configHelper from '../../utils/configHelper';
import settingsService from '../../../features/admin/services/settingsService';
import { createServiceLogger } from '../../../utils/logger';
import plexSearchService from '../../../features/plex/services/plexSearchService';
import { getQualityPopularPeople } from '../../../features/movies/services/popularPeopleService';
import { pool } from '../../database/db';

const logger = createServiceLogger('GraphQL:Person');


// ============================================================================
// Type Definitions for Internal Use
// ============================================================================

interface PersonParent extends PersonDetails {
  // camelCase properties for GraphQL schema
  profilePath?: string | null;
  knownForDepartment?: string;
  placeOfBirth?: string;
  alsoKnownAs?: string[];
  imdbId?: string;
  // Internal data for sub-resolvers
  _rawCredits?: CombinedCredits;
}

interface PersonSearchResultTMDB {
  id: number;
  name: string;
  profile_path: string | null;
  known_for_department: string;
  known_for: Array<{
    id: number;
    title?: string;
    name?: string;
    media_type: 'movie' | 'tv';
    poster_path?: string | null;
    backdrop_path?: string | null;
    release_date?: string;
    first_air_date?: string;
    vote_average?: number;
    popularity?: number;
  }>;
  popularity?: number;
  gender?: number;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Map PersonInclude enum values to service types
 */
function mapIncludeToService(includes: string[]): PersonIncludeType[] {
  const mapping: Record<string, PersonIncludeType> = {
    BIO: 'bio',
    CREDITS: 'credits',
    IMAGES: 'images',
  };
  return includes
    .map((i) => mapping[i])
    .filter((i): i is PersonIncludeType => i !== undefined);
}

/**
 * Transform PersonDetails to GraphQL response format (camelCase)
 */
function transformPersonToGraphQL(person: PersonDetails): PersonParent {
  return {
    // Transform snake_case to camelCase for GraphQL schema
    id: person.id,
    name: person.name,
    profilePath: person.profile_path,
    knownForDepartment: person.known_for_department,
    biography: person.biography,
    birthday: person.birthday,
    deathday: person.deathday,
    placeOfBirth: person.place_of_birth,
    popularity: person.popularity,
    gender: person.gender,
    alsoKnownAs: person.also_known_as,
    imdbId: person.imdb_id,
    // Pass through for field resolvers
    combined_credits: person.combined_credits,
    known_for: person.known_for,
    images: person.images,
    // Store raw credits for sub-resolvers
    _rawCredits: person.combined_credits,
  };
}

/**
 * Transform PersonCredit to GraphQL format (camelCase)
 */
function transformCreditToGraphQL(
  credit: PersonCredit & { original_first_air_date?: string }
): Record<string, unknown> {
  return {
    id: credit.id,
    title: credit.title,
    name: credit.name,
    mediaType: credit.media_type?.toLowerCase() || 'movie',
    character: credit.character,
    job: credit.job,
    department: credit.department,
    posterPath: credit.poster_path,
    backdropPath: credit.backdrop_path,
    releaseDate: credit.release_date,
    firstAirDate: credit.first_air_date,
    originalFirstAirDate: credit.original_first_air_date,
    voteAverage: credit.vote_average,
    voteCount: credit.vote_count,
    popularity: credit.popularity,
    episodeCount: credit.episode_count,
    creditId: credit.credit_id,
    order: credit.order,
  };
}

/**
 * Check Plex availability for a movie or TV show credit
 */
async function checkPlexAvailability(
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  title: string,
  year: string | null
): Promise<{ isAvailableOnPlex: boolean; requestStatus: string | null }> {
  try {
    let isAvailableOnPlex = false;
    let requestStatus: string | null = null;

    if (mediaType === 'movie') {
      // Check for movie availability
      const plexCheck = await pool.query(
        'SELECT is_available FROM plex_availability WHERE tmdb_id = $1',
        [tmdbId]
      );

      if (plexCheck.rows.length > 0) {
        isAvailableOnPlex = plexCheck.rows[0].is_available;
      } else {
        isAvailableOnPlex = await plexSearchService.isMovieAvailable(title, year ?? undefined, tmdbId);
      }

      // Check for request status
      const requestCheck = await pool.query(
        `SELECT status FROM requests
         WHERE tmdb_id = $1 AND archived_at IS NULL
         AND (content_type IS NULL OR content_type = 'movie')
         ORDER BY requested_at DESC LIMIT 1`,
        [tmdbId]
      );
      if (requestCheck.rows.length > 0) {
        requestStatus = requestCheck.rows[0].status;
      }
    } else {
      // Check for TV availability in tv_show_cache
      const tvCheck = await pool.query(
        'SELECT is_available_on_plex FROM tv_show_cache WHERE tmdb_id = $1',
        [tmdbId]
      );
      if (tvCheck.rows.length > 0) {
        isAvailableOnPlex = tvCheck.rows[0].is_available_on_plex;
      }

      // Check for TV request status (episode requests on the unified `requests`
      // table; show metadata on `tv_shows` via show_id)
      const tvRequestCheck = await pool.query(
        `SELECT r.status FROM requests r
         JOIN tv_shows ts ON ts.id = r.show_id
         WHERE ts.tmdb_id = $1 AND r.archived_at IS NULL AND r.content_type = 'episode'
         ORDER BY r.requested_at DESC LIMIT 1`,
        [tmdbId]
      );
      if (tvRequestCheck.rows.length > 0) {
        requestStatus = tvRequestCheck.rows[0].status;
      }
    }

    return { isAvailableOnPlex, requestStatus };
  } catch (error) {
    logger.debug(`Failed to check Plex availability for ${mediaType} ${tmdbId}:`, error);
    return { isAvailableOnPlex: false, requestStatus: null };
  }
}

// ============================================================================
// Query Resolvers
// ============================================================================

export const personQueryResolvers = {
  /**
   * Get detailed information about a person
   * Aggregates bio, credits, and images based on options
   */
  person: async (
    _parent: unknown,
    args: { id: number; options?: { include?: string[]; forceRefresh?: boolean } },
    context: GraphQLContext
  ): Promise<PersonParent | null> => {
    context.requireAuth();
    const { id, options } = args;

    try {
      // Map include options
      const include = options?.include
        ? mapIncludeToService(options.include)
        : ['bio', 'credits', 'images'] as PersonIncludeType[];

      const person = await personCacheService.getOrFetchPerson(id, {
        include,
        forceRefresh: options?.forceRefresh,
      });

      if (!person) {
        return null;
      }

      return transformPersonToGraphQL(person);
    } catch (error) {
      logger.error(`Failed to fetch person ${id}:`, error);
      throw new Error('Failed to fetch person details');
    }
  },

  /**
   * Get enriched credits with TV air date corrections
   * This is useful for accurate filmography sorting
   */
  personEnrichedCredits: async (
    _parent: unknown,
    args: { personId: number; options?: { birthYear?: number } },
    context: GraphQLContext
  ): Promise<{ cast: unknown[]; crew: unknown[] } | null> => {
    context.requireAuth();
    const { personId, options } = args;

    try {
      const credits = await personCacheService.getEnrichedCredits(
        personId,
        options?.birthYear
      );

      if (!credits) {
        return null;
      }

      return {
        cast: credits.cast.map(transformCreditToGraphQL),
        crew: credits.crew.map(transformCreditToGraphQL),
      };
    } catch (error) {
      logger.error(`Failed to get enriched credits for person ${personId}:`, error);
      throw new Error('Failed to fetch enriched credits');
    }
  },

  /**
   * Search for people by name
   */
  searchPeople: async (
    _parent: unknown,
    args: { query: string; page?: number },
    context: GraphQLContext
  ): Promise<{
    results: unknown[];
    page: number;
    totalResults: number;
    totalPages: number;
  }> => {
    context.requireAuth();
    const { query, page = 1 } = args;

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      throw new Error('TMDB API key not configured');
    }

    try {
      // Get adult content filtering setting
      const filterAdultContent = await settingsService.shouldFilterAdultContent();

      const response = await tmdbGet(`/search/person`, {
        params: {
          api_key: TMDB_API_KEY,
          query,
          include_adult: !filterAdultContent,
          language: 'en-US',
          page,
        },
        timeout: 10000,
      });

      return {
        results: response.data.results.map((person: PersonSearchResultTMDB) => ({
          id: person.id,
          name: person.name,
          profilePath: person.profile_path,
          knownForDepartment: person.known_for_department || 'Acting',
          knownFor: (person.known_for || []).map((work) => ({
            id: work.id,
            title: work.title,
            name: work.name,
            mediaType: work.media_type?.toLowerCase() || 'movie',
            posterPath: work.poster_path,
            backdropPath: work.backdrop_path,
            releaseDate: work.release_date,
            firstAirDate: work.first_air_date,
            voteAverage: work.vote_average,
            popularity: work.popularity,
          })),
          popularity: person.popularity,
          gender: person.gender,
        })),
        page: response.data.page,
        totalResults: response.data.total_results,
        totalPages: response.data.total_pages,
      };
    } catch (error) {
      logger.error('Person search failed:', error);
      throw new Error('Failed to search people');
    }
  },

  /**
   * Get popular people (for Discover page)
   */
  popularPeople: async (
    _parent: unknown,
    args: { page?: number; forceRefresh?: boolean },
    context: GraphQLContext
  ): Promise<unknown[]> => {
    context.requireAuth();
    const { page = 1, forceRefresh = false } = args;

    try {
      // Quality filtering, paging, and caching live in the shared service so
      // this resolver and the REST route (search.ts) stay consistent.
      const people = await getQualityPopularPeople({ page, forceRefresh });

      // Map the canonical shape to the GraphQL PersonSearchResult (camelCase).
      return people.map((p) => ({
        id: p.id,
        name: p.name,
        profilePath: p.profile_path,
        knownForDepartment: p.known_for_department,
        knownFor: (p.known_for || []).map((work) => ({
          id: work.id,
          title: work.title,
          name: work.name,
          mediaType: work.media_type,
          posterPath: work.poster_path,
        })),
        popularity: p.popularity,
        gender: p.gender,
      }));
    } catch (error) {
      logger.error('Failed to fetch popular people:', error);
      throw new Error('Failed to fetch popular people');
    }
  },
};

// ============================================================================
// Field Resolvers (Sub-resolvers)
// ============================================================================

export const personFieldResolvers = {
  Person: {
    /**
     * Resolve combined credits with camelCase field names
     */
    combinedCredits: async (parent: PersonParent): Promise<{ cast: unknown[]; crew: unknown[] } | null> => {
      const credits = parent._rawCredits || parent.combined_credits;
      if (!credits) return null;

      return {
        cast: credits.cast.map(transformCreditToGraphQL),
        crew: credits.crew.map(transformCreditToGraphQL),
      };
    },

    /**
     * Resolve known_for with camelCase field names
     */
    knownFor: async (parent: PersonParent): Promise<unknown[] | null> => {
      if (!parent.known_for) return null;

      return parent.known_for.map(transformCreditToGraphQL);
    },

    /**
     * Resolve the authenticated user's most recent explicit like/dislike mark
     * for this person. Returns 'like', 'dislike', or null. Lets a person-detail
     * view skip the separate /api/taste/explicit-marks prime.
     */
    userSignal: async (
      parent: PersonParent,
      _args: unknown,
      context: GraphQLContext
    ): Promise<string | null> => {
      if (!context.user) return null;
      try {
        const result = await pool.query<{ kind: string }>(
          `SELECT kind FROM taste_signals
           WHERE user_id = $1 AND tmdb_id = $2
             AND media_type = 'person' AND source = 'explicit'
             AND kind IN ('like', 'dislike')
           ORDER BY occurred_at DESC
           LIMIT 1`,
          [context.user.id, parent.id]
        );
        return result.rows[0]?.kind ?? null;
      } catch (error) {
        logger.debug(`Failed to resolve userSignal for person ${parent.id}:`, error);
        return null;
      }
    },

    /**
     * Resolve images with camelCase field names
     */
    images: async (parent: PersonParent): Promise<{ profiles: unknown[] } | null> => {
      if (!parent.images) return null;

      return {
        profiles: parent.images.profiles.map((img) => ({
          filePath: img.file_path,
          aspectRatio: img.aspect_ratio,
          height: img.height,
          width: img.width,
          voteAverage: img.vote_average,
          voteCount: img.vote_count,
        })),
      };
    },
  },

  PersonCredit: {
    /**
     * Resolve Plex availability and request status for a credit
     * This is an expensive operation, so it's only resolved when requested
     */
    isAvailableOnPlex: async (parent: Record<string, unknown>): Promise<boolean> => {
      const mediaType = ((parent.mediaType as string) || 'MOVIE').toLowerCase() as 'movie' | 'tv';
      const tmdbId = parent.id as number;
      const title = (parent.title || parent.name || '') as string;
      const releaseDate = (parent.releaseDate || parent.firstAirDate || '') as string;
      const year = releaseDate ? releaseDate.substring(0, 4) : null;

      const { isAvailableOnPlex } = await checkPlexAvailability(tmdbId, mediaType, title, year);
      return isAvailableOnPlex;
    },

    requestStatus: async (parent: Record<string, unknown>): Promise<string | null> => {
      const mediaType = ((parent.mediaType as string) || 'MOVIE').toLowerCase() as 'movie' | 'tv';
      const tmdbId = parent.id as number;
      const title = (parent.title || parent.name || '') as string;
      const releaseDate = (parent.releaseDate || parent.firstAirDate || '') as string;
      const year = releaseDate ? releaseDate.substring(0, 4) : null;

      const { requestStatus } = await checkPlexAvailability(tmdbId, mediaType, title, year);
      return requestStatus;
    },
  },
};

// ============================================================================
// Export Combined Resolvers
// ============================================================================

export const personResolvers = {
  Query: personQueryResolvers,
  ...personFieldResolvers,
};
