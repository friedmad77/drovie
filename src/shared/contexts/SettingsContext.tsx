import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { useAuth } from '../../features/authentication/AuthContext';
import { sdk, PublicSettingsQuery } from '../graphql';

export interface PublicSettings {
  enable_request_statistics?: string;
  enable_trending_movies?: string;
  enable_featured_tv_shows?: string;
  enable_in_theaters?: string;
  enable_streaming_movies?: string;
  enable_streaming_tv_shows?: string;
  enable_recently_added_tv_shows?: string;
  enable_recently_added?: string;
  enable_continue_watching?: string;
  enable_for_you?: string;
  enable_torrent_search?: string;
  curated_lists_enabled?: string;
  enable_curated_lists_promo?: string;
  show_related_movies?: string;
  [key: string]: string | undefined;
}

interface SettingsContextType {
  // Raw settings data
  settings: PublicSettings;
  loading: boolean;
  error: string | null;

  // Helper methods
  refreshSettings: () => Promise<void>;
  getSetting: (key: string, defaultValue?: string) => string;

  // Convenience boolean flags
  isRequestStatsEnabled: boolean;
  isTrendingMoviesEnabled: boolean;
  isFeaturedTVShowsEnabled: boolean;
  isInTheatersEnabled: boolean;
  isStreamingMoviesEnabled: boolean;
  isStreamingTVShowsEnabled: boolean;
  isRecentlyAddedTVShowsEnabled: boolean;
  isRecentlyAddedEnabled: boolean;
  isContinueWatchingEnabled: boolean;
  isForYouEnabled: boolean;
  isRelatedMoviesEnabled: boolean;
  isTorrentSearchEnabled: boolean;
  isCuratedListsEnabled: boolean;
  isCuratedListsPromoEnabled: boolean;
  isTVShowsEnabled: boolean;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

interface SettingsProviderProps {
  children: ReactNode;
}

// Default settings used when not authenticated or on error
const DEFAULT_SETTINGS: PublicSettings = {
  enable_request_statistics: 'true',
  enable_trending_movies: 'true',
  enable_featured_tv_shows: 'true',
  enable_in_theaters: 'true',
  enable_streaming_movies: 'true',
  enable_streaming_tv_shows: 'true',
  enable_recently_added_tv_shows: 'true',
  enable_recently_added: 'true',
  enable_continue_watching: 'true',
  enable_for_you: 'true',
  show_related_movies: 'true',
  enable_torrent_search: 'true',
  curated_lists_enabled: 'true',
  enable_curated_lists_promo: 'true'
};

/**
 * Transform GraphQL response to legacy settings format
 * This maintains backwards compatibility with existing code
 */
function transformGraphQLResponse(data: PublicSettingsQuery['publicSettings']): PublicSettings {
  return {
    enable_request_statistics: data.enableRequestStatistics ? 'true' : 'false',
    enable_trending_movies: data.enableTrendingMovies ? 'true' : 'false',
    enable_featured_tv_shows: data.enableFeaturedTVShows ? 'true' : 'false',
    enable_in_theaters: data.enableInTheaters ? 'true' : 'false',
    enable_streaming_movies: data.enableStreamingMovies ? 'true' : 'false',
    enable_streaming_tv_shows: data.enableStreamingTVShows ? 'true' : 'false',
    enable_recently_added_tv_shows: data.enableRecentlyAddedTVShows ? 'true' : 'false',
    enable_recently_added: data.enableRecentlyAdded ? 'true' : 'false',
    // Continue watching defaults to true if not in GraphQL schema yet
    enable_continue_watching: (data as unknown as { enableContinueWatching?: boolean }).enableContinueWatching !== undefined
      ? ((data as unknown as { enableContinueWatching?: boolean }).enableContinueWatching ? 'true' : 'false')
      : 'true',
    show_related_movies: data.showRelatedMovies ? 'true' : 'false',
    enable_torrent_search: data.enableTorrentSearch ? 'true' : 'false',
    curated_lists_enabled: data.curatedListsEnabled ? 'true' : 'false',
    enable_curated_lists_promo: data.enableCuratedListsPromo ? 'true' : 'false',
  };
}

export const SettingsProvider: React.FC<SettingsProviderProps> = ({ children }) => {
  const { isAuthenticated, token, loading: authLoading } = useAuth();
  const [settings, setSettings] = useState<PublicSettings>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /**
   * Fetch settings via GraphQL (primary method)
   */
  const fetchViaGraphQL = useCallback(async (): Promise<PublicSettings> => {
    const response = await sdk.PublicSettings();
    return transformGraphQLResponse(response.publicSettings);
  }, []);

  /**
   * Fetch settings via REST (fallback method)
   */
  const fetchViaREST = useCallback(async (): Promise<PublicSettings> => {
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    };

    const response = await fetch('/api/settings/public', { headers });

    if (!response.ok) {
      throw new Error('Failed to fetch settings via REST');
    }

    return response.json();
  }, [token]);

