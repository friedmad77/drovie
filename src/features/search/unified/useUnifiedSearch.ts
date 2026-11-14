/**
 * One search across movies, TV shows and people — the web port of PlexDrop's
 * SearchViewModel.swift. Same rules: 2-character minimum, 300 ms debounce, a
 * small LRU of first pages, client-side All/Movies/TV filtering, and a stale-
 * response guard so a slow fetch for "ma" can't overwrite results for "matrix".
 *
 * Web-only addition: a studio scope, seeded by the production-company link on
 * a movie page, which lists that studio's movies in the same panel.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../shared/utils/api';
import type { Movie, PersonSearchResult } from '../../../shared/types';
import { appendUnique, filterItems, itemKey, normalizeFederated, type SearchPage } from './mapping';
import { addRecent, clearRecents as clearStoredRecents, readRecents, removeRecent as removeStoredRecent } from './recentSearches';
import type { MediaFilter, SearchItem, SearchPhase, StudioScope } from './types';

export const MIN_QUERY_LENGTH = 2;
export const DEBOUNCE_MS = 300;
const CACHE_CAPACITY = 20;

export type SearchScope = { type: 'query'; query: string } | { type: 'studio'; name: string };

export type SearchProvider = (scope: SearchScope, page: number, signal?: AbortSignal) => Promise<SearchPage>;

export const scopeKey = (scope: SearchScope) =>
  scope.type === 'query' ? `q:${scope.query.toLowerCase()}` : `studio:${scope.name.toLowerCase()}`;

// ---------------------------------------------------------------------------
// First-page cache. Module-level on purpose: the pages that host search
// unmount when the user opens a title, and coming back should show the same
// results instantly instead of refetching.
// ---------------------------------------------------------------------------
const cache = new Map<string, SearchPage>();

function cacheGet(key: string): SearchPage | undefined {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit); // bump to most recent
  }
  return hit;
}

function cacheSet(key: string, value: SearchPage): void {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_CAPACITY) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** Test seam. */
export function clearSearchCache(): void {
  cache.clear();
}

// ---------------------------------------------------------------------------
// Default provider: federated /api/search, or a studio's movies.
// ---------------------------------------------------------------------------
const studioMovies = async (name: string, page: number): Promise<SearchPage> => {
  const companies = await api.searchCompanies(name, 1);
  const list: Array<{ id: number; name: string }> = companies?.results ?? [];
  const company = list.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? list[0];
  if (!company) return { people: [], items: [], page: 1, totalPages: 1 };
  const discovered = await api.discoverMovies({ with_companies: String(company.id), page });
  const movies: Movie[] = discovered?.results ?? [];
  return {
    people: [],
    items: movies.map((movie) => ({ kind: 'movie' as const, key: itemKey('movie', movie.id), movie })),
    page: discovered?.page ?? page,
    totalPages: discovered?.total_pages ?? 1,
  };
};

export const defaultSearchProvider: SearchProvider = async (scope, page, signal) =>
  scope.type === 'studio'
    ? studioMovies(scope.name, page)
    : normalizeFederated(await api.searchAll(scope.query, page, signal));

// ---------------------------------------------------------------------------
// Handoff: a detail page asks the search panel to open on a query or studio.
// ---------------------------------------------------------------------------
const HANDOFF_KEY = 'drovie.search.handoff';

export type SearchHandoff = { query: string } | { studio: string };

export function queueSearchHandoff(handoff: SearchHandoff): void {
  try {
    sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(handoff));
  } catch {
    // ignore
  }
}

export function takeSearchHandoff(): SearchHandoff | null {
  try {
    const raw = sessionStorage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(HANDOFF_KEY);
    const parsed = JSON.parse(raw);
    if (typeof parsed?.query === 'string') return { query: parsed.query };
    if (typeof parsed?.studio === 'string') return { studio: parsed.studio };
  } catch {
    // ignore
  }
  return null;
}

// ---------------------------------------------------------------------------
// Persistence of the visible query per host, so returning from a title page
// restores the search the user left.
// ---------------------------------------------------------------------------
interface PersistedState {
  query: string;
  studio: StudioScope | null;
  mediaFilter: MediaFilter;
}

