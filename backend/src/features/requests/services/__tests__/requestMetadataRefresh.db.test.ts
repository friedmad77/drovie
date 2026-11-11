/// <reference types="jest" />

/**
 * Real-Postgres tests for the standing refresh of `requests`' TMDB/RT snapshots.
 *
 * These are UPDATE ... FROM statements with jsonb extraction and DISTINCT FROM
 * guards; mocking `pool.query` would assert nothing about whether they parse or
 * select the right rows. The point of this service is that it converges and then
 * stops touching rows, which only a real database can demonstrate.
 *
 * Requires a reachable Postgres, resolved once per run by `jest.globalSetup.js`
 * and handed over as TEST_PG_CONFIG (CI provisions one; locally it's the
 * docker-compose.local stack). Skips locally when absent, fails in CI.
 */

import { Pool, PoolConfig } from 'pg';
import {
  refreshTmdbColumns,
  refreshRottenTomatoesColumns,
  refreshRequestMetadata,
} from '../requestMetadataRefreshService';

const TEST_SCHEMA = `test_request_metadata_refresh_${Date.now()}`;

const resolvedPgConfig: PoolConfig | null = process.env.TEST_PG_CONFIG
  ? (JSON.parse(process.env.TEST_PG_CONFIG) as PoolConfig)
  : null;

const describeWithDb = resolvedPgConfig ? describe : describe.skip;

// Pinned on the pool, not via `SET search_path` — see the db-testing note in
// backend/src/CLAUDE.md. `public` is deliberately excluded so a table this suite
// forgot to create fails loudly instead of silently resolving to the real dev
// database.
const SEARCH_PATH_OPTION = `-c search_path=${TEST_SCHEMA}`;

