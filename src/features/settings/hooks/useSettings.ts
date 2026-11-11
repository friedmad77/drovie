import { useState, useEffect } from 'react';

interface PublicSettings {
  enable_request_statistics?: string;
  enable_trending_movies?: string;
  show_in_theaters?: string;
  isStreamingMoviesEnabled?: string;
  enable_recently_added?: string;
  enable_torrent_search?: string;
  curated_lists_enabled?: string;
  [key: string]: string | undefined;
}

/**
 * @deprecated Use useSettings from SettingsContext instead for better performance and centralized state management
 */
export const usePublicSettings = () => {
  const [settings, setSettings] = useState<PublicSettings>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchPublicSettings = async () => {
      try {
        setLoading(true);
        setError(null);

        const response = await fetch('/api/settings/public');
        
        if (!response.ok) {
          throw new Error('Failed to fetch settings');
        }
        
        const data: PublicSettings = await response.json();
        setSettings(data);
      } catch (err) {
        console.error('Error fetching public settings:', err);
        setError(err instanceof Error ? err.message : 'Failed to load settings');
        // Set default values if fetch fails
        setSettings({
          enable_request_statistics: 'true',
          enable_trending_movies: 'true',
          show_in_theaters: 'true',
          isStreamingMoviesEnabled: 'true',
          enable_recently_added: 'true',
          show_related_movies: 'true',
          enable_torrent_search: 'true',
          curated_lists_enabled: 'true'
        });
      } finally {
        setLoading(false);
      }
    };

    fetchPublicSettings();
  }, []);

  // Helper functions to check specific settings
  const isRequestStatsEnabled = settings.enable_request_statistics === 'true';
  const isTrendingMoviesEnabled = settings.enable_trending_movies === 'true';
  const isInTheatersEnabled = settings.show_in_theaters === 'true';
  const isStreamingMoviesEnabled = settings.isStreamingMoviesEnabled === 'true';
  const isRecentlyAddedEnabled = settings.enable_recently_added === 'true';
  const isRelatedMoviesEnabled = settings.show_related_movies === 'true';
  const isTorrentSearchEnabled = settings.enable_torrent_search === 'true';
  const isCuratedListsEnabled = settings.curated_lists_enabled === 'true';

  return {
    settings,
    loading,
    error,
    isRequestStatsEnabled,
    isTrendingMoviesEnabled,
    isInTheatersEnabled,
    isStreamingMoviesEnabled,
    isRecentlyAddedEnabled,
    isRelatedMoviesEnabled,
    isTorrentSearchEnabled,
    isCuratedListsEnabled
  };
};