function readPersisted(persistKey?: string): PersistedState | null {
  if (!persistKey) return null;
  try {
    const raw = sessionStorage.getItem(persistKey);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return {
      query: typeof p.query === 'string' ? p.query : '',
      studio: p.studio && typeof p.studio.name === 'string' ? { name: p.studio.name } : null,
      mediaFilter: p.mediaFilter === 'movies' || p.mediaFilter === 'tv' ? p.mediaFilter : 'all',
    };
  } catch {
    return null;
  }
}

function writePersisted(persistKey: string | undefined, state: PersistedState): void {
  if (!persistKey) return;
  try {
    if (!state.query && !state.studio) sessionStorage.removeItem(persistKey);
    else sessionStorage.setItem(persistKey, JSON.stringify(state));
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------

export interface UseUnifiedSearchOptions {
  /** sessionStorage key that keeps this host's query across navigation. */
  persistKey?: string;
  provider?: SearchProvider;
}

export interface UnifiedSearch {
  query: string;
  setQuery: (value: string) => void;
  studio: StudioScope | null;
  searchStudio: (name: string) => void;
  phase: SearchPhase;
  /** True when there is something to show in place of the host page's own content. */
  isActive: boolean;
  people: PersonSearchResult[];
  items: SearchItem[];
  filteredItems: SearchItem[];
  mediaFilter: MediaFilter;
  setMediaFilter: (filter: MediaFilter) => void;
  canLoadMore: boolean;
  loadingMore: boolean;
  loadMore: () => void;
  retry: () => void;
  /** Record the current query as a recent search (Enter, or opening a result). */
  commit: () => void;
  clear: () => void;
  recents: string[];
  runRecent: (entry: string) => void;
  removeRecent: (entry: string) => void;
  clearRecents: () => void;
}

export function useUnifiedSearch(options: UseUnifiedSearchOptions = {}): UnifiedSearch {
  const { persistKey, provider = defaultSearchProvider } = options;

  const [initial] = useState(() => readPersisted(persistKey));
  const [query, setQueryState] = useState(initial?.query ?? '');
  const [studio, setStudio] = useState<StudioScope | null>(initial?.studio ?? null);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>(initial?.mediaFilter ?? 'all');
  const [phase, setPhase] = useState<SearchPhase>({ kind: 'idle' });
  const [paging, setPaging] = useState({ page: 1, totalPages: 1 });
  const [loadingMore, setLoadingMore] = useState(false);
  const [recents, setRecents] = useState<string[]>(() => readRecents());

  const providerRef = useRef(provider);
  providerRef.current = provider;
  const activeKeyRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadingMoreRef = useRef(false);
  const pagingRef = useRef(paging);
  pagingRef.current = paging;

  const apply = useCallback((page: SearchPage, append: boolean) => {
    setPaging({ page: page.page, totalPages: page.totalPages });
    if (append) {
      setPhase((prev) => (prev.kind === 'results' ? { ...prev, items: appendUnique(prev.items, page.items) } : prev));
    } else if (page.people.length === 0 && page.items.length === 0) {
      setPhase({ kind: 'empty' });
    } else {
      setPhase({ kind: 'results', people: page.people, items: page.items });
    }
  }, []);

  const fetchPage = useCallback(async (scope: SearchScope, page: number, append: boolean) => {
    const key = scopeKey(scope);
    let signal: AbortSignal | undefined;
    if (!append) {
      activeKeyRef.current = key;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      signal = controller.signal;
      setPhase({ kind: 'loading' });
    }
    try {
      const result = await providerRef.current(scope, page, signal);
      // A newer query may have superseded this fetch; drop the response.
      if (activeKeyRef.current !== key) return;
      if (page === 1) cacheSet(key, result);
      apply(result, append);
    } catch (error) {
      if (signal?.aborted || activeKeyRef.current !== key || append) return;
      setPhase({ kind: 'error', message: error instanceof Error ? error.message : 'Search failed' });
    } finally {
      if (append) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [apply]);

  const currentScope = useCallback((): SearchScope | null => {
    if (studio) return { type: 'studio', name: studio.name };
    const trimmed = query.trim();
    return trimmed.length >= MIN_QUERY_LENGTH ? { type: 'query', query: trimmed } : null;
  }, [query, studio]);

  // React to query / studio changes.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const scope = currentScope();
    if (!scope) {
      activeKeyRef.current = null;
      abortRef.current?.abort();
      setPhase({ kind: 'idle' });
      return;
    }
    const key = scopeKey(scope);
    const cached = cacheGet(key);
    if (cached) {
      activeKeyRef.current = key;
      abortRef.current?.abort();
      apply(cached, false);
      return;
    }
    if (scope.type === 'studio') {
      void fetchPage(scope, 1, false);
      return;
    }
    // Don't leave a previous error or "no results" up while the debounce runs;
    // that's what makes "Search failed" flash between keystrokes.
    setPhase((prev) => (prev.kind === 'error' || prev.kind === 'empty' ? { kind: 'loading' } : prev));
    debounceRef.current = setTimeout(() => {
      void fetchPage(scope, 1, false);
    }, DEBOUNCE_MS);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [currentScope, fetchPage, apply]);

  // Abort anything in flight on unmount.
  useEffect(() => () => {
    abortRef.current?.abort();
    activeKeyRef.current = null;
  }, []);

  useEffect(() => {
    writePersisted(persistKey, { query, studio, mediaFilter });
  }, [persistKey, query, studio, mediaFilter]);

  const setQuery = useCallback((value: string) => {
    // Typing leaves a studio scope and becomes an ordinary search.
    setStudio(null);
    setQueryState(value);
  }, []);

  const searchStudio = useCallback((name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setMediaFilter('all');
    setQueryState(trimmed);
    setStudio({ name: trimmed });
  }, []);

  const loadMore = useCallback(() => {
    const scope = currentScope();
    const { page, totalPages } = pagingRef.current;
    if (!scope || page >= totalPages || loadingMoreRef.current) return;
    // Claim the slot synchronously so a re-fired sentinel can't double-issue.
    loadingMoreRef.current = true;
    setLoadingMore(true);
    void fetchPage(scope, page + 1, true);
  }, [currentScope, fetchPage]);

  const retry = useCallback(() => {
    const scope = currentScope();
    if (scope) void fetchPage(scope, 1, false);
  }, [currentScope, fetchPage]);

  const commit = useCallback(() => {
    if (studio) return;
    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) return;
    setRecents((prev) => addRecent(prev, trimmed));
  }, [query, studio]);

  const clear = useCallback(() => {
    setStudio(null);
    setQueryState('');
    setMediaFilter('all');
  }, []);

  const runRecent = useCallback((entry: string) => {
    setStudio(null);
    setQueryState(entry);
    setRecents((prev) => addRecent(prev, entry));
  }, []);

  const removeRecent = useCallback((entry: string) => setRecents((prev) => removeStoredRecent(prev, entry)), []);
  const clearRecents = useCallback(() => setRecents(clearStoredRecents()), []);

  const people = useMemo(() => (phase.kind === 'results' ? phase.people : []), [phase]);
  const items = useMemo(() => (phase.kind === 'results' ? phase.items : []), [phase]);
  const filteredItems = useMemo(() => filterItems(items, mediaFilter), [items, mediaFilter]);

  const isActive = studio !== null || query.trim().length >= MIN_QUERY_LENGTH;
  const canLoadMore = paging.page < paging.totalPages;

  // Memoized so hosts can hand it to effects (e.g. the sticky desktop header)
  // without re-running them on every render.
  return useMemo(() => ({
    query,
    setQuery,
    studio,
    searchStudio,
    phase,
    isActive,
    people,
    items,
    filteredItems,
    mediaFilter,
    setMediaFilter,
    canLoadMore,
    loadingMore,
    loadMore,
    retry,
    commit,
    clear,
    recents,
    runRecent,
    removeRecent,
    clearRecents,
  }), [query, setQuery, studio, searchStudio, phase, isActive, people, items, filteredItems, mediaFilter,
    canLoadMore, loadingMore, loadMore, retry, commit, clear, recents, runRecent, removeRecent, clearRecents]);
}
