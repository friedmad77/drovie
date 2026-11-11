import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { useAuth } from '../../features/authentication/AuthContext';

interface WatchlistContextType {
  watchlistMap: Record<number, string>; // tmdbId → plexRatingKey
  isLoading: boolean;
  isOnWatchlist: (tmdbId: number) => boolean;
  getRatingKey: (tmdbId: number) => string | undefined;
  addToWatchlist: (tmdbId: number, title: string, mediaType: 'movie' | 'show') => Promise<void>;
  removeFromWatchlist: (tmdbId: number) => Promise<void>;
  refreshWatchlist: () => Promise<void>;
}

const WatchlistContext = createContext<WatchlistContextType | undefined>(undefined);

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem('authToken');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
  };
}

export const WatchlistProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const [watchlistMap, setWatchlistMap] = useState<Record<number, string>>({});
  const [isLoading, setIsLoading] = useState(false);
  const hasFetched = useRef(false);

  const fetchWatchlist = useCallback(async () => {
    if (!isAuthenticated || !user?.hasPlexToken) return;

    setIsLoading(true);
    try {
      const response = await fetch('/api/movies/plex/watchlist', {
        headers: getAuthHeaders()
      });
      if (!response.ok) {
        if (response.status === 401) {
          setWatchlistMap({});
          return;
        }
        throw new Error('Failed to fetch watchlist');
      }
      const data = await response.json();
      setWatchlistMap(data.watchlistMap || {});
    } catch (error) {
      console.error('[Watchlist] Error fetching watchlist:', error);
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated, user?.hasPlexToken]);

  useEffect(() => {
    if (isAuthenticated && user?.hasPlexToken && !hasFetched.current) {
      hasFetched.current = true;
      fetchWatchlist();
    }
    if (!isAuthenticated) {
      hasFetched.current = false;
      setWatchlistMap({});
    }
  }, [isAuthenticated, user?.hasPlexToken, fetchWatchlist]);

  const isOnWatchlist = useCallback((tmdbId: number) => {
    return tmdbId in watchlistMap;
  }, [watchlistMap]);

  const getRatingKey = useCallback((tmdbId: number) => {
    return watchlistMap[tmdbId];
  }, [watchlistMap]);

  const addToWatchlist = useCallback(async (tmdbId: number, title: string, mediaType: 'movie' | 'show') => {
    // Optimistic update with placeholder ratingKey
    setWatchlistMap(prev => ({ ...prev, [tmdbId]: '__pending__' }));

    try {
      const response = await fetch('/api/movies/plex/watchlist/add', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ tmdbId, title, mediaType })
      });
      if (!response.ok) throw new Error('Failed to add to watchlist');
      const data = await response.json();
      // Update with real ratingKey
      setWatchlistMap(prev => ({ ...prev, [tmdbId]: data.ratingKey }));
    } catch (error) {
      console.error('[Watchlist] Error adding to watchlist:', error);
      // Revert optimistic update
      setWatchlistMap(prev => {
        const next = { ...prev };
        delete next[tmdbId];
        return next;
      });
      throw error;
    }
  }, []);

  const removeFromWatchlist = useCallback(async (tmdbId: number) => {
    const ratingKey = watchlistMap[tmdbId];
    if (!ratingKey) return;

    // Optimistic update
    setWatchlistMap(prev => {
      const next = { ...prev };
      delete next[tmdbId];
      return next;
    });

    try {
      const response = await fetch('/api/movies/plex/watchlist/remove', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ ratingKey })
      });
      if (!response.ok) throw new Error('Failed to remove from watchlist');
    } catch (error) {
      console.error('[Watchlist] Error removing from watchlist:', error);
      // Revert optimistic update
      setWatchlistMap(prev => ({ ...prev, [tmdbId]: ratingKey }));
      throw error;
    }
  }, [watchlistMap]);

  const value: WatchlistContextType = {
    watchlistMap,
    isLoading,
    isOnWatchlist,
    getRatingKey,
    addToWatchlist,
    removeFromWatchlist,
    refreshWatchlist: fetchWatchlist,
  };

  return (
    <WatchlistContext.Provider value={value}>
      {children}
    </WatchlistContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useWatchlist = (): WatchlistContextType => {
  const context = useContext(WatchlistContext);
  if (!context) {
    throw new Error('useWatchlist must be used within a WatchlistProvider');
  }
  return context;
};
