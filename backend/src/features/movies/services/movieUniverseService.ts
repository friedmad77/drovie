/**
 * "Universe" and "More from <studio>" shelves for the movie details page.
 *
 * ## Why this exists
 *
 * The Related Movies shelf leads with the film's TMDB *collection*
 * (movieCollectionService), but a collection is one series: Endgame's is the
 * four Avengers films, not the Marvel Cinematic Universe. Wider groupings live
 * in two other TMDB fields:
 *
 * - **Keywords.** A few are applied consistently across a whole shared
 *   universe (e.g. "marvel cinematic universe (mcu)").
 * - **Production companies.** Studios with a recognisable identity (Pixar,
 *   Studio Ghibli, A24) make a meaningful "More from …" shelf.
 *
 * ## Why hand-picked lists
 *
 * TMDB keywords are user-entered. Searching "cinematic universe" also returns
 * "weekend cinematic universe (wcu)", and the "star wars", "evil dead",
 * "harry potter" and "conjuring" keywords are mostly fan films and
 * documentaries. Big studios (Walt Disney Pictures, Lionsgate, New Line)
 * produce hundreds of unrelated films. So only the entries below qualify. Each
 * id was checked against themoviedb.org on 2026-11-28: the keyword's film list
 * was read in full for universes, and the company's name and catalogue size
 * for studios.
 *
 * A movie gets at most ONE shelf: the first universe it matches, else the
 * first studio, in list order. So an MCU film shows "Marvel Cinematic
 * Universe", not that plus "More from Marvel Studios".
 *
 * The shelf deliberately does NOT dedupe against Related Movies (product
 * decision, 2026-11-28).
 *
 * ## Caching
 *
 * - `movie_universe_match`, per movie: which shelf it gets (or none).
 * - `universe_shelf_enriched`, per shelf: the enriched film list, shared by
 *   every film on that shelf, so all ~40 MCU films cost one fetch a day.
 *
 * Plex availability is never cached: the route reads it from the synced
 * `plex_movies` table (plus manual overrides) at serve time. It does not use
 * the live Plex search fallback the other shelves use, because a universe
 * shelf can hold 40+ films.
 */

import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { fetchMovieWithContentRating } from '../../../shared/tmdb/movieDetails';
import { processWithConcurrencyLimit } from '../../../shared/utils/concurrency';
import settingsService from '../../admin/services/settingsService';
import { Movie } from '../../../shared/types/index';
import { createServiceLogger } from '../../../utils/logger';
import movieCacheService from './movieCacheService';
import rottenTomatoesService from './rottenTomatoesService';

const logger = createServiceLogger('MovieUniverse');
const apiCacheService = movieCacheService.apiCacheService;

export const MATCH_CACHE_TYPE = 'movie_universe_match';
export const SHELF_CACHE_TYPE = 'universe_shelf_enriched';

export type UniverseShelfKind = 'universe' | 'studio';

export interface UniverseShelfDef {
  /** Stable id; also the per-shelf cache identifier. */
  key: string;
  kind: UniverseShelfKind;
  title: string;
  /** TMDB keyword ids (universe) or company ids (studio). Any one matches. */
  tmdbIds: number[];
}

/** Shared universes, matched by TMDB keyword. Order = precedence. */
export const UNIVERSES: UniverseShelfDef[] = [
  { key: 'kw-180547', kind: 'universe', title: 'Marvel Cinematic Universe', tmdbIds: [180547] },
  { key: 'kw-312528', kind: 'universe', title: 'DC Universe', tmdbIds: [312528] },
  { key: 'kw-229266', kind: 'universe', title: 'DC Extended Universe', tmdbIds: [229266] },
  { key: 'kw-380322', kind: 'universe', title: 'MonsterVerse', tmdbIds: [380322] },
];

