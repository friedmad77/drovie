import { useMemo } from 'react';
import { useMovieCache } from '../../../shared/contexts/MovieCacheContext';

/**
 * Movie details page rule: a title shown in Related Movies must not appear in
 * any other shelf on the page. Related Movies itself is never filtered.
 * (Matches PlexDrop on iOS/tvOS.)
 */

export type MediaKind = 'movie' | 'tv';

/** Movie and TV ids share a number space, so a key needs both. */
export function mediaKey(kind: MediaKind, id: number): string {
  return `${kind}:${id}`;
}

/**
 * Drops items that Related Movies already shows. With no related titles
 * (not loaded, disabled, or failed) nothing is filtered. Returns the input
 * array unchanged when nothing matched, so memoised consumers stay stable.
 */
export function excludeRelatedTitles<T extends { id: number }>(
  items: T[],
  related: readonly { id: number }[] | null | undefined,
  kindOf: (item: T) => MediaKind,
): T[] {
  if (!related || related.length === 0 || items.length === 0) return items;
  const relatedKeys = new Set(related.map(movie => mediaKey('movie', movie.id)));
  const kept = items.filter(item => !relatedKeys.has(mediaKey(kindOf(item), item.id)));
  return kept.length === items.length ? items : kept;
}

/**
 * The Related Movies list currently cached for `movieId`, or null. Reactive:
 * shelves re-render when Related lands, so a shelf that loaded first is still
 * deduped. Pass undefined to opt out (non-movie pages, Related disabled).
 */
export function useRelatedTitles(movieId: number | undefined): readonly { id: number }[] | null {
  const { getCachedRelatedMovies } = useMovieCache();
  return useMemo(
    () => (movieId === undefined ? null : getCachedRelatedMovies(movieId)),
    [movieId, getCachedRelatedMovies],
  );
}
