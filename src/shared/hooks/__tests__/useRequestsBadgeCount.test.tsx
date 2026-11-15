import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

let user: { isAdmin: boolean } | null = { isAdmin: false };
let requests: Array<{ status: string; torrentAvailability?: { count?: number } | null }> = [];
const getUnseenAvailableCount = vi.fn();
const getTVEpisodeRequests = vi.fn();

vi.mock('../../../features/authentication/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('../../contexts/RequestContext', () => ({ useRequests: () => ({ requests, fetchRequests: vi.fn() }) }));
vi.mock('../../contexts/ServerEventsContext', () => ({ useServerEvents: () => ({ subscribe: () => () => {} }) }));
vi.mock('../../utils/apiClient', () => ({
  default: {
    getUnseenAvailableCount: () => getUnseenAvailableCount(),
    getTVEpisodeRequests: () => getTVEpisodeRequests(),
  },
}));

import { useRequestsBadgeCount, REQUESTS_SEEN_EVENT } from '../useRequestsBadgeCount';

describe('useRequestsBadgeCount', () => {
  beforeEach(() => {
    vi.mocked(localStorage.getItem).mockReturnValue('t');
    getUnseenAvailableCount.mockReset();
    getTVEpisodeRequests.mockReset();
    requests = [];
  });

  it('shows a non-admin their new-on-Plex count and clears it when Requests is seen', async () => {
    user = { isAdmin: false };
    getUnseenAvailableCount.mockResolvedValue({ count: 2 });
    const { result } = renderHook(() => useRequestsBadgeCount());
    await waitFor(() => expect(result.current).toBe(2));
    act(() => { window.dispatchEvent(new Event(REQUESTS_SEEN_EVENT)); });
    expect(result.current).toBe(0);
    expect(getTVEpisodeRequests).not.toHaveBeenCalled();
  });

  it('shows an admin approvals plus ready to download', async () => {
    user = { isAdmin: true };
    requests = [
      { status: 'pending' },
      { status: 'wanted', torrentAvailability: { count: 3 } },
      { status: 'wanted', torrentAvailability: null },
      { status: 'acquiring' },
    ];
    getTVEpisodeRequests.mockResolvedValue([{ status: 'wanted', torrent_count: 1 }]);
    const { result } = renderHook(() => useRequestsBadgeCount());
    await waitFor(() => expect(result.current).toBe(3));
    expect(getUnseenAvailableCount).not.toHaveBeenCalled();
  });
});
