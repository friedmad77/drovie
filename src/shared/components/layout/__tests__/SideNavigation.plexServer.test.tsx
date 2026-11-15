import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * The connected Plex server's name sits at the bottom of the desktop side nav,
 * and in the mobile account drawer. Collapsed to icons it is a tooltip.
 */

const getPlexServerInfo = vi.fn();
vi.mock('../../../utils/apiClient', () => {
  const client = { getPlexServerInfo: (...args: unknown[]) => getPlexServerInfo(...args) };
  return { apiClient: client, default: client };
});

let isAuthenticated = true;
vi.mock('../../../../features/authentication/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated, user: { isAdmin: false, hasPlexToken: true } }),
}));
vi.mock('../../../hooks/useViewportDetection', () => ({
  useViewportDetection: () => ({ isDesktop: true, isMobile: false, isTablet: false }),
}));
vi.mock('../../../contexts/SettingsContext', () => ({
  useSettings: () => ({ isCuratedListsEnabled: true }),
}));
let isExpanded = true;
vi.mock('../../../contexts/SideNavigationContext', () => ({
  useSideNavigation: () => ({
    isExpanded,
    setIsExpanded: vi.fn(),
    isHoverExpanded: false,
    setIsHoverExpanded: vi.fn(),
    expandedWidth: 240,
    setExpandedWidth: vi.fn(),
    isResizing: false,
    setIsResizing: vi.fn(),
  }),
}));
vi.mock('../../../hooks/useRequestsBadgeCount', () => ({
  useRequestsBadgeCount: () => 0,
}));
vi.mock('../../../hooks/useSetupReminders', () => ({
  useSetupReminders: () => ({ reminders: [], dismiss: vi.fn() }),
}));

import { SideNavigation } from '../SideNavigation';
import { usePlexServerName } from '../../../hooks/usePlexServerName';

const renderNav = () =>
  render(
    <MemoryRouter>
      <SideNavigation />
    </MemoryRouter>
  );

describe('Plex server name in the side nav', () => {
  beforeEach(() => {
    getPlexServerInfo.mockReset();
    isAuthenticated = true;
    isExpanded = true;
  });

  it('shows the server name when expanded', async () => {
    getPlexServerInfo.mockResolvedValue({ machineIdentifier: 'abc', name: 'Basement NAS' });
    renderNav();
    const footer = await screen.findByTestId('sidebar-plex-server');
    expect(footer).toHaveTextContent('Plex server');
    expect(footer).toHaveTextContent('Basement NAS');
    expect(footer).not.toHaveAttribute('title');
  });

  it('puts the name in a tooltip when collapsed to icons', async () => {
    isExpanded = false;
    getPlexServerInfo.mockResolvedValue({ machineIdentifier: 'abc', name: 'Basement NAS' });
    renderNav();
    const footer = await screen.findByTestId('sidebar-plex-server');
    expect(footer).toHaveAttribute('title', 'Plex server: Basement NAS');
  });

  it('shows nothing when the server is unreachable', async () => {
    getPlexServerInfo.mockRejectedValue(new Error('503'));
    renderNav();
    await waitFor(() => expect(getPlexServerInfo).toHaveBeenCalled());
    expect(screen.queryByTestId('sidebar-plex-server')).not.toBeInTheDocument();
  });

  it('shows nothing when Plex reports no name', async () => {
    getPlexServerInfo.mockResolvedValue({ machineIdentifier: 'abc', name: '  ' });
    renderNav();
    await waitFor(() => expect(getPlexServerInfo).toHaveBeenCalled());
    expect(screen.queryByTestId('sidebar-plex-server')).not.toBeInTheDocument();
  });

  it('fetches nothing when signed out', () => {
    isAuthenticated = false;
    const { result } = renderHook(() => usePlexServerName());
    expect(result.current).toBeNull();
    expect(getPlexServerInfo).not.toHaveBeenCalled();
  });
});
