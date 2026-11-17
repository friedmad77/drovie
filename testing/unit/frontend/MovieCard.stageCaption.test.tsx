/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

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

describe('MovieCard — final-mile stage caption', () => {
  beforeEach(() => {
    h.downloadingMovies = [];
  });

  it('renders the library_copy caption while the processor copies to the media share', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'library_copy', localProgress: 63 })];
    render(<MovieCard movie={movie} />);
    expect(screen.getByTestId('card-stage-caption').textContent).toBe('Copying to media share');
  });

  it('renders the library_download and plex_scan captions', () => {
    // localProgress must be set: `library_download` with null progress is the
    // not-yet-started window and is captioned "Queued for library" (below).
    h.downloadingMovies = [downloadingMovie({ stage: 'library_download', localProgress: 12 })];
    const { rerender } = render(<MovieCard movie={movie} />);
    expect(screen.getByTestId('card-stage-caption').textContent).toBe('Downloading to library');

    h.downloadingMovies = [downloadingMovie({ stage: 'plex_scan' })];
    rerender(<MovieCard movie={{ ...movie }} />);
    expect(screen.getByTestId('card-stage-caption').textContent).toBe('Waiting for Plex');
  });

  it('says queued, not downloading, before the processor has started', () => {
    // computeStage reports library_download the instant put.io says COMPLETED,
    // but the processor runs on a 5-minute cron. Captioning that window
    // "Downloading to library" claims an activity that is not happening.
    h.downloadingMovies = [downloadingMovie({ stage: 'library_download', localProgress: null })];
    render(<MovieCard movie={movie} />);
    expect(screen.getByTestId('card-stage-caption').textContent).toBe('Queued for library');
  });

  it('renders NO caption when the context carries no stage (deployability guarantee)', () => {
    h.downloadingMovies = [downloadingMovie({})];
    render(<MovieCard movie={movie} />);
    expect(screen.queryByTestId('card-stage-caption')).toBeNull();
  });

  it('renders NO caption for the put.io stages — their rendering is untouched', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'putio_download', progress: 42, status: 'DOWNLOADING' })];
    const { rerender } = render(<MovieCard movie={movie} />);
    expect(screen.queryByTestId('card-stage-caption')).toBeNull();

    h.downloadingMovies = [downloadingMovie({ stage: 'putio_finalize', status: 'COMPLETING' })];
    rerender(<MovieCard movie={{ ...movie }} />);
    expect(screen.queryByTestId('card-stage-caption')).toBeNull();
  });

  it('renders no caption at all when nothing is downloading', () => {
    h.downloadingMovies = [];
    render(<MovieCard movie={movie} />);
    expect(screen.queryByTestId('card-stage-caption')).toBeNull();
  });
});
