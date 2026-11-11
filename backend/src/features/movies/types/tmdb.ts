/**
 * TMDB API response interfaces
 * Extracted from movies.ts lines 188-225
 */

export interface TMDBMovie {
  id: number;
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path?: string | null;
  release_date: string;
  vote_average: number;
  vote_count?: number;
  genre_ids: number[];
  popularity: number;
  imdb_id?: string;
  content_rating?: string;
  original_language: string;
  adult: boolean;
}

export interface TMDBSearchResponse {
  results: TMDBMovie[];
  page: number;
  total_pages: number;
  total_results: number;
}

export interface TMDBReleaseDate {
  certification: string;
  descriptors: unknown[];
  iso_639_1: string;
  note: string;
  release_date: string;
  type: number;
}

export interface TMDBReleaseDatesResponse {
  results: Array<{
    iso_3166_1: string;
    release_dates: TMDBReleaseDate[];
  }>;
}
