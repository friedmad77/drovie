import React, { useState, useEffect, useCallback } from 'react';
import { HardDrive, Clock, Trash2, Search } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { SettingsSection } from './SettingsSection';
import { SettingField } from './SettingField';
import { SettingsSectionProps } from '../../../shared/types/settings';
import { api } from '../../../shared/utils/api';

interface CacheStats {
  // New database-backed API response cache
  apiResponseCache: {
    total: number;
    expired: number;
    byType: Record<string, { total: number; expired: number }>;
  };
  // TMDB individual item cache (movies + TV shows)
  tmdbCache?: {
    total: number;
    expired: number;
    movies: number;
    tvShows: number;
    oldestEntry: string | null;
    newestEntry: string | null;
  };
  // Legacy memory cache
  legacyCache: {
    tmdbSearch: { total: number; expired: number };
    totalEntries: number;
    totalExpired: number;
  };
  totalEntries: number;
  totalExpired: number;
  lastCleanup: string;
}

interface PlexSyncStats {
  movies: {
    total: number;
    active: number;
    inactive: number;
    last_sync: string | null;
  };
  tvShows: {
    total: number;
    active: number;
    inactive: number;
    last_sync: string | null;
  };
  episodes: {
    total: number;
    active: number;
    inactive: number;
    last_sync: string | null;
  };
}

interface DatabaseSettingsProps extends SettingsSectionProps {
  sectionType: 'cache' | 'movie_availability' | 'scheduler' | 'storage' | 'nas';
  onClearCache?: () => Promise<void>;
  formData?: Record<string, string>;
}

