/// <reference types="jest" />

/**
 * `GET /api/lists` and `GET /api/lists/:id` are mounted with no auth middleware
 * (`app.use('/api/lists', listsRoutes)`), and their service methods project
 * `SELECT cl.*`. Adding sync-failure bookkeeping columns to curated_lists
 * therefore published operational diagnostics — which upstream is failing, how
 * persistently, and the first 180 chars of an unrecognized upstream error — to
 * anonymous callers, purely as a side effect of the migration.
 *
 * These pin the public projection so a future column addition can't silently
 * widen that response again.
 */

import traktService from '../traktService';
import { pool } from '../../../../shared/database/db';

/** A curated_lists row as `SELECT cl.*` returns it, including the new columns. */
const rowWithDiagnostics = (overrides: Record<string, unknown> = {}) => ({
  id: 9,
  name: 'IMDB: Top Rated Movies',
  description: 'Top 250 movies',
  category: 'collections',
  trakt_slug: 'justin/imdb-top-rated-movies',
  source_type: 'trakt',
  media_type: 'movie',
  is_active: true,
  is_pinned: false,
  sort_order: 31,
  sync_interval_hours: 24,
  next_sync_at: new Date(),
  last_synced: new Date(),
  item_count: '250',
  sync_failure_count: 7,
  last_sync_error: "HTTP 403 — blocked by Trakt's Cloudflare edge",
  last_sync_error_at: new Date(),
  ...overrides,
});

const DIAGNOSTIC_FIELDS = ['sync_failure_count', 'last_sync_error', 'last_sync_error_at'];

describe('curated list projections exclude sync-failure diagnostics', () => {
  it('getCuratedLists (public GET /api/lists) omits them', async () => {
    (pool.query as jest.Mock)
      .mockResolvedValueOnce({ rows: [rowWithDiagnostics()], rowCount: 1 }) // lists
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });                    // sample items

    const [list] = await traktService.getCuratedLists();

    expect(list).toBeDefined();
    for (const field of DIAGNOSTIC_FIELDS) {
      expect(list).not.toHaveProperty(field);
    }
    // The fields callers actually rely on must survive the filtering.
    expect(list).toMatchObject({ id: 9, name: 'IMDB: Top Rated Movies', media_type: 'movie' });
  });

  it('getListById (public GET /api/lists/:id) omits them', async () => {
    (pool.query as jest.Mock).mockResolvedValueOnce({
      rows: [rowWithDiagnostics()],
      rowCount: 1,
    });

    const list = await traktService.getListById(9);

    expect(list).toBeDefined();
    for (const field of DIAGNOSTIC_FIELDS) {
      expect(list).not.toHaveProperty(field);
    }
    expect(list).toMatchObject({ id: 9, name: 'IMDB: Top Rated Movies' });
  });

  it('getAllCuratedLists omits them too, since ?admin=true is not gated either', async () => {
    (pool.query as jest.Mock).mockResolvedValueOnce({
      rows: [rowWithDiagnostics({ is_active: false })],
      rowCount: 1,
    });

    const [list] = await traktService.getAllCuratedLists();

    for (const field of DIAGNOSTIC_FIELDS) {
      expect(list).not.toHaveProperty(field);
    }
  });
});
