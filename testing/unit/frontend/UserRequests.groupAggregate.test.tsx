/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ReactNode } from 'react';

/**
 * The collapsed consolidated-episode card shows ONE ring for a whole show, so
 * it has to answer "how far along is this group?" from episodes that may be in
 * different stages — and some of those stages report no number at all (the
 * 5-minute cron window before rclone starts, and `library_copy`, a plain `cp`).
 *
 * Averaging only the episodes that DO report a number does not rescue the
 * reading, it biases it in whichever direction the silent ones happened to
 * fall: one episode at `plex_scan` beside one still copying averages to a
 * confident 100% for a group that has not landed. So a group containing
 * anything unmeasured is itself unmeasured.
 */

const h = vi.hoisted(() => ({ downloadingEpisodes: [] as any[] }));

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

const TV_SHOW = {
  id: 1396,
  name: 'Breaking Bad',
  overview: '',
  poster_path: '/bb.jpg',
  backdrop_path: null,
  first_air_date: '2008-01-20',
  vote_average: 8.9,
  genre_ids: [],
};

/** Two episodes of ONE show, both acquiring — the shape that consolidates. */
const episodeRequest = (episodeNumber: number) => ({
  id: `1396-s1e${episodeNumber}`,
  tvshow: TV_SHOW,
  seasonNumber: 1,
  episodeNumber,
  episodeTitle: `Episode ${episodeNumber}`,
  episodeAirDate: '2008-01-20',
  status: 'acquiring' as const,
  requestedAt: '2026-08-24T00:00:00.000Z',
  requestedBy: 'bob',
  notes: null,
  archivedAt: null,
  torrent_count: null,
});

vi.mock('../../../src/features/tv-shows/hooks/useEpisodeRequests', () => ({
  useEpisodeRequests: () => ({
    episodeRequests: [episodeRequest(1), episodeRequest(2)],
    refetch: vi.fn(),
  }),
}));

vi.mock('../../../src/features/user/hooks/useUserRequests', () => ({
  useUserRequests: () => ({ activeRequests: [], refetch: vi.fn() }),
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
  useDownloadingMovies: () => ({ downloadingMovies: [], loading: false }),
}));

vi.mock('../../../src/features/tv-shows/contexts/DownloadingEpisodesContext', () => ({
  useDownloadingEpisodes: () => ({ downloadingEpisodes: h.downloadingEpisodes, loading: false }),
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

const downloadingEpisode = (episodeNumber: number, transfer: Record<string, unknown>) => ({
  id: `de-${episodeNumber}`,
  tmdbId: TV_SHOW.id,
  seasonNumber: 1,
  episodeNumber,
  showTitle: TV_SHOW.name,
  episodeTitle: `Episode ${episodeNumber}`,
  posterPath: '/bb.jpg',
  status: 'acquiring',
  requestedAt: '2026-08-24T00:00:00.000Z',
  requesterName: 'bob',
  putioTransfer: {
    id: 4000 + episodeNumber,
    status: 'DOWNLOADING',
    progress: 0,
    completionProgress: null,
    speed: 0,
    eta: null,
    addedAt: '2026-08-24T00:00:00.000Z',
    completedAt: null,
    isStalled: false,
    stalledSince: null,
    stage: undefined,
    localProgress: null,
    ...transfer,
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

/** The collapsed group's hover line: "N downloading" (+ "(X%)" when measured). */
const summaryLine = () => screen.getByText(/\d+ downloading/);

describe('UserRequests consolidated group — one unmeasured episode makes the group unmeasured', () => {
  beforeEach(() => {
    h.downloadingEpisodes = [];
  });

  it('averages the group while every episode still reports a number', () => {
    h.downloadingEpisodes = [
      downloadingEpisode(1, { progress: 40 }),
      downloadingEpisode(2, { progress: 60 }),
    ];
    renderShelf();

    expect(summaryLine().textContent).toMatch(/2 downloading\s*\(50%\)/);
    expect(screen.queryByTestId('circular-progress-indeterminate')).toBeNull();
  });

  it('refuses to report a percentage when one episode is mid-copy', () => {
    // ep1 has landed (plex_scan → 100), ep2 is being copied to the media share
    // and reports nothing. Averaging only ep1 gave a confident "100%" for a
    // group where half the episodes were not on the server yet.
    h.downloadingEpisodes = [
      downloadingEpisode(1, { status: 'COMPLETED', progress: 100, stage: 'plex_scan' }),
      downloadingEpisode(2, { status: 'COMPLETED', progress: 100, stage: 'library_copy', localProgress: null }),
    ];
    const { container } = renderShelf();

    expect(summaryLine().textContent).not.toMatch(/%/);
    expect(screen.getByTestId('circular-progress-indeterminate')).toBeTruthy();
    // Nor may it claim the group is finished while ep2 is still copying.
    expect(container.querySelector('.checkmark-path')).toBeNull();
  });

  it('refuses to report a percentage when the silent episodes are the late ones', () => {
    // The bias runs the other way too: one episode still on put.io at 20%
    // beside one already copying reported "20%" for a group nearly done.
    h.downloadingEpisodes = [
      downloadingEpisode(1, { progress: 20 }),
      downloadingEpisode(2, { status: 'COMPLETED', progress: 100, stage: 'library_copy', localProgress: null }),
    ];
    renderShelf();

    expect(summaryLine().textContent).not.toMatch(/%/);
    expect(screen.getByTestId('circular-progress-indeterminate')).toBeTruthy();
  });

  it('DEPLOYABILITY: a stageless group still averages put.io exactly as before', () => {
    // No processor, or first paint before any SSE event: every episode reports
    // a put.io number, so the group renders as it always did.
    h.downloadingEpisodes = [
      downloadingEpisode(1, { progress: 10 }),
      downloadingEpisode(2, { progress: 30 }),
    ];
    renderShelf();

    expect(summaryLine().textContent).toMatch(/2 downloading\s*\(20%\)/);
    expect(screen.queryByTestId('circular-progress-indeterminate')).toBeNull();
  });
});