export const DatabaseSettings: React.FC<DatabaseSettingsProps> = ({
  settings,
  onSettingChange,
  loading,
  error,
  success,
  sectionType,
  onClearCache,
  formData = {}
}) => {
  const [clearingCache, setClearingCache] = useState(false);
  const [clearingApiCache, setClearingApiCache] = useState(false);
  const [clearingPlexSync, setClearingPlexSync] = useState(false);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [plexSyncStats, setPlexSyncStats] = useState<PlexSyncStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [runningTorrentCheck, setRunningTorrentCheck] = useState(false);
  const [showApiCacheDetails, setShowApiCacheDetails] = useState(false);

  const fetchCacheStats = useCallback(async () => {
    if (sectionType !== 'cache') return;
    setLoadingStats(true);
    try {
      const response = await api.getCacheStats();
      setCacheStats(response as unknown as CacheStats);
    } catch (error) {
      console.error('Error fetching cache stats:', error);
    } finally {
      setLoadingStats(false);
    }
  }, [sectionType]);

  const fetchPlexSyncStats = useCallback(async () => {
    if (sectionType !== 'cache') return;
    try {
      console.log('Fetching Plex sync stats...');
      const data = await api.get('/api/plex-sync/stats');
      console.log('Plex sync stats data:', data);
      setPlexSyncStats(data as PlexSyncStats);
    } catch (error) {
      console.error('Error fetching Plex sync stats:', error);
      // Set error marker to show error state
      setPlexSyncStats({
        movies: { total: -1, active: 0, inactive: 0, last_sync: null },
        tvShows: { total: -1, active: 0, inactive: 0, last_sync: null },
        episodes: { total: -1, active: 0, inactive: 0, last_sync: null }
      });
    }
  }, [sectionType]);

  const handleClearCache = async () => {
    if (!onClearCache) return;
    setClearingCache(true);
    try {
      await onClearCache();
      // Refresh cache stats after clearing
      await fetchCacheStats();
    } finally {
      setClearingCache(false);
    }
  };

  const handleClearApiCache = async () => {
    setClearingApiCache(true);
    try {
      const response = await fetch('/api/settings/cache/clear/api-responses', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`,
          'Content-Type': 'application/json',
        },
      });
      
      if (response.ok) {
        // Refresh cache stats after clearing
        await fetchCacheStats();
      }
    } catch (error) {
      console.error('Error clearing API response cache:', error);
    } finally {
      setClearingApiCache(false);
    }
  };

  const handleClearPlexSync = async () => {
    setClearingPlexSync(true);
    try {
      const response = await api.post('/api/plex-sync/clear');
      if (response) {
        // Refresh stats after clearing
        await fetchPlexSyncStats();
      }
    } catch (error) {
      console.error('Error clearing Plex sync database:', error);
    } finally {
      setClearingPlexSync(false);
    }
  };

  const handleManualTorrentCheck = async () => {
    setRunningTorrentCheck(true);
    try {
      await api.triggerManualTorrentCheck();
      // Could add success notification here
    } catch (error) {
      console.error('Error triggering manual torrent check:', error);
      // Could add error notification here
    } finally {
      setRunningTorrentCheck(false);
    }
  };

  // Fetch cache stats on component mount for cache section
  useEffect(() => {
    if (sectionType === 'cache') {
      fetchCacheStats();
      fetchPlexSyncStats();
    }
  }, [sectionType, fetchCacheStats, fetchPlexSyncStats]);


  const getSectionConfig = () => {
    if (sectionType === 'cache') {
      return {
        id: 'cache',
        title: 'Cache Management',
        icon: <HardDrive className="h-6 w-6 text-cyan-400" />,
        description: 'Manage application cache and temporary data',
        actions: (
          <div className="flex gap-2">
            <Button
              onClick={handleClearPlexSync}
              disabled={clearingPlexSync || loading}
              variant="secondary"
              size="sm"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              {clearingPlexSync ? 'Clearing...' : 'Clear Plex Sync DB'}
            </Button>
            <Button
              onClick={handleClearApiCache}
              disabled={clearingApiCache || loading}
              variant="secondary"
              size="sm"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              {clearingApiCache ? 'Clearing...' : 'Clear API Cache'}
            </Button>
            <Button
              onClick={handleClearCache}
              disabled={clearingCache || loading}
              variant="secondary" 
              size="sm"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              {clearingCache ? 'Clearing...' : 'Clear All Cache'}
            </Button>
          </div>
        ),
        tipsBg: 'bg-cyan-900/20 border-cyan-600/30',
        tipsTitle: 'text-cyan-300',
        tipsText: 'text-cyan-200',
        tips: [
          '• API Response Cache: Database-backed cache for trending, streaming, and related movie data',
          '• TMDB Item Cache: Individual movie/TV show data shared across lists and enrichment endpoints',
          '• Legacy Cache: Memory-based cache for search results (movie details now use database)',
          '• Plex Sync DB: Local database of Plex library content for fast watch status lookups',
          '• Caches follow "Cache movie data hours" setting and auto-invalidate when content is added to Plex',
          '• "Clear Plex Sync DB" removes and refreshes the local Plex library database',
          '• "Clear API Cache" removes database-backed API responses (including TMDB item cache)',
          '• "Clear All Cache" removes both API and legacy caches',
          '• Clearing cache may temporarily slow down API responses until cache rebuilds'
        ]
      };
    } else if (sectionType === 'scheduler') {
      // Scheduler section - Plex detection and automation
      const isSchedulerEnabled = formData['plex_auto_detection'] !== undefined
        ? formData['plex_auto_detection'] === 'true'
        : (settings.find(s => s.key === 'plex_auto_detection')?.value === 'true');

      return {
        id: 'scheduler',
        title: 'Plex Detection Scheduler',
        icon: <Clock className="h-6 w-6 text-purple-400" />,
        description: 'Automatically detects when requested content appears on Plex and manages request lifecycle',
        actions: (
          <div className="flex items-center space-x-3">
            <span className="text-sm text-gray-300">Enabled:</span>
            <button
              type="button"
              onClick={() => onSettingChange('plex_auto_detection', isSchedulerEnabled ? 'false' : 'true')}
              disabled={loading}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-purple-500 focus:ring-offset-2 ${
                isSchedulerEnabled ? 'bg-purple-600' : 'bg-gray-600'
              } ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  isSchedulerEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        ),
        tipsBg: 'bg-purple-900/20 border-purple-600/30',
        tipsTitle: 'text-purple-300',
        tipsText: 'text-purple-200',
        tips: [
          '• Scans Plex libraries to detect when requested movies/shows become available',
          '• Auto-updates request status: pending → available, acquiring → available',
          '• Archives old "available" requests after the configured time period',
          '• Processes pending email notifications in queue',
          '• Monitors Put.io transfer progress for active downloads',
          '• Syncs curated Trakt lists on their scheduled intervals',
          '• Takes NAS storage snapshots for capacity monitoring'
        ]
      };
    } else if (sectionType === 'storage') {
      return {
        id: 'storage',
        title: 'Storage Management',
        icon: <HardDrive className="h-6 w-6 text-red-400" />,
        description: 'Configure storage deletion scoring and management rules',
        tipsBg: 'bg-red-900/20 border-red-600/30',
        tipsTitle: 'text-red-300',
        tipsText: 'text-red-200',
        tips: [
          '• Storage scoring determines which content gets deleted first when space is needed',
          '• Lower scores mean content is deleted sooner',
          '• Configure weights for age, popularity, and last watched time'
        ]
      };
    } else if (sectionType === 'nas') {
      return {
        id: 'nas',
        title: 'NAS Configuration',
        icon: <HardDrive className="h-6 w-6 text-red-400" />,
        description: 'Network-attached storage monitoring and configuration',
        tipsBg: 'bg-red-900/20 border-red-600/30',
        tipsTitle: 'text-red-300',
        tipsText: 'text-red-200',
        tips: [
          '• Monitor NAS storage capacity and usage',
          '• Configure storage thresholds for alerts',
          '• View storage trends over time'
        ]
      };
    } else {
      // Get the current state of availability checker enabled
      const isAvailabilityCheckerEnabled = formData['availability_checker_enabled'] !== undefined
        ? formData['availability_checker_enabled'] === 'true'
        : (settings.find(s => s.key === 'availability_checker_enabled')?.value === 'true');

      return {
        id: 'movie_availability',
        title: 'Torrent Availability Checker',
        icon: <Clock className="h-6 w-6 text-blue-400" />,
        description: 'Searches Jackett for torrent availability on pending/wanted requests',
        actions: (
          <div className="flex items-center space-x-3">
            <Button
              onClick={handleManualTorrentCheck}
              disabled={runningTorrentCheck || loading}
              variant="secondary"
              size="sm"
              className="mr-4"
            >
              <Search className="h-4 w-4 mr-2" />
              {runningTorrentCheck ? 'Checking...' : 'Manual Check'}
            </Button>
            <span className="text-sm text-gray-300">Enabled:</span>
            <button
              type="button"
              onClick={() => onSettingChange('availability_checker_enabled', isAvailabilityCheckerEnabled ? 'false' : 'true')}
              disabled={loading}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                isAvailabilityCheckerEnabled ? 'bg-blue-600' : 'bg-gray-600'
              } ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  isAvailabilityCheckerEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        ),
        tipsBg: 'bg-blue-900/20 border-blue-600/30',
        tipsTitle: 'text-blue-300',
        tipsText: 'text-blue-200',
        tips: [
          '• Searches Jackett for torrents matching your pending/wanted requests',
          '• Records torrent count, best quality (720p/1080p/4K), and seeder health',
          '• Sends admin notifications when previously unavailable content now has torrents',
          '• "Manual Check" immediately scans all pending requests',
          '• Health score shown as signal bars (0-4) based on seeder count'
        ]
      };
    }
  };

  const config = getSectionConfig();

  return (
    <SettingsSection
      id={config.id}
      title={config.title}
      icon={config.icon}
      description={config.description}
      actions={config.actions}
      error={error}
      success={success}
      loading={loading}
    >
      <div className="space-y-6">
        {/* Cache Statistics Display */}
        {sectionType === 'cache' && (
          <div className="p-4 bg-cyan-900/20 border border-cyan-600/30 rounded-lg">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-medium text-cyan-300">Cache Statistics</h4>
              <button
                onClick={() => {
                  fetchCacheStats();
                  fetchPlexSyncStats();
                }}
                disabled={loadingStats}
                className="text-xs text-cyan-400 hover:text-cyan-300 disabled:opacity-50"
              >
                {loadingStats ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>
            
            {cacheStats ? (
              <div className="space-y-4">
                {/* Overall Statistics */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-3 bg-cyan-800/20 rounded-lg">
                  <div className="text-center">
                    <div className="text-lg font-semibold text-cyan-300">{cacheStats.totalEntries}</div>
                    <div className="text-xs text-cyan-200">Total Entries</div>
                  </div>
                  <div className="text-center">
                    <div className="text-lg font-semibold text-cyan-300">{cacheStats.totalEntries - cacheStats.totalExpired}</div>
                    <div className="text-xs text-cyan-200">Active Entries</div>
                  </div>
                  <div className="text-center">
                    <div className="text-lg font-semibold text-orange-300">{cacheStats.totalExpired}</div>
                    <div className="text-xs text-cyan-200">Expired Entries</div>
                  </div>
                </div>

                {/* Cache Type Summary Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {/* API Response Cache */}
                  <div className="bg-cyan-900/30 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-2">
                      <h5 className="text-xs font-semibold text-cyan-300">API Response Cache</h5>
                      <button
                        onClick={() => setShowApiCacheDetails(!showApiCacheDetails)}
                        className="text-[10px] text-cyan-400 hover:text-cyan-300 transition-colors"
                      >
                        {showApiCacheDetails ? '▼ Hide' : '▶ Details'}
                      </button>
                    </div>
                    <div className="text-lg font-bold text-white">{cacheStats.apiResponseCache.total - cacheStats.apiResponseCache.expired}</div>
                    <div className="text-[10px] text-cyan-200">
                      {cacheStats.apiResponseCache.total} total · {cacheStats.apiResponseCache.expired} expired
                    </div>
                    <div className="text-[10px] text-cyan-400 mt-1">
                      {Object.keys(cacheStats.apiResponseCache.byType).length} cache types
                    </div>
                  </div>

                  {/* TMDB Item Cache */}
                  <div className="bg-cyan-900/30 rounded-lg p-3">
                    <h5 className="text-xs font-semibold text-cyan-300 mb-2">TMDB Item Cache</h5>
                    {cacheStats.tmdbCache ? (
                      <>
                        <div className="text-lg font-bold text-white">{cacheStats.tmdbCache.total - cacheStats.tmdbCache.expired}</div>
                        <div className="text-[10px] text-cyan-200">
                          {cacheStats.tmdbCache.total} total · {cacheStats.tmdbCache.expired} expired
                        </div>
                        <div className="text-[10px] text-cyan-400 mt-1">
                          {cacheStats.tmdbCache.movies} movies · {cacheStats.tmdbCache.tvShows} TV
                        </div>
                      </>
                    ) : (
                      <div className="text-xs text-cyan-400">Not available</div>
                    )}
                  </div>

                  {/* Legacy Memory Cache */}
                  <div className="bg-cyan-900/30 rounded-lg p-3">
                    <h5 className="text-xs font-semibold text-cyan-300 mb-2">Legacy Cache</h5>
                    <div className="text-lg font-bold text-white">{cacheStats.legacyCache.totalEntries - cacheStats.legacyCache.totalExpired}</div>
                    <div className="text-[10px] text-cyan-200">
                      {cacheStats.legacyCache.totalEntries} total · {cacheStats.legacyCache.totalExpired} expired
                    </div>
                    <div className="text-[10px] text-cyan-400 mt-1">
                      TMDB search (memory)
                    </div>
                  </div>

                  {/* Plex Sync Database */}
                  <div className="bg-cyan-900/30 rounded-lg p-3">
                    <h5 className="text-xs font-semibold text-cyan-300 mb-2">Plex Sync DB</h5>
                    {plexSyncStats ? (
                      plexSyncStats.movies.total === -1 ? (
                        <div className="text-xs text-red-400">Error loading</div>
                      ) : (
                        <>
                          <div className="text-lg font-bold text-white">
                            {(plexSyncStats.movies.active + plexSyncStats.tvShows.active + plexSyncStats.episodes.active).toLocaleString()}
                          </div>
                          <div className="text-[10px] text-cyan-200">
                            active items
                          </div>
                          <div className="text-[10px] text-cyan-400 mt-1">
                            {plexSyncStats.movies.active} movies · {plexSyncStats.tvShows.active} shows · {plexSyncStats.episodes.active} eps
                          </div>
                        </>
                      )
                    ) : (
                      <div className="text-xs text-cyan-400">Loading...</div>
                    )}
                  </div>
                </div>

                {/* Expandable API Cache Details */}
                {showApiCacheDetails && (
                  <div className="mt-3 p-3 bg-cyan-900/20 rounded-lg border border-cyan-600/20">
                    <h5 className="text-xs font-semibold text-cyan-300 mb-2">API Response Cache Breakdown</h5>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                      {Object.entries(cacheStats.apiResponseCache.byType)
                        .sort((a, b) => b[1].total - a[1].total)
                        .map(([type, stats]) => (
                          <div key={type} className="text-[10px] text-cyan-200 bg-cyan-900/30 rounded px-2 py-1">
                            <span className="font-medium capitalize block truncate" title={type.replace(/_/g, ' ').replace(/-/g, ' ')}>
                              {type.replace(/_/g, ' ').replace(/-/g, ' ')}
                            </span>
                            <span className="text-cyan-400">
                              {stats.total} ({stats.expired} exp)
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            ) : loadingStats ? (
              <div className="text-xs text-cyan-400">Loading cache statistics...</div>
            ) : (
              <div className="text-xs text-cyan-400">Failed to load cache statistics</div>
            )}
          </div>
        )}

        {/* Settings Fields */}
        {(() => {
          // For torrent availability checker, hide entire settings container when disabled
          if (sectionType === 'movie_availability') {
            const isAvailabilityCheckerEnabled = formData['availability_checker_enabled'] !== undefined
              ? formData['availability_checker_enabled'] === 'true'
              : (settings.find(s => s.key === 'availability_checker_enabled')?.value === 'true');

            // Hide settings container when availability checker is disabled
            if (!isAvailabilityCheckerEnabled) {
              return (
                <div className="p-4 bg-gray-900/50 rounded-lg border border-gray-700">
                  <p className="text-sm text-gray-400 text-center">
                    Enable Torrent Availability Checker to configure settings
                  </p>
                </div>
              );
            }
          }

          // For scheduler, hide entire settings container when disabled
          if (sectionType === 'scheduler') {
            const isSchedulerEnabled = formData['plex_auto_detection'] !== undefined
              ? formData['plex_auto_detection'] === 'true'
              : (settings.find(s => s.key === 'plex_auto_detection')?.value === 'true');

            // Hide settings container when scheduler is disabled
            if (!isSchedulerEnabled) {
              return (
                <div className="p-4 bg-gray-900/50 rounded-lg border border-gray-700">
                  <p className="text-sm text-gray-400 text-center">
                    Enable Plex Detection Scheduler to configure settings
                  </p>
                </div>
              );
            }
          }

          // Show normal settings
          return (
            <div className="space-y-4">
              {settings.filter(setting => {
                // Filter out availability_checker_enabled since it's now in the header
                if (sectionType === 'movie_availability' && setting.key === 'availability_checker_enabled') {
                  return false;
                }
                // Filter out plex_auto_detection since it's now in the header
                if (sectionType === 'scheduler' && setting.key === 'plex_auto_detection') {
                  return false;
                }
                return true;
              }).map((setting) => (
                <SettingField
                  key={setting.id}
                  setting={setting}
                  value={formData[setting.key] !== undefined ? formData[setting.key] : (setting.value || '')}
                  onChange={(value) => onSettingChange(setting.key, value)}
                  disabled={loading}
                />
              ))}
            </div>
          );
        })()}

        {/* Configuration Tips */}
        {(() => {
          // Hide tips when torrent availability checker is disabled
          if (sectionType === 'movie_availability') {
            const isAvailabilityCheckerEnabled = formData['availability_checker_enabled'] !== undefined
              ? formData['availability_checker_enabled'] === 'true'
              : (settings.find(s => s.key === 'availability_checker_enabled')?.value === 'true');

            if (!isAvailabilityCheckerEnabled) {
              return null;
            }
          }

          // Hide tips when scheduler is disabled
          if (sectionType === 'scheduler') {
            const isSchedulerEnabled = formData['plex_auto_detection'] !== undefined
              ? formData['plex_auto_detection'] === 'true'
              : (settings.find(s => s.key === 'plex_auto_detection')?.value === 'true');

            if (!isSchedulerEnabled) {
              return null;
            }
          }

          return (
            <div className={`p-4 ${config.tipsBg} rounded-lg`}>
              <h4 className={`text-sm font-medium ${config.tipsTitle} mb-2`}>Configuration Tips</h4>
              <ul className={`text-xs ${config.tipsText} space-y-1`}>
                {config.tips.map((tip, index) => (
                  <li key={index}>{tip}</li>
                ))}
              </ul>
            </div>
          );
        })()}
      </div>
    </SettingsSection>
  );
};