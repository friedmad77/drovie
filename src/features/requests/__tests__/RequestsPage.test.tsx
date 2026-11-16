import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

let user: { isAdmin: boolean } = { isAdmin: true };

vi.mock('../../authentication/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('../../../shared/hooks/useViewportDetection', () => ({
  useViewportDetection: () => ({ isDesktop: true, isMobile: false, isTablet: false }),
}));
vi.mock('../../../shared/hooks/useRequestsBadgeCount', () => ({
  useRequestsBadgeCount: () => 3,
  REQUESTS_SEEN_EVENT: 'requests:seen',
}));
const markRequestsSeen = vi.fn(() => Promise.resolve({ success: true }));
vi.mock('../../../shared/utils/apiClient', () => ({ default: { markRequestsSeen: () => markRequestsSeen() } }));
vi.mock('../../../shared/contexts/ServerEventsContext', () => ({
  useServerEvents: () => ({ subscribe: () => () => {} }),
}));
vi.mock('../../../shared/hooks/usePlexAvailabilityCheck', () => ({
  usePlexAvailabilityCheck: () => ({
    isModalOpen: false, isRunning: false, stats: null, results: [], isComplete: false,
    startCheck: vi.fn(), closeModal: vi.fn(),
  }),
}));
vi.mock('../../../shared/components/modals/PlexAvailabilityModal', () => ({ PlexAvailabilityModal: () => null }));
vi.mock('../../user/pages/UserRequestHistoryPage', () => ({ UserRequestHistoryContent: () => <div>my-requests</div> }));
vi.mock('../../admin/components/ApprovalQueue', () => ({ ApprovalQueue: () => <div>approval-queue</div> }));
vi.mock('../../admin/components/TvApprovalQueue', () => ({ TvApprovalQueue: () => <div>tv-approval-queue</div> }));
vi.mock('../../admin/components/PendingApprovals', () => ({ PendingApprovals: ({ title }: { title: string }) => <div>{title}</div> }));
vi.mock('../../admin/components/ReadyForDownload', () => ({ ReadyForDownload: ({ title }: { title: string }) => <div>{title}</div> }));
vi.mock('../../admin/components/BulkSearchFullDrawer', () => ({ BulkSearchFullDrawer: () => null }));

import { RequestsPage } from '../pages/RequestsPage';

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/requests/:tab?" element={<RequestsPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('RequestsPage', () => {
  beforeEach(() => {
    user = { isAdmin: true };
    markRequestsSeen.mockClear();
  });

  it('clears the non-admin "new on Plex" badge when Mine opens', async () => {
    user = { isAdmin: false };
    const onSeen = vi.fn();
    window.addEventListener('requests:seen', onSeen);
    renderAt('/requests');
    await waitFor(() => expect(onSeen).toHaveBeenCalledTimes(1));
    expect(markRequestsSeen).toHaveBeenCalledTimes(1);
    window.removeEventListener('requests:seen', onSeen);
  });

  it('does not mark requests seen for admins', () => {
    renderAt('/requests');
    expect(markRequestsSeen).not.toHaveBeenCalled();
  });

  it('opens on Mine', () => {
    renderAt('/requests');
    expect(screen.getByText('my-requests')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mine' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows the admin queue with its count on the tab', () => {
    renderAt('/requests/queue');
    expect(screen.getByRole('link', { name: /Queue/ })).toHaveTextContent('3');
    expect(screen.getByText('approval-queue')).toBeInTheDocument();
    expect(screen.getByText('Needs a source')).toBeInTheDocument();
    expect(screen.getByText('Ready to download')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check Plex now' })).toBeInTheDocument();
  });

  it('puts Ready to download first in the queue', () => {
    renderAt('/requests/queue');
    const queue = screen.getByTestId('requests-queue');
    const order = ['Ready to download', 'approval-queue', 'tv-approval-queue', 'Needs a source'];
    const positions = order.map((t) => queue.textContent!.indexOf(t));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('keeps non-admins out of the queue and hides the tab bar', () => {
    user = { isAdmin: false };
    renderAt('/requests/queue');
    expect(screen.getByText('my-requests')).toBeInTheDocument();
    expect(screen.queryByText('approval-queue')).toBeNull();
    expect(screen.queryByRole('link', { name: /Queue/ })).toBeNull();
  });
});
