/**
 * usePersonDetails Hook
 * Phase 5: Person/Credits GraphQL Migration
 *
 * Provides GraphQL-first data fetching for person details
 * with REST API fallback for resilience.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { sdk, PersonInclude } from '../../../shared/graphql';
import { api } from '../../../shared/utils/api';
import { PersonDetails, PersonCredit, PersonCredits, PersonImages } from '../../../shared/types';
import type { GetPersonDetailsQuery } from '../../../shared/graphql/generated';

// ============================================
// Types
// ============================================

export interface UsePersonDetailsOptions {
  personId?: number;
  initialPerson?: Partial<PersonDetails>;
  include?: ('bio' | 'credits' | 'images')[];
}

export interface UsePersonDetailsResult {
  person: PersonDetails | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

// ============================================
// GraphQL Response Transformers
// ============================================

type GraphQLPerson = NonNullable<GetPersonDetailsQuery['person']>;
type GraphQLCredit = NonNullable<GraphQLPerson['combinedCredits']>['cast'][number];
type GraphQLImage = NonNullable<GraphQLPerson['images']>['profiles'][number];

/**
 * Transform GraphQL credit to snake_case format for component compatibility
 */
function transformCredit(credit: GraphQLCredit): PersonCredit {
  return {
    id: credit.id,
    title: credit.title ?? undefined,
    name: credit.name ?? undefined,
    media_type: (credit.mediaType?.toLowerCase() || 'movie') as 'movie' | 'tv',
    character: credit.character ?? undefined,
    job: credit.job ?? undefined,
    department: credit.department ?? undefined,
    poster_path: credit.posterPath ?? null,
    backdrop_path: credit.backdropPath ?? undefined,
    release_date: credit.releaseDate ?? undefined,
    first_air_date: credit.firstAirDate ?? undefined,
    // Include original first air date for enriched credits
    original_first_air_date: credit.originalFirstAirDate ?? undefined,
    vote_average: credit.voteAverage ?? undefined,
    vote_count: credit.voteCount ?? undefined,
    popularity: credit.popularity ?? undefined,
    episode_count: credit.episodeCount ?? undefined,
    credit_id: credit.creditId ?? undefined,
    order: credit.order ?? undefined,
    // Plex availability (is_available_on_plex / request_status) is deliberately
    // absent here: PERSON_CREDIT_FIELDS does not select isAvailableOnPlex or
    // requestStatus, because resolving them costs a database query per credit.
    // PersonFilmography layers both in instead: availability for the visible
    // credits via useFilmographyPlexAvailability, and request status from the
    // already-loaded RequestContext / UnifiedTVShowContext.
  };
}

/**
 * Transform GraphQL person response to snake_case PersonDetails format
 */
function transformPersonToDetails(person: GraphQLPerson): PersonDetails {
  // Transform combined credits
  let combined_credits: PersonCredits | undefined;
  if (person.combinedCredits) {
    combined_credits = {
      cast: person.combinedCredits.cast.map(transformCredit),
      crew: person.combinedCredits.crew.map(transformCredit),
    };
  }

  // Transform known_for
  let known_for: PersonCredit[] | undefined;
  if (person.knownFor) {
    known_for = person.knownFor.map(transformCredit);
  }

  // Transform images
  let images: PersonImages | undefined;
  if (person.images) {
    images = {
      profiles: person.images.profiles.map((img: GraphQLImage) => ({
        file_path: img.filePath,
        aspect_ratio: img.aspectRatio ?? undefined,
        height: img.height ?? undefined,
        width: img.width ?? undefined,
        vote_average: img.voteAverage ?? undefined,
        vote_count: img.voteCount ?? undefined,
      })),
    };
  }

  return {
    id: person.id,
    name: person.name,
    profile_path: person.profilePath ?? null,
    known_for_department: person.knownForDepartment ?? undefined,
    biography: person.biography ?? undefined,
    birthday: person.birthday ?? undefined,
    deathday: person.deathday ?? undefined,
    place_of_birth: person.placeOfBirth ?? undefined,
    popularity: person.popularity ?? undefined,
    gender: person.gender ?? undefined,
    also_known_as: person.alsoKnownAs ?? undefined,
    imdb_id: person.imdbId ?? undefined,
    combined_credits,
    known_for,
    images,
  };
}

/**
 * Map include options to GraphQL enum values
 */
function mapIncludeToGraphQL(include: ('bio' | 'credits' | 'images')[]): PersonInclude[] {
  const mapping: Record<string, PersonInclude> = {
    bio: 'BIO' as PersonInclude,
    credits: 'CREDITS' as PersonInclude,
    images: 'IMAGES' as PersonInclude,
  };
  return include.map((i) => mapping[i]).filter(Boolean);
}

// ============================================
// Hook Implementation
// ============================================

export const usePersonDetails = ({
  personId,
  initialPerson,
  include = ['bio', 'credits', 'images'],
}: UsePersonDetailsOptions): UsePersonDetailsResult => {
  const [person, setPerson] = useState<PersonDetails | null>(
    initialPerson as PersonDetails || null
  );
  const [loading, setLoading] = useState<boolean>(!initialPerson);
  const [error, setError] = useState<string | null>(null);
  const fetchedRef = useRef<number | null>(null);

  // ----------------------------------------
  // GraphQL Fetch
  // ----------------------------------------

  const fetchPersonGraphQL = useCallback(async (id: number): Promise<PersonDetails | null> => {
    const graphqlInclude = mapIncludeToGraphQL(include);
    const response = await sdk.GetPersonDetails({
      personId: id,
      include: graphqlInclude,
    });

    if (!response.person) {
      return null;
    }

    return transformPersonToDetails(response.person);
  }, [include]);

  // ----------------------------------------
  // REST Fallback Fetch
  // ----------------------------------------

  const fetchPersonREST = useCallback(async (id: number): Promise<PersonDetails> => {
    return api.getPerson(id, include);
  }, [include]);

  // ----------------------------------------
  // Main Fetch Logic
  // ----------------------------------------

  const fetchPersonDetails = useCallback(async () => {
    if (!personId) return;

    // Prevent duplicate fetches
    if (fetchedRef.current === personId) return;
    fetchedRef.current = personId;

    setLoading(true);
    setError(null);

    try {
      let personData: PersonDetails | null;

      // Try GraphQL first
      try {
        personData = await fetchPersonGraphQL(personId);
      } catch (graphqlError) {
        console.warn('[usePersonDetails] GraphQL fetch failed, falling back to REST:', graphqlError);
        personData = await fetchPersonREST(personId);
      }

      setPerson(personData);
    } catch (err) {
      console.error('Error fetching person details:', err);
      setError(err instanceof Error ? err.message : 'Failed to load person details');
    } finally {
      setLoading(false);
    }
  }, [personId, fetchPersonGraphQL, fetchPersonREST]);

  const refetch = useCallback(async () => {
    fetchedRef.current = null; // Reset to allow refetch
    await fetchPersonDetails();
  }, [fetchPersonDetails]);

  useEffect(() => {
    if (personId && !initialPerson) {
      fetchPersonDetails();
    } else if (initialPerson && personId) {
      // If we have initial data but need full details, fetch in background
      fetchPersonDetails();
    }
  }, [personId, initialPerson, fetchPersonDetails]);

  return {
    person,
    loading,
    error,
    refetch,
  };
};
