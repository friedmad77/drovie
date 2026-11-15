// Backfills `isAvailableOnPlex: true` on for-you shelf items whose upstream
// generator didn't enrich them (e.g. /credits/fast hardcodes `undefined`,
// TV recommendations TMDB fallback hardcodes `false`), and `plexRatingKey`
// from the sync tables so the web cards can offer Play on hover like every
// other shelf. Single DB pass per for-you compute — cheap, and the response
// is cached for 6h.
//
// Trust model:
//   - `isAvailableOnPlex === true` is treated as authoritative; never overwritten.
//     Upstream endpoints that set true (e.g. /api/movies/discover, /:id/similar)
//     already consult `plex_availability` overrides via getPlexStatus, so we
//     don't need to re-check them.
//   - Otherwise we consult `plex_movies` / `plex_tv_shows` (the sync tables) and
//     `plex_availability` (manual overrides — movies only, mirrors the existing
//     /plex-availability/check-batch convention).
//
// Failure mode: any error (DB or otherwise) is rethrown. The aggregator wraps
// this call in a try/catch and serves the unenriched sections WITHOUT caching
// them, so a transient DB blip doesn't pin stale availability into the 6h
// cache.

import { pool } from '../../../shared/database/db';
import { PersonalizedSection } from '../types';

interface ItemLike {
  id?: number;
  tmdb_id?: number;
  isAvailableOnPlex?: boolean;
  plexRatingKey?: string;
}

function tmdbId(item: unknown): number | undefined {
  // Defensive: items should always be plain objects, but a null/undefined
  // would otherwise throw when we read .id. Aggregator catches our throws,
  // but no reason to be the source of one.
  if (item === null || typeof item !== 'object') return undefined;
  const obj = item as ItemLike;
  return typeof obj.id === 'number' ? obj.id
    : typeof obj.tmdb_id === 'number' ? obj.tmdb_id
    : undefined;
}

function alreadyAvailable(item: unknown): boolean {
  if (item === null || typeof item !== 'object') return false;
  return (item as ItemLike).isAvailableOnPlex === true;
}

/** Already marked available and already carries a rating key: nothing to look up. */
function fullyResolved(item: unknown): boolean {
  return alreadyAvailable(item) && typeof (item as ItemLike).plexRatingKey === 'string';
}

/**
 * Walk all sections and mark items as available when found in the Plex sync
 * tables (or forced via overrides). Returns a new sections array; input is
 * not mutated.
 *
 * Throws on DB error. Caller is expected to catch and degrade gracefully.
 */
export async function enrichSectionsWithAvailability(
  sections: PersonalizedSection[],
): Promise<PersonalizedSection[]> {
  if (sections.length === 0) return sections;

  // Collect unresolved ids per media type. An item is "unresolved" if it's
  // not already marked true, or is marked true but has no rating key.
  const movieIds = new Set<number>();
  const tvIds = new Set<number>();
  for (const section of sections) {
    for (const item of section.items) {
      if (fullyResolved(item)) continue;
      const id = tmdbId(item);
      if (typeof id !== 'number') continue;
      if (section.mediaType === 'movie') movieIds.add(id);
      else if (section.mediaType === 'tv') tvIds.add(id);
    }
  }

  if (movieIds.size === 0 && tvIds.size === 0) return sections;

  const availableMovies = new Set<number>();
  const availableTvShows = new Set<number>();
  const movieRatingKeys = new Map<number, string>();
  const tvRatingKeys = new Map<number, string>();

  if (movieIds.size > 0) {
    const movieIdArray = Array.from(movieIds);
    const [syncResult, overrideResult] = await Promise.all([
      pool.query(
        'SELECT tmdb_id, plex_rating_key FROM plex_movies WHERE tmdb_id = ANY($1::int[]) AND is_active = true',
        [movieIdArray],
      ),
      pool.query(
        'SELECT tmdb_id, is_available FROM plex_availability WHERE tmdb_id = ANY($1::int[])',
        [movieIdArray],
      ),
    ]);
    for (const row of syncResult.rows) {
      availableMovies.add(row.tmdb_id);
      if (row.plex_rating_key) movieRatingKeys.set(row.tmdb_id, String(row.plex_rating_key));
    }
    // Overrides win in both directions, mirroring /check-batch. After this
    // loop, `availableMovies` is the authoritative source of truth — items
    // overridden as unavailable are absent, so the rewrite loop below needs
    // no extra "is this overridden?" guard.
    for (const row of overrideResult.rows) {
      if (row.is_available) availableMovies.add(row.tmdb_id);
      else {
        availableMovies.delete(row.tmdb_id);
        movieRatingKeys.delete(row.tmdb_id);
      }
    }
  }

  if (tvIds.size > 0) {
    const tvResult = await pool.query(
      'SELECT tmdb_id, plex_rating_key FROM plex_tv_shows WHERE tmdb_id = ANY($1::int[]) AND is_active = true',
      [Array.from(tvIds)],
    );
    for (const row of tvResult.rows) {
      availableTvShows.add(row.tmdb_id);
      if (row.plex_rating_key) tvRatingKeys.set(row.tmdb_id, String(row.plex_rating_key));
    }
  }

  // Rewrite items only where the DB has something to add. We never write
  // `isAvailableOnPlex: false` — leaving the field absent matches what the
  // /credits/fast endpoint emits today and the iOS earmark renders the same
  // way for both.
  return sections.map(section => {
    const isMovie = section.mediaType === 'movie';
    const lookup = isMovie ? availableMovies : section.mediaType === 'tv' ? availableTvShows : null;
    const keys = isMovie ? movieRatingKeys : tvRatingKeys;
    if (!lookup) return section;

    let touched = false;
    const items = section.items.map(item => {
      if (fullyResolved(item)) return item;
      const id = tmdbId(item);
      if (typeof id !== 'number') return item;
      const patch: Partial<ItemLike> = {};
      if (!alreadyAvailable(item) && lookup.has(id)) patch.isAvailableOnPlex = true;
      // Only attach a key to an item that is (or now is) available, and never replace one.
      const availableNow = alreadyAvailable(item) || patch.isAvailableOnPlex === true;
      const key = keys.get(id);
      if (availableNow && key && typeof (item as ItemLike).plexRatingKey !== 'string') patch.plexRatingKey = key;
      if (Object.keys(patch).length === 0) return item;
      touched = true;
      return { ...(item as object), ...patch };
    });
    return touched ? { ...section, items } : section;
  });
}
