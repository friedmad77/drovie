/**
 * resolveListItemsPage — pagination correctness under transient TMDB failure.
 *
 * This test pins the contract that motivated the helper: when a percentage
 * of TMDB lookups transient-fail on a given page, the next request resumes
 * from the cursor we returned (`nextOffset`), NOT the next page-derived
 * offset — and the union of items across all pages covers every row in the
 * underlying list. Before refill-on-shortage, those rows could get silently
 * stranded inside a SQL window the client had already paginated past.
 */

import { resolveListItemsPage } from '../listItemsResolver';
import traktService from '../../../movies/services/traktService';
import tmdbCacheService, {
  type GetOrFetchResult,
  type TMDBCacheItem,
} from '../../../movies/services/tmdbCacheService';
import type { DatabaseListItem } from '../listItemsResolver';

jest.mock('../../../movies/services/traktService', () => ({
  __esModule: true,
  default: {
    getListItems: jest.fn(),
  },
}));

jest.mock('../../../movies/services/tmdbCacheService', () => ({
  __esModule: true,
  default: {
    getOrFetchItems: jest.fn(),
  },
}));

const mockedTrakt = traktService as jest.Mocked<typeof traktService>;
const mockedCache = tmdbCacheService as jest.Mocked<typeof tmdbCacheService>;

function makeRow(position: number): DatabaseListItem {
  return {
    id: position,
    list_id: 1,
    tmdb_id: 1_000_000 + position,
    media_type: 'movie',
    title: `Movie ${position}`,
    position,
    added_at: new Date().toISOString(),
  };
}

// Slice helper for our DatabaseListItem fixtures, returning rows in the shape
// the mocked traktService.getListItems is typed for. Cast through unknown:
// the public ListMovie type has a narrower `added_at: string`, while our
// fixture uses a slightly broader `string | Date`. At runtime they're the
// same; the cast just avoids the TS variance complaint.
function slice<T>(rows: T[], offset?: number, limit?: number): never[] {
  const o = offset ?? 0;
  const l = limit ?? 20;
  return rows.slice(o, o + l) as unknown as never[];
}

function makeCacheItem(tmdbId: number): TMDBCacheItem {
  return {
    id: tmdbId,
    tmdb_id: tmdbId,
    media_type: 'movie',
    title: `Movie ${tmdbId}`,
    tmdb_response: { id: tmdbId, title: `Movie ${tmdbId}` },
    created_at: new Date(),
    updated_at: new Date(),
    expires_at: new Date(Date.now() + 86_400_000),
  };
}

