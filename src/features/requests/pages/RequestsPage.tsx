import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../authentication/AuthContext';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { usePlexAvailabilityCheck } from '../../../shared/hooks/usePlexAvailabilityCheck';
import { PlexAvailabilityModal } from '../../../shared/components/modals/PlexAvailabilityModal';
import { CloudSync, FindReplace } from '../../../shared/components/ui/icons';
import { UserRequestHistoryContent } from '../../user/pages/UserRequestHistoryPage';
import { ApprovalQueue } from '../../admin/components/ApprovalQueue';
import { TvApprovalQueue } from '../../admin/components/TvApprovalQueue';
import { PendingApprovals } from '../../admin/components/PendingApprovals';
import { ReadyForDownload } from '../../admin/components/ReadyForDownload';
import { BulkSearchFullDrawer } from '../../admin/components/BulkSearchFullDrawer';
import { useRequestsBadgeCount, REQUESTS_SEEN_EVENT } from '../../../shared/hooks/useRequestsBadgeCount';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';
import apiClient from '../../../shared/utils/apiClient';

export type RequestsTab = 'mine' | 'queue';

interface TabDef {
  id: RequestsTab;
  label: string;
  adminOnly?: boolean;
}

const TABS: TabDef[] = [
  { id: 'mine', label: 'Mine' },
  { id: 'queue', label: 'Queue', adminOnly: true },
];

/** `/requests` and `/requests/:tab`. Unknown or not-allowed tabs fall back to Mine. */
const tabPath = (tab: RequestsTab) => (tab === 'mine' ? '/requests' : `/requests/${tab}`);

/**
 * While a non-admin has Mine open, keep their "new on Plex" badge cleared: mark it seen on
 * arrival and again whenever a request changes, since they're looking at the result.
 */
function useMarkRequestsSeen(active: boolean) {
  const { subscribe } = useServerEvents();
  useEffect(() => {
    if (!active) return;
    const markSeen = () => {
      apiClient
        .markRequestsSeen()
        .then(() => window.dispatchEvent(new Event(REQUESTS_SEEN_EVENT)))
        .catch(error => console.warn('Failed to mark requests seen:', error));
    };
    markSeen();
    return subscribe('request:changed', markSeen);
  }, [active, subscribe]);
}

/**
 * The request pipeline in one place: your own requests for everyone, and for admins the
 * queue of requests that need them (approval, finding a source, downloading).
 */
export const RequestsPage: React.FC = () => {
  const { tab } = useParams<{ tab?: string }>();
  const { user } = useAuth();
  const isAdmin = !!user?.isAdmin;
  const visibleTabs = TABS.filter(t => !t.adminOnly || isAdmin);
  const queueCount = useRequestsBadgeCount();
  useMarkRequestsSeen(!!user && !isAdmin && (tab === undefined || tab === 'mine'));

  const active = visibleTabs.find(t => t.id === tab)?.id;
  if (tab !== undefined && !active) {
    return <Navigate to="/requests" replace />;
  }
  const current: RequestsTab = active ?? 'mine';

  return (
    <div
      className="min-h-screen text-white pb-32 sm:pb-24 px-4 sm:px-6 lg:px-8"
      style={{ paddingTop: 'calc(var(--app-header-offset) + 1.5rem)' }}
    >
      <div className="max-w-7xl mx-auto">
        <h1 className="text-2xl lg:text-3xl font-bold mb-4">Requests</h1>

        {visibleTabs.length > 1 && (
          <nav aria-label="Request views" className="flex gap-1 border-b border-white/10 mb-6">
            {visibleTabs.map(t => {
              const selected = t.id === current;
              return (
                <Link
                  key={t.id}
                  to={tabPath(t.id)}
                  aria-current={selected ? 'page' : undefined}
                  className={`relative px-4 py-2 text-sm font-medium transition-colors ${
                    selected ? 'text-plex-orange' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    {t.label}
                    {t.id === 'queue' && queueCount > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-green-500 text-white text-[10px] font-bold inline-flex items-center justify-center">
                        {queueCount}
                      </span>
                    )}
                  </span>
                  {selected && <span aria-hidden className="absolute left-0 right-0 -bottom-px h-0.5 bg-plex-orange" />}
                </Link>
              );
            })}
          </nav>
        )}

        {current === 'mine' && <UserRequestHistoryContent />}
        {current === 'queue' && <QueueView />}
      </div>
    </div>
  );
};

RequestsPage.displayName = 'RequestsPage';

/** Admin work queue: approvals, requests still without a source, and downloads. */
const QueueView: React.FC = () => {
  const navigate = useNavigate();
  const { isMobile, isTablet } = useViewportDetection();
  const isPhoneLayout = isMobile || isTablet;
  const [isBulkDrawerOpen, setIsBulkDrawerOpen] = useState(false);
  const {
    isModalOpen,
    isRunning,
    stats,
    results,
    isComplete,
    startCheck,
    closeModal,
  } = usePlexAvailabilityCheck();

  const searchAll = () => {
    if (isPhoneLayout) setIsBulkDrawerOpen(true);
    else navigate('/bulk-search?autostart=true');
  };

  const buttonClass =
    'inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-white/5 hover:bg-white/10 text-gray-200 border border-white/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <div className="space-y-8" data-testid="requests-queue">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => startCheck()} disabled={isRunning} className={buttonClass}>
          <CloudSync className={`h-4 w-4 ${isRunning ? 'animate-spin' : ''}`} />
          {isRunning ? 'Checking Plex…' : 'Check Plex now'}
        </button>
        <button type="button" onClick={searchAll} className={buttonClass}>
          <FindReplace className="h-4 w-4" />
          Search sources for all
        </button>
      </div>

      {/* Most actionable first: sources are picked and waiting on the admin (PLX-308). */}
      <ReadyForDownload title="Ready to download" layout="grid" />
      <ApprovalQueue />
      <TvApprovalQueue />
      <PendingApprovals title="Needs a source" layout="grid" />

      <PlexAvailabilityModal
        isOpen={isModalOpen}
        stats={stats}
        results={results}
        isComplete={isComplete}
        onClose={closeModal}
      />
      <BulkSearchFullDrawer isOpen={isBulkDrawerOpen} onClose={() => setIsBulkDrawerOpen(false)} />
    </div>
  );
};
