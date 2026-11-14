/**
 * The expanded desktop sidebar's width, which can be dragged (SideNavigation.tsx).
 * Pure, so the limits are testable without a DOM. Same limits and behaviour as
 * the rail in racoi's admin app.
 */

export const SIDEBAR_WIDTH_DEFAULT = 256;
export const SIDEBAR_WIDTH_MIN = 200;
export const SIDEBAR_WIDTH_MAX = 400;
/** Dragged narrower than this, the sidebar collapses to icons instead of stopping at the minimum. */
export const SIDEBAR_COLLAPSE_BELOW = 150;
/** One arrow-key press on the resize handle. */
export const SIDEBAR_WIDTH_STEP = 16;

export function clampSidebarWidth(width: number): number {
  return Math.round(Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, width)));
}

/** A stored value, which may be missing, garbage or from an older limit, as a usable width. */
export function parseSidebarWidth(raw: string | null): number {
  const width = raw === null || raw.trim() === '' ? Number.NaN : Number(raw);
  return Number.isFinite(width) ? clampSidebarWidth(width) : SIDEBAR_WIDTH_DEFAULT;
}

/** Where a drag whose pointer is at `pointerWidth` leaves the sidebar. */
export function sidebarDragResult(
  pointerWidth: number,
): { collapse: true } | { collapse: false; width: number } {
  return pointerWidth < SIDEBAR_COLLAPSE_BELOW
    ? { collapse: true }
    : { collapse: false, width: clampSidebarWidth(pointerWidth) };
}
