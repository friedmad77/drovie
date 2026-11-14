import type { Movie, TVShow, PersonSearchResult } from '../../../shared/types';

/** Wire shape of GET /api/search — see docs/API.md → Federated search. */
export interface FederatedMediaHit {
  id: number;
  media_type: 'movie' | 'tv';
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
  vote_average: number;
  genre_ids: number[];
  popularity: number;
  isAvailableOnPlex: boolean;
  isManualOverride: boolean;
  isRequested: boolean;
}

export interface FederatedPersonHit {
  id: number;
  name: string;
  profile_path: string | null;
  known_for_department: string;
  popularity: number;
}

export interface FederatedSearchResponse {
  people: FederatedPersonHit[];
  results: FederatedMediaHit[];
  page: number;
  total_pages: number;
  total_results: number;
}

/**
 * One entry in the mixed results stream. Movies and shows keep their own
 * shapes so the existing cards and detail routes take them unchanged.
 */
export type SearchItem =
  | { kind: 'movie'; key: string; movie: Movie }
  | { kind: 'tv'; key: string; show: TVShow };

/** Same three options as the iOS MediaTypeFilter pill. */
export type MediaFilter = 'all' | 'movies' | 'tv';

export const MEDIA_FILTER_LABELS: Record<MediaFilter, string> = {
  all: 'All',
  movies: 'Movies',
  tv: 'TV Shows',
};

/** A studio scope seeded from a movie page's production-company link. */
export interface StudioScope {
  name: string;
}

export type SearchPhase =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'results'; people: PersonSearchResult[]; items: SearchItem[] }
  | { kind: 'empty' }
  | { kind: 'error'; message: string };
