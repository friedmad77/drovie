import { useState, useEffect, useCallback, useMemo } from 'react';
import * as Sentry from '@sentry/react';
import { Movie, Genre, CastMember } from '../../../shared/types';
import { useCachedEnrichment } from './useCachedEnrichment';
import { sdk } from '../../../shared/graphql';
import { apiClient } from '../../../shared/utils/apiClient';

/** Director information with ID for navigation */
export interface DirectorInfo {
  id: number;
  name: string;
  profile_path: string | null;
}

export interface MovieDetails extends Movie {
  runtime: number;
  genres: Genre[];
  director: string;
  /** Full director info with ID for person navigation */
  directorInfo?: DirectorInfo;
  cast: CastMember[];
  tagline: string;
  backdrop_path: string | null;
  /** Whether this movie is blocked from requests (admin feature) */
  isBlocked?: boolean;
}

export interface UseMovieDetailsProps {
  movieId?: number;
  initialMovie?: Movie;
}

export interface UseMovieDetailsReturn {
  movieDetails: MovieDetails | null;
  cast: CastMember[];
  loading: boolean;
  error: string | null;
  movie: Movie | null;
  enrichedMovie: Movie;
  isEnriched: boolean;
  elementRef: React.RefObject<HTMLDivElement>;
  fetchMovieDetails: () => Promise<void>;
}

