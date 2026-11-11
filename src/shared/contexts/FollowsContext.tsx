import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import apiClient from '../utils/apiClient';
import { useAuth } from '../../features/authentication/AuthContext';
import type { MovieRequest, TVShowRequest as TrackedShowRequest } from '../types';
import type { UndoHandle } from '../components/follows/UndoToastHelpers';

type ContentType = 'movie' | 'show';
const key = (t: ContentType, id: number) => `${t}:${id}`;

interface FollowsContextValue {
  followedMovieIds: Set<number>;
  followedShowIds: Set<number>;
  trackedMovies: MovieRequest[];
  trackedShows: TrackedShowRequest[];
  followerCounts: Map<string, number>;
  isLoading: boolean;
  follow: (contentType: ContentType, tmdbId: number) => Promise<void>;
  /**
   * Removes a follow.
   *
   * By default this performs the full optimistic dance: decrement the local id set + follower
   * count up front, hit the API, then sync to the server's returned count (or revert on error).
   *
   * Pass `{ skipOptimisticAdjust: true }` when the caller has already done the optimistic state
   * mutation themselves (e.g. the Untrack-with-Undo card flow, where `optimisticRemoveMovie` /
   * `optimisticRemoveShow` already decremented the id set + count). In that mode `unfollow` only
   * fires the API call and reconciles the server count — it does not adjust the id set on entry
   * and does not revert it on error (the card's catch handler owns reinsertion).
   */
  unfollow: (
    contentType: ContentType,
    tmdbId: number,
    opts?: { skipOptimisticAdjust?: boolean }
  ) => Promise<void>;
  refetchTracked: () => Promise<void>;
  // Optimistic-only mutators used by the Untrack-with-Undo flow. These do NOT hit the API;
  // the caller schedules the actual unfollow() (or cancels it) via scheduleUnfollowWithUndo.
  // The remove mutators return the captured row + its index in the tracked list so the
  // reinsert mutators can restore the row in its original position.
  optimisticRemoveMovie: (tmdbId: number) => { row: MovieRequest; index: number } | null;
  optimisticReinsertMovie: (row: MovieRequest, index?: number) => void;
  optimisticRemoveShow: (tmdbId: number) => { row: TrackedShowRequest; index: number } | null;
  optimisticReinsertShow: (row: TrackedShowRequest, index?: number) => void;
  /**
   * Registers an in-flight Untrack handle so a subsequent `follow()` on the same id can
   * cancel the deferred commit before it fires (see #5 — re-follow during undo window
   * would otherwise clobber the new follow with a delayed DELETE).
   */
  registerPendingUntrack: (contentType: ContentType, tmdbId: number, handle: UndoHandle) => void;
  /**
   * Cancels any pending Untrack for the given id. Returns true if a pending handle was
   * found and undone (which restores the row + id set + count), false otherwise.
   */
  cancelPendingUntrack: (contentType: ContentType, tmdbId: number) => boolean;
}

const FollowsContext = createContext<FollowsContextValue | null>(null);

