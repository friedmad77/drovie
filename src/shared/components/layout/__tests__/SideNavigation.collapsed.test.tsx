import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Collapsed to icons, the sidebar stays collapsed on hover: each item carries its label in a
 * tooltip instead. And an admin's Requests item goes straight to the Queue while its badge shows.
 */

let user: { isAdmin: boolean; hasPlexToken: boolean } = { isAdmin: true, hasPlexToken: true };
let isExpanded = false;
let badge = 0;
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
    isExpanded,
    setIsExpanded: vi.fn(),
    expandedWidth: 240,
    setExpandedWidth: vi.fn(),
    isResizing: false,
    setIsResizing: vi.fn(),
  }),
}));
vi.mock('../../../hooks/useRequestsBadgeCount', () => ({
  useRequestsBadgeCount: () => badge,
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

const renderNav = () => render(<MemoryRouter><SideNavigation /></MemoryRouter>);
const requestsLink = (container: HTMLElement) =>
  within(container).getAllByRole('link').find(a => a.textContent?.includes('Requests'))!;

describe('collapsed sidebar', () => {
  beforeEach(() => {
    user = { isAdmin: true, hasPlexToken: true };
    isExpanded = false;
    badge = 0;
    vi.useRealTimers();
  });

  it('does not expand when hovered, however long', () => {
    vi.useFakeTimers();
    const { container } = renderNav();
    const nav = container.querySelector('nav')!;
    fireEvent.mouseEnter(nav);
    vi.advanceTimersByTime(5000);
    expect(nav.style.width).toBe('72px');
    vi.useRealTimers();
  });

  it('gives every item its label as a tooltip', () => {
    renderNav();
    const labels = screen.getAllByTestId('nav-tooltip').map(t => t.textContent);
    expect(labels).toEqual(['Home', 'Discover', 'Requests', 'Watchlist', 'Collections', 'Users', 'Storage', 'Settings']);
  });

  it('drops the tooltips when expanded', () => {
    isExpanded = true;
    renderNav();
    expect(screen.queryByTestId('nav-tooltip')).toBeNull();
  });
});

describe('Requests nav target', () => {
  beforeEach(() => {
    isExpanded = true;
    badge = 0;
    viewport = { isDesktop: true, isMobile: false, isTablet: false };
  });

  it('opens the Queue for an admin with work waiting', () => {
    user = { isAdmin: true, hasPlexToken: true };
    badge = 3;
    expect(requestsLink(renderNav().container)).toHaveAttribute('href', '/requests/queue');
  });

  it('opens Requests normally with no badge', () => {
    user = { isAdmin: true, hasPlexToken: true };
    expect(requestsLink(renderNav().container)).toHaveAttribute('href', '/requests');
  });

  it('keeps non-admins on Mine, where their new arrivals are', () => {
    user = { isAdmin: false, hasPlexToken: true };
    badge = 2;
    expect(requestsLink(renderNav().container)).toHaveAttribute('href', '/requests');
  });

  it('does the same from the phone bottom bar', () => {
    user = { isAdmin: true, hasPlexToken: true };
    badge = 1;
    viewport = { isDesktop: false, isMobile: true, isTablet: false };
    const { container } = render(<MemoryRouter><BottomNavigation /></MemoryRouter>);
    expect(requestsLink(container)).toHaveAttribute('href', '/requests/queue');
  });
});
