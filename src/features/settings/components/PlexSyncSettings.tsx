import React, { useState, useEffect } from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { Toggle } from '../../../shared/components/ui/Toggle';
import { AlertCircle, CheckCircle, RefreshCw, Database, Settings } from '../../../shared/components/ui/icons';
import { api } from '../../../shared/utils/api';

interface PlexSyncStatus {
  isRunning: boolean;
  isSyncing: boolean;
}

interface PlexSyncSettings {
  enabled: boolean;
  intervalMinutes: number;
  fullScanHours: number;
  lastRun: string | null;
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

interface PlexSyncSettingsProps {
  onStatusUpdate?: (message: string, type: 'success' | 'error') => void;
}

export const PlexSyncSettings: React.FC<PlexSyncSettingsProps> = ({ onStatusUpdate }) => {
  const [status, setStatus] = useState<PlexSyncStatus | null>(null);
  const [settings, setSettings] = useState<PlexSyncSettings | null>(null);
  const [stats, setStats] = useState<PlexSyncStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Form state
  const [enabled, setEnabled] = useState(false);
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [fullScanHours, setFullScanHours] = useState(24);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      setLoading(true);

      const [statusData, publicSettingsData, statsData] = await Promise.all([
        api.get('/api/plex-sync/status').catch((error) => {
          console.error('Plex sync status API error:', error);
          return { data: null };
        }),
        api.get('/api/settings/public').catch((error) => {
          console.error('Public settings API error:', error);
          return {};
        }),
        api.get('/api/plex-sync/stats').catch((error) => {
          console.error('Plex sync stats API error:', error);
          return { data: null };
        })
      ]);

      setStatus(statusData.data);
      setStats(statsData.data);

      // Extract plex sync settings from public settings
      const publicSettings = publicSettingsData || {};
      const plexSyncEnabled = publicSettings.plex_sync_enabled === 'true';
      const plexSyncIntervalMinutes = parseInt(publicSettings.plex_sync_interval_minutes || '60');
      // plex_sync_full_scan_hours is the key the backend actually reads
      // (plexSyncService.getFullScanInterval). This panel used to read and write
      // plex_sync_interval_hours, which migration 141 deleted as an unused
      // duplicate — so the field showed a hardcoded 24, changing it did nothing,
      // and saving threw "Setting not found".
      const plexSyncFullScanHours = parseInt(publicSettings.plex_sync_full_scan_hours || '24');
      const lastRun = publicSettings.plex_sync_last_run || null;

      // Update form state with settings from database
      setEnabled(plexSyncEnabled);
      setIntervalMinutes(plexSyncIntervalMinutes);
      setFullScanHours(plexSyncFullScanHours);

      // Create settings object for component state
      const extractedSettings: PlexSyncSettings = {
        enabled: plexSyncEnabled,
        intervalMinutes: plexSyncIntervalMinutes,
        fullScanHours: plexSyncFullScanHours,
        lastRun: lastRun
      };
      setSettings(extractedSettings);
    } catch (error) {
      console.error('Error fetching Plex sync data:', error);
      onStatusUpdate?.('Failed to fetch Plex sync data', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSettings = async () => {
    try {
      setSaving(true);

      // Check if user is authenticated
      const token = localStorage.getItem('authToken');
      if (!token) {
        onStatusUpdate?.('You must be logged in as an admin to change settings', 'error');
        return;
      }

      // Update individual settings using the standard settings API
      const settingsToUpdate = [
        { key: 'plex_sync_enabled', value: enabled.toString() },
        { key: 'plex_sync_interval_minutes', value: intervalMinutes.toString() },
        { key: 'plex_sync_full_scan_hours', value: fullScanHours.toString() }
      ];

      // Update each setting and collect any errors
      const errors = [];
      for (const setting of settingsToUpdate) {
        try {
          await api.put(`/api/settings/${setting.key}`, { value: setting.value });
        } catch (settingError: unknown) {
          console.error(`Error updating ${setting.key}:`, settingError);
          const errorMessage = settingError instanceof Error ? settingError.message : String(settingError);
          if (errorMessage?.includes('Unauthorized') || errorMessage?.includes('403')) {
            errors.push('Admin authentication required');
            break;
          } else {
            errors.push(`${setting.key}: ${errorMessage || 'Unknown error'}`);
          }
        }
      }

      // Always refresh data to get the actual state from the database
      await fetchData();

      if (errors.length > 0) {
        onStatusUpdate?.(`Settings update failed: ${errors.join(', ')}`, 'error');
      } else {
        onStatusUpdate?.('Plex sync settings updated successfully', 'success');
      }
    } catch (error) {
      console.error('Error saving Plex sync settings:', error);
      onStatusUpdate?.('Failed to save Plex sync settings', 'error');
      // Always refresh data even on error to get the actual state
      await fetchData();
    } finally {
      setSaving(false);
    }
  };

  const handleManualSync = async (forceFull: boolean = false) => {
    try {
      setSyncing(true);
      const response = await api.post(`/api/plex-sync/sync${forceFull ? '?full=true' : ''}`);
      
      await fetchData(); // Refresh data
      const syncType = forceFull ? 'Full' : 'Incremental';
      onStatusUpdate?.(`${syncType} sync completed: ${response.data.stats.moviesAdded} movies and ${response.data.stats.tvShowsAdded} TV shows synced`, 'success');
    } catch (error) {
      console.error('Error triggering manual sync:', error);
      onStatusUpdate?.('Failed to trigger manual sync', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const formatLastRun = (lastRun: string | null) => {
    if (!lastRun) return 'Never';
    try {
      return new Date(lastRun).toLocaleString();
    } catch {
      return 'Invalid date';
    }
  };

  if (loading) {
    return (
      <Card className="p-6">
        <div className="flex items-center justify-center">
          <RefreshCw className="w-5 h-5 animate-spin mr-2" />
          Loading Plex sync settings...
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Service Status */}
      <Card className="p-6">
        <div className="flex items-center mb-4">
          <Database className="w-5 h-5 text-blue-600 mr-3" />
          <h3 className="text-lg font-semibold text-white">Plex Library Sync Status</h3>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <div className="flex items-center p-3 bg-gray-50 rounded-lg">
            <div className={`w-3 h-3 rounded-full mr-3 ${status?.isRunning ? 'bg-green-500' : 'bg-red-500'}`}></div>
            <div>
              <div className="text-sm font-medium text-gray-900">Service Status</div>
              <div className="text-sm text-gray-600">{status?.isRunning ? 'Running' : 'Stopped'}</div>
            </div>
          </div>

          <div className="flex items-center p-3 bg-gray-50 rounded-lg">
            <div className={`w-3 h-3 rounded-full mr-3 ${status?.isSyncing ? 'bg-yellow-500' : 'bg-gray-400'}`}></div>
            <div>
              <div className="text-sm font-medium text-gray-900">Sync Status</div>
              <div className="text-sm text-gray-600">{status?.isSyncing ? 'Syncing...' : 'Idle'}</div>
            </div>
          </div>

          <div className="flex items-center p-3 bg-gray-50 rounded-lg">
            <CheckCircle className="w-4 h-4 text-green-600 mr-3" />
            <div>
              <div className="text-sm font-medium text-gray-900">Last Sync</div>
              <div className="text-sm text-gray-600">{formatLastRun(settings?.lastRun ?? null)}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 p-3 bg-gray-50 rounded-lg">
            <Button
              onClick={() => handleManualSync(false)}
              disabled={syncing || status?.isSyncing}
              variant="secondary"
              size="sm"
            >
              {syncing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin mr-2" />
                  Syncing...
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Incremental Sync
                </>
              )}
            </Button>
            <Button
              onClick={() => handleManualSync(true)}
              disabled={syncing || status?.isSyncing}
              variant="primary"
              size="sm"
            >
              {syncing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin mr-2" />
                  Syncing...
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Full Sync
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Statistics */}
        {stats && (
          <div className="mt-6">
            <h4 className="text-md font-medium text-gray-900 mb-4">Library Statistics</h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 bg-blue-50 rounded-lg border border-blue-200">
                <div className="text-lg font-semibold text-blue-900">{stats.movies.active.toLocaleString()}</div>
                <div className="text-sm text-blue-700">Movies in Plex</div>
                <div className="text-xs text-blue-600 mt-1">
                  {stats.movies.inactive > 0 && `${stats.movies.inactive} inactive`}
                </div>
              </div>

              <div className="p-4 bg-purple-50 rounded-lg border border-purple-200">
                <div className="text-lg font-semibold text-purple-900">{stats.tvShows.active.toLocaleString()}</div>
                <div className="text-sm text-purple-700">TV Shows in Plex</div>
                <div className="text-xs text-purple-600 mt-1">
                  {stats.tvShows.inactive > 0 && `${stats.tvShows.inactive} inactive`}
                </div>
              </div>

              <div className="p-4 bg-green-50 rounded-lg border border-green-200">
                <div className="text-lg font-semibold text-green-900">{stats.episodes.active.toLocaleString()}</div>
                <div className="text-sm text-green-700">Episodes in Plex</div>
                <div className="text-xs text-green-600 mt-1">
                  {stats.episodes.inactive > 0 && `${stats.episodes.inactive} inactive`}
                </div>
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* Settings Configuration */}
      <Card className="p-6">
        <div className="flex items-center mb-4">
          <Settings className="w-5 h-5 text-blue-600 mr-3" />
          <h3 className="text-lg font-semibold text-white">Plex Sync Configuration</h3>
        </div>

        <div className="space-y-4">
          {/* Enable/Disable */}
          <div className="flex items-center justify-between">
            <div>
              <label className="block text-sm font-medium text-white">
                Enable automatic Plex library synchronization
              </label>
              <p className="text-xs text-gray-400 mt-1">
                Automatically sync movies and TV shows from your Plex libraries
              </p>
            </div>
            <Toggle
              enabled={enabled}
              onChange={setEnabled}
              label=""
            />
          </div>

          {/* Sync Interval */}
          <div>
            <label htmlFor="sync-interval" className="block text-sm font-medium text-white mb-2">
              Sync Interval (minutes)
            </label>
            <input
              type="number"
              id="sync-interval"
              min="15"
              max="1440"
              step="15"
              value={intervalMinutes}
              onChange={(e) => setIntervalMinutes(parseInt(e.target.value) || 60)}
              className="block w-32 px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-blue-500 focus:border-blue-500"
            />
            <p className="mt-1 text-xs text-gray-500">
              How often to sync Plex libraries (minimum 15 minutes)
            </p>
          </div>

          {/* Full Scan Interval */}
          <div>
            <label htmlFor="full-scan-interval" className="block text-sm font-medium text-white mb-2">
              Full Scan Interval (hours)
            </label>
            <input
              type="number"
              id="full-scan-interval"
              min="12"
              max="168"
              step="12"
              value={fullScanHours}
              onChange={(e) => setFullScanHours(parseInt(e.target.value) || 24)}
              className="block w-32 px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-blue-500 focus:border-blue-500"
            />
            <p className="mt-1 text-xs text-gray-500">
              How often to perform a complete library scan (minimum 12 hours)
            </p>
          </div>

          {/* Info Box */}
          <div className="p-4 bg-blue-50 rounded-lg border border-blue-200">
            <div className="flex items-start">
              <AlertCircle className="w-5 h-5 text-blue-600 mt-0.5 mr-3" />
              <div className="text-sm text-blue-800">
                <p className="font-medium mb-2">How Plex Sync Works:</p>
                <ul className="list-disc list-inside space-y-1 text-blue-700">
                  <li>Syncs all movies and TV shows from your Plex libraries to the local database</li>
                  <li>Stores Plex rating keys for fast watch status lookups</li>
                  <li>Eliminates the need to search through 1000+ movies for each watch status check</li>
                  <li>Enables efficient watch status integration in movie/TV enrichment</li>
                  <li>Incremental syncs detect only new/changed content for better performance</li>
                </ul>
              </div>
            </div>
          </div>

          {/* Webhook Integration Info */}
          <div className="p-4 bg-green-50 rounded-lg border border-green-200">
            <div className="flex items-start">
              <AlertCircle className="w-5 h-5 text-green-600 mt-0.5 mr-3" />
              <div className="text-sm text-green-800">
                <p className="font-medium mb-2">⚡ Real-Time Webhooks (Phase 3):</p>
                <p className="text-green-700 mb-2">
                  For instant updates, configure Plex webhooks to eliminate sync delays:
                </p>
                <div className="bg-white p-3 rounded border border-green-300 mb-2">
                  <p className="font-mono text-xs text-gray-800 mb-1">
                    <strong>Webhook URL:</strong>
                  </p>
                  <code className="block bg-gray-100 p-2 rounded text-xs text-gray-900 break-all">
                    {window.location.origin}/api/webhooks/plex-event
                  </code>
                </div>
                <ul className="list-disc list-inside space-y-1 text-green-700 text-xs">
                  <li>Requires Plex Pass subscription</li>
                  <li>Updates watch status in &lt;5 seconds (vs {intervalMinutes} minutes)</li>
                  <li>New content synced instantly when added to Plex</li>
                  <li>Configure in: Plex Settings → Webhooks</li>
                  <li>Add X-Webhook-Key header with your webhook API key</li>
                </ul>
                <p className="text-green-600 text-xs mt-2">
                  📚 <a
                    href="https://github.com/friedmad77/PlexDrop-Server/blob/main/backend/docs/PLEX_WEBHOOKS.md"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-green-800"
                  >
                    View complete webhook setup guide
                  </a>
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end mt-6">
          <Button
            onClick={handleSaveSettings}
            disabled={saving}
            variant="primary"
          >
            {saving ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin mr-2" />
                Saving...
              </>
            ) : (
              'Save Settings'
            )}
          </Button>
        </div>
      </Card>
    </div>
  );
};