export const FollowsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [followedMovieIds, setFollowedMovieIds] = useState<Set<number>>(new Set());
  const [followedShowIds, setFollowedShowIds] = useState<Set<number>>(new Set());
  const [trackedMovies, setTrackedMovies] = useState<MovieRequest[]>([]);
  const [trackedShows, setTrackedShows] = useState<TrackedShowRequest[]>([]);
  const [followerCounts, setFollowerCounts] = useState<Map<string, number>>(new Map());
  const [isLoading, setIsLoading] = useState(false);

  // Registry of in-flight Untrack handles keyed by `${contentType}:${tmdbId}`. Used by
  // follow() to cancel a deferred unfollow if the user re-follows within the 5s undo window.
  const pendingUntracks = useRef<Map<string, UndoHandle>>(new Map());

  const reset = useCallback(() => {
    setFollowedMovieIds(new Set());
    setFollowedShowIds(new Set());
    setTrackedMovies([]);
    setTrackedShows([]);
    setFollowerCounts(new Map());
    pendingUntracks.current.clear();
  }, []);

  const refetchTracked = useCallback(async () => {
    if (!isAuthenticated) return;
    const { movies, shows } = await apiClient.getTrackedRequests();
    setTrackedMovies(movies);
    setTrackedShows(shows);
    // Keep id sets + follower counts in sync with the freshly-fetched tracked lists so
    // the rest of the app (FollowChip etc.) stays correct after an out-of-band refresh.
    const movieIds = new Set<number>();
    const showIds = new Set<number>();
    const counts = new Map<string, number>();
    for (const m of movies) {
      movieIds.add(m.movie.id);
      const c = (m as MovieRequest & { followerCount?: number }).followerCount;
      if (typeof c === 'number') counts.set(key('movie', m.movie.id), c);
    }
    for (const s of shows) {
      showIds.add(s.tvshow.id);
      const c = (s as TrackedShowRequest & { followerCount?: number }).followerCount;
      if (typeof c === 'number') counts.set(key('show', s.tvshow.id), c);
    }
    setFollowedMovieIds(movieIds);
    setFollowedShowIds(showIds);
    setFollowerCounts(counts);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) {
      reset();
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    apiClient.getTrackedRequests()
      .then(tracked => {
        if (cancelled) return;
        const movieIds = new Set<number>();
        const showIds = new Set<number>();
        const counts = new Map<string, number>();
        for (const m of tracked.movies) {
          movieIds.add(m.movie.id);
          // The backend includes followerCount on each tracked-request row (see
          // backend/src/features/requests/routes/follows.ts /requests handler).
          const c = (m as MovieRequest & { followerCount?: number }).followerCount;
          if (typeof c === 'number') counts.set(key('movie', m.movie.id), c);
        }
        for (const s of tracked.shows) {
          showIds.add(s.tvshow.id);
          const c = (s as TrackedShowRequest & { followerCount?: number }).followerCount;
          if (typeof c === 'number') counts.set(key('show', s.tvshow.id), c);
        }
        setFollowedMovieIds(movieIds);
        setFollowedShowIds(showIds);
        setFollowerCounts(counts);
        setTrackedMovies(tracked.movies);
        setTrackedShows(tracked.shows);
      })
      .catch(() => {
        if (!cancelled) reset();
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, reset]);

  const adjust = useCallback(
    (contentType: ContentType, tmdbId: number, delta: 1 | -1) => {
      const setIds = contentType === 'movie' ? setFollowedMovieIds : setFollowedShowIds;
      setIds(prev => {
        const next = new Set(prev);
        if (delta === 1) next.add(tmdbId);
        else next.delete(tmdbId);
        return next;
      });
      setFollowerCounts(prev => {
        const next = new Map(prev);
        const k = key(contentType, tmdbId);
        next.set(k, Math.max(0, (next.get(k) ?? 0) + delta));
        return next;
      });
    },
    []
  );

  const registerPendingUntrack = useCallback(
    (contentType: ContentType, tmdbId: number, handle: UndoHandle) => {
      pendingUntracks.current.set(key(contentType, tmdbId), handle);
    },
    []
  );

  const cancelPendingUntrack = useCallback(
    (contentType: ContentType, tmdbId: number): boolean => {
      const k = key(contentType, tmdbId);
      const handle = pendingUntracks.current.get(k);
      if (!handle) return false;
      pendingUntracks.current.delete(k);
      if (!handle.isPending()) return false;
      // Undoing restores the row + id set + count via the registered revert callback,
      // so the caller should NOT also adjust state.
      handle.undo();
      return true;
    },
    []
  );

  const follow = useCallback(
    (contentType: ContentType, tmdbId: number): Promise<void> => {
      // If the user is re-following during the 5s undo window of a previous untrack,
      // cancel the pending unfollow. The handle's revert path re-inserts the row + bumps
      // count, leaving local state exactly where it was before the untrack — and the
      // server still has the follow row (we never hit the API), so no API call is needed.
      if (cancelPendingUntrack(contentType, tmdbId)) {
        return Promise.resolve();
      }
      adjust(contentType, tmdbId, 1);
      return apiClient.follow(contentType, tmdbId).then(
        res => {
          setFollowerCounts(prev => {
            const next = new Map(prev);
            next.set(key(contentType, tmdbId), res.followerCount);
            return next;
          });
        },
        err => {
          adjust(contentType, tmdbId, -1);
          throw err;
        }
      );
    },
    [adjust, cancelPendingUntrack]
  );

  const unfollow = useCallback(
    async (
      contentType: ContentType,
      tmdbId: number,
      opts?: { skipOptimisticAdjust?: boolean }
    ) => {
      // Note: tracked list mutation lives in optimisticRemove*/optimisticReinsert* so the
      // Undo flow can drive the row independently of the API call. When the caller has
      // already adjusted the id set + count (skipOptimisticAdjust), we bypass that here
      // to avoid a double-decrement.
      const skip = opts?.skipOptimisticAdjust === true;
      if (!skip) adjust(contentType, tmdbId, -1);
      try {
        const res = await apiClient.unfollow(contentType, tmdbId);
        setFollowerCounts(prev => {
          const next = new Map(prev);
          next.set(key(contentType, tmdbId), res.followerCount);
          return next;
        });
      } catch (err) {
        if (!skip) adjust(contentType, tmdbId, 1);
        throw err;
      }
    },
    [adjust]
  );

  // Adjusts only the follower-count map by a delta, floored at 0. Used by the optimistic
  // mutators so any FollowChip elsewhere on screen stays in sync during the Undo window.
  const bumpCount = useCallback((contentType: ContentType, tmdbId: number, delta: 1 | -1) => {
    setFollowerCounts(prev => {
      const next = new Map(prev);
      const k = key(contentType, tmdbId);
      next.set(k, Math.max(0, (next.get(k) ?? 0) + delta));
      return next;
    });
  }, []);

  // Live mirror of trackedMovies/trackedShows used so the optimistic-remove mutators can
  // return the captured row + index synchronously. We can't reliably capture from inside a
  // setState updater (React may re-invoke updaters during concurrent rendering), so we
  // read from a ref that we keep in sync with state via an effect.
  const trackedMoviesRef = useRef<MovieRequest[]>(trackedMovies);
  const trackedShowsRef = useRef<TrackedShowRequest[]>(trackedShows);
  useEffect(() => { trackedMoviesRef.current = trackedMovies; }, [trackedMovies]);
  useEffect(() => { trackedShowsRef.current = trackedShows; }, [trackedShows]);

  const optimisticRemoveMovie = useCallback(
    (tmdbId: number): { row: MovieRequest; index: number } | null => {
      const list = trackedMoviesRef.current;
      const idx = list.findIndex(m => m.movie.id === tmdbId);
      if (idx === -1) return null;
      const captured = { row: list[idx], index: idx };
      const next = list.filter((_, i) => i !== idx);
      trackedMoviesRef.current = next;
      setTrackedMovies(next);
      setFollowedMovieIds(prev => {
        if (!prev.has(tmdbId)) return prev;
        const nextIds = new Set(prev);
        nextIds.delete(tmdbId);
        return nextIds;
      });
      bumpCount('movie', tmdbId, -1);
      return captured;
    },
    [bumpCount]
  );

  const optimisticReinsertMovie = useCallback((row: MovieRequest, index?: number) => {
    const list = trackedMoviesRef.current;
    if (!list.some(m => m.id === row.id)) {
      let next: MovieRequest[];
      if (typeof index === 'number' && index >= 0 && index <= list.length) {
        next = list.slice();
        next.splice(index, 0, row);
      } else {
        next = [row, ...list];
      }
      trackedMoviesRef.current = next;
      setTrackedMovies(next);
    }
    setFollowedMovieIds(prev => {
      if (prev.has(row.movie.id)) return prev;
      const next = new Set(prev);
      next.add(row.movie.id);
      return next;
    });
    bumpCount('movie', row.movie.id, 1);
  }, [bumpCount]);

  const optimisticRemoveShow = useCallback(
    (tmdbId: number): { row: TrackedShowRequest; index: number } | null => {
      const list = trackedShowsRef.current;
      const idx = list.findIndex(s => s.tvshow.id === tmdbId);
      if (idx === -1) return null;
      const captured = { row: list[idx], index: idx };
      const next = list.filter((_, i) => i !== idx);
      trackedShowsRef.current = next;
      setTrackedShows(next);
      setFollowedShowIds(prev => {
        if (!prev.has(tmdbId)) return prev;
        const nextIds = new Set(prev);
        nextIds.delete(tmdbId);
        return nextIds;
      });
      bumpCount('show', tmdbId, -1);
      return captured;
    },
    [bumpCount]
  );

  const optimisticReinsertShow = useCallback((row: TrackedShowRequest, index?: number) => {
    const list = trackedShowsRef.current;
    if (!list.some(s => s.id === row.id)) {
      let next: TrackedShowRequest[];
      if (typeof index === 'number' && index >= 0 && index <= list.length) {
        next = list.slice();
        next.splice(index, 0, row);
      } else {
        next = [row, ...list];
      }
      trackedShowsRef.current = next;
      setTrackedShows(next);
    }
    setFollowedShowIds(prev => {
      if (prev.has(row.tvshow.id)) return prev;
      const next = new Set(prev);
      next.add(row.tvshow.id);
      return next;
    });
    bumpCount('show', row.tvshow.id, 1);
  }, [bumpCount]);

  const value = useMemo<FollowsContextValue>(
    () => ({
      followedMovieIds,
      followedShowIds,
      trackedMovies,
      trackedShows,
      followerCounts,
      isLoading,
      follow,
      unfollow,
      refetchTracked,
      optimisticRemoveMovie,
      optimisticReinsertMovie,
      optimisticRemoveShow,
      optimisticReinsertShow,
      registerPendingUntrack,
      cancelPendingUntrack,
    }),
    [
      followedMovieIds,
      followedShowIds,
      trackedMovies,
      trackedShows,
      followerCounts,
      isLoading,
      follow,
      unfollow,
      refetchTracked,
      optimisticRemoveMovie,
      optimisticReinsertMovie,
      optimisticRemoveShow,
      optimisticReinsertShow,
      registerPendingUntrack,
      cancelPendingUntrack,
    ]
  );

  return <FollowsContext.Provider value={value}>{children}</FollowsContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export function useFollows(): FollowsContextValue {
  const ctx = useContext(FollowsContext);
  if (!ctx) throw new Error('useFollows must be used inside a FollowsProvider');
  return ctx;
}
