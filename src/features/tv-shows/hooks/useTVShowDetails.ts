import { useState, useEffect, useCallback, useMemo } from 'react';
import * as Sentry from '@sentry/react';
import { TVShow, CastMember, Season, Episode, CreatedByPerson } from '../../../shared/types';
import { sdk } from '../../../shared/graphql';
import { apiClient } from '../../../shared/utils/apiClient';

/**
 * Extended TVShow interface for detail pages.
 * Adds additional fields returned by GraphQL that may not be in the base type.
 */
export interface TVShowDetails extends TVShow {
  /** TV show type (e.g., "Scripted", "Documentary") */
  type?: string;
  /** Whether the show is still in production */
  in_production?: boolean;
  /** Whether this show is blocked from requests (admin feature) */
  isBlocked?: boolean;
}

export interface UseTVShowDetailsProps {
  tvShowId?: number;
  initialTVShow?: TVShow;
}

export interface UseTVShowDetailsReturn {
  tvShowDetails: TVShowDetails | null;
  cast: CastMember[];
  loading: boolean;
  error: string | null;
  tvShow: TVShow | null;
  fetchTVShowDetails: () => Promise<void>;
}

export const useTVShowDetails = ({
  tvShowId,
  initialTVShow,
}: UseTVShowDetailsProps): UseTVShowDetailsReturn => {
  const [tvShowDetails, setTVShowDetails] = useState<TVShowDetails | null>(null);
  const [cast, setCast] = useState<CastMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Get TV show from initial data or fetched details
  const tvShow: TVShow | null = initialTVShow || tvShowDetails;

  /**
   * Fetch TV show details via GraphQL
   */
  const fetchViaGraphQL = useCallback(
    async (id: number): Promise<{ tvShowDetails: TVShowDetails; cast: CastMember[] }> => {
      const response = await sdk.GetTVShowDetails({ tvShowId: id });
      const show = response.tvShow;
      if (!show) {
        throw new Error('TV Show not found');
      }

      // Transform GraphQL response to match existing TVShowDetails interface
      const castMembers: CastMember[] =
        show.credits?.cast?.map((c) => ({
          id: c.id,
          name: c.name,
          character: c.character || '',
          profile_path: c.profilePath || null,
          order: c.order || 0,
        })) || [];

      // Transform creators to CreatedByPerson format
      const createdBy: CreatedByPerson[] =
        show.creators?.map((c) => ({
          id: c.id,
          name: c.name,
          profile_path: c.profilePath || null,
        })) || [];

      // Transform seasons from GraphQL
      const seasons: Season[] =
        show.seasons?.map((s) => ({
          id: s.id,
          name: s.name,
          overview: s.overview || '',
          poster_path: s.posterPath || null,
          season_number: s.seasonNumber,
          episode_count: s.episodeCount || 0,
          air_date: s.airDate || '',
          vote_average: s.voteAverage || 0,
          episodes: [], // Episodes are fetched separately when expanding a season
        })) || [];

      // Transform networks
      const networks =
        show.networks?.map((n) => ({
          id: n.id,
          name: n.name,
          logo_path: n.logoPath || null,
          origin_country: n.originCountry || '',
        })) || [];

      // Transform next/last episode to air to full Episode format
      const nextEpisode: Episode | null = show.nextEpisodeToAir
        ? {
            id: show.nextEpisodeToAir.id,
            name: show.nextEpisodeToAir.name,
            overview: '', // Not provided by GraphQL for next/last episode
            vote_average: 0,
            vote_count: 0,
            air_date: show.nextEpisodeToAir.airDate || '',
            episode_number: show.nextEpisodeToAir.episodeNumber,
            season_number: show.nextEpisodeToAir.seasonNumber,
            still_path: null,
            runtime: null,
          }
        : null;

      const lastEpisode: Episode | null = show.lastEpisodeToAir
        ? {
            id: show.lastEpisodeToAir.id,
            name: show.lastEpisodeToAir.name,
            overview: '',
            vote_average: 0,
            vote_count: 0,
            air_date: show.lastEpisodeToAir.airDate || '',
            episode_number: show.lastEpisodeToAir.episodeNumber,
            season_number: show.lastEpisodeToAir.seasonNumber,
            still_path: null,
            runtime: null,
          }
        : null;

      const details: TVShowDetails = {
        id: show.id,
        name: show.name,
        overview: show.overview || '',
        poster_path: show.posterPath || null,
        backdrop_path: show.backdropPath || null,
        first_air_date: show.firstAirDate || '',
        last_air_date: show.lastAirDate || undefined,
        vote_average: show.voteAverage || 0,
        genre_ids: show.genres?.map((g) => g.id) || [],
        genres: show.genres?.map((g) => ({ id: g.id, name: g.name })),
        number_of_seasons: show.numberOfSeasons || 0,
        number_of_episodes: show.numberOfEpisodes || 0,
        episode_run_time: show.episodeRunTime || [],
        status: show.status || '',
        type: show.type || '',
        in_production: show.inProduction || false,
        origin_country: show.originCountry || [],
        tagline: show.tagline || '',
        imdb_id: show.imdbId || undefined,
        content_rating: show.contentRating || undefined,
        popularity: show.popularity || undefined,
        seasons,
        networks,
        // Use created_by for full creator info with IDs
        created_by: createdBy,
        // Also populate creator array with just names for compatibility
        creator: show.creatorNames || createdBy.map((c) => c.name),
        cast: castMembers,
        // Plex data from GraphQL
        isAvailableOnPlex: show.plex?.isAvailable,
        isManualOverride: show.plex?.isManualOverride,
        backgroundSquare: show.plex?.backgroundSquare || undefined,
        clearLogo: show.plex?.clearLogo || undefined,
        // Blocked status
        isBlocked: show.isBlocked || false,
        // Next/Last episode to air as full Episode objects
        next_episode_to_air: nextEpisode,
        last_episode_to_air: lastEpisode,
      };

      return { tvShowDetails: details, cast: castMembers };
    },
    []
  );

  /**
   * Fetch TV show details via REST API (fallback method)
   * Used when GraphQL fails to ensure graceful degradation
   */
  const fetchViaREST = useCallback(
    async (id: number): Promise<{ tvShowDetails: TVShowDetails; cast: CastMember[] }> => {
      // The enrichTVShow endpoint returns a fully enriched TVShow with all optional fields populated
      // Cast to 'unknown' first then to the enriched type to access all properties
      const response = await apiClient.enrichTVShow(id) as unknown as {
        id: number;
        name: string;
        overview: string;
        poster_path: string | null;
        backdrop_path?: string | null;
        first_air_date: string;
        last_air_date?: string;
        vote_average: number;
        genre_ids: number[];
        genres?: { id: number; name: string }[];
        number_of_seasons?: number;
        number_of_episodes?: number;
        episode_run_time?: number[];
        status?: string;
        origin_country?: string[];
        tagline?: string;
        imdb_id?: string;
        content_rating?: string;
        popularity?: number;
        seasons?: Season[];
        networks?: { id: number; name: string; logo_path: string | null; origin_country?: string }[];
        created_by?: CreatedByPerson[];
        creator?: string[];
        cast?: CastMember[];
        isAvailableOnPlex?: boolean;
        isManualOverride?: boolean;
        backgroundSquare?: string | null;
        clearLogo?: string | null;
        next_episode_to_air?: Episode | null;
        last_episode_to_air?: Episode | null;
      };

      const castMembers: CastMember[] = response.cast || [];
      const createdBy: CreatedByPerson[] = response.created_by || [];

      const details: TVShowDetails = {
        id: response.id,
        name: response.name,
        overview: response.overview || '',
        poster_path: response.poster_path,
        backdrop_path: response.backdrop_path || null,
        first_air_date: response.first_air_date || '',
        last_air_date: response.last_air_date,
        vote_average: response.vote_average || 0,
        genre_ids: response.genre_ids || [],
        genres: response.genres,
        number_of_seasons: response.number_of_seasons || 0,
        number_of_episodes: response.number_of_episodes || 0,
        episode_run_time: response.episode_run_time || [],
        status: response.status || '',
        type: '',
        in_production: false,
        origin_country: response.origin_country || [],
        tagline: response.tagline || '',
        imdb_id: response.imdb_id,
        content_rating: response.content_rating,
        popularity: response.popularity,
        seasons: response.seasons || [],
        // Map networks to ensure origin_country is always a string
        networks: response.networks?.map((n) => ({
          id: n.id,
          name: n.name,
          logo_path: n.logo_path,
          origin_country: n.origin_country || '',
        })) || [],
        created_by: createdBy,
        creator: response.creator || createdBy.map((c) => c.name),
        cast: castMembers,
        isAvailableOnPlex: response.isAvailableOnPlex,
        isManualOverride: response.isManualOverride,
        backgroundSquare: response.backgroundSquare,
        clearLogo: response.clearLogo,
        next_episode_to_air: response.next_episode_to_air || null,
        last_episode_to_air: response.last_episode_to_air || null,
      };

      return { tvShowDetails: details, cast: castMembers };
    },
    []
  );

  const fetchTVShowDetails = useCallback(async () => {
    if (!tvShowId) return;

    setLoading(true);
    setError(null);

    try {
      // Try GraphQL first (primary method)
      const result = await fetchViaGraphQL(tvShowId);
      setCast(result.cast);
      setTVShowDetails(result.tvShowDetails);
    } catch (graphqlErr) {
      // Log GraphQL failure to Sentry for monitoring during migration
      console.warn('[useTVShowDetails] GraphQL failed, attempting REST fallback:', graphqlErr);
      Sentry.captureException(graphqlErr, {
        tags: {
          component: 'useTVShowDetails',
          method: 'graphql',
          fallback: 'rest',
        },
        extra: {
          tvShowId,
          errorMessage: graphqlErr instanceof Error ? graphqlErr.message : 'Unknown error',
        },
      });

      try {
        // Fallback to REST API
        const result = await fetchViaREST(tvShowId);
        setCast(result.cast);
        setTVShowDetails(result.tvShowDetails);
        console.info('[useTVShowDetails] REST fallback successful for TV show:', tvShowId);
      } catch (restErr) {
        console.error('Failed to fetch TV show details via both GraphQL and REST:', restErr);

        // Log REST failure too - both methods failed
        Sentry.captureException(restErr, {
          tags: {
            component: 'useTVShowDetails',
            method: 'rest',
            fallback: 'none',
          },
          extra: {
            tvShowId,
            graphqlError: graphqlErr instanceof Error ? graphqlErr.message : 'Unknown GraphQL error',
            restError: restErr instanceof Error ? restErr.message : 'Unknown REST error',
          },
        });

        // Fallback to basic TV show data if available from initial
        if (initialTVShow) {
          setTVShowDetails({
            ...initialTVShow,
            type: '',
            in_production: false,
          } as TVShowDetails);
        } else {
          setError('Failed to load TV show details');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [tvShowId, initialTVShow, fetchViaGraphQL, fetchViaREST]);

  useEffect(() => {
    if (tvShowId) {
      fetchTVShowDetails();
    }
  }, [tvShowId, fetchTVShowDetails]);

  // Memoize the return value to prevent unnecessary re-renders
  return useMemo(
    () => ({
      tvShowDetails,
      cast,
      loading,
      error,
      tvShow,
      fetchTVShowDetails,
    }),
    [tvShowDetails, cast, loading, error, tvShow, fetchTVShowDetails]
  );
};
