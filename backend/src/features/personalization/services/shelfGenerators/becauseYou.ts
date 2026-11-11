// "Because you watched / liked / requested X" shelves.
//
// Seed selection is kind-aware: each shelf only picks a seed whose signal
// kinds match the shelf's label, so "Because you watched X" never fires
// with a title the user only added to their watchlist, and vice versa.
// Seed-picking is split out from shelf-building so the aggregator can
// coordinate the two shelves (the requested shelf avoids the watched
// shelf's seed to keep the surface diverse).

import { internalGet, normalizeItems, dedupe } from '../../../../shared/utils/internalApi';
import movieCacheService from '../../../movies/services/movieCacheService';
import tvShowCacheService from '../../../tv-shows/services/tvShowCacheService';
import { MediaType, PersonalizedSection, SeedTitle, TasteSignalKind, TasteVector, SHELF_ID } from '../../types';
import { rerankByVector } from './scoring';

// Kinds that justify a "Because you watched X" framing.
const WATCHED_SEED_KINDS: TasteSignalKind[] = ['watched'];

// Kinds that justify a "Because you liked X" framing.
const LIKED_SEED_KINDS: TasteSignalKind[] = ['like'];

// Kinds that justify a "Because you requested X" framing — the user wanted
// to see the title. Watchlist adds are close enough to count.
const REQUESTED_SEED_KINDS: TasteSignalKind[] = ['requested', 'watchlist_add'];

// Daily seed rotation: pick from the top N matching titles, indexed by
// day-of-epoch. Keeps shelves stable within a day (cache stays valid) but
// rotates the seed across days so users with multiple positive signals see
// fresh "Because you watched X" suggestions over time.
const SEED_ROTATION_TOP_N = 5;
const MS_PER_DAY = 86_400_000;

export function currentDayIndex(): number {
  return Math.floor(Date.now() / MS_PER_DAY);
}

function hasAnyKind(seed: SeedTitle, allowed: TasteSignalKind[]): boolean {
  for (const k of seed.kinds) if (allowed.includes(k)) return true;
  return false;
}

/**
 * Pick a seed of the requested media type whose kinds match `allowed`.
 * Rotates daily across the top SEED_ROTATION_TOP_N matching titles (sorted
 * by weight desc). Same `dayIndex` → same seed; cache stays valid within a
 * day. Skips any tmdbId in `avoidTmdbIds` so shelves don't collide.
 */
export function pickSeed(
  vector: TasteVector,
  mediaType: MediaType,
  allowed: TasteSignalKind[],
  avoidTmdbIds: Set<number>,
  dayIndex: number = currentDayIndex(),
): SeedTitle | null {
  const candidates: SeedTitle[] = [];
  for (const seed of vector.positiveTitles) {
    if (seed.mediaType !== mediaType) continue;
    if (avoidTmdbIds.has(seed.tmdbId)) continue;
    if (!hasAnyKind(seed, allowed)) continue;
    candidates.push(seed);
    if (candidates.length >= SEED_ROTATION_TOP_N) break;
  }
  if (candidates.length === 0) return null;
  // Non-negative modulo: dayIndex is a positive day-of-epoch, but guard
  // against contrived negative values from tests.
  const idx = ((dayIndex % candidates.length) + candidates.length) % candidates.length;
  return candidates[idx];
}

export function pickWatchedSeed(
  vector: TasteVector,
  avoidTmdbIds: Set<number> = new Set(),
  dayIndex: number = currentDayIndex(),
): SeedTitle | null {
  return pickSeed(vector, 'movie', WATCHED_SEED_KINDS, avoidTmdbIds, dayIndex);
}

export function pickLikedSeed(
  vector: TasteVector,
  avoidTmdbIds: Set<number> = new Set(),
  dayIndex: number = currentDayIndex(),
): SeedTitle | null {
  return pickSeed(vector, 'movie', LIKED_SEED_KINDS, avoidTmdbIds, dayIndex);
}

export function pickRequestedSeed(
  vector: TasteVector,
  avoidTmdbIds: Set<number> = new Set(),
  dayIndex: number = currentDayIndex(),
): SeedTitle | null {
  return pickSeed(vector, 'movie', REQUESTED_SEED_KINDS, avoidTmdbIds, dayIndex);
}

