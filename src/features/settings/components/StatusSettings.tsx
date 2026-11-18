import React from 'react';
import { Link } from 'react-router-dom';
import { useHealthChecks } from '../../../shared/hooks/useHealthChecks';
import type { HealthState } from '../../../shared/types/healthChecks';
import { useUpdateNotice } from '../../../shared/hooks/useUpdateNotice';
import { sectionPath } from '../config/categories';

const DOT: Record<HealthState, string> = {
  ok: 'bg-green-500',
  problem: 'bg-red-500',
  off: 'border border-gray-500',
};

const STATE_LABEL: Record<HealthState, string> = {
  ok: 'Working',
  problem: 'Needs attention',
  off: 'Not used',
};

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * Settings › System › Status (PLX-295): every health check, what it found and
 * where to fix it. The server re-runs them every 5 minutes; "Check now" runs
 * them straight away.
 */
export const StatusSettings: React.FC = () => {
  const { report, checking, checkNow } = useHealthChecks(true);
  const update = useUpdateNotice(true);
  // Checks for things this server doesn't use (Radarr when movies download
  // with put.io, Jackett when nothing does) get one line, not a row each.
  const checks = report?.checks ?? [];
  const inUse = checks.filter((check) => check.state !== 'off');
  const unused = checks.filter((check) => check.state === 'off');

  return (
    <div className="space-y-4" data-testid="status-settings">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-gray-400">
          {report?.checkedAt
            ? `Checked at ${formatTime(report.checkedAt)}. Drovie checks again every 5 minutes.`
            : 'Checking…'}
        </p>
        <button
          type="button"
          onClick={() => void checkNow()}
          disabled={checking}
          className="rounded-lg border border-white/10 px-3 py-1.5 text-sm text-white hover:bg-white/5 disabled:opacity-50"
        >
          {checking ? 'Checking…' : 'Check now'}
        </button>
      </div>
      <ul className="divide-y divide-white/5 rounded-xl border border-white/5 bg-white/[0.03]">
        {inUse.map((check) => (
          <li key={check.id} className="flex items-start gap-3 px-4 py-3">
            <span
              role="img"
              aria-label={STATE_LABEL[check.state]}
              className={`mt-1.5 h-2.5 w-2.5 rounded-full shrink-0 ${DOT[check.state]}`}
            />
            <div className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-white">{check.label}</span>
              <span className="block text-sm text-gray-400">{check.message}</span>
            </div>
            {check.fixPath && (
              <Link to={check.fixPath} className="text-sm text-plex-orange hover:underline shrink-0">
                Fix
              </Link>
            )}
          </li>
        ))}
        {update.available && (
          <li className="flex items-start gap-3 px-4 py-3" data-testid="status-update-available">
            <span role="img" aria-label="Update available" className="mt-1.5 h-2.5 w-2.5 rounded-full shrink-0 bg-plex-orange" />
            <div className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-white">Update available</span>
              <span className="block text-sm text-gray-400">{update.latest} is out on this server’s channel.</span>
            </div>
            <Link to={sectionPath('system', 'updates')} className="text-sm text-plex-orange hover:underline shrink-0">
              Review
            </Link>
          </li>
        )}
      </ul>
      {unused.length > 0 && (
        <p className="text-sm text-gray-500" data-testid="status-unused">
          Not used on this server: {unused.map((check) => check.label).join(', ')}.
        </p>
      )}
    </div>
  );
};

StatusSettings.displayName = 'StatusSettings';
