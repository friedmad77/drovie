import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const getContinueWatching = vi.fn();
// Stable references: the component's fetch callback depends on them.
const cache = {
  getContinueWatching,
  getCachedContinueWatching: () => null,
  bustContinueWatchingCache: () => {},
};
const auth = { isAuthenticated: true, user: { id: 1, hasPlexToken: true } };
vi.mock('../../../../shared/contexts/MovieCacheContext', () => ({ useMovieCache: () => cache }));
vi.mock('../../../authentication/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../../../shared/components/ui/MovieListSection', () => ({
  MovieListSection: ({ title, movies, loading }: { title: string; movies: unknown[]; loading: boolean }) => (
    <div data-testid="shelf">{title}:{loading ? 'loading' : movies.length}</div>
  ),
}));
vi.mock('../../../streaming/components/PlexPlayerModal', () => ({ PlexPlayerModal: () => null }));

import { ContinueWatching } from '../ContinueWatching';

describe('ContinueWatching', () => {
  beforeEach(() => getContinueWatching.mockReset());

  it('hides the shelf when nothing is in progress', async () => {
    getContinueWatching.mockResolvedValue([]);
    render(<ContinueWatching />);
    expect(screen.getByTestId('shelf')).toHaveTextContent('loading');
    await waitFor(() => expect(screen.queryByTestId('shelf')).toBeNull());
  });

  it('shows the shelf when something is in progress', async () => {
    getContinueWatching.mockResolvedValue([{ id: 1, title: 'Dune' }]);
    render(<ContinueWatching />);
    await waitFor(() => expect(screen.getByTestId('shelf')).toHaveTextContent('Continue Watching:1'));
  });
});