export const useMovieDetails = ({ 
  movieId, 
  initialMovie 
}: UseMovieDetailsProps): UseMovieDetailsReturn => {
  const [movieDetails, setMovieDetails] = useState<MovieDetails | null>(null);
  const [cast, setCast] = useState<CastMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Get movie from initial data or fetched details
  const movie = initialMovie || movieDetails;

  // Use global cache for enriched movie data with proper fallback
  const movieForEnrichment = useMemo(() => {
    // If movie exists and has required fields, use it
    if (movie && movie.id && typeof movie.id === 'number' && movie.id > 0) {
      return movie;
    }
    
    // Return safe fallback object
    return {
      id: movieId || 0,
      title: movie?.title || 'Unknown Movie',
      overview: movie?.overview || '',
      poster_path: movie?.poster_path || null,
      release_date: movie?.release_date || '',
      vote_average: movie?.vote_average || 0,
      genre_ids: movie?.genre_ids || []
    };
  }, [movie, movieId]);

  // Use immediate enrichment for movie detail pages (no need to wait for IntersectionObserver)
  const { enrichedMovie: hookEnrichedMovie, isEnriched: hookIsEnriched, elementRef: hookElementRef } = useCachedEnrichment(movieForEnrichment, { immediate: true });

  // Only use enriched data if we have a real movie, fallback to default movie object
  const enrichedMovie = movie ? hookEnrichedMovie : movieForEnrichment;

  /**
   * Fetch movie details via GraphQL (primary method)
   * Returns MovieDetails in the format expected by components
   */
  const fetchViaGraphQL = useCallback(async (id: number): Promise<{ movieDetails: MovieDetails; cast: CastMember[] }> => {
    const response = await sdk.GetMovieDetails({ movieId: id });
    const movie = response.movie;
    if (!movie) {
      throw new Error('Movie not found');
    }

    // Transform GraphQL response to match existing MovieDetails interface
    const castMembers: CastMember[] = movie.credits?.cast?.map((c) => ({
      id: c.id,
      name: c.name,
      character: c.character,
      profile_path: c.profilePath || null,
      order: c.order || 0,
    })) || [];

    const directorInfo = movie.director ? {
      id: movie.director.id,
      name: movie.director.name,
      profile_path: movie.director.profilePath || null,
    } : undefined;

    const details: MovieDetails = {
      id: movie.id,
      title: movie.title,
      overview: movie.overview || '',
      poster_path: movie.posterPath || null,
      backdrop_path: movie.backdropPath || null,
      release_date: movie.releaseDate || '',
      vote_average: movie.voteAverage || 0,
      genre_ids: [],
      runtime: movie.runtime || 0,
      genres: movie.genres?.map((g) => ({ id: g.id, name: g.name })) || [],
      director: movie.director?.name || 'Unknown',
      directorInfo,
      cast: castMembers,
      tagline: movie.tagline || '',
      imdb_id: movie.imdbId || undefined,
      content_rating: movie.contentRating || undefined,
      popularity: movie.popularity || undefined,
      // Plex data from GraphQL
      isAvailableOnPlex: movie.plex?.isAvailable,
      isManualOverride: movie.plex?.isManualOverride,
      backgroundSquare: movie.plex?.backgroundSquare || undefined,
      clearLogo: movie.plex?.clearLogo || undefined,
      // Rotten Tomatoes from GraphQL
      rotten_tomatoes: movie.rottenTomatoes ? {
        critics_score: movie.rottenTomatoes.criticsScore || undefined,
        audience_score: movie.rottenTomatoes.audienceScore || undefined,
      } : undefined,
      production_companies: movie.productionCompanies?.map((c) => ({
        id: c.id,
        name: c.name,
        logo_path: c.logoPath || null,
        origin_country: c.originCountry || '',
      })),
      watch_providers: movie.watchProviders?.map((p) => ({
        id: p.id,
        name: p.name,
        logo_path: p.logoPath || null,
      })),
      // Blocked status from GraphQL (admin feature)
      isBlocked: movie.isBlocked || false,
    };

    return { movieDetails: details, cast: castMembers };
  }, []);

  /**
   * Fetch movie details via REST API (fallback method)
   * Used when GraphQL fails to ensure graceful degradation
   */
  const fetchViaREST = useCallback(async (id: number): Promise<{ movieDetails: MovieDetails; cast: CastMember[] }> => {
    const response = await apiClient.enrichMovie(id);

    const castMembers: CastMember[] = response.cast || [];

    const details: MovieDetails = {
      id: response.id,
      title: response.title,
      overview: response.overview || '',
      poster_path: response.poster_path,
      backdrop_path: response.backdrop_path,
      release_date: response.release_date || '',
      vote_average: response.vote_average || 0,
      genre_ids: response.genre_ids || [],
      runtime: response.runtime || 0,
      genres: response.genres || [],
      director: response.director || 'Unknown',
      cast: castMembers,
      tagline: response.tagline || '',
      imdb_id: response.imdb_id,
      content_rating: response.content_rating,
      isAvailableOnPlex: response.isAvailableOnPlex,
      isManualOverride: response.isManualOverride,
      rotten_tomatoes: response.rotten_tomatoes,
      // Map production_companies to include origin_country (required by ProductionCompany type)
      // REST API doesn't return origin_country, so we default to empty string
      production_companies: response.production_companies?.map((c) => ({
        id: c.id,
        name: c.name,
        logo_path: c.logo_path,
        origin_country: '',
      })),
    };

    return { movieDetails: details, cast: castMembers };
  }, []);

  const fetchMovieDetails = useCallback(async () => {
    if (!movieId) return;

    setLoading(true);
    setError(null);

    try {
      // Try GraphQL first (primary method)
      const result = await fetchViaGraphQL(movieId);
      setCast(result.cast);
      setMovieDetails(result.movieDetails);
    } catch (graphqlErr) {
      // Log GraphQL failure to Sentry for monitoring during migration
      console.warn('[useMovieDetails] GraphQL failed, attempting REST fallback:', graphqlErr);
      Sentry.captureException(graphqlErr, {
        tags: {
          component: 'useMovieDetails',
          method: 'graphql',
          fallback: 'rest',
        },
        extra: {
          movieId,
          errorMessage: graphqlErr instanceof Error ? graphqlErr.message : 'Unknown error',
        },
      });

      try {
        // Fallback to REST API
        const result = await fetchViaREST(movieId);
        setCast(result.cast);
        setMovieDetails(result.movieDetails);
        console.info('[useMovieDetails] REST fallback successful for movie:', movieId);
      } catch (restErr) {
        console.error('Failed to fetch movie details via both GraphQL and REST:', restErr);

        // Log REST failure too - both methods failed
        Sentry.captureException(restErr, {
          tags: {
            component: 'useMovieDetails',
            method: 'rest',
            fallback: 'none',
          },
          extra: {
            movieId,
            graphqlError: graphqlErr instanceof Error ? graphqlErr.message : 'Unknown GraphQL error',
            restError: restErr instanceof Error ? restErr.message : 'Unknown REST error',
          },
        });

        // Fallback to basic movie data if available from initial
        if (initialMovie) {
          setMovieDetails({
            ...initialMovie,
            runtime: 0,
            genres: [],
            director: 'Unknown',
            cast: [],
            tagline: '',
            backdrop_path: null,
          } as MovieDetails);
        } else {
          setError('Failed to load movie details');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [movieId, initialMovie, fetchViaGraphQL, fetchViaREST]);

  useEffect(() => {
    if (movieId) {
      fetchMovieDetails();
    }
  }, [movieId, fetchMovieDetails]);

  return {
    movieDetails,
    cast,
    loading,
    error,
    movie,
    enrichedMovie,
    isEnriched: hookIsEnriched,
    elementRef: hookElementRef,
    fetchMovieDetails
  };
};