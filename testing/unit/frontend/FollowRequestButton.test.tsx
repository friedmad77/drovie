/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as FollowsContextModule from '../../../src/shared/contexts/FollowsContext';
import { FollowRequestButton } from '../../../src/shared/components/follows/FollowRequestButton';
import { AuthContext } from '../../../src/features/authentication/AuthContext';

const baseValue = {
  followedMovieIds: new Set<number>(),
  followedShowIds: new Set<number>(),
  trackedMovies: [],
  trackedShows: [],
  followerCounts: new Map<string, number>([['movie:550', 7]]),
  isLoading: false,
  follow: vi.fn().mockResolvedValue(undefined),
  unfollow: vi.fn().mockResolvedValue(undefined),
  refetchTracked: vi.fn(),
  optimisticRemoveMovie: vi.fn(),
  optimisticReinsertMovie: vi.fn(),
  optimisticRemoveShow: vi.fn(),
  optimisticReinsertShow: vi.fn(),
  registerPendingUntrack: vi.fn(),
  cancelPendingUntrack: vi.fn(),
};

vi.mock('../../../src/shared/contexts/FollowsContext', () => {
  // Default inlined here because vi.mock factories are hoisted above any
  // outer-scope references; consumers swap via __setMockValue.
  let value: any = {
    followedMovieIds: new Set<number>(),
    followedShowIds: new Set<number>(),
    trackedMovies: [],
    trackedShows: [],
    followerCounts: new Map<string, number>([['movie:550', 7]]),
    isLoading: false,
    follow: vi.fn().mockResolvedValue(undefined),
    unfollow: vi.fn().mockResolvedValue(undefined),
    refetchTracked: vi.fn(),
    optimisticRemoveMovie: vi.fn(),
    optimisticReinsertMovie: vi.fn(),
    optimisticRemoveShow: vi.fn(),
    optimisticReinsertShow: vi.fn(),
    registerPendingUntrack: vi.fn(),
    cancelPendingUntrack: vi.fn(),
  };
  return {
    __setMockValue: (v: any) => { value = v; },
    useFollows: () => value,
    FollowsProvider: ({ children }: any) => children,
  };
});

const setMock = (overrides: Partial<typeof baseValue> = {}) =>
  (FollowsContextModule as unknown as { __setMockValue: (v: typeof baseValue) => void })
    .__setMockValue({ ...baseValue, ...overrides });

const auth = (isAuthenticated: boolean) =>
  ({ isAuthenticated, user: { username: 'bob' } } as any);

describe('FollowRequestButton', () => {
  it('renders disabled "Requested" when unauthenticated', () => {
    setMock();
    render(
      <AuthContext.Provider value={auth(false)}>
        <FollowRequestButton contentType="movie" tmdbId={550} />
      </AuthContext.Provider>
    );
    const btn = screen.getByRole('button', { name: /requested/i });
    expect(btn).toBeDisabled();
  });

  it('renders disabled "Requested" when isOwnRequest is true', () => {
    setMock();
    render(
      <AuthContext.Provider value={auth(true)}>
        <FollowRequestButton contentType="movie" tmdbId={550} isOwnRequest />
      </AuthContext.Provider>
    );
    expect(screen.getByRole('button', { name: /requested/i })).toBeDisabled();
  });

  it('renders "Follow Request · N" when authenticated and not following', async () => {
    const follow = vi.fn().mockResolvedValue(undefined);
    setMock({ follow });
    const user = userEvent.setup();
    render(
      <AuthContext.Provider value={auth(true)}>
        <FollowRequestButton contentType="movie" tmdbId={550} />
      </AuthContext.Provider>
    );
    const btn = screen.getByRole('button');
    expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(btn).toHaveTextContent(/follow request/i);
    expect(btn).toHaveTextContent(/7/);
    await user.click(btn);
    expect(follow).toHaveBeenCalledWith('movie', 550);
  });

  it('renders "Tracking · N" when followed and unfollows on click', async () => {
    const unfollow = vi.fn().mockResolvedValue(undefined);
    setMock({
      followedMovieIds: new Set([550]),
      followerCounts: new Map([['movie:550', 8]]),
      unfollow,
    });
    const user = userEvent.setup();
    render(
      <AuthContext.Provider value={auth(true)}>
        <FollowRequestButton contentType="movie" tmdbId={550} />
      </AuthContext.Provider>
    );
    const btn = screen.getByRole('button');
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(btn).toHaveTextContent(/tracking/i);
    expect(btn).toHaveTextContent(/8/);
    await user.click(btn);
    expect(unfollow).toHaveBeenCalledWith('movie', 550);
  });
});
