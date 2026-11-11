import React, { createContext, useContext, useReducer, useCallback, useEffect, ReactNode, useRef } from 'react';
import { TVShowRequest, TVShow } from '../../../shared/types';
import api from '../../../shared/utils/apiClient';
import { useAuth } from '../../authentication/AuthContext';
import { useSettings } from '../../../shared/contexts/SettingsContext';
import { tvShowCache } from '../../../shared/services/hierarchicalCache';
import { EventBus } from '../../../shared/events/EventBus';
import {
  sdk,
  GetTvShowRequestsQuery,
  RequestStatus,
} from '../../../shared/graphql';

// ============================================================================
// GraphQL Response Transformers
// ============================================================================

/**
 * Map GraphQL RequestStatus enum to legacy TV show status string
 * Note: TVShowRequest status doesn't include 'pending', maps to 'wanted' instead
 */
export function mapGraphQLStatusToLegacy(status: RequestStatus): TVShowRequest['status'] {
  const statusMap: Record<RequestStatus, TVShowRequest['status']> = {
    [RequestStatus.Wanted]: 'wanted',
    [RequestStatus.Acquiring]: 'acquiring',
    [RequestStatus.Available]: 'available',
    [RequestStatus.Rejected]: 'rejected',
    [RequestStatus.Pending]: 'wanted', // TV shows use 'wanted' instead of 'pending'
  };
  return statusMap[status] || 'wanted';
}

/**
 * Map legacy TV show status string to GraphQL RequestStatus enum
 */
function mapLegacyStatusToGraphQL(status: TVShowRequest['status']): RequestStatus {
  const statusMap: Record<string, RequestStatus> = {
    'wanted': RequestStatus.Wanted,
    'acquiring': RequestStatus.Acquiring,
    'available': RequestStatus.Available,
    'rejected': RequestStatus.Rejected,
    'downloaded': RequestStatus.Available, // 'downloaded' maps to 'available'
  };
  return statusMap[status] || RequestStatus.Wanted;
}

/**
 * Transform a GraphQL TVShowRequest to the legacy TVShowRequest format
 */
export function transformGraphQLTVShowRequest(
  gqlRequest: GetTvShowRequestsQuery['tvShowRequests']['nodes'][0]
): TVShowRequest {
  return {
    id: gqlRequest.id,
    tvshow: {
      id: gqlRequest.tvShow.tmdbId,
      name: gqlRequest.tvShow.name,
      overview: gqlRequest.tvShow.overview || '',
      poster_path: gqlRequest.tvShow.posterPath || null,
      backdrop_path: gqlRequest.tvShow.backdropPath || null,
      first_air_date: gqlRequest.tvShow.firstAirDate || '',
      vote_average: gqlRequest.tvShow.voteAverage || 0,
      genre_ids: gqlRequest.tvShow.genreIds || [],
      number_of_seasons: gqlRequest.tvShow.numberOfSeasons || undefined,
      number_of_episodes: gqlRequest.tvShow.numberOfEpisodes || undefined,
      imdb_id: gqlRequest.tvShow.imdbId || undefined,
      content_rating: gqlRequest.tvShow.contentRating || undefined,
    },
    requestedBy: gqlRequest.requestedBy.username,
    requestedAt: new Date(gqlRequest.requestedAt),
    status: mapGraphQLStatusToLegacy(gqlRequest.status),
    requestedSeasons: gqlRequest.requestedSeasons || undefined,
    requestedEpisodes: gqlRequest.requestedEpisodes || {},
    notes: gqlRequest.notes || undefined,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    availableAt: (gqlRequest as { availableAt?: string | null }).availableAt ? new Date((gqlRequest as { availableAt?: string | null }).availableAt as string) : undefined,
  };
}

// ============================================================================
// Types and Interfaces
// ============================================================================

interface UnifiedTVShowState {
  // Request data - normalized by ID
  requests: Map<string, TVShowRequest>;

  // Enriched show data (cache) - normalized by show ID
  enrichedShows: Map<number, TVShow>;

  // Episode-level request tracking
  episodeRequests: Map<string, Set<string>>; // showId-seasonNum-episodeNum -> requestIds

  // Streaming, trending, and recently added caches
  streamingTVShows: TVShow[] | null;
  trendingTVShows: TVShow[] | null;
  recentlyAddedPlexTVShows: TVShow[] | null;

  // Related TV shows cache - Map<showId, TVShow[]>
  relatedTVShows: Map<number, TVShow[]>;

  // Loading states
  loadingStates: {
    requests: boolean;
    enrichment: Map<number, boolean>;
    streaming: boolean;
    recentlyAdded: boolean;
  };

  // Error states
  errors: {
    requests: string | null;
    enrichment: Map<number, string>;
    streaming: string | null;
    recentlyAdded: string | null;
  };

  // Enrichment promises to prevent duplicate calls
  enrichmentPromises: Map<number, Promise<TVShow>>;
  
  // Related TV shows promises to prevent duplicate calls
  relatedTVShowsPromises: Map<number, Promise<TVShow[]>>;
}

