import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  useUnifiedSearch,
  clearSearchCache,
  DEBOUNCE_MS,
  type SearchProvider,
  type SearchScope,
} from '../useUnifiedSearch';
import { normalizeFederated, filterItems, appendUnique, hitToItem } from '../mapping';
import { addRecent, readRecents, MAX_RECENTS, RECENTS_KEY } from '../recentSearches';
import type { FederatedMediaHit, FederatedSearchResponse } from '../types';

// The shared test setup stubs localStorage with no-op mocks; recents need a
// storage that actually stores.
function installMemoryStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() { return store.size; },
    },
  });
}

const hit = (id: number, media_type: 'movie' | 'tv', title = `T${id}`): FederatedMediaHit => ({
  id, media_type, title, overview: '', poster_path: null, backdrop_path: null,
  release_date: '1999-03-31', vote_average: 8, genre_ids: [28], popularity: 10,
  isAvailableOnPlex: false, isManualOverride: false, isRequested: false,
});

const response = (overrides: Partial<FederatedSearchResponse> = {}): FederatedSearchResponse => ({
  people: [{ id: 500, name: 'Keanu Reeves', profile_path: null, known_for_department: 'Acting', popularity: 50 }],
  results: [hit(603, 'movie', 'The Matrix'), hit(1399, 'tv', 'Matrix Show')],
  page: 1,
  total_pages: 2,
  total_results: 40,
  ...overrides,
});

/** Flush the debounce and the provider's promise. */
async function settle(ms = DEBOUNCE_MS) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await act(async () => {
    await Promise.resolve();
  });
}

describe('mapping', () => {
  it('restores TVShow field names for tv hits', () => {
    const item = hitToItem(hit(1399, 'tv', 'Game of Thrones'));
    expect(item.kind).toBe('tv');
    if (item.kind === 'tv') {
      expect(item.show.name).toBe('Game of Thrones');
      expect(item.show.first_air_date).toBe('1999-03-31');
    }
  });

  it('normalizes people with an empty known_for and keeps result order', () => {
    const page = normalizeFederated(response());
    expect(page.people[0]).toMatchObject({ id: 500, name: 'Keanu Reeves', known_for: [] });
    expect(page.items.map((i) => i.key)).toEqual(['movie-603', 'tv-1399']);
    expect(page.totalPages).toBe(2);
  });

  it('filters by media type client-side', () => {
    const { items } = normalizeFederated(response());
    expect(filterItems(items, 'all')).toHaveLength(2);
    expect(filterItems(items, 'movies').map((i) => i.kind)).toEqual(['movie']);
    expect(filterItems(items, 'tv').map((i) => i.kind)).toEqual(['tv']);
  });

  it('drops duplicates when appending a page', () => {
    const a = normalizeFederated(response()).items;
    const b = normalizeFederated(response({ results: [hit(603, 'movie'), hit(7, 'movie')] })).items;
    expect(appendUnique(a, b).map((i) => i.key)).toEqual(['movie-603', 'tv-1399', 'movie-7']);
  });
});

describe('recent searches', () => {
  beforeEach(() => installMemoryStorage());

  it('dedupes case-insensitively, newest first, capped', () => {
    let entries: string[] = [];
    for (let i = 0; i < MAX_RECENTS + 3; i++) entries = addRecent(entries, `q${i}`);
    entries = addRecent(entries, 'Q5');
    expect(entries[0]).toBe('Q5');
    expect(entries.filter((e) => e.toLowerCase() === 'q5')).toHaveLength(1);
    expect(entries).toHaveLength(MAX_RECENTS);
    expect(readRecents()).toEqual(entries);
  });

  it('survives corrupt storage', () => {
    localStorage.setItem(RECENTS_KEY, '{not json');
    expect(readRecents()).toEqual([]);
  });
});

