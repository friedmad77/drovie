/**
 * Navigation helpers for leaving a detail page (PLX-309).
 */

/** Push state that asks `ScrollToTop` to restore the destination's last scroll position. */
export const restoreScrollState = { restoreScroll: true } as const;

export const wantsScrollRestore = (state: unknown): boolean =>
  !!state && typeof state === 'object' && (state as { restoreScroll?: unknown }).restoreScroll === true;

/**
 * Whether there is an earlier entry in this tab's history that belongs to the
 * app, so `navigate(-1)` stays inside it. React Router's BrowserRouter keeps
 * the entry's index in `history.state.idx`; a page opened from a link or a
 * fresh tab is at 0.
 */
export const hasInAppHistory = (): boolean => {
  const state = window.history.state as { idx?: unknown } | null;
  return typeof state?.idx === 'number' && state.idx > 0;
};
