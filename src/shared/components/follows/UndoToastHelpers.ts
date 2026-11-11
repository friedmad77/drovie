export interface UndoHandle {
  undo: () => void;
  isPending: () => boolean;
}

interface Options {
  delayMs: number;
  commit: () => Promise<void> | void;
  revert: () => void;
}

export function scheduleUnfollowWithUndo({ delayMs, commit, revert }: Options): UndoHandle {
  let state: 'pending' | 'committed' | 'undone' = 'pending';
  const timer = setTimeout(() => {
    if (state !== 'pending') return;
    state = 'committed';
    // Caller is responsible for catching errors and reverting in their own catch.
    void commit();
  }, delayMs);

  return {
    undo: () => {
      if (state !== 'pending') return;
      state = 'undone';
      clearTimeout(timer);
      revert();
    },
    isPending: () => state === 'pending',
  };
}
