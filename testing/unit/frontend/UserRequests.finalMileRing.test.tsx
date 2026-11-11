/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ReactNode } from 'react';

/**
 * The admin shelves were the last surface still reading completion straight off
 * put.io: the "Downloaded" badge and the ring both flipped the moment put.io
 * reported COMPLETED, up to 30 minutes before the file existed on the media
 * share. Admins now see the same end-to-end truth as requesters — one shared
 * `deriveCardProgress` so no two surfaces can disagree about one transfer.
 */

const h = vi.hoisted(() => ({ downloadingMovies: [] as any[] }));

vi.mock('../../../src/shared/utils/apiClient', () => {
  const apiClient = {
    getTrackedRequests: vi.fn().mockResolvedValue({ movies: [], shows: [] }),
    getFollows: vi.fn().mockResolvedValue([]),
    follow: vi.fn().mockResolvedValue({ followerCount: 1 }),
    unfollow: vi.fn().mockResolvedValue({ followerCount: 0 }),
    cancelDownload: vi.fn().mockResolvedValue(undefined),
  };
  return { default: apiClient, apiClient };
});

vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 42, username: 'bob', isAdmin: true },
    isAuthenticated: true,
  }),
  AuthContext: { Provider: ({ children }: any) => children } as any,
}));

vi.mock('../../../src/shared/contexts/RequestContext', () => ({
  useRequests: () => ({ deleteRequest: vi.fn(), requests: [] as any[] }),
}));

vi.mock('../../../src/shared/contexts/TVShowRequestContext', () => ({
  useTVShowRequests: () => ({
    removeEpisodeFromRequest: vi.fn(),
    fetchTVShowRequests: vi.fn(),
    requests: [],
  }),
}));

vi.mock('../../../src/features/tv-shows/hooks/useEpisodeRequests', () => ({
  useEpisodeRequests: () => ({ episodeRequests: [], refetch: vi.fn() }),
}));

const ACQUIRING_MOVIE = {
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
  status: 'acquiring' as const,
  requestedBy: 'bob',
  requestedAt: '2026-08-24T00:00:00.000Z',
};

vi.mock('../../../src/features/user/hooks/useUserRequests', () => ({
  useUserRequests: () => ({ activeRequests: [ACQUIRING_MOVIE], refetch: vi.fn() }),
}));

vi.mock('../../../src/shared/hooks/useDetailsNavigation', () => ({
  useDetailsNavigation: () => ({
    navigateToMovie: vi.fn(),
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
  useDownloadingMovies: () => ({ downloadingMovies: h.downloadingMovies, loading: false }),
}));

vi.mock('../../../src/features/tv-shows/contexts/DownloadingEpisodesContext', () => ({
  useDownloadingEpisodes: () => ({ downloadingEpisodes: [], loading: false }),
}));

vi.mock('../../../src/features/movies/hooks/useCachedEnrichment', () => ({
  useCachedEnrichment: (movie: any) => ({
    enrichedMovie: movie,
    elementRef: { current: null },
    isEnriching: false,
  }),
}));

vi.mock('../../../src/features/tv-shows/hooks/useCachedTVShowEnrichment', () => ({
  useCachedTVShowEnrichment: (tv: any) => ({ enrichedTVShow: tv, elementRef: { current: null } }),
}));

vi.mock('../../../src/shared/hooks/useSectionDetection', () => ({
  useSectionDetection: () => ({ sectionRef: { current: null } }),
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

// --- SUT imports (after the mocks) ---

import { FollowsProvider } from '../../../src/shared/contexts/FollowsContext';
import { UIProvider } from '../../../src/shared/contexts/UIContext';
import { UserRequests } from '../../../src/features/admin/components/UserRequests';
import { BrowserRouter } from 'react-router-dom';

/** A transfer put.io considers finished — the "stuck at 100%" case. */
const downloadingMovie = (finalMile: Record<string, unknown>) => ({
  id: 7,
  tmdbId: 550,
  title: 'Fight Club',
  year: 1999,
  posterPath: '/p.jpg',
  overview: null,
  status: 'acquiring',
  requestedAt: '2026-08-24T00:00:00.000Z',
  requesterName: 'bob',
  putioTransfer: {
    id: 4242,
    status: 'COMPLETED',
    progress: 100,
    completionProgress: null,
    speed: 0,
    eta: null,
    addedAt: '2026-08-24T00:00:00.000Z',
    completedAt: null,
    isStalled: false,
    stalledSince: null,
    stage: undefined,
    localProgress: null,
    ...finalMile,
  },
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <BrowserRouter>
    <UIProvider>
      <FollowsProvider>{children}</FollowsProvider>
    </UIProvider>
  </BrowserRouter>
);

const renderShelf = () => render(<UserRequests />, { wrapper });
const ring = () => screen.getByTestId('card-progress-ring');

describe('UserRequests (admin) — the card follows the final mile, not put.io', () => {
  beforeEach(() => {
    h.downloadingMovies = [];
  });

  it('shows the processor percentage and withholds "Downloaded" once put.io is COMPLETED', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'library_download', localProgress: 37 })];
    const { container } = renderShelf();

    // The badge is the whole point: this used to read "Downloaded" here.
    // Asserted first so a regression fails on the claim, not on a missing
    // test-id further down.
    expect(screen.queryByText('Downloaded')).toBeNull();
    expect(screen.getByText('Downloading')).toBeTruthy();
    expect(container.querySelector('.checkmark-path')).toBeNull();
    expect(within(ring()).getByText('37%')).toBeTruthy();
    expect(screen.getByTestId('card-stage-caption').textContent).toBe('Downloading to library');
  });

  it('does NOT complete when the library download itself reaches 100%', () => {
    // rclone finishing means the pull to local disk is done, NOT that the copy
    // to the media share has run.
    h.downloadingMovies = [downloadingMovie({ stage: 'library_download', localProgress: 100 })];
    const { container } = renderShelf();

    expect(container.querySelector('.checkmark-path')).toBeNull();
    expect(screen.queryByText('Downloaded')).toBeNull();
  });

  it('spins without a number while the copy to the media share is unmeasured', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'library_copy', localProgress: null })];
    const { container } = renderShelf();

    expect(container.querySelector('.checkmark-path')).toBeNull();
    expect(screen.queryByText('Downloaded')).toBeNull();
    expect(within(ring()).queryByText(/^\d+%$/)).toBeNull();
    expect(screen.getByTestId('card-stage-caption').textContent).toBe('Copying to media share');
  });

  it('completes only once the file has landed on the server', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'plex_scan' })];
    const { container } = renderShelf();

    expect(container.querySelector('.checkmark-path')).toBeTruthy();
    expect(screen.getByText('Downloaded')).toBeTruthy();
  });

  it('DEPLOYABILITY: with no stage, put.io COMPLETED still reads Downloaded', () => {
    // A backend with no processor, or the first paint before any SSE event,
    // must render exactly as it did before this change.
    h.downloadingMovies = [downloadingMovie({})];
    const { container } = renderShelf();

    expect(container.querySelector('.checkmark-path')).toBeTruthy();
    expect(screen.getByText('Downloaded')).toBeTruthy();
    expect(screen.queryByTestId('card-stage-caption')).toBeNull();
  });
});
