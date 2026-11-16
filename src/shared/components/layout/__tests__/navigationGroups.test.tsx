import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Everyone's destinations sit at the top of the sidebar and in the phone bottom bar.
 * Admin tools form a labelled "Manage" group in the sidebar and never take a bottom-bar tab.
 */

let user: { isAdmin: boolean; hasPlexToken: boolean } = { isAdmin: true, hasPlexToken: true };
let viewport = { isDesktop: true, isMobile: false, isTablet: false };

vi.mock('../../../utils/apiClient', () => {
  const client = { getPlexServerInfo: vi.fn().mockResolvedValue(null) };
  return { apiClient: client, default: client };
});
vi.mock('../../../../features/authentication/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, user }),
}));
vi.mock('../../../hooks/useViewportDetection', () => ({
  useViewportDetection: () => viewport,
}));
vi.mock('../../../contexts/SettingsContext', () => ({
  useSettings: () => ({ isCuratedListsEnabled: true }),
}));
vi.mock('../../../contexts/SideNavigationContext', () => ({
  useSideNavigation: () => ({
    isExpanded: true,
    setIsExpanded: vi.fn(),
    expandedWidth: 240,
    setExpandedWidth: vi.fn(),
    isResizing: false,
    setIsResizing: vi.fn(),
  }),
}));
vi.mock('../../../hooks/useRequestsBadgeCount', () => ({
  useRequestsBadgeCount: () => 0,
}));
vi.mock('../../../hooks/useHealthChecks', () => ({
  useHealthChecks: () => ({ report: null, problemCount: 0, checking: false, checkNow: vi.fn() }),
}));
vi.mock('../../../hooks/useSetupReminders', () => ({
  useSetupReminders: () => ({ reminders: [], dismiss: vi.fn() }),
}));
vi.mock('../../../hooks/useSafeAreaInsets', () => ({
  useSafeAreaInsets: () => ({ bottomPaddingStyle: {} }),
}));
vi.mock('../../../hooks/useScrollDirection', () => ({
  useScrollDirection: () => 'up',
}));

import { SideNavigation } from '../SideNavigation';
import { BottomNavigation } from '../BottomNavigation';
import { getActiveTab } from '../../../config/navigation';

const linkLabels = (container: HTMLElement) =>
  within(container).getAllByRole('link').map(a => a.textContent?.trim());

describe('sidebar groups', () => {
  beforeEach(() => {
    user = { isAdmin: true, hasPlexToken: true };
    viewport = { isDesktop: true, isMobile: false, isTablet: false };
  });

  it('lists everyone’s pages, then admin tools under Manage', () => {
    const { container } = render(<MemoryRouter><SideNavigation /></MemoryRouter>);
    expect(linkLabels(container)).toEqual([
      'Home', 'Discover', 'Requests', 'Watchlist', 'Collections',
      'Users', 'Storage', 'Settings',
    ]);
    expect(screen.getByTestId('nav-group-manage')).toHaveTextContent('Manage');
  });

  it('hides the Manage group from non-admins', () => {
    user = { isAdmin: false, hasPlexToken: false };
    const { container } = render(<MemoryRouter><SideNavigation /></MemoryRouter>);
    expect(linkLabels(container)).toEqual(['Home', 'Discover', 'Requests', 'Collections']);
    expect(screen.queryByTestId('nav-group-manage')).toBeNull();
  });
});

describe('bottom bar', () => {
  it('never gives an admin tool a tab', () => {
    user = { isAdmin: true, hasPlexToken: true };
    viewport = { isDesktop: false, isMobile: true, isTablet: false };
    const { container } = render(<MemoryRouter><BottomNavigation /></MemoryRouter>);
    expect(linkLabels(container)).toEqual(['Home', 'Discover', 'Requests', 'Watchlist', 'Collections']);
  });
});

describe('getActiveTab', () => {
  it.each([
    ['/', 'home'],
    ['/requests', 'requests'],
    ['/requests/queue', 'requests'],
    ['/request-history', 'requests'],
    ['/bulk-search', 'requests'],
    ['/admin/users/7/taste', 'users'],
    ['/storage', 'storage'],
    ['/nas-storage', 'storage'],
    ['/personalization/profile', null],
    ['/settings/system/storage', 'settings'],
    ['/movie/550', null],
  ])('%s → %s', (path, tab) => {
    expect(getActiveTab(path)).toBe(tab);
  });
});
