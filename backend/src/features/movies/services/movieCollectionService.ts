/**
 * Franchise entries for the Related Movies shelf.
 *
 * ## Why this exists
 *
 * The shelf's sources, Trakt `/movies/:imdb/related` and TMDB
 * `/movie/:id/similar`, are recommendation engines (co-watch and
 * keyword/genre overlap). Neither reliably returns a film's own prequels and
 * sequels, especially for an unreleased title with little activity:
 * Dune: Part Three's shelf had no other Dune film on it. TMDB records
 * franchise membership directly (`belongs_to_collection` on the movie, with
 * the parts listed at `/collection/:id`), so we read it and put those films
 * at the front of the shelf.
 *
 * ## Caching
 *
 * The enriched parts are cached per *movie* id under `movie_collection_enriched`,
 * including the "no collection" answer (`parts: []`), so the common case
 * costs one DB read. Plex availability is deliberately NOT part of the cached
 * payload: the routes refresh it at serve time, just like every other shelf
 * item. Parts are stored already windowed for that movie (see
 * `orderCollectionParts`), so `COLLECTION_CACHE_VERSION` must be bumped when
 * the selection rules change.
 */

import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { fetchMovieWithContentRating } from '../../../shared/tmdb/movieDetails';
import { processWithConcurrencyLimit } from '../../../shared/utils/concurrency';
import { Movie } from '../../../shared/types/index';
import { createServiceLogger } from '../../../utils/logger';
import movieCacheService from './movieCacheService';
import rottenTomatoesService from './rottenTomatoesService';

const logger = createServiceLogger('MovieCollection');
const apiCacheService = movieCacheService.apiCacheService;

export const COLLECTION_CACHE_TYPE = 'movie_collection_enriched';

/** Most franchise entries to show. Keeps a 30-film series from taking over the shelf. */
export const MAX_COLLECTION_PARTS = 10;

const ENRICH_CONCURRENCY = 3;

interface TMDBCollectionPart {
  id: number;
  title: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  vote_average?: number;
  vote_count?: number;
  genre_ids?: number[];
  popularity?: number;
  original_language?: string;
  adult?: boolean;
}

/**
 * Version of the cached payload. Bump it whenever the cached `parts` would
 * come out differently for the same collection (they are stored already
 * windowed and sliced), so entries written under the old rules are refetched
 * instead of served until their TTL runs out.
 *
 * 2: the window centres on the current film instead of taking the oldest parts.
 */
export const COLLECTION_CACHE_VERSION = 2;

interface CachedCollection {
  version: number;
  collectionId: number | null;
  parts: Movie[];
}

const byReleaseDate = (a: { release_date?: string }, b: { release_date?: string }) =>
  (a.release_date || '').localeCompare(b.release_date || '');

/**
 * Pick and order franchise parts for display. Drops the movie being viewed.
 * Pure, so the ordering rules are testable without TMDB.
 *
 * Up to {@link MAX_COLLECTION_PARTS} parts are shown, oldest first, with
 * undated (usually unannounced) parts after the dated ones, only if there is
 * room. Which dated parts make the cut depends on the current film:
 *
 * - Current film dated and in the list: the window centred on it in release
 *   order (about half before, half after). Near either end of the series the
 *   window slides so the shelf still fills, e.g. the last Bond film gets the
 *   ten before it rather than Dr. No onwards.
 * - Otherwise (current film undated or not in the list): the oldest parts.
 *
 * A collection with no more than MAX_COLLECTION_PARTS other films shows all of
 * them either way.
 */
export function orderCollectionParts<T extends { id: number; release_date?: string }>(
  parts: T[],
  currentMovieId: number,
): T[] {
  // Array.prototype.sort is stable, so same-day releases keep TMDB's order.
  const dated = parts.filter(p => p.release_date).sort(byReleaseDate);
  const undated = parts.filter(p => !p.release_date && p.id !== currentMovieId);

  // Read the current film's position BEFORE filtering it out: its date is
  // what places the window. -1 when it is undated or absent.
  const currentIndex = dated.findIndex(p => p.id === currentMovieId);
  const others = dated.filter(p => p.id !== currentMovieId);

  let window = others;
  if (others.length > MAX_COLLECTION_PARTS) {
    // `currentIndex` is also the number of other dated films released before it.
    const maxStart = others.length - MAX_COLLECTION_PARTS;
    const start = currentIndex < 0
      ? 0
      : Math.min(Math.max(currentIndex - Math.floor(MAX_COLLECTION_PARTS / 2), 0), maxStart);
    window = others.slice(start, start + MAX_COLLECTION_PARTS);
  }

  return [...window, ...undated].slice(0, MAX_COLLECTION_PARTS);
}