/** Studios, matched by TMDB production company. Order = precedence. */
export const STUDIOS: UniverseShelfDef[] = [
  { key: 'co-3', kind: 'studio', title: 'More from Pixar', tmdbIds: [3] },
  { key: 'co-6125', kind: 'studio', title: 'More from Walt Disney Animation Studios', tmdbIds: [6125] },
  { key: 'co-10342', kind: 'studio', title: 'More from Studio Ghibli', tmdbIds: [10342] },
  { key: 'co-11537', kind: 'studio', title: 'More from LAIKA', tmdbIds: [11537] },
  { key: 'co-297', kind: 'studio', title: 'More from Aardman', tmdbIds: [297] },
  { key: 'co-521', kind: 'studio', title: 'More from DreamWorks Animation', tmdbIds: [521] },
  { key: 'co-6704', kind: 'studio', title: 'More from Illumination', tmdbIds: [6704] },
  { key: 'co-420', kind: 'studio', title: 'More from Marvel Studios', tmdbIds: [420] },
  { key: 'co-1', kind: 'studio', title: 'More from Lucasfilm', tmdbIds: [1] },
  { key: 'co-41077', kind: 'studio', title: 'More from A24', tmdbIds: [41077] },
  { key: 'co-90733', kind: 'studio', title: 'More from NEON', tmdbIds: [90733] },
  { key: 'co-3172', kind: 'studio', title: 'More from Blumhouse', tmdbIds: [3172] },
  // Searchlight Pictures (127929) was Fox Searchlight Pictures (43) before 2020.
  { key: 'co-127929', kind: 'studio', title: 'More from Searchlight Pictures', tmdbIds: [127929, 43] },
  { key: 'co-13184', kind: 'studio', title: 'More from Annapurna Pictures', tmdbIds: [13184] },
];

const ALL_SHELVES = [...UNIVERSES, ...STUDIOS];

/** Universe: every film, in release order (the order you'd watch them). */
const UNIVERSE_MAX_PAGES = 5;
const UNIVERSE_MAX_RESULTS = 60;
/** Studio: its most popular films. */
const STUDIO_MAX_PAGES = 2;
const STUDIO_MAX_RESULTS = 20;
/** Shorter than this, with a known runtime, is a short or a special. */
const MIN_FEATURE_RUNTIME = 40;
const TMDB_GENRE_DOCUMENTARY = 99;
const ENRICH_CONCURRENCY = 5;

/**
 * Pick the movie's shelf: the first universe whose keyword it carries, else
 * the first studio that produced it. Pure.
 */
export function matchShelf(keywordIds: number[], companyIds: number[]): UniverseShelfDef | null {
  const kw = new Set(keywordIds);
  const co = new Set(companyIds);
  return (
    UNIVERSES.find(u => u.tmdbIds.some(id => kw.has(id)))
    ?? STUDIOS.find(s => s.tmdbIds.some(id => co.has(id)))
    ?? null
  );
}

/**
 * Drop shorts, specials and dateless entries. A film with no runtime is kept:
 * that's how TMDB shows an upcoming release (Avengers: Doomsday). Pure.
 */
export function isFeatureFilm(movie: { release_date?: string; runtime?: number | null }): boolean {
  if (!movie.release_date) return false;
  const runtime = movie.runtime ?? 0;
  return runtime === 0 || runtime >= MIN_FEATURE_RUNTIME;
}

interface TMDBDiscoverMovie {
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
}

async function getMatch(movieId: number, apiKey: string): Promise<UniverseShelfDef | null> {
  const cached = await apiCacheService.getCachedResponse(MATCH_CACHE_TYPE, movieId) as { key: string | null } | null;
  if (cached && 'key' in cached) {
    return ALL_SHELVES.find(s => s.key === cached.key) ?? null;
  }

  const detail = await tmdbGet<{
    keywords?: { keywords?: { id: number }[] };
    production_companies?: { id: number }[];
  }>(`/movie/${movieId}`, {
    params: { api_key: apiKey, language: 'en-US', append_to_response: 'keywords' },
  });
  const match = matchShelf(
    (detail.data.keywords?.keywords ?? []).map(k => k.id),
    (detail.data.production_companies ?? []).map(c => c.id),
  );
  await apiCacheService.setCachedResponse(MATCH_CACHE_TYPE, { key: match?.key ?? null }, movieId);
  return match;
}

