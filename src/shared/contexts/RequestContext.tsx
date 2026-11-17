import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from 'react';
import { MovieRequest } from '../utils/apiTypes';
import { Movie } from '../types';
import api from '../utils/apiClient';
import { useAuth } from '../../features/authentication/AuthContext';
import { handleRequestStatusChange } from '../utils/cacheBusting';
import { EventBus } from '../events/EventBus';
import { movieReadySources, type ReadySources } from '../utils/readySources';
import {
  sdk,
  GetMovieRequestsQuery,
  CreateMovieRequestMutation,
  RequestStatus,
} from '../graphql';

interface RequestContextType {
  requests: MovieRequest[];
  loading: boolean;
  addRequest: (movie: Movie, notes?: string) => Promise<void>;
  addRequestWithAvailability: (movie: Movie, notes?: string, onProgress?: (step: string, data?: unknown) => void) => Promise<{ request: MovieRequest; torrentAvailability?: unknown }>;
  updateRequestStatus: (id: string, status: MovieRequest['status'], rejectionReason?: string) => Promise<void>;
  updateRequestScreener: (id: string, isScreener: boolean) => Promise<void>;
  deleteRequest: (id: string) => Promise<void>;
  fetchRequests: () => Promise<void>;
  isMovieRequested: (movieId: number) => boolean;
  isMovieRequestedByAnyone: (movieId: number) => boolean;
  getMovieRequestStatus: (movieId: number) => MovieRequest['status'] | null;
  /** Sources for a wanted request that is ready to download, or null (PLX-356). */
  getMovieReadySources: (movieId: number) => ReadySources | null;
}

const RequestContext = createContext<RequestContextType | undefined>(undefined);

// ============================================
// GraphQL Response Transformers
// ============================================

/**
 * Map GraphQL RequestStatus enum to legacy status string
 */
function mapGraphQLStatusToLegacy(status: RequestStatus): MovieRequest['status'] {
  const statusMap: Record<RequestStatus, MovieRequest['status']> = {
    [RequestStatus.Wanted]: 'wanted',
    [RequestStatus.Acquiring]: 'acquiring',
    [RequestStatus.Available]: 'available',
    [RequestStatus.Rejected]: 'rejected',
    [RequestStatus.Pending]: 'pending',
  };
  return statusMap[status] || 'pending';
}

/**
 * Map legacy status string to GraphQL RequestStatus enum
 */
function mapLegacyStatusToGraphQL(status: MovieRequest['status']): RequestStatus {
  const statusMap: Record<string, RequestStatus> = {
    'wanted': RequestStatus.Wanted,
    'acquiring': RequestStatus.Acquiring,
    'available': RequestStatus.Available,
    'rejected': RequestStatus.Rejected,
    'pending': RequestStatus.Pending,
    'approved': RequestStatus.Wanted, // Legacy mapping
    'downloaded': RequestStatus.Available, // Legacy mapping
  };
  return statusMap[status] || RequestStatus.Pending;
}

/**
 * Transform a GraphQL MovieRequest to the legacy MovieRequest format
 */
function transformGraphQLMovieRequest(
  gqlRequest: GetMovieRequestsQuery['movieRequests']['nodes'][0]
): MovieRequest {
  return {
    id: gqlRequest.id,
    movie: {
      id: gqlRequest.movie.tmdbId,
      title: gqlRequest.movie.title,
      overview: gqlRequest.movie.overview || '',
      poster_path: gqlRequest.movie.posterPath || null,
      backdrop_path: gqlRequest.movie.backdropPath || null,
      release_date: gqlRequest.movie.releaseDate || '',
      vote_average: gqlRequest.movie.voteAverage || 0,
      genre_ids: gqlRequest.movie.genreIds || [],
      popularity: gqlRequest.movie.popularity || 0,
      imdb_id: gqlRequest.movie.imdbId || undefined,
      content_rating: gqlRequest.movie.contentRating || undefined,
      isAvailableOnPlex: false, // Will be set by Plex integration
      rotten_tomatoes: gqlRequest.movie.rottenTomatoes ? {
        critics_score: gqlRequest.movie.rottenTomatoes.criticsScore || undefined,
        audience_score: gqlRequest.movie.rottenTomatoes.audienceScore || undefined,
      } : undefined,
    },
    requestedBy: gqlRequest.requestedBy.username,
    requestedAt: gqlRequest.requestedAt,
    status: mapGraphQLStatusToLegacy(gqlRequest.status),
    notes: gqlRequest.notes || undefined,
    putioTransferId: gqlRequest.putioTransfer?.id || undefined,
    putioTransferStatus: gqlRequest.putioTransfer?.status || undefined,
    putioTransferProgress: gqlRequest.putioTransfer?.progress || undefined,
    putioTransferSpeed: gqlRequest.putioTransfer?.speed || undefined,
    putioTransferEta: gqlRequest.putioTransfer?.eta || undefined,
    putioTransferAddedAt: gqlRequest.putioTransfer?.addedAt || undefined,
    putioTransferCompletedAt: gqlRequest.putioTransfer?.completedAt || undefined,
    torrentAvailability: gqlRequest.torrentAvailability ? {
      count: gqlRequest.torrentAvailability.count,
      bestQuality: gqlRequest.torrentAvailability.bestQuality || null,
      bestSeeders: gqlRequest.torrentAvailability.bestSeeders || 0,
      healthScore: gqlRequest.torrentAvailability.healthScore || 0,
      lastChecked: gqlRequest.torrentAvailability.lastChecked ? new Date(gqlRequest.torrentAvailability.lastChecked) : new Date(),
    } : undefined,
    isScreener: gqlRequest.isScreener ?? false,
  };
}

