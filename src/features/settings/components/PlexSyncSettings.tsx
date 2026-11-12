import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { Toggle } from '../../../shared/components/ui/Toggle';
import { api } from '../../../shared/utils/api';
import { formatRelativeRun } from '../utils/formatRun';

interface PlexSyncStatus {
  isRunning: boolean;
  isSyncing: boolean;
  intervalMinutes?: number;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
}

interface LibraryCount {
  active: number;
  inactive: number;
}

interface PlexSyncStats {
  movies: LibraryCount;
  tvShows: LibraryCount;
  episodes: LibraryCount;
}

interface PlexSyncSettingsProps {
  formData: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  loading?: boolean;
}

const inputClass =
  'w-28 px-3 py-2 bg-plex-gray border border-plex-gray-light rounded-md text-white focus:outline-none focus:ring-2 focus:ring-plex-orange';

/**
 * Plex page, part 2: copying the Plex library into Drovie.
 *
 * The switch and intervals are ordinary settings (`plex_sync_*`), so they are
 * saved with the rest of the page. Status and Sync now talk to the sync
 * service directly.
 */
export const PlexSyncSettings: React.FC<PlexSyncSettingsProps> = ({
  formData,
  onSettingChange,
  loading = false
}) => {
  const [status, setStatus] = useState<PlexSyncStatus | null>(null);
  const [stats, setStats] = useState<PlexSyncStats | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const refresh = useCallback(async () => {
    const [statusData, statsData] = await Promise.all([
      api.get('/api/plex-sync/status').catch(() => ({ data: null })),
      api.get('/api/plex-sync/stats').catch(() => ({ data: null }))
    ]);
    setStatus(statusData?.data ?? null);
    setStats(statsData?.data ?? null);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enabled = formData['plex_sync_enabled'] === 'true';
  const interval = formData['plex_sync_interval_minutes'] ?? '60';
  const fullScan = formData['plex_sync_full_scan_hours'] ?? '24';

  const syncNow = async (full: boolean) => {
    setSyncing(true);
    setResult(null);
    try {
      const response = await api.post(`/api/plex-sync/sync${full ? '?full=true' : ''}`);
      const s = response?.data?.stats;
      setResult({
        ok: true,
        message: s
          ? `${full ? 'Full sync' : 'Sync'} finished: ${s.moviesAdded} movies and ${s.tvShowsAdded} shows added.`
          : 'Sync finished.'
      });
    } catch (err) {
      setResult({ ok: false, message: err instanceof Error ? err.message : 'The sync failed' });
    } finally {
      setSyncing(false);
      void refresh();
    }
  };

  const busy = syncing || !!status?.isSyncing;
  const running = !!status?.isRunning;

  const statusLine = (() => {
    if (!status) return null;
    if (status.isSyncing) return 'Syncing now.';
    const parts: string[] = [];
    if (status.lastRunAt) parts.push(`Last sync ${formatRelativeRun(status.lastRunAt)}`);
    if (running && status.nextRunAt) parts.push(`next ${formatRelativeRun(status.nextRunAt)}`);
    return parts.length ? `${parts.join(', ')}.` : null;
  })();

  return (
    <div className="p-6 bg-plex-dark border border-plex-gray-light rounded-lg space-y-5" id="plex-library-sync">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-white">Library sync</h3>
          <p className="text-sm text-gray-400 mt-1">
            Copies your Plex movies and shows into Drovie so it knows what you already have and what people have watched.
          </p>
        </div>
        {status && (
          <span
            className={`px-2 py-1 rounded text-xs font-medium border flex-shrink-0 ${
              running
                ? 'bg-green-900/50 text-green-300 border-green-600/30'
                : 'bg-gray-800 text-gray-300 border-gray-600/40'
            }`}
          >
            {running ? 'Running' : 'Stopped'}
          </span>
        )}
      </div>

      <div id="setting-plex_sync_enabled" className="scroll-mt-28 rounded-md flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-white">Sync automatically</p>
          <p className="text-xs text-gray-400 mt-1">Turn off to sync only when you press Sync now.</p>
        </div>
        <Toggle
          enabled={enabled}
          onChange={(value) => onSettingChange('plex_sync_enabled', value ? 'true' : 'false')}
          label=""
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <div id="setting-plex_sync_interval_minutes" className="scroll-mt-28 rounded-md">
          <label htmlFor="plex-sync-interval" className="block text-sm font-medium text-white mb-2">
            Check for changes every
          </label>
          <div className="flex items-center gap-2">
            <input
              id="plex-sync-interval"
              type="number"
              min={15}
              max={1440}
              step={15}
              value={interval}
              disabled={loading || !enabled}
              onChange={(e) => onSettingChange('plex_sync_interval_minutes', e.target.value)}
              className={inputClass}
            />
            <span className="text-sm text-gray-400">minutes</span>
          </div>
          <p className="mt-1 text-xs text-gray-500">At least 15.</p>
        </div>
        <div id="setting-plex_sync_full_scan_hours" className="scroll-mt-28 rounded-md">
          <label htmlFor="plex-sync-full" className="block text-sm font-medium text-white mb-2">
            Full rescan every
          </label>
          <div className="flex items-center gap-2">
            <input
              id="plex-sync-full"
              type="number"
              min={12}
              max={168}
              step={12}
              value={fullScan}
              disabled={loading || !enabled}
              onChange={(e) => onSettingChange('plex_sync_full_scan_hours', e.target.value)}
              className={inputClass}
            />
            <span className="text-sm text-gray-400">hours</span>
          </div>
          <p className="mt-1 text-xs text-gray-500">Catches deletions and anything the quick checks miss. At least 12.</p>
        </div>
      </div>

      {stats && (
        <dl className="grid grid-cols-3 gap-3">
          {[
            { label: 'Movies', value: stats.movies.active },
            { label: 'Shows', value: stats.tvShows.active },
            { label: 'Episodes', value: stats.episodes.active }
          ].map(item => (
            <div key={item.label} className="rounded-md bg-plex-gray/60 border border-plex-gray-light px-3 py-2">
              <dt className="text-xs text-gray-400">{item.label}</dt>
              <dd className="text-lg font-semibold text-white">{item.value.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => syncNow(false)} disabled={busy || loading} variant="secondary" size="sm">
          <RefreshCw className={`w-4 h-4 mr-2 ${busy ? 'animate-spin' : ''}`} />
          {busy ? 'Syncing...' : 'Sync now'}
        </Button>
        <Button onClick={() => syncNow(true)} disabled={busy || loading} variant="ghost" size="sm">
          Full rescan
        </Button>
        {statusLine && <p className="text-xs text-gray-400">{statusLine}</p>}
      </div>
      {result && (
        <p className={`text-sm ${result.ok ? 'text-green-400' : 'text-red-400'}`} role="status">
          {result.message}
        </p>
      )}
    </div>
  );
};

PlexSyncSettings.displayName = 'PlexSyncSettings';
