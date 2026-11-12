import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../../shared/components/ui/Button';
import { Toggle } from '../../../shared/components/ui/Toggle';
import { apiClient } from '../../../shared/utils/apiClient';
import type { SchedulerStatusResponse } from '../../../shared/utils/apiTypes';
import { sectionPath } from '../config/categories';
import { formatRelativeRun } from '../utils/formatRun';

interface BackgroundJobsSettingsProps {
  formData: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  loading?: boolean;
}

/** What one tick of the timer does, in the order SchedulerService runs it. */
const JOBS: { name: string; detail: string; to?: string }[] = [
  { name: 'Request checks', detail: 'Marks requests available once they show up on Plex and sends the notifications.', to: sectionPath('connections', 'plex') },
  { name: 'Download progress', detail: 'Follows active put.io transfers.', to: sectionPath('downloads', 'download_client') },
  { name: 'Archiving', detail: 'Archives requests some hours after they become available.', to: sectionPath('general', 'requests') },
  { name: 'Queued email', detail: 'Sends email that is waiting in the queue.', to: sectionPath('notifications', 'email') },
  { name: 'Storage snapshots', detail: 'Records free space on your media folders.', to: sectionPath('system', 'storage') },
  { name: 'Collections', detail: 'Refreshes curated lists that are due.', to: sectionPath('discover', 'collections') },
  { name: 'Newsletter', detail: 'Sends the newsletter when it is due.', to: sectionPath('notifications', 'newsletter') },
];

/**
 * System › Background jobs. One timer (`plex_auto_detection`,
 * `plex_detection_interval_minutes`) runs every job listed above, so turning
 * it off stops all of them. The backend applies a saved change right away.
 */
export const BackgroundJobsSettings: React.FC<BackgroundJobsSettingsProps> = ({
  formData,
  onSettingChange,
  loading = false
}) => {
  const [status, setStatus] = useState<SchedulerStatusResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const refresh = useCallback(() => {
    apiClient.getSchedulerStatus()
      .then(setStatus)
      .catch(() => { /* informational only */ });
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const enabled = formData['plex_auto_detection'] === 'true';
  const interval = formData['plex_detection_interval_minutes'] ?? '60';

  const runNow = async () => {
    setRunning(true);
    setResult(null);
    try {
      await apiClient.triggerSchedulerCheck();
      setResult({ ok: true, message: 'All jobs ran.' });
    } catch (err) {
      setResult({ ok: false, message: err instanceof Error ? err.message : 'The run failed' });
    } finally {
      setRunning(false);
      refresh();
    }
  };

  const statusLine = (() => {
    if (!status) return null;
    const parts: string[] = [];
    if (status.lastRunAt) parts.push(`Last run ${formatRelativeRun(status.lastRunAt)}`);
    if (status.isRunning && status.nextRunAt) parts.push(`next ${formatRelativeRun(status.nextRunAt)}`);
    if (!parts.length) return status.isRunning ? 'No run yet since the server started.' : null;
    return `${parts.join(', ')}.`;
  })();

  return (
    <div className="space-y-6" id="background-jobs">
      <div className="p-6 bg-plex-dark border border-plex-gray-light rounded-lg space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-white">Timer</h3>
            <p className="text-sm text-gray-400 mt-1">
              One timer runs every job below. Turning it off stops all of them.
            </p>
          </div>
          {status && (
            <span
              className={`px-2 py-1 rounded text-xs font-medium border flex-shrink-0 ${
                status.isRunning
                  ? 'bg-green-900/50 text-green-300 border-green-600/30'
                  : 'bg-gray-800 text-gray-300 border-gray-600/40'
              }`}
            >
              {status.isRunning ? 'Running' : 'Stopped'}
            </span>
          )}
        </div>

        <div id="setting-plex_auto_detection" className="scroll-mt-28 rounded-md flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-white">Run background jobs</p>
            <p className="text-xs text-gray-400 mt-1">Recommended. Without it, requests are only checked when you press Run now.</p>
          </div>
          <Toggle
            enabled={enabled}
            onChange={(value) => onSettingChange('plex_auto_detection', value ? 'true' : 'false')}
            label=""
          />
        </div>

        <div id="setting-plex_detection_interval_minutes" className="scroll-mt-28 rounded-md">
          <label htmlFor="scheduler-interval" className="block text-sm font-medium text-white mb-2">
            Run every
          </label>
          <div className="flex items-center gap-2">
            <input
              id="scheduler-interval"
              type="number"
              min={5}
              step={5}
              value={interval}
              disabled={loading || !enabled}
              onChange={(e) => onSettingChange('plex_detection_interval_minutes', e.target.value)}
              className="w-28 px-3 py-2 bg-plex-gray border border-plex-gray-light rounded-md text-white focus:outline-none focus:ring-2 focus:ring-plex-orange"
            />
            <span className="text-sm text-gray-400">minutes</span>
          </div>
          <p className="mt-1 text-xs text-gray-500">At least 5. Changes apply as soon as you save.</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={runNow} disabled={running || loading} variant="secondary" size="sm">
            {running ? 'Running...' : 'Run now'}
          </Button>
          {statusLine && <p className="text-xs text-gray-400">{statusLine}</p>}
        </div>
        {result && (
          <p className={`text-sm ${result.ok ? 'text-green-400' : 'text-red-400'}`} role="status">
            {result.message}
          </p>
        )}
      </div>

      <div className="p-6 bg-plex-dark border border-plex-gray-light rounded-lg">
        <h3 className="text-base font-semibold text-white mb-3">What runs</h3>
        <ul className="divide-y divide-plex-gray-light">
          {JOBS.map(job => (
            <li key={job.name} className="py-3 flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-white">{job.name}</p>
                <p className="text-xs text-gray-400 mt-0.5">{job.detail}</p>
              </div>
              {job.to && (
                <Link to={job.to} className="text-xs text-plex-orange hover:underline flex-shrink-0 mt-0.5">
                  Settings
                </Link>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-gray-500 mt-3">
          Library sync has its own timer, on the <Link to={sectionPath('connections', 'plex')} className="text-plex-orange hover:underline">Plex</Link> page.
        </p>
      </div>
    </div>
  );
};

BackgroundJobsSettings.displayName = 'BackgroundJobsSettings';