describe('useUnifiedSearch', () => {
  let provider: ReturnType<typeof vi.fn<SearchProvider>>;

  beforeEach(() => {
    vi.useFakeTimers();
    clearSearchCache();
    installMemoryStorage();
    sessionStorage.clear();
    provider = vi.fn<SearchProvider>(async () => normalizeFederated(response()));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stays idle below the 2-character minimum', async () => {
    const { result } = renderHook(() => useUnifiedSearch({ provider }));
    act(() => result.current.setQuery('m'));
    await settle();
    expect(provider).not.toHaveBeenCalled();
    expect(result.current.phase.kind).toBe('idle');
    expect(result.current.isActive).toBe(false);
  });

  it('debounces keystrokes into one fetch and shows people + mixed results', async () => {
    const { result } = renderHook(() => useUnifiedSearch({ provider }));
    act(() => result.current.setQuery('ma'));
    act(() => { vi.advanceTimersByTime(100); });
    act(() => result.current.setQuery('mat'));
    act(() => { vi.advanceTimersByTime(100); });
    act(() => result.current.setQuery('matrix'));
    await settle();
    expect(provider).toHaveBeenCalledTimes(1);
    expect(provider.mock.calls[0][0]).toEqual({ type: 'query', query: 'matrix' });
    expect(result.current.phase.kind).toBe('results');
    expect(result.current.people).toHaveLength(1);
    expect(result.current.items).toHaveLength(2);
  });

  it('filters without refetching', async () => {
    const { result } = renderHook(() => useUnifiedSearch({ provider }));
    act(() => result.current.setQuery('matrix'));
    await settle();
    act(() => result.current.setMediaFilter('tv'));
    expect(result.current.filteredItems.map((i) => i.kind)).toEqual(['tv']);
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('drops a slow response for a superseded query', async () => {
    let resolveSlow: (v: ReturnType<typeof normalizeFederated>) => void = () => {};
    provider.mockImplementationOnce(() => new Promise((r) => { resolveSlow = r; }));
    provider.mockImplementationOnce(async () => normalizeFederated(response({ people: [], results: [hit(1, 'movie', 'Fast')] })));

    const { result } = renderHook(() => useUnifiedSearch({ provider }));
    act(() => result.current.setQuery('slow'));
    await settle();
    act(() => result.current.setQuery('fast'));
    await settle();
    await act(async () => {
      resolveSlow(normalizeFederated(response({ results: [hit(2, 'movie', 'Slow')] })));
      await Promise.resolve();
    });
    expect(result.current.items.map((i) => (i.kind === 'movie' ? i.movie.title : ''))).toEqual(['Fast']);
  });

  it('serves a repeated query from cache, even across remounts', async () => {
    const first = renderHook(() => useUnifiedSearch({ provider }));
    act(() => first.result.current.setQuery('matrix'));
    await settle();
    first.unmount();

    const second = renderHook(() => useUnifiedSearch({ provider }));
    act(() => second.result.current.setQuery('Matrix'));
    expect(second.result.current.phase.kind).toBe('results');
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('reports empty and error states, and retries', async () => {
    provider.mockImplementationOnce(async () => normalizeFederated(response({ people: [], results: [] })));
    const { result } = renderHook(() => useUnifiedSearch({ provider }));
    act(() => result.current.setQuery('zzzz'));
    await settle();
    expect(result.current.phase.kind).toBe('empty');

    provider.mockImplementationOnce(async () => { throw new Error('Search is unavailable right now'); });
    act(() => result.current.setQuery('boom'));
    await settle();
    expect(result.current.phase).toEqual({ kind: 'error', message: 'Search is unavailable right now' });

    await act(async () => {
      result.current.retry();
      await Promise.resolve();
    });
    expect(result.current.phase.kind).toBe('results');
  });

  it('loads the next page once and appends it', async () => {
    const { result } = renderHook(() => useUnifiedSearch({ provider }));
    act(() => result.current.setQuery('matrix'));
    await settle();
    expect(result.current.canLoadMore).toBe(true);

    provider.mockImplementationOnce(async () =>
      normalizeFederated(response({ page: 2, people: [], results: [hit(604, 'movie', 'Reloaded')] })));
    await act(async () => {
      result.current.loadMore();
      result.current.loadMore(); // re-fired sentinel must not double-issue
      await Promise.resolve();
    });
    expect(provider).toHaveBeenCalledTimes(2);
    expect(provider.mock.calls[1][1]).toBe(2);
    expect(result.current.items.map((i) => i.key)).toEqual(['movie-603', 'tv-1399', 'movie-604']);
    expect(result.current.people).toHaveLength(1); // page 1's people are kept
    expect(result.current.canLoadMore).toBe(false);
  });

  it('records recents on commit and re-runs them', async () => {
    const { result } = renderHook(() => useUnifiedSearch({ provider }));
    act(() => result.current.setQuery('matrix'));
    act(() => result.current.commit());
    expect(result.current.recents).toEqual(['matrix']);
    act(() => result.current.clear());
    act(() => result.current.runRecent('matrix'));
    expect(result.current.query).toBe('matrix');
  });

  it('scopes to a studio without debounce, and typing leaves the scope', async () => {
    const { result } = renderHook(() => useUnifiedSearch({ provider }));
    await act(async () => {
      result.current.searchStudio('Pixar');
      await Promise.resolve();
    });
    expect(provider.mock.calls[0][0]).toEqual<SearchScope>({ type: 'studio', name: 'Pixar' });
    expect(result.current.studio).toEqual({ name: 'Pixar' });
    expect(result.current.isActive).toBe(true);

    act(() => result.current.setQuery('Pixar shorts'));
    expect(result.current.studio).toBeNull();
  });

  it('restores the query for a host across navigation', async () => {
    const first = renderHook(() => useUnifiedSearch({ provider, persistKey: 'test.search' }));
    act(() => first.result.current.setQuery('matrix'));
    act(() => first.result.current.setMediaFilter('movies'));
    first.unmount();
    const second = renderHook(() => useUnifiedSearch({ provider, persistKey: 'test.search' }));
    expect(second.result.current.query).toBe('matrix');
    expect(second.result.current.mediaFilter).toBe('movies');
  });
});