type TVShowAction =
  // Request actions
  | { type: 'SET_REQUESTS'; payload: TVShowRequest[] }
  | { type: 'ADD_REQUEST'; payload: TVShowRequest }
  | { type: 'UPDATE_REQUEST_STATUS'; payload: { id: string; status: TVShowRequest['status'] } }
  | { type: 'DELETE_REQUEST'; payload: string }
  | { type: 'REMOVE_EPISODE_FROM_REQUEST'; payload: { requestId: string; seasonNumber: number; episodeNumber: number } }

  // Enrichment actions
  | { type: 'SET_ENRICHED_SHOW'; payload: TVShow }
  | { type: 'SET_ENRICHMENT_PROMISE'; payload: { showId: number; promise: Promise<TVShow> } }
  | { type: 'CLEAR_ENRICHMENT_PROMISE'; payload: number }

  // Cache actions
  | { type: 'SET_STREAMING_TV_SHOWS'; payload: TVShow[] }
  | { type: 'SET_TRENDING_TV_SHOWS'; payload: TVShow[] }
  | { type: 'SET_RECENTLY_ADDED_TV_SHOWS'; payload: TVShow[] }
  | { type: 'SET_RELATED_TV_SHOWS'; payload: { showId: number; tvShows: TVShow[] } }
  | { type: 'SET_RELATED_TV_SHOWS_PROMISE'; payload: { showId: number; promise: Promise<TVShow[]> } }
  | { type: 'CLEAR_RELATED_TV_SHOWS_PROMISE'; payload: number }
  | { type: 'CLEAR_CACHE' }
  | { type: 'CLEAR_RECENTLY_ADDED_CACHE' }
  | { type: 'CLEAR_STREAMING_TV_SHOWS_CACHE' }
  | { type: 'CLEAR_TRENDING_TV_SHOWS_CACHE' }

  // Availability update (affects both requests and cache)
  | { type: 'UPDATE_AVAILABILITY'; payload: { showId: number; available: boolean; availableSeasons?: number[] } }

  // Loading states
  | { type: 'SET_LOADING'; payload: { key: 'requests' | 'streaming' | 'recentlyAdded'; value: boolean } }
  | { type: 'SET_ENRICHMENT_LOADING'; payload: { showId: number; loading: boolean } }

  // Error states
  | { type: 'SET_ERROR'; payload: { key: 'requests' | 'streaming' | 'recentlyAdded'; error: string | null } }
  | { type: 'SET_ENRICHMENT_ERROR'; payload: { showId: number; error: string | null } };

// ============================================================================
// Reducer
// ============================================================================

