import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const navigate = { navigateToMovie: vi.fn() };
vi.mock('../../../../shared/hooks/useDetailsNavigation', () => ({ useDetailsNavigation: () => navigate }));
vi.mock('../../../../shared/components/ui/MovieListSection', () => ({
  MovieListSection: ({ title, movies }: { title: string; movies: { title: string }[] }) => (
    <div data-testid="shelf">{title}:{movies.map(m => m.title).join(',')}</div>
  ),
}));
vi.mock('../../../streaming/components/PlexPlayerModal', () => ({ PlexPlayerModal: () => null }));

// Related Movies cache, keyed by the page's movie id.
const relatedByMovie = new Map<number, { id: number; title: string }[]>();
// The real cache re-creates getCachedRelatedMovies whenever it changes; tests
// do the same by swapping cacheState.get.
const makeGetter = () => (id: number) => relatedByMovie.get(id) ?? null;
const cacheState = { get: makeGetter() };
vi.mock('../../../../shared/contexts/MovieCacheContext', () => ({
  useMovieCache: () => ({ getCachedRelatedMovies: cacheState.get }),
}));

import { UniverseShelf } from '../UniverseShelf';

const fetchMock = vi.fn();

function respond(body: unknown, ok = true) {
  fetchMock.mockResolvedValueOnce({ ok, status: ok ? 200 : 500, json: async () => body });
}

describe('UniverseShelf', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    relatedByMovie.clear();
    cacheState.get = makeGetter();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  // Each test uses its own movie id: the component keeps a session cache.

  it('renders the shelf title and films from the endpoint', async () => {
    respond({ shelf: { kind: 'universe', title: 'Marvel Cinematic Universe', results: [{ id: 1, title: 'Iron Man' }, { id: 2, title: 'Thor' }] } });

    render(<UniverseShelf movieId={299534} />);

    await waitFor(() => expect(screen.getByTestId('shelf')).toHaveTextContent('Marvel Cinematic Universe:Iron Man,Thor'));
    expect(fetchMock).toHaveBeenCalledWith('/api/movies/299534/universe');
  });

  it('renders nothing while loading and nothing when the movie has no shelf', async () => {
    respond({ shelf: null });

    const { container } = render(<UniverseShelf movieId={550} />);

    expect(container).toBeEmptyDOMElement();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when the request fails', async () => {
    respond({}, false);

    const { container } = render(<UniverseShelf movieId={551} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('serves a revisited movie from the session cache without refetching', async () => {
    respond({ shelf: { kind: 'studio', title: 'More from Pixar', results: [{ id: 9, title: 'Up' }] } });

    const first = render(<UniverseShelf movieId={862} />);
    await waitFor(() => expect(screen.getByTestId('shelf')).toHaveTextContent('More from Pixar:Up'));
    first.unmount();

    render(<UniverseShelf movieId={862} />);

    expect(screen.getByTestId('shelf')).toHaveTextContent('More from Pixar:Up');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  describe('dedupe against Related Movies', () => {
    const mcu = { shelf: { kind: 'universe', title: 'MCU', results: [{ id: 1, title: 'Iron Man' }, { id: 2, title: 'Thor' }, { id: 3, title: 'Hulk' }] } };

    it('drops films that Related Movies already shows', async () => {
      relatedByMovie.set(700, [{ id: 2, title: 'Thor' }]);
      respond(mcu);

      render(<UniverseShelf movieId={700} dedupeAgainstRelatedOf={700} />);

      await waitFor(() => expect(screen.getByTestId('shelf')).toHaveTextContent('MCU:Iron Man,Hulk'));
    });

    it('renders nothing when Related Movies covers the whole shelf', async () => {
      relatedByMovie.set(701, [{ id: 1, title: 'Iron Man' }, { id: 2, title: 'Thor' }, { id: 3, title: 'Hulk' }, { id: 4, title: 'Other' }]);
      respond(mcu);

      const { container } = render(<UniverseShelf movieId={701} dedupeAgainstRelatedOf={701} />);

      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(container).toBeEmptyDOMElement();
    });

    it('filters nothing while Related Movies has not loaded', async () => {
      respond(mcu);

      render(<UniverseShelf movieId={702} dedupeAgainstRelatedOf={702} />);

      await waitFor(() => expect(screen.getByTestId('shelf')).toHaveTextContent('MCU:Iron Man,Thor,Hulk'));
    });

    it('filters nothing when not asked to dedupe (Related Movies disabled)', async () => {
      relatedByMovie.set(703, [{ id: 2, title: 'Thor' }]);
      respond(mcu);

      render(<UniverseShelf movieId={703} />);

      await waitFor(() => expect(screen.getByTestId('shelf')).toHaveTextContent('MCU:Iron Man,Thor,Hulk'));
    });

    it('dedupes when Related Movies lands after the shelf', async () => {
      respond(mcu);

      const { rerender } = render(<UniverseShelf movieId={704} dedupeAgainstRelatedOf={704} />);
      await waitFor(() => expect(screen.getByTestId('shelf')).toHaveTextContent('MCU:Iron Man,Thor,Hulk'));

      relatedByMovie.set(704, [{ id: 1, title: 'Iron Man' }]);
      cacheState.get = makeGetter();
      rerender(<UniverseShelf movieId={704} dedupeAgainstRelatedOf={704} />);

      expect(screen.getByTestId('shelf')).toHaveTextContent('MCU:Thor,Hulk');
    });
  });
});