describeWithDb('request metadata refresh (real Postgres)', () => {
  let pool: Pool;

  beforeAll(async () => {
    const admin = new Pool(resolvedPgConfig as PoolConfig);
    await admin.query(`CREATE SCHEMA IF NOT EXISTS ${TEST_SCHEMA}`);
    await admin.end();

    pool = new Pool({ ...(resolvedPgConfig as PoolConfig), options: SEARCH_PATH_OPTION });

    await pool.query(`
      CREATE TABLE requests (
        id SERIAL PRIMARY KEY,
        tmdb_id INTEGER,
        title TEXT,
        imdb_id TEXT,
        content_type TEXT,
        season_number INTEGER,
        release_date DATE,
        vote_average NUMERIC(3,1),
        popularity NUMERIC(10,3),
        rotten_tomatoes_critics INTEGER,
        rotten_tomatoes_audience INTEGER
      );
      CREATE TABLE tmdb_cache (
        tmdb_id INTEGER,
        media_type TEXT,
        release_date DATE,
        vote_average NUMERIC(4,2),
        popularity NUMERIC(10,3)
      );
      CREATE TABLE api_response_cache (
        cache_key TEXT,
        cache_type TEXT,
        response_data JSONB
      );
    `);
  });

  afterAll(async () => {
    if (pool) {
      await pool.query(`DROP SCHEMA IF EXISTS ${TEST_SCHEMA} CASCADE`);
      await pool.end();
    }
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE requests, tmdb_cache, api_response_cache');
  });

  describe('refreshTmdbColumns', () => {
    it('repairs a rating frozen at the pre-release 0', async () => {
      await pool.query(`
        INSERT INTO requests (tmdb_id, title, vote_average, popularity)
        VALUES (1612018, 'Jackass: Best and Last', 0, 0)
      `);
      await pool.query(`
        INSERT INTO tmdb_cache (tmdb_id, media_type, vote_average, popularity)
        VALUES (1612018, 'movie', 7.6, 53.694)
      `);

      expect(await refreshTmdbColumns(pool)).toBe(1);

      const { rows } = await pool.query('SELECT vote_average, popularity FROM requests');
      expect(Number(rows[0].vote_average)).toBeCloseTo(7.6);
      expect(Number(rows[0].popularity)).toBeCloseTo(53.694);
    });

    it('never overwrites a real rating with a cached 0', async () => {
      // A cache entry written before release reports 0. Copying that over a
      // real rating would recreate the very bug this service repairs.
      await pool.query(`
        INSERT INTO requests (tmdb_id, title, vote_average) VALUES (550, 'Fight Club', 8.4)
      `);
      await pool.query(`
        INSERT INTO tmdb_cache (tmdb_id, media_type, vote_average) VALUES (550, 'movie', 0)
      `);

      expect(await refreshTmdbColumns(pool)).toBe(0);

      const { rows } = await pool.query('SELECT vote_average FROM requests');
      expect(Number(rows[0].vote_average)).toBeCloseTo(8.4);
    });

    it('is a no-op once converged, so it is safe on a short interval', async () => {
      await pool.query(`
        INSERT INTO requests (tmdb_id, title, vote_average) VALUES (550, 'Fight Club', 0)
      `);
      await pool.query(`
        INSERT INTO tmdb_cache (tmdb_id, media_type, vote_average) VALUES (550, 'movie', 8.4)
      `);

      expect(await refreshTmdbColumns(pool)).toBe(1);
      expect(await refreshTmdbColumns(pool)).toBe(0);
    });

    it('converges even when the cached rating has more precision than the column', async () => {
      // requests.vote_average is NUMERIC(3,1); tmdb_cache.vote_average is
      // NUMERIC(4,2). Writing 7.23 stores 7.2, so comparing the stored value
      // against the raw cache value leaves the row permanently "different" and
      // it is rewritten on every scheduler tick, forever. ~72% of cached ratings
      // carry a hundredths digit, so this is the common case, not an edge one.
      // A single-decimal fixture (8.4 above) cannot catch it.
      await pool.query(`
        INSERT INTO requests (tmdb_id, title, vote_average) VALUES (550, 'Fight Club', 0)
      `);
      await pool.query(`
        INSERT INTO tmdb_cache (tmdb_id, media_type, vote_average) VALUES (550, 'movie', 7.23)
      `);

      expect(await refreshTmdbColumns(pool)).toBe(1);
      expect(await refreshTmdbColumns(pool)).toBe(0);
      expect(await refreshTmdbColumns(pool)).toBe(0);

      const { rows } = await pool.query('SELECT vote_average FROM requests');
      expect(Number(rows[0].vote_average)).toBeCloseTo(7.2);
    });

    it('does not rewrite a row whose cached rating rounds to the stored value', async () => {
      // 8.44 rounds to 8.4, which is already stored — there is nothing to do.
      await pool.query(`
        INSERT INTO requests (tmdb_id, title, vote_average) VALUES (550, 'Fight Club', 8.4)
      `);
      await pool.query(`
        INSERT INTO tmdb_cache (tmdb_id, media_type, vote_average) VALUES (550, 'movie', 8.44)
      `);

      expect(await refreshTmdbColumns(pool)).toBe(0);
    });

    it('corrects a drifted release date', async () => {
      await pool.query(`
        INSERT INTO requests (tmdb_id, title, release_date)
        VALUES (980431, 'Avatar: Aang', DATE '2026-10-09')
      `);
      await pool.query(`
        INSERT INTO tmdb_cache (tmdb_id, media_type, release_date)
        VALUES (980431, 'movie', DATE '2026-07-24')
      `);

      expect(await refreshTmdbColumns(pool)).toBe(1);

      const { rows } = await pool.query(
        `SELECT to_char(release_date, 'YYYY-MM-DD') AS d FROM requests`
      );
      expect(rows[0].d).toBe('2026-07-24');
    });

    it('leaves TV episode rows alone', async () => {
      await pool.query(`
        INSERT INTO requests (tmdb_id, title, content_type, season_number, vote_average)
        VALUES (278624, 'Lucky - S1E3', 'episode', 1, 0)
      `);
      await pool.query(`
        INSERT INTO tmdb_cache (tmdb_id, media_type, vote_average) VALUES (278624, 'movie', 8.1)
      `);

      expect(await refreshTmdbColumns(pool)).toBe(0);
    });
  });

  describe('refreshRottenTomatoesColumns', () => {
    const insertRequest = () =>
      pool.query(`
        INSERT INTO requests (tmdb_id, title, imdb_id) VALUES (2028, 'Say Anything...', 'tt0098258')
      `);

    it('fills in a score that was NULL at request time', async () => {
      await insertRequest();
      await pool.query(`
        INSERT INTO api_response_cache (cache_key, cache_type, response_data)
        VALUES ('rotten_tomatoes_tt0098258', 'rotten_tomatoes', '{"critics_score": 98}'::jsonb)
      `);

      expect(await refreshRottenTomatoesColumns(pool)).toBe(1);

      const { rows } = await pool.query('SELECT rotten_tomatoes_critics FROM requests');
      expect(rows[0].rotten_tomatoes_critics).toBe(98);
    });

    it('ignores a failed-lookup marker rather than treating it as data', async () => {
      await insertRequest();
      await pool.query(`
        INSERT INTO api_response_cache (cache_key, cache_type, response_data)
        VALUES ('rotten_tomatoes_tt0098258', 'rotten_tomatoes', '{"__lookupFailed": true}'::jsonb)
      `);

      expect(await refreshRottenTomatoesColumns(pool)).toBe(0);

      const { rows } = await pool.query('SELECT rotten_tomatoes_critics FROM requests');
      expect(rows[0].rotten_tomatoes_critics).toBeNull();
    });

    it('ignores a genuine-absence null entry', async () => {
      await insertRequest();
      await pool.query(`
        INSERT INTO api_response_cache (cache_key, cache_type, response_data)
        VALUES ('rotten_tomatoes_tt0098258', 'rotten_tomatoes', 'null'::jsonb)
      `);

      expect(await refreshRottenTomatoesColumns(pool)).toBe(0);
    });

    it('skips a malformed score instead of aborting the whole statement', async () => {
      // Postgres has no try-cast: a bare ::int on a non-numeric value would abort
      // the UPDATE, and the caller swallows the error — so one bad row would
      // silently disable the RT refresh forever.
      await pool.query(`
        INSERT INTO requests (tmdb_id, title, imdb_id) VALUES (1, 'Bad', 'tt1111111');
        INSERT INTO requests (tmdb_id, title, imdb_id) VALUES (2, 'Good', 'tt2222222');
      `);
      await pool.query(`
        INSERT INTO api_response_cache (cache_key, cache_type, response_data) VALUES
          ('rotten_tomatoes_tt1111111', 'rotten_tomatoes', '{"critics_score": "N/A"}'::jsonb),
          ('rotten_tomatoes_tt2222222', 'rotten_tomatoes', '{"critics_score": 77}'::jsonb)
      `);

      // The good row still updates; the malformed one is simply skipped.
      expect(await refreshRottenTomatoesColumns(pool)).toBe(1);

      const { rows } = await pool.query(
        'SELECT title, rotten_tomatoes_critics FROM requests ORDER BY title'
      );
      expect(rows).toEqual([
        { title: 'Bad', rotten_tomatoes_critics: null },
        { title: 'Good', rotten_tomatoes_critics: 77 },
      ]);
    });

    it('does not match rows with a null or empty imdb_id', async () => {
      // Without the guard, 'rotten_tomatoes_' || NULL is NULL (no match), but an
      // empty string would build a real key and could collide.
      await pool.query(`
        INSERT INTO requests (tmdb_id, title, imdb_id) VALUES (1, 'No IMDb', '');
        INSERT INTO requests (tmdb_id, title, imdb_id) VALUES (2, 'Null IMDb', NULL);
      `);
      await pool.query(`
        INSERT INTO api_response_cache (cache_key, cache_type, response_data)
        VALUES ('rotten_tomatoes_', 'rotten_tomatoes', '{"critics_score": 50}'::jsonb)
      `);

      expect(await refreshRottenTomatoesColumns(pool)).toBe(0);
    });
  });

  it('refreshRequestMetadata reports both counts', async () => {
    await pool.query(`
      INSERT INTO requests (tmdb_id, title, imdb_id, vote_average)
      VALUES (2028, 'Say Anything...', 'tt0098258', 0)
    `);
    await pool.query(`
      INSERT INTO tmdb_cache (tmdb_id, media_type, vote_average) VALUES (2028, 'movie', 7.0)
    `);
    await pool.query(`
      INSERT INTO api_response_cache (cache_key, cache_type, response_data)
      VALUES ('rotten_tomatoes_tt0098258', 'rotten_tomatoes', '{"critics_score": 98}'::jsonb)
    `);

    await expect(refreshRequestMetadata(pool)).resolves.toEqual({
      tmdbRowsUpdated: 1,
      rottenTomatoesRowsUpdated: 1,
    });
  });
});
