import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../authentication/AuthContext';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useEpisodeRequests } from '../../tv-shows/hooks/useEpisodeRequests';
import { ChevronRight } from '../../../shared/components/ui/icons';
import { countQueue } from '../utils/queueCounts';

/** Admin-only pointer from Home to the work queue. Renders nothing when nothing needs the admin. */
export const QueueSummaryCard: React.FC = () => {
  const { user } = useAuth();
  const { requests } = useRequests();
  const { episodeRequests } = useEpisodeRequests();

  if (!user?.isAdmin) return null;
  const { approvals, readyToDownload } = countQueue(requests, episodeRequests);
  if (approvals + readyToDownload === 0) return null;

  const parts = [
    approvals > 0 && `${approvals} to approve`,
    readyToDownload > 0 && `${readyToDownload} ready to download`,
  ].filter(Boolean);

  return (
    <Link
      to="/requests/queue"
      data-testid="queue-summary-card"
      className="mr-4 sm:mr-6 lg:mr-8 flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 px-4 py-3 transition-colors"
    >
      <div className="min-w-0">
        <div className="text-sm font-semibold text-white">Requests need you</div>
        <div className="text-sm truncate text-shimmer" data-testid="queue-summary-items">
          {parts.join(' · ')}
        </div>
      </div>
      <span className="flex items-center gap-1 text-sm font-medium text-plex-orange shrink-0">
        Open queue <ChevronRight className="h-4 w-4" />
      </span>
    </Link>
  );
};

QueueSummaryCard.displayName = 'QueueSummaryCard';
