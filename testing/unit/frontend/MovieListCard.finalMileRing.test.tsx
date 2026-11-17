/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';

/**
 * The homepage shelves render `MovieListCard`, not the `MovieCard` used on the
 * search grid — and this one never even handled put.io's COMPLETING phase. It
 * drew put.io's raw `percentDone`, so it hit 100% with a green checkmark the
 * moment put.io finished and sat there for the whole final mile, while the file
 * was still being pulled to the library and copied to the media share.
 */

const h = vi.hoisted(() => ({ downloadingMovies: [] as any[] }));

vi.mock('../../../src/shared/hooks/useDetailsNavigation', () => ({
  useDetailsNavigation: () => ({ navigateToMovie: vi.fn(), navigateToTVShow: vi.fn() }),
}));

vi.mock('../../../src/shared/contexts/RequestContext', () => ({
  useRequests: () => ({
    isMovieRequested: () => true,
    getMovieRequestStatus: () => 'acquiring',
    getMovieReadySources: () => null,
    requests: [],
  }),
}));

vi.mock('../../../src/features/movies/contexts/DownloadingMoviesContext', () => ({
  useDownloadingMovies: () => ({ downloadingMovies: h.downloadingMovies, forceRefresh: vi.fn() }),
}));

vi.mock('../../../src/features/movies/hooks/useBatchedMovieWatchStatus', () => ({
  useBatchedMovieWatchStatus: () => ({ isWatched: false, isLoading: false }),
}));

vi.mock('../../../src/shared/hooks/useEagerCachedEnrichment', () => ({
  useEagerCachedEnrichment: (movie: any) => ({
    enrichedMovie: movie,
    isEnriching: false,
    isEnriched: true,
    elementRef: { current: null },
  }),
}));

vi.mock('../../../src/features/personalization/hooks/useCardTasteActions', () => ({
  useCardTasteActions: () => ({ likeMark: null, onToggleLike: undefined, onToggleDislike: undefined }),
}));

import { MovieListCard } from '../../../src/shared/components/ui/MovieListSection';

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
    ...finalMile,
  },
});

const renderCard = () =>
  render(
    <MovieListCard
      movie={movie}
      onMovieClick={vi.fn()}
      getMovieRequestStatus={() => 'acquiring'}
    />,
  );

describe('MovieListCard — the shelf ring follows the final mile', () => {
  beforeEach(() => {
    h.downloadingMovies = [];
  });

  const ring = () => screen.getByTestId('card-progress-ring');

  it('shows the processor percentage instead of a checkmark once put.io is COMPLETED', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'library_download', localProgress: 37 })];
    const { container } = renderCard();

    expect(within(ring()).getByText('37%')).toBeTruthy();
    expect(container.querySelector('.checkmark-path')).toBeNull();
    expect(screen.getByTestId('card-stage-caption').textContent).toBe('Downloading to library');
  });

  it('does NOT complete when the library download itself reaches 100%', () => {
    // rclone finishing means the pull to local disk is done, NOT that the copy
    // to the media share has run. This is the one value that used to slip the
    // checkmark back in: the ring reads 100, so a component that infers
    // completion from the number drew it anyway, under a caption still saying
    // "Downloading to library".
    h.downloadingMovies = [downloadingMovie({ stage: 'library_download', localProgress: 100 })];
    const { container } = renderCard();

    expect(container.querySelector('.checkmark-path')).toBeNull();
    expect(screen.getByTestId('card-stage-caption').textContent).toBe('Downloading to library');
  });

  it('spins without a number while the copy to the media share is unmeasured', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'library_copy', localProgress: null })];
    const { container } = renderCard();

    // Scoped to the ring: the card also renders the TMDB score as "84%".
    expect(within(ring()).queryByText(/^\d+%$/)).toBeNull();
    expect(container.querySelector('.checkmark-path')).toBeNull();
    expect(screen.getByTestId('card-stage-caption').textContent).toBe('Copying to media share');
  });

  it('completes only once the file has landed on the server', () => {
    h.downloadingMovies = [downloadingMovie({ stage: 'plex_scan' })];
    const { container } = renderCard();

    expect(container.querySelector('.checkmark-path')).toBeTruthy();
  });

  it('follows completionProgress through put.io COMPLETING, not the pinned 100', () => {
    // This shelf never handled COMPLETING at all — it drew the pinned 100.
    h.downloadingMovies = [downloadingMovie({ status: 'COMPLETING', completionProgress: 18, stage: 'putio_finalize' })];
    renderCard();

    expect(within(ring()).getByText('18%')).toBeTruthy();
  });

  it('DEPLOYABILITY: with no stage, put.io COMPLETED still completes the ring', () => {
    h.downloadingMovies = [downloadingMovie({})];
    const { container } = renderCard();

    expect(container.querySelector('.checkmark-path')).toBeTruthy();
    expect(screen.queryByTestId('card-stage-caption')).toBeNull();
  });
});