function tvShowReducer(state: UnifiedTVShowState, action: TVShowAction): UnifiedTVShowState {
  switch (action.type) {
    case 'SET_REQUESTS': {
      const requestsMap = new Map<string, TVShowRequest>();
      const episodeRequestsMap = new Map<string, Set<string>>();

      action.payload.forEach(request => {
        requestsMap.set(request.id, request);

        // Build episode request tracking
        // Only track episodes that are NOT available (exclude 'available' and 'rejected' statuses)
        if (request.requestedEpisodes && request.status !== 'available' && request.status !== 'rejected') {
          Object.entries(request.requestedEpisodes).forEach(([season, episodes]) => {
            // Convert season to number since Object.entries returns string keys
            const seasonNum = parseInt(season, 10);
            if (Array.isArray(episodes)) {
              episodes.forEach(episode => {
                const key = `${request.tvshow.id}-${seasonNum}-${episode}`;
                if (!episodeRequestsMap.has(key)) {
                  episodeRequestsMap.set(key, new Set());
                }
                episodeRequestsMap.get(key)!.add(request.id);
              });
            }
          });
        }
      });

      return {
        ...state,
        requests: requestsMap,
        episodeRequests: episodeRequestsMap
      };
    }

    case 'ADD_REQUEST': {
      const newRequests = new Map(state.requests);
      newRequests.set(action.payload.id, action.payload);

      // Update episode tracking
      // Only track episodes that are NOT available (exclude 'available' and 'rejected' statuses)
      const newEpisodeRequests = new Map(state.episodeRequests);
      if (action.payload.requestedEpisodes && action.payload.status !== 'available' && action.payload.status !== 'rejected') {
        Object.entries(action.payload.requestedEpisodes).forEach(([season, episodes]) => {
          // Convert season to number since Object.entries returns string keys
          const seasonNum = parseInt(season, 10);
          if (Array.isArray(episodes)) {
            episodes.forEach(episode => {
              const key = `${action.payload.tvshow.id}-${seasonNum}-${episode}`;
              if (!newEpisodeRequests.has(key)) {
                newEpisodeRequests.set(key, new Set());
              }
              newEpisodeRequests.get(key)!.add(action.payload.id);
            });
          }
        });
      }

      return {
        ...state,
        requests: newRequests,
        episodeRequests: newEpisodeRequests
      };
    }

    case 'UPDATE_REQUEST_STATUS': {
      const request = state.requests.get(action.payload.id);
      if (!request) return state;

      const newRequests = new Map(state.requests);
      newRequests.set(action.payload.id, {
        ...request,
        status: action.payload.status
      });

      // If status changed to 'available' or 'rejected', remove from episode tracking
      const newEpisodeRequests = new Map(state.episodeRequests);
      if ((action.payload.status === 'available' || action.payload.status === 'rejected') && request.requestedEpisodes) {
        Object.entries(request.requestedEpisodes).forEach(([season, episodes]) => {
          const seasonNum = parseInt(season, 10);
          if (Array.isArray(episodes)) {
            episodes.forEach(episode => {
              const key = `${request.tvshow.id}-${seasonNum}-${episode}`;
              const requestIds = newEpisodeRequests.get(key);
              if (requestIds) {
                requestIds.delete(action.payload.id);
                if (requestIds.size === 0) {
                  newEpisodeRequests.delete(key);
                }
              }
            });
          }
        });
      }

      return { ...state, requests: newRequests, episodeRequests: newEpisodeRequests };
    }

    case 'DELETE_REQUEST': {
      const newRequests = new Map(state.requests);
      const deletedRequest = newRequests.get(action.payload);
      newRequests.delete(action.payload);

      // Clean up episode tracking
      const newEpisodeRequests = new Map(state.episodeRequests);
      if (deletedRequest?.requestedEpisodes) {
        Object.entries(deletedRequest.requestedEpisodes).forEach(([season, episodes]) => {
          episodes.forEach(episode => {
            const key = `${deletedRequest.tvshow.id}-${season}-${episode}`;
            const requestIds = newEpisodeRequests.get(key);
            if (requestIds) {
              requestIds.delete(action.payload);
              if (requestIds.size === 0) {
                newEpisodeRequests.delete(key);
              }
            }
          });
        });
      }

      return {
        ...state,
        requests: newRequests,
        episodeRequests: newEpisodeRequests
      };
    }

    case 'REMOVE_EPISODE_FROM_REQUEST': {
      const request = state.requests.get(action.payload.requestId);
      if (!request || !request.requestedEpisodes) return state;

      const seasonEpisodes = request.requestedEpisodes[action.payload.seasonNumber];
      if (!seasonEpisodes) return state;

      const newEpisodes = seasonEpisodes.filter(ep => ep !== action.payload.episodeNumber);

      const newRequestedEpisodes = { ...request.requestedEpisodes };
      if (newEpisodes.length > 0) {
        newRequestedEpisodes[action.payload.seasonNumber] = newEpisodes;
      } else {
        delete newRequestedEpisodes[action.payload.seasonNumber];
      }

      const newRequests = new Map(state.requests);
      newRequests.set(action.payload.requestId, {
        ...request,
        requestedEpisodes: newRequestedEpisodes
      });

      // Update episode tracking
      const newEpisodeRequests = new Map(state.episodeRequests);
      const key = `${request.tvshow.id}-${action.payload.seasonNumber}-${action.payload.episodeNumber}`;
      const requestIds = newEpisodeRequests.get(key);
      if (requestIds) {
        requestIds.delete(action.payload.requestId);
        if (requestIds.size === 0) {
          newEpisodeRequests.delete(key);
        }
      }

      return {
        ...state,
        requests: newRequests,
        episodeRequests: newEpisodeRequests
      };
    }

    case 'SET_ENRICHED_SHOW': {
      const newEnrichedShows = new Map(state.enrichedShows);
      newEnrichedShows.set(action.payload.id, action.payload);
      return { ...state, enrichedShows: newEnrichedShows };
    }

    case 'SET_ENRICHMENT_PROMISE': {
      const newPromises = new Map(state.enrichmentPromises);
      newPromises.set(action.payload.showId, action.payload.promise);
      return { ...state, enrichmentPromises: newPromises };
    }

    case 'CLEAR_ENRICHMENT_PROMISE': {
      const newPromises = new Map(state.enrichmentPromises);
      newPromises.delete(action.payload);
      return { ...state, enrichmentPromises: newPromises };
    }

    case 'SET_STREAMING_TV_SHOWS':
      return { ...state, streamingTVShows: action.payload };

    case 'SET_TRENDING_TV_SHOWS':
      return { ...state, trendingTVShows: action.payload };

    case 'SET_RECENTLY_ADDED_TV_SHOWS':
      return { ...state, recentlyAddedPlexTVShows: action.payload };

    case 'SET_RELATED_TV_SHOWS': {
      const newRelatedTVShows = new Map(state.relatedTVShows);
      newRelatedTVShows.set(action.payload.showId, action.payload.tvShows);
      return { ...state, relatedTVShows: newRelatedTVShows };
    }

    case 'SET_RELATED_TV_SHOWS_PROMISE': {
      const newPromises = new Map(state.relatedTVShowsPromises);
      newPromises.set(action.payload.showId, action.payload.promise);
      return { ...state, relatedTVShowsPromises: newPromises };
    }

    case 'CLEAR_RELATED_TV_SHOWS_PROMISE': {
      const newPromises = new Map(state.relatedTVShowsPromises);
      newPromises.delete(action.payload);
      return { ...state, relatedTVShowsPromises: newPromises };
    }

    case 'CLEAR_CACHE':
      return {
        ...state,
        enrichedShows: new Map(),
        enrichmentPromises: new Map(),
        streamingTVShows: null,
        trendingTVShows: null,
        recentlyAddedPlexTVShows: null,
        relatedTVShows: new Map(),
        relatedTVShowsPromises: new Map()
      };

    case 'CLEAR_RECENTLY_ADDED_CACHE':
      return { ...state, recentlyAddedPlexTVShows: null };

    case 'CLEAR_STREAMING_TV_SHOWS_CACHE':
      return { ...state, streamingTVShows: null };

    case 'CLEAR_TRENDING_TV_SHOWS_CACHE':
      return { ...state, trendingTVShows: null };

    case 'UPDATE_AVAILABILITY': {
      // Update both requests and cached shows atomically
      const newRequests = new Map(state.requests);
      const newEnrichedShows = new Map(state.enrichedShows);

      // Update requests
      state.requests.forEach((request, id) => {
        if (request.tvshow.id === action.payload.showId) {
          newRequests.set(id, {
            ...request,
            status: action.payload.available ? 'available' : request.status
          });
        }
      });

      // Update cached show
      const cachedShow = state.enrichedShows.get(action.payload.showId);
      if (cachedShow) {
        newEnrichedShows.set(action.payload.showId, {
          ...cachedShow,
          isAvailableOnPlex: action.payload.available
        });
      }

      return {
        ...state,
        requests: newRequests,
        enrichedShows: newEnrichedShows
      };
    }

    case 'SET_LOADING': {
      return {
        ...state,
        loadingStates: {
          ...state.loadingStates,
          [action.payload.key]: action.payload.value
        }
      };
    }

    case 'SET_ENRICHMENT_LOADING': {
      const newLoadingMap = new Map(state.loadingStates.enrichment);
      if (action.payload.loading) {
        newLoadingMap.set(action.payload.showId, true);
      } else {
        newLoadingMap.delete(action.payload.showId);
      }
      return {
        ...state,
        loadingStates: {
          ...state.loadingStates,
          enrichment: newLoadingMap
        }
      };
    }

    case 'SET_ERROR': {
      return {
        ...state,
        errors: {
          ...state.errors,
          [action.payload.key]: action.payload.error
        }
      };
    }

    case 'SET_ENRICHMENT_ERROR': {
      const newErrorMap = new Map(state.errors.enrichment);
      if (action.payload.error) {
        newErrorMap.set(action.payload.showId, action.payload.error);
      } else {
        newErrorMap.delete(action.payload.showId);
      }
      return {
        ...state,
        errors: {
          ...state.errors,
          enrichment: newErrorMap
        }
      };
    }

    default:
      return state;
  }
}

// ============================================================================
// Initial State
// ============================================================================

const initialState: UnifiedTVShowState = {
  requests: new Map(),
  enrichedShows: new Map(),
  episodeRequests: new Map(),
  streamingTVShows: null,
  trendingTVShows: null,
  recentlyAddedPlexTVShows: null,
  relatedTVShows: new Map(),
  loadingStates: {
    requests: false,
    enrichment: new Map(),
    streaming: false,
    recentlyAdded: false
  },
  errors: {
    requests: null,
    enrichment: new Map(),
    streaming: null,
    recentlyAdded: null
  },
  enrichmentPromises: new Map(),
  relatedTVShowsPromises: new Map()
};