/**
 * Put franchise entries first, then the recommendation results, dropping
 * duplicates (by TMDB id, first occurrence wins) and the movie being viewed.
 */
export function mergeCollectionFirst<T extends { id: number }>(
  collectionParts: T[],
  related: T[],
  currentMovieId: number,
): T[] {
  const seen = new Set<number>([currentMovieId]);
  const out: T[] = [];
  for (const movie of [...collectionParts, ...related]) {
    if (seen.has(movie.id)) continue;
    seen.add(movie.id);
    out.push(movie);
  }
  return out;
}

async function fetchCollection(movieId: number, apiKey: string): Promise<CachedCollection> {
  const detail = await tmdbGet<{ belongs_to_collection?: { id: number } | null }>(`/movie/${movieId}`, {
    params: { api_key: apiKey, language: 'en-US' },
  });
  const collectionId = detail.data.belongs_to_collection?.id ?? null;
  if (!collectionId) return { version: COLLECTION_CACHE_VERSION, collectionId: null, parts: [] };

  const collection = await tmdbGet<{ parts?: TMDBCollectionPart[] }>(`/collection/${collectionId}`, {
    params: { api_key: apiKey, language: 'en-US' },
  });
  const rawParts = (Array.isArray(collection.data.parts) ? collection.data.parts : [])
    .filter(p => !p.adult);
  const ordered = orderCollectionParts(rawParts, movieId);

  const parts = (await processWithConcurrencyLimit(
    ordered,
    async (part: TMDBCollectionPart): Promise<Movie> => {
      let imdbId: string | undefined;
      let contentRating: string | undefined;
      let rottenTomatoes: Movie['rotten_tomatoes'];
      try {
        const details = await fetchMovieWithContentRating(part.id, apiKey);
        imdbId = details.imdbId;
        contentRating = details.contentRating;
        if (imdbId) {
          rottenTomatoes = await rottenTomatoesService.fetchRatingsCacheOnly(imdbId);
        }
      } catch (error) {
        // A missing rating never drops the film from the shelf.
        logger.warn(`Could not fetch details for collection part ${part.id}:`, error);
      }
      return {
        id: part.id,
        title: part.title,
        overview: part.overview ?? '',
        poster_path: part.poster_path ?? null,
        backdrop_path: part.backdrop_path ?? null,
        release_date: part.release_date ?? '',
        vote_average: part.vote_average ?? 0,
        genre_ids: part.genre_ids ?? [],
        popularity: part.popularity,
        original_language: part.original_language,
        vote_count: part.vote_count,
        imdb_id: imdbId,
        rotten_tomatoes: rottenTomatoes,
        content_rating: contentRating,
      };
    },
    { concurrency: ENRICH_CONCURRENCY, retries: 0 },
  )).filter((m): m is Movie => m !== null);

  return { version: COLLECTION_CACHE_VERSION, collectionId, parts };
}

/**
 * Up to MAX_COLLECTION_PARTS other films in this movie's TMDB collection,
 * nearest it in release order, shown oldest first, without
 * Plex availability (callers refresh that). Returns `[]` when the movie has no
 * collection, and also on any TMDB failure: franchise entries are an addition
 * to the shelf and must never take the rest of it down.
 */
export async function getCollectionParts(movieId: number, apiKey: string): Promise<Movie[]> {
  if (!Number.isInteger(movieId) || movieId <= 0) return [];
  try {
    const cached = await apiCacheService.getCachedResponse(COLLECTION_CACHE_TYPE, movieId) as CachedCollection | null;
    // Older-version entries (including pre-version ones) fall through to a
    // refetch, which overwrites them.
    if (cached && cached.version === COLLECTION_CACHE_VERSION && Array.isArray(cached.parts)) {
      return cached.parts;
    }

    const result = await fetchCollection(movieId, apiKey);
    await apiCacheService.setCachedResponse(COLLECTION_CACHE_TYPE, result, movieId);
    if (result.parts.length > 0) {
      logger.debug(`📦 Cached ${result.parts.length} collection part(s) for movie ${movieId} (collection ${result.collectionId})`);
    }
    return result.parts;
  } catch (error) {
    // Not cached, so a transient TMDB failure is retried on the next view.
    logger.warn(`Could not load collection for movie ${movieId}:`, error);
    return [];
  }
}
