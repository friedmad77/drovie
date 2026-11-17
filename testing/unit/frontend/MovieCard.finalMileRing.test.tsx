/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';

/**
 * Task 12 Part C — the card surfaces show a bare 100% for the whole final mile,
 * which the delayed flip stretches to as much as 30 minutes. A one-line caption
 * explains it.
 *
 * The other half of this test file is the DEPLOYABILITY GUARANTEE: with no
 * stage in the context (a backend with no processor, and every card on first
 * paint before the first SSE tick) the card must render exactly what it
 * rendered before this feature existed — no caption node at all.
 */

const h = vi.hoisted(() => ({
  downloadingMovies: [] as any[],
}));

vi.mock('../../../src/shared/contexts/RequestContext', () => ({
  useRequests: () => ({
    isMovieRequested: () => true,
    getMovieRequestStatus: () => 'acquiring',
    getMovieReadySources: () => null,
    requests: [],
    addRequestWithAvailability: vi.fn(),
    deleteRequest: vi.fn(),
    fetchRequests: vi.fn(),
  }),
}));

vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: () => ({ user: { id: 1, username: 'bob', isAdmin: false }, isAuthenticated: true }),
}));

vi.mock('../../../src/shared/contexts/UIContext', () => ({
  useUI: () => ({
    state: { modals: { processingModal: { steps: [] } } },
    modals: { openProcessingModal: vi.fn(), updateProcessingModal: vi.fn() },
  }),
}));

vi.mock('../../../src/features/movies/contexts/DownloadingMoviesContext', () => ({
  useDownloadingMovies: () => ({
    downloadingMovies: h.downloadingMovies,
    forceRefresh: vi.fn(),
  }),
}));

vi.mock('../../../src/features/movies/hooks/useCachedEnrichment', () => ({
  useCachedEnrichment: (movie: any) => ({
    enrichedMovie: movie,
    isEnriching: false,
    isEnriched: true,
    elementRef: { current: null },
  }),
}));

vi.mock('../../../src/features/movies/hooks/useBatchedMovieWatchStatus', () => ({
  useBatchedMovieWatchStatus: () => ({ isWatched: false, isLoading: false }),
}));

vi.mock('../../../src/features/personalization/hooks/useCardTasteActions', () => ({
  useCardTasteActions: () => ({ likeMark: null, onToggleLike: undefined, onToggleDislike: undefined }),
}));

vi.mock('../../../src/features/streaming/components/PlexPlayerModal', () => ({
  PlexPlayerModal: () => null,
}));

vi.mock('../../../src/shared/utils/apiClient', () => {
  const apiClient = { cancelDownload: vi.fn() };
  return { default: apiClient, apiClient };
});

import { MovieCard } from '../../../src/features/movies/components/MovieCard';

const movie: any = {
  id: 550,
  title: 'Fight Club',
  poster_path: '/p.jpg',
  release_date: '1999-10-15',
  overview: 'An insomniac office worker.',
  vote_average: 8.4,
  genre_ids: [18],
};

/** A transfer sitting at put.io-100% — exactly the "stuck at 100%" case. */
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
    localSpeed: null,
    localEta: null,
    localBytesDone: null,
    localSizeBytes: null,
    processorStale: false,
    ...finalMile,
  },
});

describe('MovieCard — the ring follows the final mile, not put.io', () => {
  beforeEach(() => {
    h.downloadingMovies = [];
  });

  const ring = () => screen.getByTestId('card-progress-ring');
  const checkmark = (c: HTMLElement) => c.querySelector('.checkmark-path');

  it('shows the processor percentage instead of a checkmark once put.io is COMPLETED', () => {
    // THE REPORTED BUG: put.io says COMPLETED, so the card drew 100% and a
    // green checkmark while the file was still being pulled to the library.
    h.downloadingMovies = [downloadingMovie({ stage: 'library_download', localProgress: 37 })];
    const { container } = render(<MovieCard movie={movie} />);

    expect(screen.getByText('37%')).toBeTruthy();
    expect(checkmark(container)).toBeNull();
  });

  it('does NOT complete when the library download itself reaches 100%', () => {
    // rclone finishing means the pull to local disk is done, NOT that the copy
    // to the media share has run. This is the one value that used to slip the
    // checkmark back in: the ring reads 100, so a component that infers
    // completion from the number drew it anyway, under a caption still saying
    // "Downloading to library".
    h.downloadingMovies = [downloadingMovie({ stage: 'library_download', localProgress: 100 })];
    const { container } = render(<MovieCard movie={movie} />);

    expect(container.querySelector('.checkmark-path')).toBeNull();
    expect(screen.getByTestId('card-stage-caption').textContent).toBe('Downloading to library');
  });

  it('does not show the "Downloaded" badge while the file is still in transit', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'library_copy', localProgress: 63 })];
    render(<MovieCard movie={movie} />);

    expect(screen.queryByText('Adding to Plex')).toBeNull();
    expect(screen.getByText('Downloading')).toBeTruthy();
  });

  it('spins without a number when nothing has measured the stage', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'library_copy', localProgress: null })];
    render(<MovieCard movie={movie} />);

    // Matched on the percentage node itself: the ring's inline <style> block
    // carries keyframe stops like "100% {", so a substring check on textContent
    // would pass for the wrong reason.
    // Scoped to the ring: the card also renders the TMDB score as "84%".
    expect(within(ring()).queryByText(/^\d+%$/)).toBeNull();
    expect(screen.getByTestId('circular-progress-indeterminate')).toBeTruthy();
  });

  it('completes only once the file has landed on the server', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'plex_scan' })];
    const { container } = render(<MovieCard movie={movie} />);

    expect(checkmark(container)).toBeTruthy();
    expect(screen.getByText('Adding to Plex')).toBeTruthy();
  });

  it('DEPLOYABILITY: with no stage, put.io COMPLETED still completes the card', () => {
    h.downloadingMovies = [downloadingMovie({})];
    const { container } = render(<MovieCard movie={movie} />);

    expect(checkmark(container)).toBeTruthy();
    expect(screen.getByText('Adding to Plex')).toBeTruthy();
  });

  it('leaves the put.io stages rendering exactly as before', () => {
    h.downloadingMovies = [downloadingMovie({ status: 'DOWNLOADING', progress: 42, stage: 'putio_download' })];
    const { container, rerender } = render(<MovieCard movie={movie} />);
    expect(screen.getByText('42%')).toBeTruthy();
    expect(checkmark(container)).toBeNull();

    h.downloadingMovies = [downloadingMovie({ status: 'COMPLETING', completionProgress: 18, stage: 'putio_finalize' })];
    rerender(<MovieCard movie={{ ...movie }} />);
    expect(screen.getByText('18%')).toBeTruthy();
  });
});
