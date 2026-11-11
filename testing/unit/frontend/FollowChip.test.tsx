/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FollowChip } from '../../../src/shared/components/follows/FollowChip';
import { AuthContext } from '../../../src/features/authentication/AuthContext';

const ctxValue = (overrides: Partial<any> = {}) => ({
  followedMovieIds: new Set<number>(),
  followedShowIds: new Set<number>(),
  trackedMovies: [],
  trackedShows: [],
  followerCounts: new Map<string, number>([['movie:550', 12]]),
  isLoading: false,
  follow: vi.fn().mockResolvedValue(undefined),
  unfollow: vi.fn().mockResolvedValue(undefined),
  refetchTracked: vi.fn(),
  ...overrides,
});

vi.mock('../../../src/shared/contexts/FollowsContext', () => {
  let value: any = {
    followedMovieIds: new Set<number>(),
    followedShowIds: new Set<number>(),
    trackedMovies: [],
    trackedShows: [],
    followerCounts: new Map<string, number>(),
    isLoading: false,
    follow: vi.fn().mockResolvedValue(undefined),
    unfollow: vi.fn().mockResolvedValue(undefined),
    refetchTracked: vi.fn(),
  };
  return {
    __setMockValue: (v: any) => { value = v; },
    useFollows: () => value,
    FollowsProvider: ({ children }: any) => children,
  };
});

import * as FollowsContextModule from '../../../src/shared/contexts/FollowsContext';
const __setMockValue = (FollowsContextModule as unknown as { __setMockValue: (v: any) => void }).__setMockValue;

const auth = (isAuthenticated: boolean) => ({ isAuthenticated, user: { username: 'bob' } } as any);

describe('FollowChip', () => {
  it('renders nothing when unauthenticated', () => {
    __setMockValue(ctxValue());
    const { container } = render(
      <AuthContext.Provider value={auth(false)}>
        <FollowChip contentType="movie" tmdbId={550} />
      </AuthContext.Provider>
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders inactive label with count and calls follow on click', async () => {
    const follow = vi.fn().mockResolvedValue(undefined);
    __setMockValue(ctxValue({ follow }));
    const user = userEvent.setup();
    render(
      <AuthContext.Provider value={auth(true)}>
        <FollowChip contentType="movie" tmdbId={550} />
      </AuthContext.Provider>
    );
    const btn = screen.getByRole('button', { name: /follow fight club|follow.*550|^follow/i });
    expect(btn).toHaveTextContent(/12/);
    await user.click(btn);
    expect(follow).toHaveBeenCalledWith('movie', 550);
  });

  it('renders active label when already followed and calls unfollow', async () => {
    const unfollow = vi.fn().mockResolvedValue(undefined);
    __setMockValue(ctxValue({
      followedMovieIds: new Set([550]),
      followerCounts: new Map([['movie:550', 13]]),
      unfollow,
    }));
    const user = userEvent.setup();
    render(
      <AuthContext.Provider value={auth(true)}>
        <FollowChip contentType="movie" tmdbId={550} />
      </AuthContext.Provider>
    );
    const btn = screen.getByRole('button');
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(btn).toHaveTextContent(/tracking/i);
    expect(btn).toHaveTextContent(/13/);
    await user.click(btn);
    expect(unfollow).toHaveBeenCalledWith('movie', 550);
  });

  it('is disabled when isOwnRequest is true', () => {
    __setMockValue(ctxValue());
    render(
      <AuthContext.Provider value={auth(true)}>
        <FollowChip contentType="movie" tmdbId={550} isOwnRequest />
      </AuthContext.Provider>
    );
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('stops click propagation so it does not trigger ancestor navigation handlers', async () => {
    const follow = vi.fn().mockResolvedValue(undefined);
    __setMockValue(ctxValue({ follow }));
    const ancestorClick = vi.fn();
    const user = userEvent.setup();
    render(
      <AuthContext.Provider value={auth(true)}>
        <div onClick={ancestorClick}>
          <FollowChip contentType="movie" tmdbId={550} />
        </div>
      </AuthContext.Provider>
    );
    await user.click(screen.getByRole('button'));
    expect(follow).toHaveBeenCalledWith('movie', 550);
    expect(ancestorClick).not.toHaveBeenCalled();
  });
});
