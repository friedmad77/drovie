import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../features/authentication/AuthContext';
import { useRequests } from '../contexts/RequestContext';
import { useServerEvents } from '../contexts/ServerEventsContext';
import apiClient from '../utils/apiClient';
import type { TVEpisodeRequest } from '../types';

/**
 * Returns the number of requests currently "ready for download" for admins.
 *
 * Matches existing homepage logic:
 * - Movies: (status === 'wanted' && torrentAvailability.count > 0) OR status === 'acquiring'
 * - TV episodes: (status === 'wanted' && torrent_count > 0) OR status === 'acquiring'
 */
export function useReadyForDownloadBadgeCount(): number {
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;

  const { requests, fetchRequests } = useRequests();
  const { subscribe } = useServerEvents();

  const [episodeRequests, setEpisodeRequests] = useState<TVEpisodeRequest[]>([]);

  const fetchEpisodeRequests = useCallback(async () => {
    // Only admins should fetch and see global ready-for-download counts.
    if (!isAdmin) {
      setEpisodeRequests([]);
      return;
    }

    const token = localStorage.getItem('authToken');
    if (!token) {
      setEpisodeRequests([]);
      return;
    }

    try {
      const data = await apiClient.getTVEpisodeRequests();
      setEpisodeRequests(data);
    } catch (error) {
      console.error('Failed to fetch TV episode requests for badge:', error);
      // Keep previous data on error to avoid flicker.
    }
  }, [isAdmin]);

  // Initial load + reset when admin status changes
  useEffect(() => {
    void fetchEpisodeRequests();
  }, [fetchEpisodeRequests]);

  // Keep counts in sync with server changes
  useEffect(() => {
    if (!isAdmin) return;

    const unsubscribe = subscribe('request:changed', () => {
      void fetchRequests();
      void fetchEpisodeRequests();
    });

    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe, isAdmin]); // fetchRequests/fetchEpisodeRequests intentionally omitted to avoid resubscriptions

  const readyMovieCount = useMemo(() => {
    if (!isAdmin) return 0;
    return requests.filter(req =>
      (req.status === 'wanted' && req.torrentAvailability != null && (req.torrentAvailability.count || 0) > 0) ||
      req.status === 'acquiring'
    ).length;
  }, [requests, isAdmin]);

  const readyEpisodeCount = useMemo(() => {
    if (!isAdmin) return 0;
    return episodeRequests.filter(req =>
      (req.status === 'wanted' && req.torrent_count != null && req.torrent_count > 0) ||
      req.status === 'acquiring'
    ).length;
  }, [episodeRequests, isAdmin]);

  return readyMovieCount + readyEpisodeCount;
}

