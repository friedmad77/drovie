/**
 * Age-rating caps for kid accounts (PLX-291).
 *
 * A cap is stored as a movie rating (`G`, `PG`, `PG-13`, `R`) and applies to
 * TV through the usual US mapping:
 *
 *   G     ↔ TV-Y, TV-Y7, TV-G
 *   PG    ↔ TV-PG
 *   PG-13 ↔ TV-14
 *   R     ↔ TV-MA
 *
 * NC-17 is above every cap. A title with no US rating (unrated, or TMDB has
 * none) is hidden from a capped account: for a kid account the safe reading
 * of "unknown" is "no". Pure and dependency-free.
 */

export const RATING_CAPS = ['G', 'PG', 'PG-13', 'R'] as const;
export type RatingCap = typeof RATING_CAPS[number];

const LEVELS: Record<string, number> = {
  'G': 0, 'TV-Y': 0, 'TV-Y7': 0, 'TV-Y7-FV': 0, 'TV-G': 0,
  'PG': 1, 'TV-PG': 1,
  'PG-13': 2, 'TV-14': 2,
  'R': 3, 'TV-MA': 3,
  'NC-17': 4,
};

export function isRatingCap(value: unknown): value is RatingCap {
  return typeof value === 'string' && (RATING_CAPS as readonly string[]).includes(value);
}

/** 0 (G / TV-Y) to 4 (NC-17); null for unrated or unknown. */
export function ratingLevel(rating: string | null | undefined): number | null {
  if (!rating) return null;
  const level = LEVELS[rating.trim().toUpperCase()];
  return level === undefined ? null : level;
}

/** True when a title with this rating may be shown to someone with this cap. No cap allows everything. */
export function isAllowedUnderCap(rating: string | null | undefined, cap: RatingCap | null | undefined): boolean {
  if (!cap) return true;
  const level = ratingLevel(rating);
  if (level === null) return false;
  return level <= LEVELS[cap];
}

/** "PG-13 / TV-14", for messages. */
export function describeCap(cap: RatingCap): string {
  const tv: Record<RatingCap, string> = { 'G': 'TV-G', 'PG': 'TV-PG', 'PG-13': 'TV-14', 'R': 'TV-MA' };
  return `${cap} / ${tv[cap]}`;
}