// ============================================================================
// Context
// ============================================================================

interface UnifiedTVShowContextType {
  state: UnifiedTVShowState;

  // Request management
  fetchTVShowRequests: () => Promise<void>;
  refreshTVShowRequests: () => Promise<void>;
  addTVShowRequest: (requestData: {
    tvShowId: number;
    tvshow: TVShow;
    requestedSeasons?: number[] | 'all';
    requestedEpisodes?: { [seasonNumber: number]: number[] };
    notes?: string;
  }) => Promise<void>;
  addTVShowRequestWithAvailability: (requestData: {
    tvShowId: number;
    tvshow: TVShow;
    requestedSeasons?: number[] | 'all';
    requestedEpisodes?: { [seasonNumber: number]: number[] };
    episodeMetadata?: { [seasonNumber: string]: { [episodeNumber: number]: { title?: string; airDate?: string } } };
    notes?: string;
  }) => Promise<{ request: TVShowRequest; torrentAvailability?: unknown }>;
  updateTVShowRequestStatus: (id: string, status: TVShowRequest['status']) => Promise<void>;
  deleteTVShowRequest: (id: string) => Promise<void>;
  removeEpisodeFromRequest: (requestId: string, seasonNumber: number, episodeNumber: number) => Promise<void>;

  // Enrichment management
  enrichTVShow: (tvShow: TVShow) => Promise<TVShow>;
  getEnrichedTVShow: (tvShowId: number) => TVShow | null;

  // Cache management
  getStreamingTVShows: () => Promise<TVShow[]>;
  getCachedStreamingTVShows: () => TVShow[] | null;
  getTrendingTVShows: () => Promise<TVShow[]>;
  getCachedTrendingTVShows: () => TVShow[] | null;
  getRecentlyAddedPlexTVShows: () => Promise<TVShow[]>;
  getCachedRecentlyAddedPlexTVShows: () => TVShow[] | null;
  getRelatedTVShows: (tvShowId: number) => Promise<TVShow[]>;
  getCachedRelatedTVShows: (tvShowId: number) => TVShow[] | null;
  bustRecentlyAddedPlexTVCache: () => void;
  bustStreamingTVShowsCache: () => void;
  bustTrendingTVShowsCache: () => void;
  clearCache: () => void;

  // Query methods
  isTVShowRequested: (tvShowId: number) => boolean;
  isTVShowRequestedByAnyone: (tvShowId: number) => boolean;
  getTVShowRequestStatus: (tvShowId: number) => TVShowRequest['status'] | null;
  getSeasonRequestStatus: (tvShowId: number, seasonNumber: number) => TVShowRequest['status'] | null;
  isSeasonRequested: (tvShowId: number, seasonNumber: number) => boolean;
  isEpisodeRequested: (tvShowId: number, seasonNumber: number, episodeNumber: number) => boolean;

  // Computed values
  cacheSize: number;
  loading: boolean;
}

const UnifiedTVShowContext = createContext<UnifiedTVShowContextType | undefined>(undefined);

// ============================================================================
// Provider Component
// ============================================================================

interface UnifiedTVShowProviderProps {
  children: ReactNode;
}

