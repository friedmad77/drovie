import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../authentication/AuthContext';
import { useHealthChecks } from '../../../shared/hooks/useHealthChecks';
import { ChevronRight } from '../../../shared/components/ui/icons';
import { sectionPath } from '../../settings/config/categories';

/**
 * Admin-only Home card for the timed health checks (PLX-295): each problem
 * with a link to the Settings page that fixes it. Shows nothing when all is
 * well; the side nav's server dot carries that (PLX-323).
 */
export const HealthStatusCard: React.FC = () => {
  const { user } = useAuth();
  const { report } = useHealthChecks(!!user?.isAdmin);

  if (!user?.isAdmin || !report?.checkedAt) return null;
  const problems = report.checks.filter((c) => c.state === 'problem');
  const statusPath = sectionPath('system', 'status');

  // Nothing to act on means nothing to show: overall health lives in the side nav (PLX-323).
  if (problems.length === 0) return null;

  return (
    <section
      data-testid="health-status-card"
      aria-labelledby="health-status-title"
      className="mr-4 sm:mr-6 lg:mr-8 rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-3"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 id="health-status-title" className="text-sm font-semibold text-white">
          {problems.length === 1 ? '1 thing needs attention' : `${problems.length} things need attention`}
        </h2>
        <Link to={statusPath} className="text-sm text-gray-400 hover:text-white shrink-0">
          View status
        </Link>
      </div>
      <ul className="mt-2 divide-y divide-white/5">
        {problems.map((check) => (
          <li key={check.id} className="flex items-start gap-3 py-2">
            <span aria-hidden="true" className="mt-1.5 h-2 w-2 rounded-full bg-red-500 shrink-0" />
            <div className="min-w-0 flex-1">
              <span className="block text-sm text-white">{check.label}</span>
              <span className="block text-xs text-gray-400">{check.message}</span>
            </div>
            {check.fixPath && (
              <Link
                to={check.fixPath}
                className="flex items-center gap-1 text-sm text-plex-orange hover:underline shrink-0"
                aria-label={`Fix ${check.label}`}
              >
                Fix <ChevronRight className="h-4 w-4" />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

HealthStatusCard.displayName = 'HealthStatusCard';
