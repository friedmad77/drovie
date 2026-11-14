import type { Movie, TVShow, PersonSearchResult } from '../../../shared/types';
import type { FederatedMediaHit, FederatedPersonHit, FederatedSearchResponse, MediaFilter, SearchItem } from './types';

/** One page of results, normalized so the federated and studio paths look alike. */
export interface SearchPage {
  people: PersonSearchResult[];
  items: SearchItem[];
  page: number;
  totalPages: number;
}

export const itemKey = (kind: 'movie' | 'tv', id: number) => `${kind}-${id}`;

export function hitToItem(hit: FederatedMediaHit): SearchItem {
  const shared = {
    id: hit.id,
    overview: hit.overview,
    poster_path: hit.poster_path,
    backdrop_path: hit.backdrop_path,
    vote_average: hit.vote_average,
    genre_ids: hit.genre_ids ?? [],
    popularity: hit.popularity,
    isAvailableOnPlex: hit.isAvailableOnPlex,
    isManualOverride: hit.isManualOverride,
  };
  if (hit.media_type === 'tv') {
    // The endpoint reuses `title`/`release_date` for a show's name and
    // first_air_date so both kinds share one shape; restore TVShow's names.
    const show: TVShow = { ...shared, name: hit.title, title: hit.title, first_air_date: hit.release_date };
    return { kind: 'tv', key: itemKey('tv', hit.id), show };
  }
  const movie: Movie = { ...shared, title: hit.title, release_date: hit.release_date };
  return { kind: 'movie', key: itemKey('movie', hit.id), movie };
}

export function hitToPerson(hit: FederatedPersonHit): PersonSearchResult {
  return {
    id: hit.id,
    name: hit.name,
    profile_path: hit.profile_path,
    known_for_department: hit.known_for_department,
    popularity: hit.popularity,
    known_for: [],
  };
}

export function normalizeFederated(res: FederatedSearchResponse): SearchPage {
  return {
    people: (res.people ?? []).map(hitToPerson),
    items: (res.results ?? []).map(hitToItem),
    page: res.page,
    totalPages: res.total_pages,
  };
}

/** Filtering is client-side, so toggling the pill never refetches (as on iOS). */
export function filterItems(items: SearchItem[], filter: MediaFilter): SearchItem[] {
  switch (filter) {
    case 'movies': return items.filter((i) => i.kind === 'movie');
    case 'tv': return items.filter((i) => i.kind === 'tv');
    default: return items;
  }
}

/** Appends a page, dropping anything already shown (TMDB pages can overlap). */
export function appendUnique(existing: SearchItem[], next: SearchItem[]): SearchItem[] {
  const seen = new Set(existing.map((i) => i.key));
  return [...existing, ...next.filter((i) => !seen.has(i.key))];
}

export function itemTitle(item: SearchItem): string {
  return item.kind === 'movie' ? item.movie.title : item.show.name;
}

export function itemYear(item: SearchItem): number | null {
  const date = item.kind === 'movie' ? item.movie.release_date : item.show.first_air_date;
  const year = date ? Number.parseInt(date.slice(0, 4), 10) : NaN;
  return Number.isFinite(year) ? year : null;
}

export function personSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}
