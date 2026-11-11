/// <reference types="jest" />

/**
 * Two bugs met in the newsletter's TV path, and both were invisible.
 *
 * 1. Every `tmdb_cache` lookup selected `response->>'…'` and filtered on a
 *    `query` column. Neither exists — the table is `tmdb_id`/`media_type` plus
 *    flattened `poster_path`/`vote_average` columns. All five queries threw
 *    `column "query" does not exist` on every send, inside a bare `catch`, so
 *    the newsletter silently shipped with no TMDB posters and no TMDB ratings.
 *
 * 2. The id fed to those queries came from the Plex item itself. For a
 *    recently-added TV listing that item is an *episode*, whose GUID points at
 *    the episode's TMDB entry — and TMDB's episode and show id spaces overlap
 *    in the low range, so an episode id used as a show id resolves to a real
 *    but unrelated show rather than 404ing.
 *
 * These assertions pin the SQL shape and the id provenance, because raising the
 * swallowed `catch` blocks to `warn` only improves *detection* — it does not
 * stop the next schema drift from shipping.
 */

jest.mock('../../../plex/services/plexLibraryService');
jest.mock('../../../plex/services/plexSearchService');
jest.mock('../settingsService');
jest.mock('../newsletterRecipientService');
jest.mock('../emailProviders');

import newsletterService from '../newsletterService';
import plexLibraryService from '../../../plex/services/plexLibraryService';
import plexSearchService from '../../../plex/services/plexSearchService';
import { pool } from '../../../../shared/database/db';

const mockLibrary = plexLibraryService as jest.Mocked<typeof plexLibraryService>;
const mockSearch = plexSearchService as jest.Mocked<typeof plexSearchService>;
const mockQuery = pool.query as unknown as jest.Mock;

/** The show's rating key — what a correct lookup must key on. */
const SHOW_RK = '500';
/**
 * Breaking Bad S1E1's real TMDB *episode* id. `GET /tv/62085` is the unrelated
 * show "Shades of Guilt", which is what makes the confusion silent.
 */
const EPISODE_TMDB_ID = 62085;

/** Two episodes of one show/season, shaped as plexLibraryService now returns them. */
const episodeItems = [1, 2].map(n => ({
  key: `/library/metadata/${6208 + n}`,
  ratingKey: String(6208 + n),
  type: 'episode' as const,
  title: `Episode ${n}`,
  year: 2008,
  showTitle: 'Breaking Bad',
  showKey: `/library/metadata/${SHOW_RK}`,
  seasonTitle: 'Season 1',
  seasonIndex: 1,
  episodeIndex: n,
  addedAt: Math.floor(Date.now() / 1000) - 3600,
  updatedAt: Math.floor(Date.now() / 1000) - 3600,
  // No tmdbId/imdbId — plexLibraryService deliberately no longer surfaces
  // episode-scoped ids. That is the invariant this file depends on.
}));

const sqlOf = (call: unknown[]) => String(call[0]).replace(/\s+/g, ' ');

describe('newsletter TV show id resolution', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLibrary.getRecentlyAddedTVShows.mockResolvedValue(episodeItems as never);
    mockSearch.getTVShowDirectUrl.mockResolvedValue(null as never);
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });
  });

  const run = () =>
    // TS-private, reachable at runtime — the public entry point drags in
    // recipients and email rendering that this test has no interest in.
    (newsletterService as unknown as {
      getRecentlyAddedTVShows(days: number, max: number, baseUrl: string): Promise<unknown[]>;
    }).getRecentlyAddedTVShows(7, 5, 'http://localhost:3001');

  it('resolves the show TMDB id from the parent rating key, deduped', async () => {
    await run();

    const showLookups = mockQuery.mock.calls.filter(c => /FROM plex_tv_shows/.test(sqlOf(c)));

    expect(showLookups).toHaveLength(1);
    // Both episodes share one parent — one key, not two.
    expect(showLookups[0][1]).toEqual([[SHOW_RK]]);
  });

  it('queries tmdb_cache against its real columns', async () => {
    // Give the resolution something to find so the cache lookups actually run.
    mockQuery.mockImplementation(async (sql: string) => {
      if (/FROM plex_tv_shows/.test(sql)) {
        return { rows: [{ plex_rating_key: SHOW_RK, tmdb_id: 1396 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });

    await run();

    const cacheLookups = mockQuery.mock.calls.filter(c => /FROM tmdb_cache/.test(sqlOf(c)));
    expect(cacheLookups.length).toBeGreaterThan(0);

    for (const call of cacheLookups) {
      const sql = sqlOf(call);
      expect(sql).toMatch(/tmdb_id = \$1/);
      // The columns that never existed.
      expect(sql).not.toMatch(/response->>/);
      expect(sql).not.toMatch(/WHERE query/);
      // And it must be querying with the SHOW's id.
      expect(call[1]).toEqual([1396]);
    }
  });

  it('never passes an episode-scoped id to any TMDB lookup', async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (/FROM plex_tv_shows/.test(sql)) {
        return { rows: [{ plex_rating_key: SHOW_RK, tmdb_id: 1396 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });

    await run();

    const everyParam = mockQuery.mock.calls.flatMap(c => (c[1] as unknown[]) ?? []);
    expect(everyParam).not.toContain(EPISODE_TMDB_ID);
    expect(everyParam).not.toContain(String(EPISODE_TMDB_ID));
    // The episodes' own rating keys must not be used as show keys either.
    expect(everyParam).not.toContainEqual([episodeItems[0].ratingKey]);
  });
});
