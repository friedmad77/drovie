import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../features/authentication/AuthContext';
import { useRequests } from '../contexts/RequestContext';
import { useServerEvents } from '../contexts/ServerEventsContext';
import apiClient from '../utils/apiClient';
import type { TVEpisodeRequest } from '../types';
import { countQueue } from '../../features/requests/utils/queueCounts';

/** Fired on window once the user's Requests page has been marked seen. */
export const REQUESTS_SEEN_EVENT = 'requests:seen';

/**
 * The number on the Requests nav item.
 *
 * - Admins: requests waiting for approval plus ones ready to download. Same rule as the
 *   Home "Requests need you" card (countQueue), so the two always agree.
 * - Everyone else: their own requests that reached Plex since they last opened Requests
 *   (a show counts once). Opening Requests clears it.
 */
export function useRequestsBadgeCount(): number {
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const isSignedIn = !!user;

  const { requests, fetchRequests } = useRequests();
  const { subscribe } = useServerEvents();

  const [episodeRequests, setEpisodeRequests] = useState<TVEpisodeRequest[]>([]);
  const [unseenCount, setUnseenCount] = useState(0);
  // Bumped whenever Requests is marked seen, so a count fetched before that can't land after it.
  const seenGeneration = useRef(0);

  const fetchEpisodeRequests = useCallback(async () => {
    if (!isAdmin || !localStorage.getItem('authToken')) {
      setEpisodeRequests([]);
      return;
    }
    try {
      setEpisodeRequests(await apiClient.getTVEpisodeRequests());
    } catch (error) {
      console.error('Failed to fetch TV episode requests for badge:', error);
      // Keep previous data on error to avoid flicker.
    }
  }, [isAdmin]);

  const fetchUnseenCount = useCallback(async () => {
    if (isAdmin || !isSignedIn || !localStorage.getItem('authToken')) {
      setUnseenCount(0);
      return;
    }
    const generation = seenGeneration.current;
    try {
      const { count } = await apiClient.getUnseenAvailableCount();
      if (generation === seenGeneration.current) setUnseenCount(count);
    } catch (error) {
      console.error('Failed to fetch unseen available count for badge:', error);
    }
  }, [isAdmin, isSignedIn]);

  useEffect(() => {
    void fetchEpisodeRequests();
    void fetchUnseenCount();
  }, [fetchEpisodeRequests, fetchUnseenCount]);

  useEffect(() => {
    const onSeen = () => {
      seenGeneration.current += 1;
      setUnseenCount(0);
    };
    window.addEventListener(REQUESTS_SEEN_EVENT, onSeen);
    return () => window.removeEventListener(REQUESTS_SEEN_EVENT, onSeen);
  }, []);

  // Keep counts in sync with server changes
  useEffect(() => {
    if (!isSignedIn) return;
    const unsubscribe = subscribe('request:changed', () => {
      if (isAdmin) {
        void fetchRequests();
        void fetchEpisodeRequests();
      } else {
        void fetchUnseenCount();
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe, isAdmin, isSignedIn]); // fetchers intentionally omitted to avoid resubscriptions

  return useMemo(() => {
    if (!isAdmin) return unseenCount;
    const { approvals, readyToDownload } = countQueue(requests, episodeRequests);
    return approvals + readyToDownload;
  }, [requests, episodeRequests, isAdmin, unseenCount]);
}
