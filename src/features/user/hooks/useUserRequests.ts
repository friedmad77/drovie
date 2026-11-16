import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../authentication/AuthContext';
import { api } from '../../../shared/utils/api';
import { MovieRequest } from '../../../shared/types';
import { EventBus } from '../../../shared/events/EventBus';

export const useUserRequests = () => {
  const [requests, setRequests] = useState<MovieRequest[]>([]);
  const [loading, setLoading] = useState(false);
  // False until the first fetch settles, so callers can tell "not loaded yet" from "no requests" (PLX-322).
  const [hasLoaded, setHasLoaded] = useState(false);
  const { user, isAuthenticated } = useAuth();
  
  // Use ref to break circular dependency for event listener
  const fetchUserRequestsRef = useRef<() => Promise<void>>();

  const fetchUserRequests = useCallback(async () => {
    if (!user || !isAuthenticated) {
      setRequests([]);
      setHasLoaded(true);
      return;
    }

    try {
      setLoading(true);
      const userRequests = await api.getUserRequests(user.username);
      setRequests(userRequests);
    } catch (error) {
      console.error('Failed to fetch user requests:', error);
      setRequests([]);
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [user, isAuthenticated]);

  // Assign function to ref to break circular dependency
  fetchUserRequestsRef.current = fetchUserRequests;

  useEffect(() => {
    fetchUserRequests();
  }, [fetchUserRequests]);

  // Listen for request changes to refresh data via EventBus
  useEffect(() => {
    const handleRequestChange = () => {
      if (fetchUserRequestsRef.current) {
        fetchUserRequestsRef.current();
      }
    };

    // Subscribe to EventBus request:changed events
    const unsubscribe = EventBus.on('request:changed', handleRequestChange);

    return unsubscribe;
  }, []); // Empty dependency array to avoid recreating the effect

  // Calculate active requests (wanted + acquiring) that are not archived
  // Note: 'available' status means the movie is already on Plex, so it's fulfilled (not active)
  const activeRequests = requests.filter(req =>
    ['wanted', 'acquiring'].includes(req.status) && !req.archivedAt
  );
  const activeRequestCount = activeRequests.length;

  return {
    requests,
    activeRequests,
    activeRequestCount,
    loading,
    hasLoaded,
    refetch: fetchUserRequests,
  };
};