import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../authentication/AuthContext';
import { useSectionConfigRefresh } from './useSectionConfigRefresh';

interface SectionConfig {
  sectionOrder: string[];
  sectionTitles: Record<string, string>;
  sectionEnabled: Record<string, boolean>;
}

/**
 * The last configuration the server returned, so Home and Discover render their
 * shelves straight away when you come back to them instead of blanking while
 * this refetches (PLX-309). Scoped to the token so a different sign-in never
 * sees it. The fetch still runs on every mount and replaces it.
 */
let lastFetched: { token: string; config: SectionConfig } | null = null;

const cachedFor = (token: string | null | undefined): SectionConfig | null =>
  token && lastFetched?.token === token ? lastFetched.config : null;

export const useSectionConfig = () => {
  const { isAuthenticated, token, loading: authLoading } = useAuth();
  const [sectionConfig, setSectionConfig] = useState<SectionConfig | null>(() => cachedFor(token));
  const [loading, setLoading] = useState(() => cachedFor(token) === null);
  const [error, setError] = useState<string | null>(null);
  const { subscribeToRefresh } = useSectionConfigRefresh();

  const fetchSectionConfig = useCallback(async () => {
    // Don't fetch if auth is loading, not authenticated, or no token
    if (authLoading || !isAuthenticated || !token) {
      setLoading(false);
      // Set default config when not authenticated
      const defaultConfig: SectionConfig = {
        sectionOrder: ['ready-for-download', 'pending-approvals', 'user-requests', 'continue-watching', 'featured-movies', 'featured-tv', 'popular-people', 'in-theaters', 'streaming-movies', 'streaming-tv', 'recently-added-tv', 'recently-added-movies', 'request-stats'],
        sectionTitles: {
          'pending-approvals': 'Awaiting Availability',
          'ready-for-download': 'Ready for Download',
          'user-requests': 'Your Movie Requests',
          'continue-watching': 'Continue Watching',
          'for-you': 'For You',
          'featured-movies': 'Trending This Week',
          'featured-tv': 'Trending TV Shows This Week',
          'popular-people': 'Popular People',
          'in-theaters': 'In Theaters Now',
          'streaming-movies': 'Streaming Movie Charts',
          'streaming-tv': 'Popular Streaming TV Shows',
          'recently-added-tv': 'TV Recently Added to Plex',
          'recently-added-movies': 'Recently Added to Plex',
          'request-stats': 'Your Request Stats'
        },
        sectionEnabled: {
          'pending-approvals': true,
          'ready-for-download': true,
          'user-requests': true,
          'continue-watching': true,
          'featured-movies': true,
          'featured-tv': true,
          'popular-people': true,
          'in-theaters': true,
          'streaming-movies': true,
          'streaming-tv': true,
          'recently-added-tv': true,
          'recently-added-movies': true,
          'request-stats': true
        }
      };
      setSectionConfig(defaultConfig);
      return;
    }

    const remember = (config: SectionConfig) => {
      lastFetched = { token, config };
      setSectionConfig(config);
    };

    try {
      // Revalidate quietly when we already have an answer to show.
      if (!cachedFor(token)) setLoading(true);
      setError(null);

      // Try to get section config from admin endpoint first
      const response = await fetch('/api/settings/sections', {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const config = await response.json();
        remember(config);
      } else {
        // Fallback to public settings if admin endpoint fails (e.g., for non-admin users)
        const headers: HeadersInit = {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        };

        const publicResponse = await fetch('/api/settings/public', { headers });
        if (publicResponse.ok) {
          const publicSettings = await publicResponse.json();
          
          // Check if section config is available in public settings
          if (publicSettings._sectionConfig) {
            const sectionConfig = JSON.parse(publicSettings._sectionConfig);
            remember(sectionConfig);
          } else {
            // Create default config from public settings if no section config
            const defaultConfig: SectionConfig = {
              sectionOrder: ['ready-for-download', 'pending-approvals', 'user-requests', 'continue-watching', 'featured-movies', 'featured-tv', 'popular-people', 'in-theaters', 'streaming-movies', 'streaming-tv', 'recently-added-tv', 'recently-added-movies', 'request-stats'],
              sectionTitles: {
                'pending-approvals': 'Awaiting Availability',
                'ready-for-download': 'Ready for Download',
                'user-requests': 'Your Movie Requests',
                'continue-watching': 'Continue Watching',
                'featured-movies': 'Trending This Week',
                'featured-tv': 'Trending TV Shows This Week',
                'popular-people': 'Popular People',
                'in-theaters': 'In Theaters Now',
                'streaming-movies': 'Streaming Movie Charts',
                'streaming-tv': 'Popular Streaming TV Shows',
                'recently-added-tv': 'TV Recently Added to Plex',
                'recently-added-movies': 'Recently Added to Plex',
                'request-stats': 'Your Request Stats'
              },
              sectionEnabled: {
                'pending-approvals': true,
                'ready-for-download': true,
                'user-requests': true,
                'continue-watching': publicSettings.enable_continue_watching !== 'false',
                'featured-movies': publicSettings.enable_trending_movies === 'true',
                'featured-tv': publicSettings.enable_featured_tv_shows === 'true',
                'popular-people': publicSettings.enable_popular_people === 'true',
                'in-theaters': publicSettings.enable_in_theaters === 'true',
                'streaming-movies': publicSettings.enable_streaming_movies === 'true',
                'streaming-tv': publicSettings.enable_streaming_tv_shows === 'true',
                'recently-added-tv': publicSettings.enable_recently_added_tv_shows === 'true',
                'recently-added-movies': publicSettings.enable_recently_added === 'true',
                'request-stats': publicSettings.enable_request_statistics === 'true'
              }
            };
            setSectionConfig(defaultConfig);
          }
        } else {
          // If public endpoint also fails, set fallback config to ensure sections are still available
          console.warn('Failed to fetch public settings for section config:', publicResponse.status, publicResponse.statusText);
          setError(`Failed to fetch section configuration: ${publicResponse.status} ${publicResponse.statusText}`);
          
          // Set fallback config with all sections disabled by default
          const fallbackConfig: SectionConfig = {
            sectionOrder: ['ready-for-download', 'pending-approvals', 'user-requests', 'continue-watching', 'featured-movies', 'featured-tv', 'popular-people', 'in-theaters', 'streaming-movies', 'streaming-tv', 'recently-added-tv', 'recently-added-movies', 'request-stats'],
            sectionTitles: {
              'pending-approvals': 'Awaiting Availability',
              'ready-for-download': 'Ready for Download',
              'user-requests': 'Your Movie Requests',
              'continue-watching': 'Continue Watching',
              'featured-movies': 'Trending This Week',
              'featured-tv': 'Trending TV Shows This Week',
              'popular-people': 'Popular People',
              'in-theaters': 'In Theaters Now',
              'streaming-movies': 'Streaming Movie Charts',
              'streaming-tv': 'Popular Streaming TV Shows',
              'recently-added-tv': 'TV Recently Added to Plex',
              'recently-added-movies': 'Recently Added to Plex',
              'request-stats': 'Your Request Stats'
            },
            sectionEnabled: {
              'pending-approvals': true,
              'ready-for-download': true,
              'user-requests': true,
              'continue-watching': false,
              'featured-movies': false,
              'featured-tv': false,
              'popular-people': false,
              'in-theaters': false,
              'streaming-movies': false,
              'streaming-tv': false,
              'recently-added-tv': false,
              'recently-added-movies': false,
              'request-stats': false
            }
          };
          setSectionConfig(fallbackConfig);
        }
      }
    } catch (err) {
      console.error('Error fetching section configuration:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch section configuration');

      // Fallback to hard-coded defaults
      const fallbackConfig: SectionConfig = {
        sectionOrder: ['ready-for-download', 'pending-approvals', 'user-requests', 'continue-watching', 'featured-movies', 'featured-tv', 'popular-people', 'in-theaters', 'streaming-movies', 'streaming-tv', 'recently-added-tv', 'recently-added-movies', 'request-stats'],
        sectionTitles: {
          'pending-approvals': 'Awaiting Availability',
          'ready-for-download': 'Ready for Download',
          'user-requests': 'Your Movie Requests',
          'continue-watching': 'Continue Watching',
          'for-you': 'For You',
          'featured-movies': 'Trending This Week',
          'featured-tv': 'Trending TV Shows This Week',
          'popular-people': 'Popular People',
          'in-theaters': 'In Theaters Now',
          'streaming-movies': 'Streaming Movie Charts',
          'streaming-tv': 'Popular Streaming TV Shows',
          'recently-added-tv': 'TV Recently Added to Plex',
          'recently-added-movies': 'Recently Added to Plex',
          'request-stats': 'Your Request Stats'
        },
        sectionEnabled: {
          'pending-approvals': true,
          'ready-for-download': true,
          'user-requests': true,
          'continue-watching': false,
          'featured-movies': false,
          'featured-tv': false,
          'popular-people': false,
          'in-theaters': false,
          'streaming-movies': false,
          'streaming-tv': false,
          'recently-added-tv': false,
          'recently-added-movies': false,
          'request-stats': false
        }
      };
      setSectionConfig(fallbackConfig);
    } finally {
      setLoading(false);
    }
  }, [authLoading, isAuthenticated, token]);

  useEffect(() => {
    fetchSectionConfig();
  }, [fetchSectionConfig]);

  // Subscribe to refresh events
  useEffect(() => {
    const unsubscribe = subscribeToRefresh(() => {
      console.log('🔄 useSectionConfig: Refresh triggered');
      fetchSectionConfig();
    });
    return unsubscribe;
  }, [subscribeToRefresh, fetchSectionConfig]);

  // Force refresh on component mount/remount by checking if data is stale
  useEffect(() => {
    const forceRefreshKey = 'sectionConfig_forceRefresh';
    
    // Check if we should force a refresh
    const shouldForceRefresh = localStorage.getItem(forceRefreshKey) === 'true';
    if (shouldForceRefresh) {
      console.log('🔄 useSectionConfig: Force refresh detected, refetching data');
      localStorage.removeItem(forceRefreshKey);
      setTimeout(() => fetchSectionConfig(), 100); // Small delay to ensure component is mounted
    }
  }, [fetchSectionConfig]);

  const getSectionTitle = (sectionId: string) => {
    // Try both hyphen and underscore versions for backward compatibility
    const hyphenId = sectionId;
    const underscoreId = sectionId.replace(/-/g, '_');
    
    const title = sectionConfig?.sectionTitles[hyphenId] || 
                 sectionConfig?.sectionTitles[underscoreId];
    
    // If no title found, return default titles
    if (!title) {
      const defaultTitles: Record<string, string> = {
        'pending-approvals': 'Awaiting Availability',
        'ready-for-download': 'Ready for Download',
        'user-requests': 'Your Movie Requests',
        'continue-watching': 'Continue Watching',
        'for-you': 'For You',
        'featured-movies': 'Trending This Week',
        'featured-tv': 'Trending TV Shows This Week',
        'popular-people': 'Popular People',
        'in-theaters': 'In Theaters Now',
        'streaming-movies': 'Streaming Movie Charts',
        'streaming-tv': 'Popular Streaming TV Shows',
        'recently-added-tv': 'TV Recently Added to Plex',
        'recently-added-movies': 'Recently Added to Plex',
        'request-stats': 'Your Request Stats'
      };
      return defaultTitles[sectionId] || sectionId;
    }

    return title;
  };

  const isSectionEnabled = (sectionId: string) => {
    return sectionConfig?.sectionEnabled[sectionId] ?? false;
  };

  const getSectionOrder = () => {
    const order = sectionConfig?.sectionOrder || [];
    // If sectionOrder is empty, return default order
    if (order.length === 0) {
      return ['ready-for-download', 'pending-approvals', 'user-requests', 'continue-watching', 'for-you', 'featured-movies', 'featured-tv', 'in-theaters', 'streaming-movies', 'streaming-tv', 'recently-added-tv', 'recently-added-movies', 'request-stats'];
    }
    return order;
  };

  const refreshSectionConfig = useCallback(async () => {
    await fetchSectionConfig();
  }, [fetchSectionConfig]);

  return {
    sectionConfig,
    loading,
    error,
    getSectionTitle,
    isSectionEnabled,
    getSectionOrder,
    refreshSectionConfig
  };
};