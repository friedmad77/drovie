/**
 * plexMismatchJoinSql against real Postgres: the rule is SQL, so assert it as
 * SQL. See the TESTING section of backend/src/CLAUDE.md for why the schema is
 * pinned on the pool and `public` is left off the path.
 *
 * Fixture is the Runner incident (Nov 2026): request "Runner" (2026, TMDB
 * 1377237) landed on Plex identified as "The Runner" (2026, TMDB 1386315).
 */
import { Pool, PoolConfig } from 'pg';
import { plexMismatchJoinSql, toPlexMismatch } from '../plexMismatch';

const TEST_SCHEMA = `test_plex_mismatch_${Date.now()}`;

const resolvedPgConfig: PoolConfig | null = process.env.TEST_PG_CONFIG
  ? (JSON.parse(process.env.TEST_PG_CONFIG) as PoolConfig)
  : null;

const describeWithDb = resolvedPgConfig ? describe : describe.skip;

describe('toPlexMismatch', () => {
  it('maps the joined columns', () => {
    expect(toPlexMismatch({ mismatch_title: 'The Runner', mismatch_year: 2026, mismatch_tmdb_id: 1386315 }))
      .toEqual({ title: 'The Runner', year: 2026, tmdbId: 1386315 });
  });

  it('returns null when nothing matched', () => {
    expect(toPlexMismatch({ mismatch_title: null, mismatch_year: null, mismatch_tmdb_id: null })).toBeNull();
  });
});

