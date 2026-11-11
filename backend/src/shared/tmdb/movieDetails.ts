/**
 * Single-call TMDB movie detail fetch.
 *
 * ## Why this exists
 *
 * Twelve call sites used to fetch `/movie/{id}` and `/movie/{id}/release_dates`
 * as two separate requests, doubling TMDB request volume for data TMDB will
 * return in one response via `append_to_response`. Four other sites already
 * did it the cheap way, so the codebase disagreed with itself. During a
 * homepage render that 2x was a direct contributor to the 429s.
 *
 * Every caller also re-implemented the same "find the US certification"
 * parsing inline. That logic lives in `./contentRating` and is applied here.
 *
 * Requests go through `tmdbGet`, so they inherit the global concurrency cap,
 * timeout, and 429 retry.
 */

import { tmdbGet } from './tmdbClient';
import { extractUSContentRating } from './contentRating';

/** Shape of the fields this module reads off a TMDB movie response. */
export interface TMDBMovieDetailData {
  imdb_id?: string;
  release_dates?: {
    results?: Array<{
      iso_3166_1: string;
      release_dates: Array<{ certification: string }>;
    }>;
  };
  [key: string]: unknown;
}

export interface TMDBMovieDetailResult {
  /** Full TMDB movie payload, including the appended `release_dates`. */
  data: TMDBMovieDetailData;
  /** IMDb id, when TMDB has one. */
  imdbId?: string;
  /** US content rating (e.g. "PG-13"), when a certified release exists. */
  contentRating?: string;
}

/**
 * Fetch a movie's details and its US content rating in a single TMDB request.
 *
 * Throws the underlying `AxiosError` on failure — callers decide whether a
 * missing content rating is fatal (it usually isn't) or whether to propagate.
 *
 * @param movieId TMDB movie id
 * @param apiKey  TMDB API key
 * @param extraAppend Additional `append_to_response` values (e.g. `'credits'`).
 *                    `release_dates` is always included.
 */
export async function fetchMovieWithContentRating(
  movieId: number | string,
  apiKey: string,
  extraAppend: string[] = []
): Promise<TMDBMovieDetailResult> {
  const append = ['release_dates', ...extraAppend].join(',');

  const response = await tmdbGet<TMDBMovieDetailData>(`/movie/${movieId}`, {
    params: {
      api_key: apiKey,
      language: 'en-US',
      append_to_response: append,
    },
  });

  const data = response.data;

  return {
    data,
    imdbId: data.imdb_id || undefined,
    contentRating: data.release_dates
      ? extractUSContentRating(data.release_dates)
      : undefined,
  };
}