export const UnifiedTVShowProvider: React.FC<UnifiedTVShowProviderProps> = ({ children }) => {
  const [state, dispatch] = useReducer(tvShowReducer, initialState);
  const { user, loading: authLoading } = useAuth();
  const { isTVShowsEnabled } = useSettings();
  const pollingIntervalRef = useRef<number | null>(null);

  // Refs to track when backend cache should be refreshed (set by bust methods, cleared after fetch)
  const streamingNeedsBackendRefresh = useRef(false);
  const trendingNeedsBackendRefresh = useRef(false);
  const recentlyAddedPlexNeedsBackendRefresh = useRef(false);

  // Fetch TV show requests
  const fetchTVShowRequests = useCallback(async () => {
    try {
      dispatch({ type: 'SET_LOADING', payload: { key: 'requests', value: true } });
      dispatch({ type: 'SET_ERROR', payload: { key: 'requests', error: null } });

      // Check if TV shows feature is enabled
      if (!isTVShowsEnabled) {
        dispatch({ type: 'SET_REQUESTS', payload: [] });
        return;
      }

      // Check if we have an auth token before making the request
      const token = localStorage.getItem('authToken');
      if (!token) {
        dispatch({ type: 'SET_REQUESTS', payload: [] });
        return;
      }

      let mappedRequests: TVShowRequest[];

      try {
        // Try GraphQL first (Phase 3+)
        const response = await sdk.GetTVShowRequests({
          pagination: { limit: 100, offset: 0 },
        });
        mappedRequests = response.tvShowRequests.nodes.map(transformGraphQLTVShowRequest);
        console.log('[UnifiedTVShowContext] Fetched TV show requests via GraphQL:', mappedRequests.length);
      } catch (graphqlError) {
        // Fall back to REST API
        console.log('[UnifiedTVShowContext] GraphQL failed, falling back to REST:', graphqlError);

        const restResponse = await fetch('/api/tv-requests', {
          headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!restResponse.ok) {
          throw new Error(`HTTP ${restResponse.status}`);
        }

        const apiRequests = await restResponse.json();

        // Map API response to frontend TVShowRequest format
        // The backend already sends properly formatted data with tvshow object and grouped episodes
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        mappedRequests = apiRequests.map((apiRequest: any) => {
          // Backend response already has tvshow nested object and requestedEpisodes grouped
          return {
            id: apiRequest.id,
            tvshow: apiRequest.tvshow,
            requestedBy: apiRequest.requestedBy,
            requestedAt: new Date(apiRequest.requestedAt),
            status: apiRequest.status,
            requestedSeasons: apiRequest.requestedSeasons === 'all' ? 'all' : apiRequest.requestedSeasons,
            requestedEpisodes: apiRequest.requestedEpisodes || {},
            notes: apiRequest.notes,
          } as TVShowRequest;
        });
      }

      dispatch({ type: 'SET_REQUESTS', payload: mappedRequests });
    } catch (error) {
      console.error('Error fetching TV show requests:', error);
      dispatch({ type: 'SET_ERROR', payload: { key: 'requests', error: 'Failed to fetch TV show requests' } });
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { key: 'requests', value: false } });
    }
  }, [isTVShowsEnabled]);

  // Add TV show request
  const addTVShowRequest = useCallback(async (requestData: {
    tvShowId: number;
    tvshow: TVShow;
    requestedSeasons?: number[] | 'all';
    requestedEpisodes?: { [seasonNumber: number]: number[] };
    episodeMetadata?: { [seasonNumber: string]: { [episodeNumber: number]: { title?: string; airDate?: string } } };
    notes?: string;
  }) => {
    // Create request with current user
    const newRequest: TVShowRequest = {
      id: Date.now().toString(), // Temporary ID, will be replaced by server
      tvshow: requestData.tvshow,
      requestedBy: user?.username || 'Unknown',
      requestedAt: new Date(),
      status: 'wanted',
      requestedSeasons: requestData.requestedSeasons,
      requestedEpisodes: requestData.requestedEpisodes,
      notes: requestData.notes
    };

    // Send to API - convert to the format expected by the API
    const apiResponse = await api.createTVShowRequest({
      tmdbId: newRequest.tvshow.id,
      showTitle: newRequest.tvshow.name,
      showOverview: newRequest.tvshow.overview || undefined,
      posterPath: newRequest.tvshow.poster_path || undefined,
      backdropPath: newRequest.tvshow.backdrop_path || undefined,
      firstAirDate: newRequest.tvshow.first_air_date || undefined,
      voteAverage: newRequest.tvshow.vote_average,
      genreIds: newRequest.tvshow.genre_ids,
      numberOfSeasons: newRequest.tvshow.number_of_seasons,
      numberOfEpisodes: newRequest.tvshow.number_of_episodes,
      imdbId: newRequest.tvshow.imdb_id,
      contentRating: newRequest.tvshow.content_rating,
      requestedSeasons: requestData.requestedSeasons === 'all' ? undefined : requestData.requestedSeasons,
      requestedEpisodes: requestData.requestedEpisodes,
      episodeMetadata: requestData.episodeMetadata,
      notes: requestData.notes
    });

    // Update with server response
    const finalRequest = {
      ...newRequest,
      id: apiResponse.id
    };

    dispatch({ type: 'ADD_REQUEST', payload: finalRequest });

    // Emit EventBus event
    EventBus.emit('request:changed', {
      changeType: 'add',
      requestId: finalRequest.id,
      timestamp: Date.now()
    });
  }, [user]);

  // Add TV show request with availability
  const addTVShowRequestWithAvailability = useCallback(async (requestData: {
    tvShowId: number;
    tvshow: TVShow;
    requestedSeasons?: number[] | 'all';
    requestedEpisodes?: { [seasonNumber: number]: number[] };
    episodeMetadata?: { [seasonNumber: string]: { [episodeNumber: number]: { title?: string; airDate?: string } } };
    notes?: string;
  }) => {
    // For now, just use regular add request
    // TODO: Implement availability checking
    await addTVShowRequest(requestData);
    return { request: {} as TVShowRequest, torrentAvailability: null as unknown };
  }, [addTVShowRequest]);

  // Update TV show request status
  const updateTVShowRequestStatus = useCallback(async (id: string, status: TVShowRequest['status']) => {
    try {
      // Try GraphQL first (Phase 3+)
      await sdk.UpdateTVShowRequestStatus({
        id,
        input: {
          status: mapLegacyStatusToGraphQL(status),
        },
      });
      console.log('[UnifiedTVShowContext] Updated TV show request status via GraphQL:', id, status);
    } catch (graphqlError) {
      // Fall back to REST API
      console.log('[UnifiedTVShowContext] GraphQL update failed, falling back to REST:', graphqlError);
      await api.updateTVShowRequestStatus(id, status);
    }

    dispatch({ type: 'UPDATE_REQUEST_STATUS', payload: { id, status } });

    // Emit EventBus event
    EventBus.emit('request:changed', {
      changeType: 'update',
      requestId: id,
      timestamp: Date.now()
    });
  }, []);

  // Delete TV show request
  const deleteTVShowRequest = useCallback(async (id: string) => {
    try {
      // Try GraphQL first (Phase 3+)
      await sdk.DeleteTVShowRequest({ id });
      console.log('[UnifiedTVShowContext] Deleted TV show request via GraphQL:', id);
    } catch (graphqlError) {
      // Fall back to REST API
      console.log('[UnifiedTVShowContext] GraphQL delete failed, falling back to REST:', graphqlError);
      await api.deleteTVShowRequest(id);
    }

    dispatch({ type: 'DELETE_REQUEST', payload: id });

    // Emit EventBus event
    EventBus.emit('request:changed', {
      changeType: 'delete',
      requestId: id,
      timestamp: Date.now()
    });
  }, []);

  // Remove episode from request
  const removeEpisodeFromRequest = useCallback(async (requestId: string, seasonNumber: number, episodeNumber: number) => {
    // Call API to delete the episode request
    await api.deleteEpisodeRequest(requestId);

    // Update local state
    dispatch({ type: 'REMOVE_EPISODE_FROM_REQUEST', payload: { requestId, seasonNumber, episodeNumber } });

    // Refresh requests to get updated data
    await fetchTVShowRequests();
  }, [fetchTVShowRequests]);

  // Helper function to check if a TV show is fully enriched
  const isFullyEnriched = (tvShow: TVShow): boolean => {
    const hasBasicEnrichment = tvShow.isAvailableOnPlex !== undefined &&
                             tvShow.imdb_id !== undefined &&
                             tvShow.content_rating !== undefined;

    const hasDetailedSeasonData = tvShow.seasons?.some(s => s.episodes && s.episodes.length > 0) || false;

    return hasBasicEnrichment && hasDetailedSeasonData;
  };

  // Enrich TV show
  const enrichTVShow = useCallback(async (tvShow: TVShow): Promise<TVShow> => {
    const cacheKey = tvShow.id;

    // Return cached version if available
    const cached = state.enrichedShows.get(cacheKey);
    if (cached) {
      return cached;
    }

    // If TV show is already fully enriched, cache and return it
    if (isFullyEnriched(tvShow)) {
      dispatch({ type: 'SET_ENRICHED_SHOW', payload: tvShow });
      return tvShow;
    }

    // If enrichment is already in progress, return the existing promise
    const existingPromise = state.enrichmentPromises.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }

    // Start new enrichment
    dispatch({ type: 'SET_ENRICHMENT_LOADING', payload: { showId: cacheKey, loading: true } });

    const enrichmentPromise = api.enrichTVShow(tvShow.id)
      .then((enrichedShow: TVShow) => {
        dispatch({ type: 'SET_ENRICHED_SHOW', payload: enrichedShow });
        dispatch({ type: 'CLEAR_ENRICHMENT_PROMISE', payload: cacheKey });
        dispatch({ type: 'SET_ENRICHMENT_LOADING', payload: { showId: cacheKey, loading: false } });
        return enrichedShow;
      })
      .catch((error) => {
        console.error('Error enriching TV show:', error);
        dispatch({ type: 'CLEAR_ENRICHMENT_PROMISE', payload: cacheKey });
        dispatch({ type: 'SET_ENRICHMENT_LOADING', payload: { showId: cacheKey, loading: false } });
        dispatch({ type: 'SET_ENRICHMENT_ERROR', payload: { showId: cacheKey, error: 'Failed to enrich TV show' } });
        return tvShow;
      });

    dispatch({ type: 'SET_ENRICHMENT_PROMISE', payload: { showId: cacheKey, promise: enrichmentPromise } });
    return enrichmentPromise;
  }, [state.enrichedShows, state.enrichmentPromises]);

  // Get enriched TV show
  const getEnrichedTVShow = useCallback((tvShowId: number): TVShow | null => {
    return state.enrichedShows.get(tvShowId) || null;
  }, [state.enrichedShows]);

  // Get streaming TV shows
  const getStreamingTVShows = useCallback(async (): Promise<TVShow[]> => {
    // Check if we need to bypass the backend cache FIRST (set by bustStreamingTVShowsCache)
    // This must be checked before the cache to avoid race conditions with async state updates
    const needsBackendRefresh = streamingNeedsBackendRefresh.current;
    if (needsBackendRefresh) {
      streamingNeedsBackendRefresh.current = false; // Clear the flag
    }

    // Return cached version if available (only when not forcing refresh)
    if (!needsBackendRefresh && state.streamingTVShows) {
      return state.streamingTVShows;
    }

    dispatch({ type: 'SET_LOADING', payload: { key: 'streaming', value: true } });

    try {
      // Fetch from backend API
      const url = needsBackendRefresh ? '/api/tv/streaming?refresh=true' : '/api/tv/streaming';
      const response = await fetch(url);
      const data = await response.json();
      dispatch({ type: 'SET_STREAMING_TV_SHOWS', payload: data });
      return data;
    } catch (error) {
      console.error('Error fetching streaming TV shows:', error);
      dispatch({ type: 'SET_ERROR', payload: { key: 'streaming', error: 'Failed to fetch streaming TV shows' } });
      return [];
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { key: 'streaming', value: false } });
    }
  }, [state.streamingTVShows]);

  // Get cached streaming TV shows
  const getCachedStreamingTVShows = useCallback((): TVShow[] | null => {
    return state.streamingTVShows;
  }, [state.streamingTVShows]);

  // Get trending TV shows
  const getTrendingTVShows = useCallback(async (): Promise<TVShow[]> => {
    // Check if we need to bypass the backend cache FIRST (set by bustTrendingTVShowsCache)
    // This must be checked before the cache to avoid race conditions with async state updates
    const needsBackendRefresh = trendingNeedsBackendRefresh.current;
    if (needsBackendRefresh) {
      trendingNeedsBackendRefresh.current = false; // Clear the flag
    }

    // Return cached version if available (only when not forcing refresh)
    if (!needsBackendRefresh && state.trendingTVShows) {
      return state.trendingTVShows;
    }

    try {
      // Fetch from backend API
      const url = needsBackendRefresh ? '/api/tv/trending?refresh=true' : '/api/tv/trending';
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch trending TV shows');
      }
      const data = await response.json();
      const tvShows = Array.isArray(data) ? data : [];
      dispatch({ type: 'SET_TRENDING_TV_SHOWS', payload: tvShows });
      return tvShows;
    } catch (error) {
      console.error('Error fetching trending TV shows:', error);
      // Cache empty array on error to prevent retries
      const fallbackTVShows: TVShow[] = [];
      dispatch({ type: 'SET_TRENDING_TV_SHOWS', payload: fallbackTVShows });
      return fallbackTVShows;
    }
  }, [state.trendingTVShows]);

  // Get cached trending TV shows
  const getCachedTrendingTVShows = useCallback((): TVShow[] | null => {
    return state.trendingTVShows;
  }, [state.trendingTVShows]);

  // Bust trending TV shows cache
  const bustTrendingTVShowsCache = useCallback(() => {
    console.log('[UnifiedTVShowContext] Busting Trending TV Shows cache (frontend + backend)');
    dispatch({ type: 'CLEAR_TRENDING_TV_SHOWS_CACHE' });
    trendingNeedsBackendRefresh.current = true; // Signal next fetch to bypass backend cache
  }, []);

  // Get recently added Plex TV shows
  const getRecentlyAddedPlexTVShows = useCallback(async (): Promise<TVShow[]> => {
    // Check if we need to bypass the backend cache FIRST (set by bustRecentlyAddedPlexTVCache)
    // This must be checked before the cache to avoid race conditions with async state updates
    const needsBackendRefresh = recentlyAddedPlexNeedsBackendRefresh.current;
    if (needsBackendRefresh) {
      recentlyAddedPlexNeedsBackendRefresh.current = false; // Clear the flag
    }

    // Return cached version if available (only when not forcing refresh)
    if (!needsBackendRefresh && state.recentlyAddedPlexTVShows) {
      return state.recentlyAddedPlexTVShows;
    }

    dispatch({ type: 'SET_LOADING', payload: { key: 'recentlyAdded', value: true } });

    try {
      // Fetch from backend API
      const url = needsBackendRefresh ? '/api/tv/plex/recently-added?refresh=true' : '/api/tv/plex/recently-added';
      const response = await fetch(url);

      if (!response.ok) {
        // Handle HTTP errors (including 429 rate limit)
        const errorText = response.status === 429 ? 'Rate limit exceeded' : `HTTP ${response.status}`;
        console.error(`Error fetching recently added TV shows: ${errorText}`);
        dispatch({ type: 'SET_ERROR', payload: { key: 'recentlyAdded', error: errorText } });
        return state.recentlyAddedPlexTVShows || []; // Return cached data or empty array
      }

      const data = await response.json();
      const tvShows = Array.isArray(data.results) ? data.results : (Array.isArray(data) ? data : []);
      dispatch({ type: 'SET_RECENTLY_ADDED_TV_SHOWS', payload: tvShows });
      return tvShows;
    } catch (error) {
      console.error('Error fetching recently added TV shows:', error);
      dispatch({ type: 'SET_ERROR', payload: { key: 'recentlyAdded', error: 'Failed to fetch recently added TV shows' } });
      return state.recentlyAddedPlexTVShows || []; // Return cached data or empty array
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { key: 'recentlyAdded', value: false } });
    }
  }, [state.recentlyAddedPlexTVShows]);

  // Get cached recently added Plex TV shows
  const getCachedRecentlyAddedPlexTVShows = useCallback((): TVShow[] | null => {
    return state.recentlyAddedPlexTVShows;
  }, [state.recentlyAddedPlexTVShows]);

  // Bust recently added Plex TV cache
  const bustRecentlyAddedPlexTVCache = useCallback(() => {
    console.log('[UnifiedTVShowContext] Busting Recently Added Plex TV cache (frontend + backend)');
    dispatch({ type: 'CLEAR_RECENTLY_ADDED_CACHE' });
    recentlyAddedPlexNeedsBackendRefresh.current = true; // Signal next fetch to bypass backend cache
  }, []);

  // Bust streaming TV shows cache
  const bustStreamingTVShowsCache = useCallback(() => {
    console.log('[UnifiedTVShowContext] Busting Streaming TV Shows cache (frontend + backend)');
    dispatch({ type: 'CLEAR_STREAMING_TV_SHOWS_CACHE' });
    streamingNeedsBackendRefresh.current = true; // Signal next fetch to bypass backend cache
  }, []);

  // Clear cache
  const clearCache = useCallback(() => {
    dispatch({ type: 'CLEAR_CACHE' });
  }, []);

  // Get related TV shows
  const getRelatedTVShows = useCallback(async (tvShowId: number): Promise<TVShow[]> => {
    // Return cached version if available
    if (state.relatedTVShows.has(tvShowId)) {
      return state.relatedTVShows.get(tvShowId)!;
    }
    
    // If request is already in progress, return the existing promise
    if (state.relatedTVShowsPromises.has(tvShowId)) {
      return state.relatedTVShowsPromises.get(tvShowId)!;
    }
    
    // Start new request
    const promise = fetch(`/api/tv/${tvShowId}/recommendations`)
      .then(response => {
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response.json();
      })
      .then(data => {
        const tvShows = data.results || [];
        
        // Update cache
        dispatch({ type: 'SET_RELATED_TV_SHOWS', payload: { showId: tvShowId, tvShows } });
        
        // Remove from pending promises
        dispatch({ type: 'CLEAR_RELATED_TV_SHOWS_PROMISE', payload: tvShowId });
        
        return tvShows;
      })
      .catch(error => {
        console.error('Failed to fetch related TV shows:', error);
        
        // Cache empty array on error to prevent retries
        const fallbackTVShows: TVShow[] = [];
        dispatch({ type: 'SET_RELATED_TV_SHOWS', payload: { showId: tvShowId, tvShows: fallbackTVShows } });
        
        // Remove from pending promises
        dispatch({ type: 'CLEAR_RELATED_TV_SHOWS_PROMISE', payload: tvShowId });
        
        return fallbackTVShows;
      });
    
    // Store the promise to prevent duplicate requests
    dispatch({ type: 'SET_RELATED_TV_SHOWS_PROMISE', payload: { showId: tvShowId, promise } });
    
    return promise;
  }, [state.relatedTVShows, state.relatedTVShowsPromises]);

  // Get cached related TV shows
  const getCachedRelatedTVShows = useCallback((tvShowId: number): TVShow[] | null => {
    return state.relatedTVShows.get(tvShowId) || null;
  }, [state.relatedTVShows]);

  // Query methods
  const isTVShowRequested = useCallback((tvShowId: number): boolean => {
    if (!user) return false;
    return Array.from(state.requests.values()).some(
      request => request.tvshow.id === tvShowId && request.requestedBy === user.username
    );
  }, [state.requests, user]);

  const isTVShowRequestedByAnyone = useCallback((tvShowId: number): boolean => {
    return Array.from(state.requests.values()).some(
      request => request.tvshow.id === tvShowId
    );
  }, [state.requests]);

  const getTVShowRequestStatus = useCallback((tvShowId: number): TVShowRequest['status'] | null => {
    if (!user) return null;
    const request = Array.from(state.requests.values()).find(
      req => req.tvshow.id === tvShowId && req.requestedBy === user.username
    );
    return request?.status || null;
  }, [state.requests, user]);

  const getSeasonRequestStatus = useCallback((tvShowId: number, seasonNumber: number): TVShowRequest['status'] | null => {
    if (!user) return null;
    const request = Array.from(state.requests.values()).find(
      req => req.tvshow.id === tvShowId &&
             req.requestedBy === user.username &&
             (req.requestedSeasons === 'all' || req.requestedSeasons?.includes(seasonNumber))
    );
    return request?.status || null;
  }, [state.requests, user]);

  const isSeasonRequested = useCallback((tvShowId: number, seasonNumber: number): boolean => {
    if (!user) return false;
    return Array.from(state.requests.values()).some(
      req => req.tvshow.id === tvShowId &&
             req.requestedBy === user.username &&
             (req.requestedSeasons === 'all' || req.requestedSeasons?.includes(seasonNumber))
    );
  }, [state.requests, user]);

  const isEpisodeRequested = useCallback((tvShowId: number, seasonNumber: number, episodeNumber: number): boolean => {
    const key = `${tvShowId}-${seasonNumber}-${episodeNumber}`;
    return state.episodeRequests.has(key);
  }, [state.episodeRequests]);

  // Initial fetch on mount
  useEffect(() => {
    if (!authLoading && user) {
      fetchTVShowRequests();
    }
  }, [authLoading, user, fetchTVShowRequests]);

  // Setup smart polling - only poll when there are active downloads
  useEffect(() => {
    if (user && isTVShowsEnabled) {
      // Check if any requests are in acquiring state
      const hasActiveDownloads = Array.from(state.requests.values()).some(
        request => request.status === 'acquiring'
      );

      if (hasActiveDownloads) {
        console.log('[TVShowContext] Starting polling for active downloads');
        // Poll every 30 seconds only when downloads are active
        pollingIntervalRef.current = window.setInterval(() => {
          fetchTVShowRequests();
        }, 30000);
      } else if (pollingIntervalRef.current) {
        console.log('[TVShowContext] No active downloads, stopping polling');
        window.clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
    }

    return () => {
      if (pollingIntervalRef.current) {
        window.clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
    };
  }, [user, isTVShowsEnabled, state.requests, fetchTVShowRequests]);

  // Manual refresh function that invalidates cache
  const refreshTVShowRequests = useCallback(async () => {
    console.log('[TVShowContext] Manual refresh triggered - invalidating cache');
    // Invalidate the cache first
    await tvShowCache.invalidate('tv-show-requests');
    // Then fetch fresh data
    await fetchTVShowRequests();
  }, [fetchTVShowRequests]);

  const contextValue: UnifiedTVShowContextType = {
    state,

    // Request management
    fetchTVShowRequests,
    refreshTVShowRequests,
    addTVShowRequest,
    addTVShowRequestWithAvailability,
    updateTVShowRequestStatus,
    deleteTVShowRequest,
    removeEpisodeFromRequest,

    // Enrichment management
    enrichTVShow,
    getEnrichedTVShow,

    // Cache management
    getStreamingTVShows,
    getCachedStreamingTVShows,
    getTrendingTVShows,
    getCachedTrendingTVShows,
    getRecentlyAddedPlexTVShows,
    getCachedRecentlyAddedPlexTVShows,
    getRelatedTVShows,
    getCachedRelatedTVShows,
    bustRecentlyAddedPlexTVCache,
    bustStreamingTVShowsCache,
    bustTrendingTVShowsCache,
    clearCache,

    // Query methods
    isTVShowRequested,
    isTVShowRequestedByAnyone,
    getTVShowRequestStatus,
    getSeasonRequestStatus,
    isSeasonRequested,
    isEpisodeRequested,

    // Computed values
    cacheSize: state.enrichedShows.size,
    loading: state.loadingStates.requests
  };

  return (
    <UnifiedTVShowContext.Provider value={contextValue}>
      {children}
    </UnifiedTVShowContext.Provider>
  );
};

// ============================================================================
// Custom Hooks
// ============================================================================

// eslint-disable-next-line react-refresh/only-export-components
export const useUnifiedTVShows = () => {
  const context = useContext(UnifiedTVShowContext);
  if (!context) {
    throw new Error('useUnifiedTVShows must be used within a UnifiedTVShowProvider');
  }
  return context;
};

// Compatibility hooks to ease migration
// eslint-disable-next-line react-refresh/only-export-components
export const useTVShowRequests = () => {
  const context = useUnifiedTVShows();
  return {
    requests: Array.from(context.state.requests.values()),
    loading: context.loading,
    addTVShowRequest: context.addTVShowRequest,
    addTVShowRequestWithAvailability: context.addTVShowRequestWithAvailability,
    updateTVShowRequestStatus: context.updateTVShowRequestStatus,
    deleteTVShowRequest: context.deleteTVShowRequest,
    removeEpisodeFromRequest: context.removeEpisodeFromRequest,
    fetchTVShowRequests: context.fetchTVShowRequests,
    refreshTVShowRequests: context.refreshTVShowRequests,
    isTVShowRequested: context.isTVShowRequested,
    isTVShowRequestedByAnyone: context.isTVShowRequestedByAnyone,
    getTVShowRequestStatus: context.getTVShowRequestStatus,
    getSeasonRequestStatus: context.getSeasonRequestStatus,
    isSeasonRequested: context.isSeasonRequested,
    isEpisodeRequested: context.isEpisodeRequested
  };
};

// eslint-disable-next-line react-refresh/only-export-components
export const useTVShowCache = () => {
  const context = useUnifiedTVShows();
  return {
    enrichTVShow: context.enrichTVShow,
    getEnrichedTVShow: context.getEnrichedTVShow,
    getStreamingTVShows: context.getStreamingTVShows,
    getCachedStreamingTVShows: context.getCachedStreamingTVShows,
    getTrendingTVShows: context.getTrendingTVShows,
    getCachedTrendingTVShows: context.getCachedTrendingTVShows,
    getRecentlyAddedPlexTVShows: context.getRecentlyAddedPlexTVShows,
    getCachedRecentlyAddedPlexTVShows: context.getCachedRecentlyAddedPlexTVShows,
    bustRecentlyAddedPlexTVCache: context.bustRecentlyAddedPlexTVCache,
    bustStreamingTVShowsCache: context.bustStreamingTVShowsCache,
    bustTrendingTVShowsCache: context.bustTrendingTVShowsCache,
    clearCache: context.clearCache,
    cacheSize: context.cacheSize
  };
};