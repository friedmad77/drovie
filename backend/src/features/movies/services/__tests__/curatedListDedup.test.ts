import traktService from '../traktService';
import { pool } from '../../../../shared/database/db';

describe('Curated list syncing: de-duplication', () => {
  it('getListItems avoids duplicate rows when multiple requests exist', async () => {
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await traktService.getListItems(123, 0, 20);

    const sql = (pool.query as jest.Mock).mock.calls[0][0] as string;
    expect(sql).toContain('LEFT JOIN LATERAL');
    expect(sql).toContain('archived_at IS NULL');
    expect(sql).toContain('LIMIT $2 OFFSET $3');
  });

  it('syncCuratedList de-dupes duplicate TMDB ids from Trakt lists', async () => {
    const listId = 42;

    // 1) Curated list lookup
    (pool.query as jest.Mock).mockResolvedValueOnce({
      rows: [
        {
          id: listId,
          name: 'Test List',
          description: '',
          category: 'test',
          media_type: 'movie',
          source_type: 'trakt',
          trakt_slug: 'official/test-list',
          tmdb_list_id: null,
          last_synced: null,
          is_active: true,
          sort_order: 1,
          is_pinned: false,
          pinned_at: null,
          sync_interval_hours: null,
          next_sync_at: null,
        },
      ],
      rowCount: 1,
    });

    // 1b) Existing row count read by the material-shrink guard (no rows yet)
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows: [{ count: 0 }], rowCount: 1 });

    // 2) Trakt fetch returns duplicate movie entries
    const traktSpy = jest.spyOn(traktService as any, 'getTraktListItems').mockResolvedValue([
      {
        rank: 1,
        movie: {
          title: 'Duplicate Movie',
          year: 2020,
          ids: { trakt: 1001, slug: 'dup', tmdb: 100 },
        },
      },
      {
        rank: 2,
        movie: {
          title: 'Duplicate Movie',
          year: 2020,
          ids: { trakt: 1001, slug: 'dup', tmdb: 100 },
        },
      },
      {
        rank: 3,
        movie: {
          title: 'Unique Movie',
          year: 2021,
          ids: { trakt: 2002, slug: 'uniq', tmdb: 200 },
        },
      },
    ]);

    // 3) Transaction client used by sync
    const clientQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const client = { query: clientQuery, release: jest.fn() };
    (pool.connect as jest.Mock).mockResolvedValueOnce(client);

    await traktService.syncCuratedList(listId);

    // Only 2 unique inserts should occur (tmdb 100, tmdb 200)
    const insertCalls = clientQuery.mock.calls.filter(([sql]) => {
      return typeof sql === 'string' && sql.includes('INSERT INTO list_items');
    });

    expect(insertCalls).toHaveLength(2);
    expect(insertCalls[0][1]).toEqual([listId, 100, 'movie', 1001, 1]);
    expect(insertCalls[1][1]).toEqual([listId, 200, 'movie', 2002, 2]);

    traktSpy.mockRestore();
  });
});