/**
 * Transform GraphQL CreateMovieRequest response to legacy format
 */
function transformCreateResponse(
  response: CreateMovieRequestMutation['createMovieRequest']
): MovieRequest {
  return transformGraphQLMovieRequest(response.request);
}

// eslint-disable-next-line react-refresh/only-export-components
export const useRequests = () => {
  const context = useContext(RequestContext);
  if (!context) {
    throw new Error('useRequests must be used within a RequestProvider');
  }
  return context;
};

interface RequestProviderProps {
  children: ReactNode;
}

export const RequestProvider: React.FC<RequestProviderProps> = ({ children }) => {
  const [requests, setRequests] = useState<MovieRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const { user, loading: authLoading } = useAuth();
  const pollingIntervalRef = useRef<number | null>(null);

  const fetchRequests = useCallback(async () => {
    try {
      setLoading(true);

      // Check if we have an auth token before making the request
      const token = localStorage.getItem('authToken');
      if (!token) {
        setRequests([]);
        return;
      }

      let fetchedRequests: MovieRequest[];

      try {
        // Try GraphQL first (Phase 3+)
        const response = await sdk.GetMovieRequests({
          pagination: { limit: 100, offset: 0 },
        });
        fetchedRequests = response.movieRequests.nodes.map(transformGraphQLMovieRequest);
        console.log('[RequestContext] Fetched requests via GraphQL:', fetchedRequests.length);
      } catch (graphqlError) {
        // Fall back to REST API
        console.log('[RequestContext] GraphQL failed, falling back to REST:', graphqlError);
        fetchedRequests = await api.getRequests();
      }

      setRequests(fetchedRequests);
    } catch (error) {
      console.error('Failed to fetch requests:', error);
      // If it's an auth error, clear requests to avoid showing stale data
      if (error instanceof Error && (error.message.includes('401') || error.message.includes('Unauthorized'))) {
        setRequests([]);
      }
      // Otherwise keep existing requests on error
    } finally {
      setLoading(false);
    }
  }, []);

  const addRequest = useCallback(async (movie: Movie, notes?: string) => {
    try {
      setLoading(true);
      let newRequest: MovieRequest;

      try {
        // Try GraphQL first (Phase 3+)
        const response = await sdk.CreateMovieRequest({
          input: {
            tmdbId: movie.id,
            title: movie.title,
            overview: movie.overview,
            posterPath: movie.poster_path,
            backdropPath: movie.backdrop_path,
            releaseDate: movie.release_date,
            voteAverage: movie.vote_average,
            genreIds: movie.genre_ids,
            imdbId: movie.imdb_id,
            contentRating: movie.content_rating,
            popularity: movie.popularity,
            notes: notes,
            checkAvailability: false, // Skip availability check for legacy method
          },
        });
        newRequest = transformCreateResponse(response.createMovieRequest);
        console.log('[RequestContext] Created request via GraphQL:', newRequest.id);
      } catch (graphqlError) {
        // Fall back to REST API
        console.log('[RequestContext] GraphQL create failed, falling back to REST:', graphqlError);
        newRequest = await api.createRequest(movie, notes, false);
      }

      setRequests(prev => [newRequest, ...prev]);

      // Notify other components that user requests have changed
      EventBus.emit('request:changed', {
        changeType: 'add',
        requestId: newRequest.id,
        timestamp: Date.now()
      });
    } catch (error) {
      console.error('Failed to add request:', error);
      throw error; // Re-throw to allow UI to handle the error
    } finally {
      setLoading(false);
    }
  }, []);

  const addRequestWithAvailability = useCallback(async (movie: Movie, notes?: string, onProgress?: (step: string, data?: unknown) => void) => {
    try {
      if (onProgress) onProgress('creating');
      
      if (onProgress) onProgress('checking-availability');
      
      // Create request with availability check in a single call
      // Backend now has robust 8-second timeout handling for availability checks
      const response = await api.createRequest(movie, notes, true); // Create with availability check
      setRequests(prev => [response, ...prev]);
      
      if (onProgress) onProgress('completed', response.torrentAvailability);

      // Notify other components that user requests have changed
      EventBus.emit('request:changed', {
        changeType: 'add',
        requestId: response.id,
        timestamp: Date.now()
      });
      
      return {
        request: response,
        torrentAvailability: response.torrentAvailability
      };
    } catch (error) {
      console.error('Failed to add request with availability:', error);
      throw error; // Re-throw to allow UI to handle the error
    }
  }, []);

  const updateRequestStatus = useCallback(async (id: string, status: MovieRequest['status'], rejectionReason?: string) => {
    try {
      setLoading(true);

      // Get the current request to track status change
      const currentRequest = requests.find(req => req.id === id);
      const oldStatus = currentRequest?.status;

      try {
        // Try GraphQL first (Phase 3+)
        await sdk.UpdateMovieRequestStatus({
          id,
          input: {
            status: mapLegacyStatusToGraphQL(status),
            rejectionReason: rejectionReason,
          },
        });
        console.log('[RequestContext] Updated request status via GraphQL:', id, status);
      } catch (graphqlError) {
        // Fall back to REST API
        console.log('[RequestContext] GraphQL update failed, falling back to REST:', graphqlError);
        await api.updateRequestStatus(id, status, rejectionReason);
      }

      setRequests(prev =>
        prev.map(request =>
          request.id === id ? { ...request, status } : request
        )
      );

      // Handle cache busting for Plex availability changes
      if (oldStatus && oldStatus !== status) {
        handleRequestStatusChange(parseInt(id), oldStatus, status);
      }

      // Notify other components that user requests have changed
      EventBus.emit('request:changed', {
        changeType: 'update',
        requestId: id,
        timestamp: Date.now()
      });
    } catch (error) {
      console.error('Failed to update request status:', error);
      throw error; // Re-throw to allow UI to handle the error
    } finally {
      setLoading(false);
    }
  }, [requests]);

  const updateRequestScreener = useCallback(async (id: string, isScreener: boolean) => {
    // Optimistically update local state, then persist via REST (admin-only endpoint).
    setRequests(prev =>
      prev.map(request =>
        request.id === id ? { ...request, isScreener } : request
      )
    );

    try {
      await api.updateRequestScreener(id, isScreener);

      EventBus.emit('request:changed', {
        changeType: 'update',
        requestId: id,
        timestamp: Date.now()
      });
    } catch (error) {
      console.error('Failed to update screener flag:', error);
      // Revert optimistic update on failure
      setRequests(prev =>
        prev.map(request =>
          request.id === id ? { ...request, isScreener: !isScreener } : request
        )
      );
      throw error;
    }
  }, []);

  const deleteRequest = useCallback(async (id: string) => {
    try {
      setLoading(true);

      try {
        // Try GraphQL first (Phase 3+)
        await sdk.DeleteMovieRequest({ id });
        console.log('[RequestContext] Deleted request via GraphQL:', id);
      } catch (graphqlError) {
        // Fall back to REST API
        console.log('[RequestContext] GraphQL delete failed, falling back to REST:', graphqlError);
        await api.deleteRequest(id);
      }

      setRequests(prev => prev.filter(request => request.id !== id));

      // Notify other components that user requests have changed
      EventBus.emit('request:changed', {
        changeType: 'delete',
        requestId: id,
        timestamp: Date.now()
      });
    } catch (error) {
      console.error('Failed to delete request:', error);
      throw error; // Re-throw to allow UI to handle the error
    } finally {
      setLoading(false);
    }
  }, []);

  const isMovieRequested = useCallback((movieId: number): boolean => {
    if (!user) return false;
    return requests.some(request => 
      request.movie.id === movieId && 
      request.requestedBy === user.username &&
      request.status !== 'rejected'
    );
  }, [requests, user]);

  const isMovieRequestedByAnyone = useCallback((movieId: number): boolean => {
    return requests.some(request => 
      request.movie.id === movieId && 
      request.status !== 'rejected'
    );
  }, [requests]);

  const getMovieRequestStatus = useCallback((movieId: number): MovieRequest['status'] | null => {
    const request = requests.find(request => 
      request.movie.id === movieId && 
      request.status !== 'rejected'
    );
    return request ? request.status : null;
  }, [requests]);

  const getMovieReadySources = useCallback((movieId: number): ReadySources | null => {
    const request = requests.find(request =>
      request.movie.id === movieId &&
      request.status !== 'rejected'
    );
    return request ? movieReadySources(request) : null;
  }, [requests]);

  // Fetch requests only when user is authenticated and auth loading is complete
  useEffect(() => {
    // Don't do anything while auth is still loading
    if (authLoading) {
      return;
    }
    
    if (user) {
      fetchRequests();
    } else {
      setRequests([]);
    }
  }, [fetchRequests, user, authLoading]);

  // Start/stop polling for active put.io transfers (admin only)
  useEffect(() => {
    if (!user || !user.isAdmin) {
      // Clear any existing polling if user is not admin
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
      return;
    }

    const activeTransfers = requests.filter(request => 
      request.putioTransferId && 
      request.putioTransferStatus &&
      request.status === 'acquiring' &&
      ['DOWNLOADING', 'SEEDING'].includes(request.putioTransferStatus) &&
      (request.putioTransferProgress || 0) < 100
    );

    if (activeTransfers.length > 0 && !pollingIntervalRef.current) {
      // Start polling only if there are active transfers and we're not already polling
      console.log(`Starting polling for ${activeTransfers.length} active put.io transfers...`);
      
      pollingIntervalRef.current = window.setInterval(() => {
        fetchRequests();
      }, 30000);
    } else if (activeTransfers.length === 0 && pollingIntervalRef.current) {
      // Stop polling if no active transfers
      console.log('All put.io transfers completed - stopping polling');
      clearInterval(pollingIntervalRef.current);
      pollingIntervalRef.current = null;
    }

    // Cleanup interval on unmount
    return () => {
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
    };
  }, [user, requests, fetchRequests]); // Dependencies: user for admin check, requests for filtering active transfers, fetchRequests for polling

  // Listen for Plex availability updates using EventBus
  useEffect(() => {
    const unsubscribe = EventBus.on('request:movie-availability-update', (event) => {
      const { movieId, isAvailable } = event;

      // Update the movie's availability status in requests
      setRequests(prev => prev.map(request => {
        if (request.movie.id === movieId) {
          return {
            ...request,
            movie: {
              ...request.movie,
              isAvailableOnPlex: isAvailable
            }
          };
        }
        return request;
      }));

      console.log(`📺 Updated movie availability: ${movieId} -> ${isAvailable ? 'Available' : 'Not Available'}`);
    });

    return unsubscribe;
  }, []);

  // Check if we need to start/stop polling when requests change
  useEffect(() => {
    if (!user?.isAdmin || !pollingIntervalRef.current) {
      return;
    }

    const activeTransfers = requests.filter(request => 
      request.putioTransferId && 
      request.putioTransferStatus &&
      request.status === 'acquiring' &&
      ['DOWNLOADING', 'SEEDING'].includes(request.putioTransferStatus) &&
      (request.putioTransferProgress || 0) < 100
    );

    if (activeTransfers.length === 0) {
      console.log('All put.io transfers completed - stopping polling');
      clearInterval(pollingIntervalRef.current);
      pollingIntervalRef.current = null;
    }
  }, [requests, user?.isAdmin]);

  const contextValue = useMemo(() => ({
    requests,
    loading,
    addRequest,
    addRequestWithAvailability,
    updateRequestStatus,
    updateRequestScreener,
    deleteRequest,
    fetchRequests,
    isMovieRequested,
    isMovieRequestedByAnyone,
    getMovieRequestStatus,
    getMovieReadySources,
  }), [requests, loading, addRequest, addRequestWithAvailability, updateRequestStatus, updateRequestScreener, deleteRequest, fetchRequests, isMovieRequested, isMovieRequestedByAnyone, getMovieRequestStatus, getMovieReadySources]);

  return (
    <RequestContext.Provider value={contextValue}>
      {children}
    </RequestContext.Provider>
  );
};