export function pickWatchedTvSeed(
  vector: TasteVector,
  avoidTmdbIds: Set<number> = new Set(),
  dayIndex: number = currentDayIndex(),
): SeedTitle | null {
  return pickSeed(vector, 'tv', WATCHED_SEED_KINDS, avoidTmdbIds, dayIndex);
}

// Per-media-type bindings for buildSimilarShelf. fetchLabel reads cached
// metadata directly (not through the enrichment routes) — the shelf header
// is cosmetic and the heavy /api/movies/:id path can time out and leave the
// shelf without a title.
interface MediaTypeBindings {
  mediaType: MediaType;
  similarPath: (id: number) => string;
  fetchLabel: (id: number) => Promise<string | undefined>;
}

const MOVIE_BINDINGS: MediaTypeBindings = {
  mediaType: 'movie',
  similarPath: id => `/api/movies/${id}/similar`,
  fetchLabel: async id => {
    const cached = await movieCacheService.getCachedTMDBMovieDetails(String(id)) as
      { movieDetails?: { title?: string } } | null;
    return cached?.movieDetails?.title;
  },
};

// /api/tv/:id/recommendations is the TV analogue of the movies /similar route.
// For the shelf label we read the enriched TV cache directly — there's no
// bare /api/tv/:id route, and the cache is already warmed for any show the
// user has signals on.
const TV_BINDINGS: MediaTypeBindings = {
  mediaType: 'tv',
  similarPath: id => `/api/tv/${id}/recommendations`,
  fetchLabel: async id => {
    const cached = await tvShowCacheService.getCachedTVShow(id);
    return cached?.name;
  },
};

async function buildSimilarShelf(
  seed: SeedTitle,
  bindings: MediaTypeBindings,
  shelfIdPrefix: string,
  labelTemplate: (title: string) => string,
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  // Label first: a missing label drops the shelf, so check it before the
  // expensive similar-fetch (HTTP, can time out). Cached read is sub-ms.
  const label = await bindings.fetchLabel(seed.tmdbId);
  if (!label) return null;
  const similarData = await internalGet(bindings.similarPath(seed.tmdbId), {}, authHeader);
  if (!similarData) return null;
  // Rerank by vector overlap; TMDB's similar/recommendations ordering survives
  // as the tiebreaker for cold-vector users. TV items currently arrive without
  // genre_ids (the /recommendations route strips them), so rerank is mostly a
  // popularity tiebreak until that route is updated.
  const items = rerankByVector(
    dedupe(normalizeItems(similarData), excludeTmdbIds) as { genre_ids?: number[]; popularity?: number }[],
    vector,
  );
  if (items.length === 0) return null;

  return {
    id: `${shelfIdPrefix}:${seed.tmdbId}`,
    title: labelTemplate(label),
    type: 'media',
    source: shelfIdPrefix,
    mediaType: bindings.mediaType,
    reason: seed.kinds.includes('like')
      ? `Seeded from a title you liked, then re-ranked by the rest of your taste profile.`
      : `Seeded from a title in your activity, then re-ranked by the rest of your taste profile.`,
    confidence: seed.weight >= 1.2 ? 'high' : seed.weight >= 0.6 ? 'medium' : 'low',
    items,
  };
}

export async function becauseYouWatched(
  seed: SeedTitle,
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  return buildSimilarShelf(
    seed,
    MOVIE_BINDINGS,
    SHELF_ID.becauseWatched,
    title => `Because you watched ${title}`,
    vector,
    excludeTmdbIds,
    authHeader,
  );
}

export async function becauseYouLiked(
  seed: SeedTitle,
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  return buildSimilarShelf(
    seed,
    MOVIE_BINDINGS,
    SHELF_ID.becauseLiked,
    title => `Because you liked ${title}`,
    vector,
    excludeTmdbIds,
    authHeader,
  );
}

export async function becauseYouRequested(
  seed: SeedTitle,
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  return buildSimilarShelf(
    seed,
    MOVIE_BINDINGS,
    SHELF_ID.becauseRequested,
    title => `Because you requested ${title}`,
    vector,
    excludeTmdbIds,
    authHeader,
  );
}

export async function becauseYouWatchedTv(
  seed: SeedTitle,
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  return buildSimilarShelf(
    seed,
    TV_BINDINGS,
    SHELF_ID.becauseWatchedTv,
    title => `Because you watched ${title}`,
    vector,
    excludeTmdbIds,
    authHeader,
  );
}
