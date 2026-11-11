import { useCallback, useEffect, useState } from 'react';
import type { ExplicitMark, MediaType } from '../types';
import {
  getMark,
  setMark,
  subscribe,
  prime,
} from '../services/explicitMarksStore';
import { deleteTasteSignal, postTasteSignals } from '../services/tasteApi';

interface UseExplicitMarkResult {
  mark: ExplicitMark;
  isPending: boolean;
  toggleLike: () => Promise<void>;
  toggleDislike: () => Promise<void>;
}

// Manages the explicit like/dislike state for a single title. Optimistically
// flips the session cache, then sends the signal + (if swapping) removes the
// opposite mark server-side. Re-taps of an already-set mark clear it.
export function useExplicitMark(
  tmdbId: number | undefined,
  mediaType: MediaType = 'movie'
): UseExplicitMarkResult {
  const [mark, setLocalMark] = useState<ExplicitMark>(() =>
    tmdbId ? getMark(tmdbId, mediaType) : 'none'
  );
  const [isPending, setIsPending] = useState(false);

  useEffect(() => {
    if (!tmdbId) return;
    prime(mediaType).catch(() => {
      // Non-fatal: cards just show the default 'none' state.
    });
    setLocalMark(getMark(tmdbId, mediaType));
    return subscribe(tmdbId, mediaType, () => {
      setLocalMark(getMark(tmdbId, mediaType));
    });
  }, [tmdbId, mediaType]);

  const apply = useCallback(
    async (next: ExplicitMark) => {
      if (!tmdbId) return;
      const previous = getMark(tmdbId, mediaType);
      if (previous === next) return;
      setMark(tmdbId, mediaType, next);
      setIsPending(true);
      try {
        if (next === 'liked') {
          await postTasteSignals([
            { tmdbId, mediaType, kind: 'like', source: 'explicit', weight: 1.0 },
          ]);
          if (previous === 'disliked') {
            await deleteTasteSignal(tmdbId, mediaType, 'dislike');
          }
        } else if (next === 'disliked') {
          await postTasteSignals([
            { tmdbId, mediaType, kind: 'dislike', source: 'explicit', weight: -1.0 },
          ]);
          if (previous === 'liked') {
            await deleteTasteSignal(tmdbId, mediaType, 'like');
          }
        } else {
          // Cleared — delete whichever kind was set.
          const kind = previous === 'liked' ? 'like' : 'dislike';
          await deleteTasteSignal(tmdbId, mediaType, kind);
        }
      } catch (error) {
        console.error('[useExplicitMark] Failed to persist mark, reverting:', error);
        setMark(tmdbId, mediaType, previous);
      } finally {
        setIsPending(false);
      }
    },
    [tmdbId, mediaType]
  );

  const toggleLike = useCallback(() => apply(mark === 'liked' ? 'none' : 'liked'), [mark, apply]);
  const toggleDislike = useCallback(
    () => apply(mark === 'disliked' ? 'none' : 'disliked'),
    [mark, apply]
  );

  return { mark, isPending, toggleLike, toggleDislike };
}
