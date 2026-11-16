/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { ReactNode } from 'react';

// --- Mocks must be set up before importing the SUT ---

// apiClient — backs FollowsContext + apiClient.cancelDownload reference inside UserRequests.
vi.mock('../../../src/shared/utils/apiClient', () => {
  const apiClient = {
    getTrackedRequests: vi.fn().mockResolvedValue({ movies: [], shows: [] }),
    follow: vi.fn().mockResolvedValue({ followerCount: 1 }),
    unfollow: vi.fn().mockResolvedValue({ followerCount: 0 }),
    cancelDownload: vi.fn().mockResolvedValue(undefined),
  };
  return { default: apiClient, apiClient };
});

// useAuth — provides identity + isAuthenticated so FollowsContext fires its initial load.
vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 42, username: 'bob', isAdmin: false },
    isAuthenticated: true,
  }),
  // Re-exported by FollowsContext consumers but unused in tests.
  AuthContext: { Provider: ({ children }: any) => children } as any,
}));

const useRequestsMock = vi.fn(() => ({
  deleteRequest: vi.fn().mockResolvedValue(undefined),
  requests: [] as any[],
}));
vi.mock('../../../src/shared/contexts/RequestContext', () => ({
  useRequests: () => useRequestsMock(),
}));

vi.mock('../../../src/shared/contexts/TVShowRequestContext', () => ({
  useTVShowRequests: () => ({
    removeEpisodeFromRequest: vi.fn().mockResolvedValue(undefined),
    fetchTVShowRequests: vi.fn().mockResolvedValue(undefined),
    requests: [],
  }),
}));

vi.mock('../../../src/features/tv-shows/hooks/useEpisodeRequests', () => ({
  useEpisodeRequests: () => ({ episodeRequests: [], refetch: vi.fn() }),
}));

// Default: no own requests. Individual tests can re-mock via mockReturnValueOnce.
const useUserRequestsMock = vi.fn(() => ({ activeRequests: [], refetch: vi.fn() }));
vi.mock('../../../src/features/user/hooks/useUserRequests', () => ({
  useUserRequests: () => useUserRequestsMock(),
}));

const navigateToMovieMock = vi.fn();
vi.mock('../../../src/shared/hooks/useDetailsNavigation', () => ({
  useDetailsNavigation: () => ({
    navigateToMovie: navigateToMovieMock,
    navigateToTVShow: vi.fn(),
    navigateToSeason: vi.fn(),
  }),
}));

vi.mock('../../../src/shared/contexts/ServerEventsContext', () => ({
  useServerEvents: () => ({ subscribe: vi.fn(() => () => {}) }),
}));

vi.mock('../../../src/shared/hooks/useViewportDetection', () => ({
  useViewportDetection: () => ({ isMobile: false, isTablet: false }),
}));

vi.mock('../../../src/features/movies/contexts/DownloadingMoviesContext', () => ({
  useDownloadingMovies: () => ({ downloadingMovies: [], loading: false }),
}));

vi.mock('../../../src/features/tv-shows/contexts/DownloadingEpisodesContext', () => ({
  useDownloadingEpisodes: () => ({ downloadingEpisodes: [], loading: false }),
}));

// useCachedEnrichment relies on IntersectionObserver + APIs we don't need; stub it to a pure pass-through.
vi.mock('../../../src/features/movies/hooks/useCachedEnrichment', () => ({
  useCachedEnrichment: (movie: any) => ({ enrichedMovie: movie, elementRef: { current: null } }),
}));
vi.mock('../../../src/features/tv-shows/hooks/useCachedTVShowEnrichment', () => ({
  useCachedTVShowEnrichment: (tv: any) => ({ enrichedTVShow: tv, elementRef: { current: null } }),
}));


vi.mock('../../../src/shared/hooks/useHorizontalScroll', () => ({
  useHorizontalScroll: () => ({
    scrollPosition: 0,
    scrollbarWidth: 100,
    scrollContainerRef: { current: null },
  }),
}));

