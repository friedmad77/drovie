import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * The bottom of the desktop side nav reports the Drovie server, captioned
 * "Drovie server" and named after the Plex server it is connected to (PLX-380).
 * The mobile account drawer shows the name too. Collapsed to icons it is a tooltip.
 */

const getPlexServerInfo = vi.fn();
const getHealthChecks = vi.fn();
const getUpdates = vi.fn();
vi.mock('../../../utils/apiClient', () => {
  const client = {
    getPlexServerInfo: (...args: unknown[]) => getPlexServerInfo(...args),
    getHealthChecks: (...args: unknown[]) => getHealthChecks(...args),
    getUpdates: () => getUpdates(),
  };
  return { apiClient: client, default: client };
});

let isAuthenticated = true;
let isAdmin = false;
vi.mock('../../../../features/authentication/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated, user: { isAdmin, hasPlexToken: true } }),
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
import { __resetHealthChecksForTests } from '../../../hooks/useHealthChecks';
import { __resetUpdateNoticeForTests } from '../../../hooks/useUpdateNotice';

const renderNav = () =>
  render(
    <MemoryRouter>
      <SideNavigation />
    </MemoryRouter>
  );

describe('Plex server name in the side nav', () => {
  beforeEach(() => {
    getPlexServerInfo.mockReset();
    getHealthChecks.mockReset();
    __resetHealthChecksForTests();
    __resetUpdateNoticeForTests();
    getUpdates.mockReset();
    getUpdates.mockResolvedValue({ desired: { pin: null, effectiveChannel: 'stable' }, checkEnabled: true, check: null });
    isAuthenticated = true;
    isAdmin = false;
    isExpanded = true;
  });

  it('shows the server name when expanded', async () => {
    getPlexServerInfo.mockResolvedValue({ machineIdentifier: 'abc', name: 'Basement NAS' });
    renderNav();
    const footer = await screen.findByTestId('sidebar-plex-server');
    // The visible caption is Drovie's; the name underneath is the Plex server's.
    expect(footer.querySelector('p')).toHaveTextContent(/^Drovie server/);
    expect(footer).toHaveTextContent('Connected to Plex server Basement NAS');
    expect(footer).not.toHaveAttribute('title');
  });

  it('puts the name in a tooltip when collapsed to icons', async () => {
    isExpanded = false;
    getPlexServerInfo.mockResolvedValue({ machineIdentifier: 'abc', name: 'Basement NAS' });
    renderNav();
    const footer = await screen.findByTestId('sidebar-plex-server');
    expect(footer).not.toHaveAttribute('title');
    expect(footer.querySelector('[data-testid="nav-tooltip"]')).toHaveTextContent('Drovie server · Plex: Basement NAS');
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

describe('Server health in the side nav (PLX-323)', () => {
  const at = '2026-11-16T03:00:00.000Z';
  beforeEach(() => {
    getPlexServerInfo.mockReset();
    getHealthChecks.mockReset();
    __resetHealthChecksForTests();
    __resetUpdateNoticeForTests();
    getUpdates.mockReset();
    getUpdates.mockResolvedValue({ desired: { pin: null, effectiveChannel: 'stable' }, checkEnabled: true, check: null });
    isAuthenticated = true;
    isAdmin = true;
    isExpanded = true;
    getPlexServerInfo.mockResolvedValue({ machineIdentifier: 'abc', name: 'Basement NAS' });
  });

  it('links admins to Status and shows a green dot when all is well', async () => {
    getHealthChecks.mockResolvedValue({
      checkedAt: at,
      checks: [{ id: 'plex', label: 'Plex', state: 'ok', message: 'Connected.', fixPath: null, checkedAt: at }],
    });
    renderNav();
    const link = await screen.findByRole('link', { name: 'Drovie server status: All good, connected to Plex server Basement NAS' });
    expect(link).toHaveAttribute('href', '/settings/system/status');
    expect(screen.getByTestId('sidebar-plex-server-dot')).toHaveClass('bg-green-500');
  });

  it('turns the dot red and counts problems', async () => {
    getHealthChecks.mockResolvedValue({
      checkedAt: at,
      checks: [
        { id: 'tmdb', label: 'TMDB', state: 'problem', message: 'Bad key.', fixPath: null, checkedAt: at },
        { id: 'radarr', label: 'Radarr', state: 'off', message: 'Not used.', fixPath: null, checkedAt: at },
      ],
    });
    renderNav();
    const link = await screen.findByRole('link', { name: /1 problem/ });
    expect(link).toHaveAttribute('href', '/settings/system/status');
    expect(screen.getByTestId('sidebar-plex-server-dot')).toHaveClass('bg-red-500');
  });

  it('says "Update available" and adds an orange dot when a newer Drovie is out (PLX-376)', async () => {
    getHealthChecks.mockResolvedValue({ checkedAt: at, checks: [] });
    getUpdates.mockResolvedValue({
      desired: { channel: null, pin: null, effectiveChannel: 'stable', target: 'stable' },
      checkEnabled: true,
      check: { checkedAt: at, error: null, updateAvailable: true, latest: { version: '0.9.0' } },
    });
    renderNav();
    const link = await screen.findByRole('link', { name: /update available/ });
    expect(link).toHaveAttribute('href', '/settings/system/status');
    expect(screen.getByTestId('sidebar-update-label')).toHaveTextContent('Update available');
    expect(screen.getByTestId('sidebar-update-dot')).toHaveClass('bg-plex-orange');
    // Health keeps its own dot.
    expect(screen.getByTestId('sidebar-plex-server-dot')).toHaveClass('bg-green-500');
  });

  it('is a plain row with no health fetch for non-admins', async () => {
    isAdmin = false;
    renderNav();
    const footer = await screen.findByTestId('sidebar-plex-server');
    expect(footer.querySelector('a')).toBeNull();
    expect(getHealthChecks).not.toHaveBeenCalled();
  });
});
