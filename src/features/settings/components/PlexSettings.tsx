import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, Clock } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { SettingsSection } from './SettingsSection';
import { SettingField } from './SettingField';
import { useSettingsTestConnection } from '../hooks/useSettingsTestConnection';
import { Setting, SettingsSectionProps, AvailabilityStatus } from '../../../shared/types/settings';
import { SettingFieldList } from './SettingFieldList';
import { apiClient } from '../../../shared/utils/apiClient';
import type { SchedulerStatusResponse } from '../../../shared/utils/apiTypes';
import { sectionPath } from '../config/categories';
import { formatRelativeRun } from '../utils/formatRun';

interface PlexConnectionSettingsProps extends SettingsSectionProps {
  availabilityStatus: AvailabilityStatus | null;
  onTestConnection?: () => Promise<void>;
  formData?: Record<string, string>;
}

const CONNECTION_KEYS = ['plex_server_url', 'plex_token', 'plex_public_url'];

/** Plex page, part 1: which server, and is it reachable. */
export const PlexConnectionSettings: React.FC<PlexConnectionSettingsProps> = ({
  settings,
  onSettingChange,
  loading,
  error,
  success,
  availabilityStatus,
  onTestConnection,
  formData = {}
}) => {
  const { testing, executeTest } = useSettingsTestConnection();
  const handleTestConnection = () => onTestConnection && executeTest(onTestConnection);
  const connected = availabilityStatus?.status === 'connected';

  return (
    <SettingsSection
      id="plex-connection"
      title="Connection"
      icon={<Play className="h-6 w-6 text-orange-400" />}
      error={error}
      success={success}
      loading={loading}
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-white">Connection</h3>
            <p className="text-sm text-gray-400 mt-1">The Plex Media Server Drovie reads your library from.</p>
          </div>
          {availabilityStatus && (
            <span
              className={`px-2 py-1 rounded text-xs font-medium border flex-shrink-0 ${
                connected
                  ? 'bg-green-900/50 text-green-300 border-green-600/30'
                  : 'bg-red-900/50 text-red-300 border-red-600/30'
              }`}
            >
              {connected ? 'Connected' : 'Not connected'}
            </span>
          )}
        </div>
        {availabilityStatus?.errorMessage && (
          <p className="text-sm text-red-400">{availabilityStatus.errorMessage}</p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {settings
            .filter(setting => CONNECTION_KEYS.includes(setting.key))
            .sort((a, b) => CONNECTION_KEYS.indexOf(a.key) - CONNECTION_KEYS.indexOf(b.key))
            .map((setting) => (
              <SettingField
                key={setting.id}
                setting={setting}
                value={formData[setting.key] !== undefined ? formData[setting.key] : (setting.value || '')}
                onChange={(value) => onSettingChange(setting.key, value)}
                disabled={loading}
              />
            ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={handleTestConnection}
            disabled={testing || loading}
            variant="secondary"
            size="sm"
          >
            {testing ? 'Testing...' : 'Test connection'}
          </Button>
          <p className="text-xs text-gray-400">
            Use your server&apos;s local address, for example http://192.168.1.100:32400. Save before testing.
          </p>
        </div>
      </div>
    </SettingsSection>
  );
};

PlexConnectionSettings.displayName = 'PlexConnectionSettings';

/** Tuning for the availability checks; shown under Advanced. */
const CHECK_TUNING_KEYS = ['plex_availability_batch_size'];

interface PlexRequestChecksProps {
  /** The Plex page's settings rows, for the tuning fields. */
  settings?: Setting[];
  formData: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  availabilityStatus: AvailabilityStatus | null;
  loading?: boolean;
}

/**
 * Plex page, part 3: checking whether requested titles have arrived on Plex.
 *
 * The checks run on the Background jobs timer (`plex_auto_detection` and
 * `plex_detection_interval_minutes`), which also runs archiving, the email
 * queue, curated-list sync and the newsletter. So the switch and interval are
 * shown here read-only, with a link, rather than duplicated.
 */
export const PlexRequestChecks: React.FC<PlexRequestChecksProps> = ({
  settings = [],
  formData,
  onSettingChange,
  availabilityStatus,
  loading = false
}) => {
  const [jobs, setJobs] = useState<SchedulerStatusResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiClient.getSchedulerStatus()
      .then(status => { if (!cancelled) setJobs(status); })
      .catch(() => { /* status is informational; the page still works without it */ });
    return () => { cancelled = true; };
  }, []);

  const checkNow = async () => {
    setChecking(true);
    setResult(null);
    try {
      const response = await fetch('/api/plex/check-availability', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
          'Content-Type': 'application/json'
        }
      });
      if (!response.ok) {
        throw new Error(`The check failed (HTTP ${response.status})`);
      }
      const data = await response.json();
      setResult({ ok: true, message: data.message || 'Check finished.' });
    } catch (err) {
      setResult({ ok: false, message: err instanceof Error ? err.message : 'The check failed' });
    } finally {
      setChecking(false);
    }
  };

  const schedule = (() => {
    if (!jobs) return null;
    if (!jobs.isEnabled) return 'Background jobs are off, so requests are only checked when you press Check now.';
    const parts = [`Runs every ${jobs.intervalMinutes} min with Background jobs`];
    if (jobs.nextRunAt) parts.push(`next ${formatRelativeRun(jobs.nextRunAt)}`);
    return `${parts.join(', ')}.`;
  })();

  return (
    <div className="p-6 bg-plex-dark border border-plex-gray-light rounded-lg space-y-4" id="plex-request-checks">
      <div>
        <h3 className="text-base font-semibold text-white">Request checks</h3>
        <p className="text-sm text-gray-400 mt-1">
          Marks requests available once the title shows up on Plex, and sends the &quot;now available&quot; notifications.
        </p>
      </div>

      <div className="flex items-start gap-2 text-sm text-gray-300">
        <Clock className="h-4 w-4 mt-0.5 flex-shrink-0 text-gray-400" />
        <div>
          {schedule && <p>{schedule}</p>}
          {availabilityStatus?.lastChecked && (
            <p className="text-gray-400">Last check {formatRelativeRun(availabilityStatus.lastChecked)}.</p>
          )}
          <Link
            to={sectionPath('system', 'background_jobs')}
            className="text-plex-orange hover:underline"
          >
            Change the schedule in Background jobs
          </Link>
        </div>
      </div>

      <div id="setting-plex_reverse_check_enabled" className="scroll-mt-28 rounded-md space-y-1">
        <div className="flex items-center gap-3">
          <input
            type="checkbox"
            id="plex_reverse_check"
            checked={formData['plex_reverse_check_enabled'] === 'true'}
            onChange={(e) => onSettingChange('plex_reverse_check_enabled', e.target.checked ? 'true' : 'false')}
            disabled={loading}
            className="w-4 h-4 text-orange-600 bg-gray-700 border-gray-600 rounded focus:ring-orange-500"
          />
          <label htmlFor="plex_reverse_check" className="text-sm font-medium text-gray-300">
            Detect removals
          </label>
        </div>
        <p className="text-xs text-gray-500 ml-7">
          Also notice when an available title is removed from Plex.
        </p>
      </div>

      <SettingFieldList
        settings={CHECK_TUNING_KEYS
          .map(key => settings.find(s => s.key === key))
          .filter((s): s is Setting => !!s)}
        formData={formData}
        onSettingChange={onSettingChange}
        disabled={loading}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={checkNow} disabled={checking || loading} variant="secondary" size="sm">
          {checking ? 'Checking...' : 'Check now'}
        </Button>
        {result && (
          <p className={`text-sm ${result.ok ? 'text-green-400' : 'text-red-400'}`} role="status">
            {result.message}
          </p>
        )}
      </div>
    </div>
  );
};

PlexRequestChecks.displayName = 'PlexRequestChecks';