vi.mock('../../../src/shared/hooks/usePlexAvailabilityEvents', () => ({
  usePlexAvailabilityEvents: () => {},
}));

// --- Imports of the SUT (after all vi.mock calls) ---

import apiClient from '../../../src/shared/utils/apiClient';
import { FollowsProvider } from '../../../src/shared/contexts/FollowsContext';
import { UIProvider } from '../../../src/shared/contexts/UIContext';
import { Toast } from '../../../src/shared/components/ui/Toast';
import { UserRequests } from '../../../src/features/admin/components/UserRequests';
import { BrowserRouter } from 'react-router-dom';

// --- Helpers ---

const TRACKED_MOVIE = {
  id: 'req-1',
  movie: {
    id: 550,
    title: 'Fight Club',
    overview: '',
    poster_path: '/p.jpg',
    backdrop_path: null,
    release_date: '1999-10-15',
    vote_average: 8.4,
    genre_ids: [],
  },
  status: 'wanted' as const,
  requestedBy: 'alice',
  requestedAt: '2026-06-01T00:00:00.000Z',
};

const wrapper = ({ children }: { children: ReactNode }) => (
  <BrowserRouter>
    <UIProvider>
      <FollowsProvider>
        {children}
        <Toast />
      </FollowsProvider>
    </UIProvider>
  </BrowserRouter>
);

const flushFollowsLoad = async () => {
  // FollowsContext kicks off getFollows + getTrackedRequests on mount; let those resolve.
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};

