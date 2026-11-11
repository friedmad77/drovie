// Vector-aware re-ranking used by every shelf generator.
// Items that match the user's genre profile float up; items in muted genres
// are hard-filtered. Original input order is preserved as a tiebreaker so
// upstream intent (TMDB similarity, popularity) still wins when vector
// signal is weak or absent (cold-start users).

import { TasteVector } from '../../types';

interface GenreScored {
  genre_ids?: number[];
  popularity?: number;
}

/**
 * Sum of vector genre scores intersected with the candidate's genres,
 * plus a tiny popularity kicker as a floor-tiebreaker. Returns -Infinity
 * for items in muted genres so they can be filtered out.
 */
export function scoreItemByVector(item: GenreScored, vector: TasteVector): number {
  let score = 0;
  for (const gid of item.genre_ids ?? []) {
    if (vector.mutedGenreIds.has(gid)) return -Infinity;
    score += vector.genreScores.get(gid) ?? 0;
  }
  return score + (item.popularity ?? 0) * 0.0001;
}

/**
 * Sort `items` by vector overlap, dropping muted-genre items. Ties fall
 * back to input-order position, so cold-vector users see roughly the
 * upstream order with just the muted-genre hard-filter applied.
 */
export function rerankByVector<T extends GenreScored>(items: T[], vector: TasteVector): T[] {
  return items
    .map((item, originalIndex) => ({ item, score: scoreItemByVector(item, vector), originalIndex }))
    .filter(s => s.score !== -Infinity)
    .sort((a, b) => b.score - a.score || a.originalIndex - b.originalIndex)
    .map(s => s.item);
}