describe('resolveListItemsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns hydrated items in source order when nothing fails', async () => {
    const fixture = Array.from({ length: 10 }, (_, i) => makeRow(i + 1));
    mockedTrakt.getListItems.mockImplementation(async (_listId, offset, limit) => {
      return slice(fixture, offset, limit);
    });
    mockedCache.getOrFetchItems.mockImplementation(async (queries) => {
      const cached = new Map<string, TMDBCacheItem>();
      for (const q of queries) {
        cached.set(`${q.media_type}_${q.tmdb_id}`, makeCacheItem(q.tmdb_id));
      }
      return { cached, notFound: new Set() } satisfies GetOrFetchResult;
    });

    const result = await resolveListItemsPage(1, 0, 5, { blockedBySource: 'test' });

    expect(result.items).toHaveLength(5);
    expect(result.items.map(({ listItem }) => listItem.position)).toEqual([1, 2, 3, 4, 5]);
    expect(result.nextOffset).toBe(5);
    expect(result.exhausted).toBe(false);
    expect(result.transientSkips).toBe(0);
  });

  it('walks a 50-item list to completion under ~30% transient TMDB failure rate', async () => {
    const listId = 42;
    const perPage = 10;
    const total = 50;
    const fixture = Array.from({ length: total }, (_, i) => makeRow(i + 1));

    // Deterministic ~30% failure: every 3rd tmdb_id transient-fails on its
    // first observation, then succeeds on retry. This mirrors real TMDB:
    // once a request eventually succeeds, it's cached, and subsequent
    // lookups return the cached entry. The helper's job is to pin the
    // cursor to the first transient position so the next call retries
    // it; that's the only way the client can converge on a complete view
    // without a manual reload.
    const firstObservation = new Set<number>();

    mockedTrakt.getListItems.mockImplementation(async (lid, offset, limit) => {
      expect(lid).toBe(listId);
      return slice(fixture, offset, limit);
    });

    mockedCache.getOrFetchItems.mockImplementation(async (queries) => {
      const cached = new Map<string, TMDBCacheItem>();
      const notFound = new Set<string>();
      for (const q of queries) {
        const transient = q.tmdb_id % 3 === 0 && !firstObservation.has(q.tmdb_id);
        if (transient) {
          firstObservation.add(q.tmdb_id);
          continue;
        }
        cached.set(`${q.media_type}_${q.tmdb_id}`, makeCacheItem(q.tmdb_id));
      }
      return { cached, notFound } satisfies GetOrFetchResult;
    });

    const seenTmdbIds = new Set<number>();
    let pages = 0;
    let cursor = 0;
    let safety = 50; // convergence bound — every transient resolves on its second observation
    let exhausted = false;

    while (!exhausted && safety-- > 0) {
      pages += 1;
      const result = await resolveListItemsPage(listId, cursor, perPage, {
        blockedBySource: 'test',
      });

      // No duplicates inside a single page — the seen-keys guard in the
      // helper holds.
      const pageIds = result.items.map(({ listItem }) => listItem.tmdb_id);
      expect(new Set(pageIds).size).toBe(pageIds.length);

      for (const id of pageIds) seenTmdbIds.add(id);

      // Cursor either advances or pins to the same transient position.
      // Either way it never goes backwards.
      expect(result.nextOffset).toBeGreaterThanOrEqual(cursor);
      cursor = result.nextOffset;
      exhausted = result.exhausted;
    }

    expect(safety).toBeGreaterThan(0); // didn't loop forever
    expect(exhausted).toBe(true);
    // The critical assertion: every unblocked tmdb_id in the source list
    // appears at least once across the paginated walk. Pre-fix, the
    // transient-failed items at low positions vanished forever once the
    // client advanced past offset=20 — this test would have lost ~17 IDs.
    expect(seenTmdbIds.size).toBe(total);
    expect(pages).toBeGreaterThanOrEqual(2);
  });

  it('flags TMDB confirmed-404 IDs for blocking, distinct from transient skips', async () => {
    const fixture = [makeRow(1), makeRow(2), makeRow(3)];
    mockedTrakt.getListItems.mockImplementation(async (_lid, offset, limit) =>
      slice(fixture, offset, limit)
    );
    mockedCache.getOrFetchItems.mockImplementation(async (queries) => {
      const cached = new Map<string, TMDBCacheItem>();
      const notFound = new Set<string>();
      for (const q of queries) {
        if (q.tmdb_id === 1_000_002) {
          notFound.add(`${q.media_type}_${q.tmdb_id}`); // confirmed 404
        } else if (q.tmdb_id === 1_000_003) {
          // transient — neither in cached nor notFound
        } else {
          cached.set(`${q.media_type}_${q.tmdb_id}`, makeCacheItem(q.tmdb_id));
        }
      }
      return { cached, notFound } satisfies GetOrFetchResult;
    });

    const result = await resolveListItemsPage(1, 0, 5, { blockedBySource: 'unit-test' });

    expect(result.items.map(({ listItem }) => listItem.tmdb_id)).toEqual([1_000_001]);
    expect(result.itemsToBlock).toEqual([
      {
        tmdb_id: 1_000_002,
        media_type: 'movie',
        reason: 'TMDB API returned 404 (confirmed missing)',
        blocked_by: 'unit-test',
      },
    ]);
    expect(result.transientSkips).toBe(1);
    // Source is exhausted (only 3 rows) but a transient skip pins
    // nextOffset, so the client still has work to do — exhausted is false
    // and nextOffset points at the transient row for retry.
    expect(result.exhausted).toBe(false);
    expect(result.nextOffset).toBe(2);
  });

  it('bails after the first batch when TMDB is fully degraded, instead of refilling', async () => {
    // Every TMDB call transient-fails. The helper must NOT keep refilling
    // until it hits the scan cap — that just amplifies load against a dead
    // TMDB. It bails after one batch and lets the client back off.
    const fixture = Array.from({ length: 100 }, (_, i) => makeRow(i + 1));
    mockedTrakt.getListItems.mockImplementation(async (_lid, offset, limit) =>
      slice(fixture, offset, limit)
    );
    mockedCache.getOrFetchItems.mockResolvedValue({
      cached: new Map(),
      notFound: new Set(),
    });

    const result = await resolveListItemsPage(1, 0, 10, {
      blockedBySource: 'test',
      maxScanFactor: 5, // would scan up to 50 rows without the early bail
    });

    expect(result.items).toHaveLength(0);
    // First batch is batchSize = max(perPage*2, perPage) = 20 rows. All 20
    // transient → bail. transientSkips reflects the full batch size, not the
    // scan cap.
    expect(result.transientSkips).toBe(20);
    expect(result.sourceRowsScanned).toBe(20);
    // Not exhausted — there are more rows; client should retry once TMDB
    // recovers. has_next stays true so the client knows to keep going.
    expect(result.exhausted).toBe(false);
    // First transient pinned at the start of the batch → cursor unchanged
    // so the next call replays from offset 0 once TMDB is back up.
    expect(result.nextOffset).toBe(0);
  });

  it('caps forceRefresh at one batch to avoid blowing the request budget', async () => {
    // forceRefresh skips the cache entirely; each iteration would force-fetch
    // every queried ID from TMDB. Looping with refill can take >100s of wall
    // clock and storm a degraded TMDB. Helper must run exactly one batch.
    const fixture = Array.from({ length: 50 }, (_, i) => makeRow(i + 1));
    const seenForceRefreshCalls: boolean[] = [];

    mockedTrakt.getListItems.mockImplementation(async (_lid, offset, limit) =>
      slice(fixture, offset, limit)
    );
    mockedCache.getOrFetchItems.mockImplementation(async (queries, opts) => {
      seenForceRefreshCalls.push(opts?.forceRefresh === true);
      // Half the items transient-fail — normally this would trigger refill.
      const cached = new Map<string, TMDBCacheItem>();
      for (let i = 0; i < queries.length; i++) {
        const q = queries[i];
        if (i % 2 === 0) {
          cached.set(`${q.media_type}_${q.tmdb_id}`, makeCacheItem(q.tmdb_id));
        }
      }
      return { cached, notFound: new Set() } satisfies GetOrFetchResult;
    });

    const result = await resolveListItemsPage(1, 0, 10, {
      blockedBySource: 'test',
      forceRefresh: true,
    });

    // Exactly ONE call to the cache service. No refill loop.
    expect(seenForceRefreshCalls).toEqual([true]);
    // Helper returns whatever it got from that single batch — a short page is
    // acceptable, and the client can refetch with forceRefresh=false later.
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.length).toBeLessThan(10);
    expect(result.transientSkips).toBeGreaterThan(0);
  });

  it('returns exhausted=true when the underlying list runs out mid-page', async () => {
    const fixture = Array.from({ length: 7 }, (_, i) => makeRow(i + 1));
    mockedTrakt.getListItems.mockImplementation(async (_lid, offset, limit) =>
      slice(fixture, offset, limit)
    );
    mockedCache.getOrFetchItems.mockImplementation(async (queries) => {
      const cached = new Map<string, TMDBCacheItem>();
      for (const q of queries) {
        cached.set(`${q.media_type}_${q.tmdb_id}`, makeCacheItem(q.tmdb_id));
      }
      return { cached, notFound: new Set() } satisfies GetOrFetchResult;
    });

    const result = await resolveListItemsPage(1, 0, 10, { blockedBySource: 'test' });

    expect(result.items).toHaveLength(7);
    expect(result.exhausted).toBe(true);
    expect(result.nextOffset).toBe(7);
  });
});