describe('UserRequests tracked rows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUserRequestsMock.mockReturnValue({ activeRequests: [], refetch: vi.fn() });
    useRequestsMock.mockReturnValue({
      deleteRequest: vi.fn().mockResolvedValue(undefined),
      requests: [],
    });
    (apiClient.getTrackedRequests as any).mockResolvedValue({
      movies: [{ ...TRACKED_MOVIE, followerCount: 3 }],
      shows: [],
    });
    (apiClient.unfollow as any).mockResolvedValue({ followerCount: 2 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders tracked movie with Tracking badge and Requested by line', async () => {
    render(<UserRequests />, { wrapper });
    await flushFollowsLoad();
    expect(await screen.findByText('Fight Club')).toBeInTheDocument();
    expect(screen.getByLabelText('Tracking')).toBeInTheDocument();
    expect(screen.getByText(/Requested by alice/i)).toBeInTheDocument();
  });

  it('untrack removes the row optimistically and calls unfollow after the toast window', async () => {
    vi.useFakeTimers();
    render(<UserRequests />, { wrapper });
    await flushFollowsLoad();
    expect(screen.getByText('Fight Club')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Untrack Fight Club/i }));
    expect(screen.queryByText('Fight Club')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /undo/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(5100);
      await Promise.resolve();
    });
    expect(apiClient.unfollow).toHaveBeenCalledWith('movie', 550);
  });

  it('undo within the window restores the row and skips the API call', async () => {
    vi.useFakeTimers();
    render(<UserRequests />, { wrapper });
    await flushFollowsLoad();
    expect(screen.getByText('Fight Club')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Untrack Fight Club/i }));
    expect(screen.queryByText('Fight Club')).not.toBeInTheDocument();
    // Toast defers the action onClick to a microtask (so chained showToast isn't clobbered).
    // Drain microtasks so the undo handler runs and reinserts the row before we assert.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /undo/i }));
      await Promise.resolve();
    });
    expect(screen.getByText('Fight Club')).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(6000);
      await Promise.resolve();
    });
    expect(apiClient.unfollow).not.toHaveBeenCalled();
  });

  it('renders tracked TV show with Tracking badge and Untrack handler', async () => {
    (apiClient.getTrackedRequests as any).mockResolvedValueOnce({
      movies: [],
      shows: [{
        id: 'tracked-show-1',
        tvshow: {
          id: 1399,
          name: 'Game of Thrones',
          poster_path: '/got.jpg',
          backdrop_path: '/got-bg.jpg',
          first_air_date: '2011-04-17',
          vote_average: 9.2,
          overview: 'Nine noble families fight for control over the lands of Westeros.',
          genre_ids: [],
        },
        requestedBy: 'carol',
        requestedAt: '2026-02-01T00:00:00Z',
        status: 'acquiring',
        isFollowedByMe: true,
        followerCount: 4,
      }],
    });
    render(<UserRequests />, { wrapper });
    await flushFollowsLoad();
    expect(await screen.findByText('Game of Thrones')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Tracking').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('button', { name: /untrack game of thrones/i })
    ).toBeInTheDocument();
  });

  it('de-dupes: a tmdb id present in both own (active) and tracked renders only once (as own)', async () => {
    useUserRequestsMock.mockReturnValue({
      activeRequests: [TRACKED_MOVIE],
      refetch: vi.fn(),
    });
    // Dedup source is the full `requests` list from RequestContext (filtered by username).
    useRequestsMock.mockReturnValue({
      deleteRequest: vi.fn().mockResolvedValue(undefined),
      requests: [{ ...TRACKED_MOVIE, requestedBy: 'bob' }],
    });
    render(<UserRequests />, { wrapper });
    await flushFollowsLoad();
    expect(await screen.findByText('Fight Club')).toBeInTheDocument();
    expect(screen.getAllByText('Fight Club')).toHaveLength(1);
    // The Tracking badge is unique to the tracked-card render path; since the dedup filter
    // excluded the tracked row, no badge should appear.
    expect(screen.queryByLabelText('Tracking')).not.toBeInTheDocument();
  });

  it('de-dupes against own requests in available status (not just active/wanted)', async () => {
    // The old dedup keyed off activeRequests (wanted/acquiring only), so a tracked tmdb id
    // that the user also owned in available/downloaded/rejected status slipped through.
    // The fix is to dedup against the full `requests` list. activeRequests is empty here;
    // the available-status own request is only visible via `useRequests().requests`.
    useUserRequestsMock.mockReturnValue({
      activeRequests: [],
      refetch: vi.fn(),
    });
    useRequestsMock.mockReturnValue({
      deleteRequest: vi.fn().mockResolvedValue(undefined),
      requests: [{ ...TRACKED_MOVIE, requestedBy: 'bob', status: 'available' }],
    });
    render(<UserRequests />, { wrapper });
    await flushFollowsLoad();
    // The tracked row should NOT render — it's deduped against the own (available) request.
    // The own request itself doesn't go through UserRequests' own-card path here (since
    // activeRequests is empty), so nothing should render for Fight Club at all.
    expect(screen.queryByText('Fight Club')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tracking')).not.toBeInTheDocument();
  });

  // PLX-322: the empty state used to flash before the first fetch answered.
  it('holds the shelf with poster outlines until own requests have loaded, then shows the empty state', async () => {
    (apiClient.getTrackedRequests as any).mockResolvedValue({ movies: [], shows: [] });
    useUserRequestsMock.mockReturnValue({ activeRequests: [], hasLoaded: false, refetch: vi.fn() } as any);
    const { rerender } = render(<UserRequests />, { wrapper });
    await flushFollowsLoad();
    expect(screen.getByTestId('user-requests-loading')).toBeInTheDocument();
    expect(screen.queryByText(/haven't requested anything yet/i)).not.toBeInTheDocument();

    useUserRequestsMock.mockReturnValue({ activeRequests: [], hasLoaded: true, refetch: vi.fn() } as any);
    rerender(<UserRequests />);
    expect(screen.queryByTestId('user-requests-loading')).not.toBeInTheDocument();
    expect(screen.getByText(/haven't requested anything yet/i)).toBeInTheDocument();
  });
});
