/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { ReactNode } from 'react';
import apiClient from '../../../src/shared/utils/apiClient';
import { FollowsProvider, useFollows } from '../../../src/shared/contexts/FollowsContext';
import { AuthContext } from '../../../src/features/authentication/AuthContext';

vi.mock('../../../src/shared/utils/apiClient', () => ({
  default: {
    getTrackedRequests: vi.fn(),
    follow: vi.fn(),
    unfollow: vi.fn(),
  },
}));

const authValue = (isAuthenticated: boolean) => ({
  isAuthenticated,
  user: isAuthenticated ? { id: 42, username: 'bob', isAdmin: false } : null,
}) as any;

const wrap = (isAuthenticated: boolean) => ({ children }: { children: ReactNode }) => (
  <AuthContext.Provider value={authValue(isAuthenticated)}>
    <FollowsProvider>{children}</FollowsProvider>
  </AuthContext.Provider>
);

const Probe = () => {
  const f = useFollows();
  return (
    <>
      <div data-testid="movieIds">{Array.from(f.followedMovieIds).join(',')}</div>
      <div data-testid="showIds">{Array.from(f.followedShowIds).join(',')}</div>
      <div data-testid="movieCount">{f.trackedMovies.length}</div>
      <div data-testid="showCount">{f.trackedShows.length}</div>
      <div data-testid="m550">{f.followerCounts.get('movie:550') ?? 0}</div>
      <button onClick={() => { f.follow('movie', 999).catch(() => {}); }}>add</button>
      <button onClick={() => { f.unfollow('movie', 550).catch(() => {}); }}>remove</button>
    </>
  );
};

describe('FollowsContext', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not fetch when unauthenticated', async () => {
    render(<Probe />, { wrapper: wrap(false) });
    await waitFor(() => expect(screen.getByTestId('movieIds').textContent).toBe(''));
    expect(apiClient.getTrackedRequests).not.toHaveBeenCalled();
  });

  it('derives id sets + counts from getTrackedRequests on mount', async () => {
    (apiClient.getTrackedRequests as any).mockResolvedValueOnce({
      movies: [{ id: 'r1', movie: { id: 550 }, followerCount: 12 } as any],
      shows: [{ id: 'r2', tvshow: { id: 1399 }, followerCount: 4 } as any],
    });
    render(<Probe />, { wrapper: wrap(true) });
    await waitFor(() => expect(screen.getByTestId('movieIds').textContent).toBe('550'));
    expect(screen.getByTestId('showIds').textContent).toBe('1399');
    expect(screen.getByTestId('movieCount').textContent).toBe('1');
    expect(screen.getByTestId('showCount').textContent).toBe('1');
    expect(screen.getByTestId('m550').textContent).toBe('12');
  });

  it('follow() optimistically updates state and reverts on error', async () => {
    (apiClient.getTrackedRequests as any).mockResolvedValueOnce({ movies: [], shows: [] });
    let rejectFollow!: (e: unknown) => void;
    (apiClient.follow as any).mockReturnValueOnce(
      new Promise((_resolve, reject) => { rejectFollow = reject; })
    );
    render(<Probe />, { wrapper: wrap(true) });
    await waitFor(() => expect(apiClient.getTrackedRequests).toHaveBeenCalled());
    act(() => { screen.getByText('add').click(); });
    // Optimistic state is observable BEFORE the promise resolves/rejects.
    expect(screen.getByTestId('movieIds').textContent).toContain('999');
    // Now reject the deferred and let microtasks drain.
    await act(async () => { rejectFollow(new Error('boom')); });
    expect(screen.getByTestId('movieIds').textContent).not.toContain('999');
  });

  it('unfollow() optimistically removes id and reverts on error', async () => {
    // Note: as of Task 11, unfollow() only touches the id set + follower count. The tracked
    // list mutation is handled by optimisticRemove*/optimisticReinsert* in the card flow so
    // the Undo helper can drive the row independently of the API.
    (apiClient.getTrackedRequests as any).mockResolvedValueOnce({
      movies: [{ id: 'r1', movie: { id: 550 }, followerCount: 5 } as any],
      shows: [],
    });
    let rejectUnfollow!: (e: unknown) => void;
    (apiClient.unfollow as any).mockReturnValueOnce(
      new Promise((_resolve, reject) => { rejectUnfollow = reject; })
    );
    render(<Probe />, { wrapper: wrap(true) });
    await waitFor(() => expect(screen.getByTestId('movieIds').textContent).toBe('550'));
    act(() => { screen.getByText('remove').click(); });
    // Optimistic id removal visible before the promise settles.
    expect(screen.getByTestId('movieIds').textContent).toBe('');
    await act(async () => { rejectUnfollow(new Error('boom')); });
    expect(screen.getByTestId('movieIds').textContent).toBe('550');
  });

  it('follow() cancels a pending untrack and skips the API call', async () => {
    // Seed with a followed movie so we can register a pending untrack against it.
    (apiClient.getTrackedRequests as any).mockResolvedValueOnce({
      movies: [{ id: 'r1', movie: { id: 550 }, followerCount: 5 } as any],
      shows: [],
    });

    // Probe that exposes register/cancel + follow so we can drive the scenario.
    const PendingProbe = () => {
      const f = useFollows();
      return (
        <>
          <div data-testid="movieIds">{Array.from(f.followedMovieIds).join(',')}</div>
          <div data-testid="movieCount">{f.trackedMovies.length}</div>
          <button
            onClick={() => {
              // Simulate the card flow: remove optimistically, then register a pending undo.
              const captured = f.optimisticRemoveMovie(550);
              if (!captured) return;
              const handle = {
                _state: 'pending' as 'pending' | 'committed' | 'undone',
                undo() {
                  if (this._state !== 'pending') return;
                  this._state = 'undone';
                  f.optimisticReinsertMovie(captured.row, captured.index);
                },
                isPending() { return this._state === 'pending'; },
              };
              f.registerPendingUntrack('movie', 550, handle);
            }}
          >
            untrack
          </button>
          <button onClick={() => { f.follow('movie', 550).catch(() => {}); }}>refollow</button>
        </>
      );
    };

    render(<PendingProbe />, {
      wrapper: wrap(true),
    });
    await waitFor(() => expect(screen.getByTestId('movieIds').textContent).toBe('550'));

    // Untrack: row gone, id removed.
    act(() => { screen.getByText('untrack').click(); });
    expect(screen.getByTestId('movieIds').textContent).toBe('');
    expect(screen.getByTestId('movieCount').textContent).toBe('0');

    // Re-follow during the undo window: should cancel pending and restore — no API call.
    act(() => { screen.getByText('refollow').click(); });
    expect(screen.getByTestId('movieIds').textContent).toBe('550');
    expect(screen.getByTestId('movieCount').textContent).toBe('1');
    expect(apiClient.follow).not.toHaveBeenCalled();
  });
});