async function fetchShelfMovies(shelf: UniverseShelfDef, apiKey: string): Promise<Movie[]> {
  const isUniverse = shelf.kind === 'universe';
  const maxPages = isUniverse ? UNIVERSE_MAX_PAGES : STUDIO_MAX_PAGES;
  const maxResults = isUniverse ? UNIVERSE_MAX_RESULTS : STUDIO_MAX_RESULTS;
  const filterAdult = await settingsService.shouldFilterAdultContent();

  const raw: TMDBDiscoverMovie[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const response = await tmdbGet<{ results?: TMDBDiscoverMovie[]; total_pages?: number }>('/discover/movie', {
      params: {
        api_key: apiKey,
        language: 'en-US',
        include_adult: !filterAdult,
        without_genres: String(TMDB_GENRE_DOCUMENTARY),
        sort_by: isUniverse ? 'primary_release_date.asc' : 'popularity.desc',
        // Pipe = OR in TMDB discover.
        [isUniverse ? 'with_keywords' : 'with_companies']: shelf.tmdbIds.join('|'),
        page,
      },
    });
    raw.push(...(response.data.results ?? []).filter(m => m.release_date));
    if (page >= (response.data.total_pages ?? 1)) break;
  }

  const enriched = await processWithConcurrencyLimit(
    raw,
    async (m: TMDBDiscoverMovie): Promise<(Movie & { runtime?: number }) | null> => {
      let imdbId: string | undefined;
      let contentRating: string | undefined;
      let runtime: number | undefined;
      let rottenTomatoes: Movie['rotten_tomatoes'];
      try {
        const details = await fetchMovieWithContentRating(m.id, apiKey);
        imdbId = details.imdbId;
        contentRating = details.contentRating;
        runtime = typeof details.data.runtime === 'number' ? details.data.runtime : undefined;
        if (imdbId) rottenTomatoes = await rottenTomatoesService.fetchRatingsCacheOnly(imdbId);
      } catch (error) {
        // Keep the film; it just has no rating or runtime.
        logger.warn(`Could not fetch details for ${shelf.key} film ${m.id}:`, error);
      }
      return {
        id: m.id,
        title: m.title,
        overview: m.overview ?? '',
        poster_path: m.poster_path ?? null,
        backdrop_path: m.backdrop_path ?? null,
        release_date: m.release_date ?? '',
        vote_average: m.vote_average ?? 0,
        genre_ids: m.genre_ids ?? [],
        popularity: m.popularity,
        original_language: m.original_language,
        vote_count: m.vote_count,
        imdb_id: imdbId,
        rotten_tomatoes: rottenTomatoes,
        content_rating: contentRating,
        runtime,
      };
    },
    { concurrency: ENRICH_CONCURRENCY, retries: 0 },
  );

  return enriched
    .filter((m): m is Movie & { runtime?: number } => m !== null && isFeatureFilm(m))
    .slice(0, maxResults);
}

async function getShelfMovies(shelf: UniverseShelfDef, apiKey: string): Promise<Movie[]> {
  const cached = await apiCacheService.getCachedResponse(SHELF_CACHE_TYPE, shelf.key) as Movie[] | null;
  if (Array.isArray(cached)) return cached;

  const movies = await fetchShelfMovies(shelf, apiKey);
  // An empty result is not cached, so a transient TMDB problem doesn't hide
  // the shelf for a day.
  if (movies.length > 0) {
    await apiCacheService.setCachedResponse(SHELF_CACHE_TYPE, movies, shelf.key);
    logger.debug(`📦 Cached ${movies.length} films for shelf ${shelf.key}`);
  }
  return movies;
}

export interface UniverseShelf {
  kind: UniverseShelfKind;
  title: string;
  /** Without Plex availability, and still including the current movie. */
  movies: Movie[];
}

/**
 * The universe or studio shelf for this movie, or null when it matches
 * nothing. Returns null on any TMDB failure: this shelf is an extra and must
 * never break the details page.
 */
export async function getUniverseShelf(movieId: number, apiKey: string): Promise<UniverseShelf | null> {
  if (!Number.isInteger(movieId) || movieId <= 0) return null;
  try {
    const shelf = await getMatch(movieId, apiKey);
    if (!shelf) return null;
    const movies = await getShelfMovies(shelf, apiKey);
    return { kind: shelf.kind, title: shelf.title, movies };
  } catch (error) {
    logger.warn(`Could not load universe shelf for movie ${movieId}:`, error);
    return null;
  }
}
