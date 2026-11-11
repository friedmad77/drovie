/// <reference types="jest" />

import traktService from '../traktService';
import tmdbListService from '../tmdbListService';
import { pool } from '../../../../shared/database/db';

/**
 * syncCuratedList DELETEs every list_items row before reinserting, so a short but
 * successful fetch would commit the truncation. These cover the guard that refuses
 * a material shrink and leaves the previous items in place.
 */
describe('syncCuratedList: material-shrink guard', () => {
  const listId = 42;

  const curatedListRow = {
    id: listId,
    name: 'Rotten Tomatoes: Best of 2025',
    description: '',
    category: 'test',
    media_type: 'movie',
    source_type: 'trakt',
    trakt_slug: 'someuser/best-of-2025',
    tmdb_list_id: null,
    last_synced: null,
    is_active: true,
    sort_order: 1,
    is_pinned: false,
    pinned_at: null,
    sync_interval_hours: null,
    next_sync_at: null,
  };

  /** `count` distinct Trakt movie items. */
  const traktMovies = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      rank: i + 1,
      movie: {
        title: `Movie ${i + 1}`,
        year: 2025,
        ids: { trakt: 1000 + i, slug: `movie-${i + 1}`, tmdb: 500 + i },
      },
    }));

  /**
   * Wire up the sync path: curated_lists lookup, the Trakt fetch, the guard's
   * COUNT(*), and the transaction client.
   */
  const arrange = (incomingItems: number, existingRows: number) => {
    (pool.query as jest.Mock)
      .mockResolvedValueOnce({ rows: [curatedListRow], rowCount: 1 })      // list lookup
      .mockResolvedValueOnce({ rows: [{ count: existingRows }], rowCount: 1 }); // guard COUNT

    const traktSpy = jest
      .spyOn(traktService as never, 'getTraktListItems')
      .mockResolvedValue(traktMovies(incomingItems) as never);

    const clientQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const client = { query: clientQuery, release: jest.fn() };
    (pool.connect as jest.Mock).mockResolvedValueOnce(client);

    return { clientQuery, client, traktSpy };
  };

  const deleted = (clientQuery: jest.Mock) =>
    clientQuery.mock.calls.some(([sql]) =>
      typeof sql === 'string' && sql.includes('DELETE FROM list_items')
    );

  it('refuses the sync and leaves existing rows untouched when the result collapses', async () => {
    // The exact regression that motivated this: a 219-item list coming back as 100.
    const { clientQuery } = arrange(100, 219);

    await expect(traktService.syncCuratedList(listId)).rejects.toThrow(/Refusing to sync list 42/);

    expect(pool.connect).not.toHaveBeenCalled();
    expect(deleted(clientQuery)).toBe(false);
  });

  it('names both counts in the error so the operator can judge it', async () => {
    arrange(100, 219);

    await expect(traktService.syncCuratedList(listId)).rejects.toThrow(
      /returned 100 items but the list currently holds 219/
    );
  });

  it('allows a shrink that stays within the tolerance', async () => {
    // 160 of 219 is ~73%, above the 70% floor - a plausible upstream list edit.
    const { clientQuery } = arrange(160, 219);

    await traktService.syncCuratedList(listId);

    expect(deleted(clientQuery)).toBe(true);
  });

  it('allows growth', async () => {
    const { clientQuery } = arrange(250, 100);

    await traktService.syncCuratedList(listId);

    expect(deleted(clientQuery)).toBe(true);
  });

  it('allows a first sync, when the list has no rows yet', async () => {
    const { clientQuery } = arrange(12, 0);

    await traktService.syncCuratedList(listId);

    expect(deleted(clientQuery)).toBe(true);
  });

  it('honours the allowShrink escape hatch for a list that genuinely shrank', async () => {
    const { clientQuery } = arrange(3, 219);

    await traktService.syncCuratedList(listId, { allowShrink: true });

    expect(deleted(clientQuery)).toBe(true);
  });

  describe('TMDB-sourced lists', () => {
    // syncCuratedList dispatches these to tmdbListService before the Trakt path
    // runs, and that service has the identical DELETE-then-reinsert shape - so the
    // guard has to cover it too, and `force` has to reach it.
    const tmdbListRow = {
      ...curatedListRow,
      source_type: 'tmdb',
      trakt_slug: null,
      tmdb_list_id: 8_112_233,
    };

    const arrangeTmdb = (incomingItems: number, existingRows: number) => {
      (pool.query as jest.Mock)
        .mockResolvedValueOnce({ rows: [tmdbListRow], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ count: existingRows }], rowCount: 1 });

      jest.spyOn(tmdbListService as never, 'getTMDBList').mockResolvedValue({
        id: tmdbListRow.tmdb_list_id,
        name: tmdbListRow.name,
        description: '',
        item_count: incomingItems,
        items: Array.from({ length: incomingItems }, (_, i) => ({ id: 700 + i })),
      } as never);

      const clientQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
      (pool.connect as jest.Mock).mockResolvedValueOnce({ query: clientQuery, release: jest.fn() });

      return { clientQuery };
    };

    it('refuses a collapsed TMDB sync before anything is deleted', async () => {
      const { clientQuery } = arrangeTmdb(10, 219);

      await expect(traktService.syncCuratedList(listId)).rejects.toThrow(/Refusing to sync list 42/);

      expect(pool.connect).not.toHaveBeenCalled();
      expect(deleted(clientQuery)).toBe(false);
    });

    it('lets a healthy TMDB sync through', async () => {
      const { clientQuery } = arrangeTmdb(200, 219);

      await traktService.syncCuratedList(listId);

      expect(deleted(clientQuery)).toBe(true);
    });

    it('forwards allowShrink so force is not a silent no-op on this branch', async () => {
      const { clientQuery } = arrangeTmdb(10, 219);

      await traktService.syncCuratedList(listId, { allowShrink: true });

      expect(deleted(clientQuery)).toBe(true);
    });
  });

  it('does not run the guard query at all when allowShrink is set', async () => {
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows: [curatedListRow], rowCount: 1 });
    jest.spyOn(traktService as never, 'getTraktListItems').mockResolvedValue(traktMovies(3) as never);
    (pool.connect as jest.Mock).mockResolvedValueOnce({
      query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
      release: jest.fn(),
    });

    await traktService.syncCuratedList(listId, { allowShrink: true });

    const countQueries = (pool.query as jest.Mock).mock.calls.filter(([sql]) =>
      typeof sql === 'string' && sql.includes('COUNT(*)') && sql.includes('list_items')
    );
    expect(countQueries).toHaveLength(0);
  });
});