describeWithDb('plexMismatchJoinSql (real Postgres)', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({
      ...(resolvedPgConfig as PoolConfig),
      connectionTimeoutMillis: 2_000,
      options: `-c search_path=${TEST_SCHEMA}`,
    });
    await pool.query(`CREATE SCHEMA ${TEST_SCHEMA}`);
    // Types match production: both timestamps are NAIVE.
    await pool.query(`
      CREATE TABLE ${TEST_SCHEMA}.requests (
        id INTEGER PRIMARY KEY,
        title VARCHAR(500),
        year INTEGER,
        tmdb_id INTEGER,
        content_type VARCHAR(20),
        status VARCHAR(50),
        plex_available BOOLEAN,
        putio_transfer_completed_at TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE ${TEST_SCHEMA}.plex_movies (
        id SERIAL PRIMARY KEY,
        title VARCHAR(500) NOT NULL,
        year INTEGER,
        tmdb_id INTEGER,
        is_active BOOLEAN DEFAULT true,
        added_at TIMESTAMP,
        created_at TIMESTAMP
      )
    `);
    const C = `(LOCALTIMESTAMP - INTERVAL '1 hour')`;
    await pool.query(`
      INSERT INTO ${TEST_SCHEMA}.plex_movies (title, year, tmdb_id, is_active, added_at, created_at) VALUES
        ('The Runner',        2026, 1386315, true,  ${C} + INTERVAL '20 minutes', ${C} + INTERVAL '24 minutes'),
        ('Runner: Redux',     2026, 2,       true,  ${C} + INTERVAL '5 minutes',  ${C} + INTERVAL '6 minutes'),
        ('Gone Runner',       2026, 3,       false, ${C} + INTERVAL '5 minutes',  ${C} + INTERVAL '6 minutes'),
        ('Unrelated Film',    2026, 4,       true,  ${C} + INTERVAL '5 minutes',  ${C} + INTERVAL '6 minutes'),
        ('Early Bird',        2026, 5,       true,  ${C} - INTERVAL '6 minutes',  ${C} - INTERVAL '5 minutes'),
        -- sync fallback stored a correct match with no TMDB id: not evidence of a wrong match
        ('Nameless',          2026, NULL,    true,  ${C} + INTERVAL '5 minutes',  ${C} + INTERVAL '6 minutes'),
        -- added_at is Node's wall clock (here New York, 5h behind the DB); created_at is the DB's
        ('Skewed Clock',      2026, 6,       true,  ${C} - INTERVAL '5 hours',    ${C} + INTERVAL '15 minutes'),
        -- in the library for days; added_at ahead only because Node's clock is east of the DB's
        ('Old Classic',       2026, 7,       true,  ${C} + INTERVAL '20 minutes', ${C} - INTERVAL '2 days')
    `);
    await pool.query(`
      INSERT INTO ${TEST_SCHEMA}.requests
        (id, title, year, tmdb_id, content_type, status, plex_available, putio_transfer_completed_at) VALUES
        (1,  'Runner',            2026, 1377237, 'movie',   'acquiring', false, ${C}),                          -- the incident
        (2,  'The Runner',        2026, 1386315, 'movie',   'acquiring', false, ${C}),                          -- match fixed in Plex
        (3,  'Runner',            2024, 999,     NULL,      'acquiring', NULL,  ${C}),                          -- year off by 2
        (4,  'Runner',            2026, 1377237, 'movie',   'acquiring', false, ${C} + INTERVAL '1 hour'),      -- Plex item predates the download
        (5,  'Runner',            2026, 1377237, 'movie',   'wanted',    false, ${C}),                          -- not in flight
        (6,  'Runner',            2026, 1377237, 'episode', 'acquiring', false, ${C}),                          -- TV is out of scope
        (7,  'Something Else',    2026, 7,       'movie',   'acquiring', false, ${C}),                          -- no similar title
        (8,  'The Runner: Redux', 2026, 1,       'movie',   'acquiring', false, ${C}),                          -- leading article on the request side
        (9,  'Runner',            2026, 1377237, 'movie',   'available', true,  ${C}),                          -- already on Plex
        (10, 'Gone Runner',       2026, 10,      'movie',   'acquiring', false, ${C}),                          -- only an inactive Plex row
        (11, 'Runner',            2026, 1377237, 'movie',   'available', NULL,  ${C}),                          -- flipped by the valve, never confirmed
        (12, 'Runner',            2026, 1377237, 'movie',   'acquiring', false, NULL),                          -- put.io not finished
        (13, 'Early Bird',        2026, 13,      'movie',   'acquiring', false, ${C}),                          -- within the 10-minute slack
        (14, 'Runner',            NULL, 1377237, 'movie',   'acquiring', false, ${C}),                          -- no year on the request
        (15, 'Nameless',          2026, 15,      'movie',   'acquiring', false, ${C}),                          -- Plex row has no TMDB id
        (16, 'Skewed Clock',      2026, 16,      'movie',   'acquiring', false, ${C}),                          -- app and DB clocks differ
        (17, 'Old Classic',       2026, 17,      'movie',   'acquiring', false, ${C})                           -- old library item
    `);
  });

  afterAll(async () => {
    if (!pool) return;
    try {
      await pool.query(`DROP SCHEMA IF EXISTS ${TEST_SCHEMA} CASCADE`);
    } finally {
      await pool.end();
    }
  });

  it('flags exactly the downloads Plex indexed as a different movie', async () => {
    const { rows } = await pool.query(
      `SELECT r.id, pmm.mismatch_title, pmm.mismatch_year, pmm.mismatch_tmdb_id
         FROM requests r ${plexMismatchJoinSql('r', 'pmm')}
        ORDER BY r.id`
    );
    const flagged = Object.fromEntries(rows.map(r => [r.id, toPlexMismatch(r)]));

    expect(rows).toHaveLength(17);
    expect(flagged[1]).toEqual({ title: 'The Runner', year: 2026, tmdbId: 1386315 });
    expect(flagged[8]).toEqual({ title: 'Runner: Redux', year: 2026, tmdbId: 2 });
    expect(flagged[11]).toEqual({ title: 'The Runner', year: 2026, tmdbId: 1386315 });
    expect(flagged[13]).toEqual({ title: 'Early Bird', year: 2026, tmdbId: 5 });
    expect(flagged[16]).toEqual({ title: 'Skewed Clock', year: 2026, tmdbId: 6 });
    for (const id of [2, 3, 4, 5, 6, 7, 9, 10, 12, 14, 15, 17]) {
      expect({ id, match: flagged[id] }).toEqual({ id, match: null });
    }
  });
});
