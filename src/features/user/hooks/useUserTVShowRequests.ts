import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../authentication/AuthContext';
import { TVShowRequest } from '../../../shared/types';
import { EventBus } from '../../../shared/events/EventBus';
import { sdk } from '../../../shared/graphql';
import { transformGraphQLTVShowRequest } from '../../tv-shows/contexts/UnifiedTVShowContext';

export const useUserTVShowRequests = () => {
  const [requests, setRequests] = useState<TVShowRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const { user, isAuthenticated } = useAuth();
  
  // Use ref to break circular dependency for event listener
  const fetchUserTVShowRequestsRef = useRef<() => Promise<void>>();

  const fetchUserTVShowRequests = useCallback(async () => {
    if (!user || !isAuthenticated) {
      setRequests([]);
      return;
    }

    try {
      setLoading(true);
      
      // Use GraphQL to fetch user-specific TV show requests
      const response = await sdk.GetTVShowRequests({
        filter: {
          username: user.username,
        },
        pagination: { limit: 100, offset: 0 },
      });
      
      const mappedRequests = response.tvShowRequests.nodes.map(transformGraphQLTVShowRequest);
      setRequests(mappedRequests);
    } catch (error) {
      console.error('Failed to fetch user TV show requests:', error);
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [user, isAuthenticated]);

  // Assign function to ref to break circular dependency
  fetchUserTVShowRequestsRef.current = fetchUserTVShowRequests;

  useEffect(() => {
    fetchUserTVShowRequests();
  }, [fetchUserTVShowRequests]);

  // Listen for request changes to refresh data via EventBus
  useEffect(() => {
    const handleRequestChange = () => {
      if (fetchUserTVShowRequestsRef.current) {
        fetchUserTVShowRequestsRef.current();
      }
    };

    // Subscribe to EventBus request:changed events
    const unsubscribe = EventBus.on('request:changed', handleRequestChange);

    return unsubscribe;
  }, []); // Empty dependency array to avoid recreating the effect

  // Calculate active requests (wanted + acquiring) that are not archived
  // Note: 'available' status means the TV show is already on Plex, so it's fulfilled (not active)
  const activeRequests = requests.filter(req =>
    ['wanted', 'acquiring'].includes(req.status) && !req.archivedAt
  );
  const activeRequestCount = activeRequests.length;

  return {
    requests,
    activeRequests,
    activeRequestCount,
    loading,
    refetch: fetchUserTVShowRequests,
  };
};
