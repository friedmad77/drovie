/**
 * Shared put.io / transfer progress normalization helpers.
 *
 * put.io's `percent_done` and `completion_percent` are documented as
 * 0–100 (see PutioTransfer). Sub-1% values like `0.92` are legitimate
 * percent values, NOT fractions. A previous version of this helper
 * tried to auto-detect fractions via `raw <= 1 → raw * 100`, which
 * silently inflated early-download progress (0.92% → 92%).
 */

/** Clamp a number to the 0–100 percent range; non-finite input becomes 0. */
export function clampPercent(p: number | null | undefined): number {
  if (p == null || !Number.isFinite(p)) return 0;
  return Math.min(Math.max(p, 0), 100);
}

/** Coerce a raw progress value to a clamped percent (0–100). Alias for `clampPercent`. */
export const normalizeToPercent = clampPercent;

/** Back-compat alias for older call sites. Prefer `normalizeToPercent` for new code. */
export const normalizeProgress = clampPercent;
