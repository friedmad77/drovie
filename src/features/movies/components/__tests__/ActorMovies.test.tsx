import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('../../../../shared/hooks/useDetailsNavigation', () => ({
  useDetailsNavigation: () => ({ navigateToMovie: vi.fn(), navigateToTVShow: vi.fn() }),
}));
vi.mock('../../../../shared/components/ui/ContentListSection', () => ({
  ContentListSection: ({ title, content, customHeaderContent }: {
    title: string;
    content: { title?: string; name?: string }[];
    customHeaderContent?: React.ReactNode;
  }) => (
    <div>
      {customHeaderContent}
      <div data-testid="shelf">{title}:{content.map(c => c.title ?? c.name).join(',')}</div>
    </div>
  ),
}));

// Actor credits and Related Movies, both served from the (mocked) cache so the
// component renders synchronously.
const actorMovies = new Map<number, unknown[]>();
const actorTV = new Map<number, unknown[]>();
const relatedByMovie = new Map<number, { id: number }[]>();
const makeRelatedGetter = () => (id: number) => relatedByMovie.get(id) ?? null;
const cacheState = { getRelated: makeRelatedGetter() };
const getCachedActorMovies = (id: number) => actorMovies.get(id) ?? null;
const getCachedActorTVShows = (id: number) => actorTV.get(id) ?? null;
const getActorMovies = async () => [];
const getActorTVShows = async () => [];
vi.mock('../../../../shared/contexts/MovieCacheContext', () => ({
  useMovieCache: () => ({
    getCachedRelatedMovies: cacheState.getRelated,
    getCachedActorMovies,
    getCachedActorTVShows,
    getActorMovies,
    getActorTVShows,
  }),
}));

import { ActorMovies } from '../ActorMovies';

const actor = { id: 10, name: 'Jane Actor' } as never;
const movie = (id: number, title: string, popularity: number) => ({ id, title, release_date: '2020-01-01', popularity });
const show = (id: number, name: string, popularity: number) => ({ id, name, first_air_date: '2020-01-01', popularity });

const PAGE_MOVIE = 500;

describe('ActorMovies dedupe against Related Movies', () => {
  beforeEach(() => {
    actorMovies.clear();
    actorTV.clear();
    relatedByMovie.clear();
    cacheState.getRelated = makeRelatedGetter();
    actorMovies.set(10, [movie(1, 'Alpha', 9), movie(2, 'Bravo', 8), movie(PAGE_MOVIE, 'This Movie', 7)]);
    actorTV.set(10, [show(2, 'Bravo Show', 6)]);
  });

  it('drops movies that Related Movies already shows', () => {
    relatedByMovie.set(PAGE_MOVIE, [{ id: 1 }]);

    render(<ActorMovies actor={actor} excludeContentId={PAGE_MOVIE} dedupeAgainstRelatedOf={PAGE_MOVIE} />);

    expect(screen.getByTestId('shelf')).toHaveTextContent('More from Jane Actor:Bravo');
  });

  it('keeps a TV credit whose id matches a related movie', () => {
    relatedByMovie.set(PAGE_MOVIE, [{ id: 2 }]);

    render(<ActorMovies actor={actor} excludeContentId={PAGE_MOVIE} dedupeAgainstRelatedOf={PAGE_MOVIE} />);
    expect(screen.getByTestId('shelf')).toHaveTextContent('More from Jane Actor:Alpha');

    fireEvent.click(screen.getByText('TV Shows'));
    expect(screen.getByTestId('shelf')).toHaveTextContent('More from Jane Actor:Bravo Show');
  });

  it('renders nothing when Related Movies covers every credit', () => {
    actorTV.set(10, []);
    relatedByMovie.set(PAGE_MOVIE, [{ id: 1 }, { id: 2 }]);

    const { container } = render(
      <ActorMovies actor={actor} excludeContentId={PAGE_MOVIE} dedupeAgainstRelatedOf={PAGE_MOVIE} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('keeps the existing excludeContentId behaviour', () => {
    render(<ActorMovies actor={actor} excludeContentId={PAGE_MOVIE} dedupeAgainstRelatedOf={PAGE_MOVIE} />);

    expect(screen.getByTestId('shelf')).toHaveTextContent('More from Jane Actor:Alpha,Bravo');
  });

  it('filters nothing when Related Movies has not loaded', () => {
    render(<ActorMovies actor={actor} excludeContentId={PAGE_MOVIE} dedupeAgainstRelatedOf={PAGE_MOVIE} />);

    expect(screen.getByTestId('shelf')).toHaveTextContent('More from Jane Actor:Alpha,Bravo');
  });

  it('filters nothing when not asked to dedupe (Related disabled, or a TV page)', () => {
    relatedByMovie.set(PAGE_MOVIE, [{ id: 1 }, { id: 2 }]);

    render(<ActorMovies actor={actor} excludeContentId={PAGE_MOVIE} />);

    expect(screen.getByTestId('shelf')).toHaveTextContent('More from Jane Actor:Alpha,Bravo');
  });

  it('dedupes when Related Movies lands after the shelf', () => {
    const { rerender } = render(
      <ActorMovies actor={actor} excludeContentId={PAGE_MOVIE} dedupeAgainstRelatedOf={PAGE_MOVIE} />,
    );
    expect(screen.getByTestId('shelf')).toHaveTextContent('More from Jane Actor:Alpha,Bravo');

    relatedByMovie.set(PAGE_MOVIE, [{ id: 2 }]);
    cacheState.getRelated = makeRelatedGetter();
    rerender(<ActorMovies actor={actor} excludeContentId={PAGE_MOVIE} dedupeAgainstRelatedOf={PAGE_MOVIE} />);

    expect(screen.getByTestId('shelf')).toHaveTextContent('More from Jane Actor:Alpha');
  });
});