  const fetchPublicSettings = useCallback(async () => {
    // Only fetch if auth is complete, user is authenticated, and has a token
    if (authLoading || !isAuthenticated || !token) {
      setLoading(false);
      // Set default values when not authenticated (login page)
      setSettings(DEFAULT_SETTINGS);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      // Try GraphQL first, fall back to REST if it fails
      let data: PublicSettings;
      try {
        data = await fetchViaGraphQL();
      } catch (graphqlError) {
        console.warn('[Settings] GraphQL fetch failed, falling back to REST:', graphqlError);
        data = await fetchViaREST();
      }

      setSettings(data);
    } catch (err) {
      console.error('Error fetching public settings:', err);
      setError(err instanceof Error ? err.message : 'Failed to load settings');
      // Set default values if fetch fails
      setSettings(DEFAULT_SETTINGS);
    } finally {
      setLoading(false);
    }
  }, [authLoading, isAuthenticated, token, fetchViaGraphQL, fetchViaREST]);

  useEffect(() => {
    fetchPublicSettings();
  }, [fetchPublicSettings]);

  const refreshSettings = useCallback(async () => {
    await fetchPublicSettings();
  }, [fetchPublicSettings]);

  const getSetting = useCallback((key: string, defaultValue: string = 'false') => {
    return settings[key] || defaultValue;
  }, [settings]);

  // Convenience boolean flags - computed from current settings
  const isRequestStatsEnabled = settings.enable_request_statistics === 'true';
  const isTrendingMoviesEnabled = settings.enable_trending_movies === 'true';
  const isFeaturedTVShowsEnabled = settings.enable_featured_tv_shows === 'true';
  const isInTheatersEnabled = settings.enable_in_theaters === 'true';
  const isStreamingMoviesEnabled = settings.enable_streaming_movies === 'true';
  const isStreamingTVShowsEnabled = settings.enable_streaming_tv_shows === 'true';
  const isRecentlyAddedTVShowsEnabled = settings.enable_recently_added_tv_shows === 'true';
  const isRecentlyAddedEnabled = settings.enable_recently_added === 'true';
  // Continue watching defaults to true if setting doesn't exist yet (migration may not have run)
  const isContinueWatchingEnabled = settings.enable_continue_watching !== 'false';
  // For-you defaults to enabled when the backend hasn't stored the flag yet.
  const isForYouEnabled = settings.enable_for_you !== 'false';
  const isRelatedMoviesEnabled = settings.show_related_movies === 'true';
  const isTorrentSearchEnabled = settings.enable_torrent_search === 'true';
  const isCuratedListsEnabled = settings.curated_lists_enabled === 'true';
  const isCuratedListsPromoEnabled = settings.enable_curated_lists_promo === 'true';
  // TV Shows feature is always enabled (feature flag removed)
  const isTVShowsEnabled = true;

  const contextValue: SettingsContextType = {
    settings,
    loading,
    error,
    refreshSettings,
    getSetting,
    isRequestStatsEnabled,
    isTrendingMoviesEnabled,
    isFeaturedTVShowsEnabled,
    isInTheatersEnabled,
    isStreamingMoviesEnabled,
    isStreamingTVShowsEnabled,
    isRecentlyAddedTVShowsEnabled,
    isRecentlyAddedEnabled,
    isContinueWatchingEnabled,
    isForYouEnabled,
    isRelatedMoviesEnabled,
    isTorrentSearchEnabled,
    isCuratedListsEnabled,
    isCuratedListsPromoEnabled,
    isTVShowsEnabled
  };

  return (
    <SettingsContext.Provider value={contextValue}>
      {children}
    </SettingsContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useSettings = (): SettingsContextType => {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
};
