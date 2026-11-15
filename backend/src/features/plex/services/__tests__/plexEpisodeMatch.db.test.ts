/**
 * Episode-to-Plex matching against real Postgres: the rule is SQL, so assert
 * it as SQL, through both the per-request lookup and the bulk reconciler.
 * See the TESTING section of backend/src/CLAUDE.md for why the schema is
 * pinned on the pool and `public` is left off the path.
 */
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(), serviceDebug: jest.fn() }),
}));

import { Pool, PoolConfig } from 'pg';
import { resolveEpisodeAvailabilityByTmdbId } from '../plexEpisodeSyncLookup';
import { reconcileEpisodeRequestsForShow } from '../../../webhooks/services/tvRequestReconciler';

const TEST_SCHEMA = `test_plex_episode_match_${Date.now()}`;

const resolvedPgConfig: PoolConfig | null = process.env.TEST_PG_CONFIG
  ? (JSON.parse(process.env.TEST_PG_CONFIG) as PoolConfig)
  : null;

const describeWithDb = resolvedPgConfig ? describe : describe.skip;

// Frieren on TMDB is one 28-episode season; Plex (TVDB numbering here) agrees
// for season 1. "Split" is an anime TMDB numbers as S1E1-6 and Plex as two
// seasons of three. "Double" has two episodes on the same day.
const FRIEREN = 209867;
const SPLIT = 5000;
const DOUBLE = 6000;

describeWithDb('Plex episode matching (real Postgres)', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({
      ...(resolvedPgConfig as PoolConfig),
      connectionTimeoutMillis: 2_000,
      options: `-c search_path=${TEST_SCHEMA}`,
    });
    const s = TEST_SCHEMA;
    await pool.query(`CREATE SCHEMA ${s}`);
    await pool.query(`
      CREATE TABLE ${s}.plex_tv_shows (plex_rating_key VARCHAR(50) PRIMARY KEY, tmdb_id INTEGER, is_active BOOLEAN DEFAULT true);
      CREATE TABLE ${s}.plex_tv_episodes (
        plex_rating_key VARCHAR(50) PRIMARY KEY, show_rating_key VARCHAR(50) NOT NULL,
        season_number INTEGER NOT NULL, episode_number INTEGER NOT NULL,
        air_date DATE, is_active BOOLEAN DEFAULT true
      );
      CREATE TABLE ${s}.tv_shows (id INTEGER PRIMARY KEY, tmdb_id INTEGER, show_title TEXT);
      CREATE TABLE ${s}.requests (
        id INTEGER PRIMARY KEY, title TEXT, status VARCHAR(50), tmdb_id INTEGER, content_type VARCHAR(20),
        user_id INTEGER, show_id INTEGER, season_number INTEGER, episode_number INTEGER,
        episode_air_date DATE, plex_available BOOLEAN, archived_at TIMESTAMP
      );
    `);
    await pool.query(`
      INSERT INTO ${s}.plex_tv_shows VALUES ('show-f', ${FRIEREN}, true), ('show-s', ${SPLIT}, true), ('show-d', ${DOUBLE}, true);
      INSERT INTO ${s}.plex_tv_episodes VALUES
        ('f-1-1', 'show-f', 1, 1, '2023-09-29', true),
        ('s-1-1', 'show-s', 1, 1, '2020-01-01', true),
        ('s-1-2', 'show-s', 1, 2, '2020-01-08', true),
        ('s-1-3', 'show-s', 1, 3, '2020-01-15', true),
        ('s-2-1', 'show-s', 2, 1, '2020-01-22', true),
        ('s-2-2', 'show-s', 2, 2, '2020-01-29', true),
        ('s-old', 'show-s', 2, 3, '2020-02-05', false),
        ('d-1-1', 'show-d', 1, 1, '2021-05-01', true),
        ('d-1-3', 'show-d', 1, 3, '2021-05-01', true),
        ('legacy', 'show-d', 2, 1, NULL, true);
      INSERT INTO ${s}.tv_shows VALUES (1, ${FRIEREN}, 'Frieren'), (2, ${SPLIT}, 'Split'), (3, ${DOUBLE}, 'Double');
      INSERT INTO ${s}.requests VALUES
        (11, 'Frieren - S01E01', 'wanted', ${FRIEREN}, 'episode', 1, 1, 1, 1, '2023-09-29', NULL, NULL),
        (21, 'Split - S01E05', 'acquiring', ${SPLIT}, 'episode', 1, 2, 1, 5, '2020-01-29', NULL, NULL),
        (22, 'Split - S01E06', 'wanted', ${SPLIT}, 'episode', 1, 2, 1, 6, '2020-02-05', NULL, NULL),
        (23, 'Split - S01E02', 'wanted', ${SPLIT}, 'episode', 1, 2, 1, 2, NULL, NULL, NULL),
        (31, 'Double - S01E02', 'wanted', ${DOUBLE}, 'episode', 1, 3, 1, 2, '2021-05-01', NULL, NULL);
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

  describe('resolveEpisodeAvailabilityByTmdbId', () => {
    it('matches by number when Plex and TMDB agree', async () => {
      await expect(resolveEpisodeAvailabilityByTmdbId(pool, FRIEREN, 1, 1, '2023-09-29'))
        .resolves.toMatchObject({ isAvailable: true, ratingKey: 'f-1-1', libraryKey: 'show-f' });
    });

    it('finds a renumbered episode by air date (TMDB S1E5 is Plex S2E2)', async () => {
      await expect(resolveEpisodeAvailabilityByTmdbId(pool, SPLIT, 1, 5, '2020-01-29'))
        .resolves.toMatchObject({ isAvailable: true, ratingKey: 's-2-2' });
    });

    it('accepts the pg Date a DATE column arrives as', async () => {
      await expect(resolveEpisodeAvailabilityByTmdbId(pool, SPLIT, 1, 5, new Date(2020, 0, 29)))
        .resolves.toMatchObject({ isAvailable: true, ratingKey: 's-2-2' });
    });

    it('prefers the air date over a number that points at a different episode', async () => {
      // TMDB S1E2 aired 2020-01-22, which Plex has as S2E1; Plex's S1E2 is another episode.
      await expect(resolveEpisodeAvailabilityByTmdbId(pool, SPLIT, 1, 2, '2020-01-22'))
        .resolves.toMatchObject({ isAvailable: true, ratingKey: 's-2-1' });
    });

    it('ignores inactive Plex rows, so a removed episode is an authoritative miss', async () => {
      await expect(resolveEpisodeAvailabilityByTmdbId(pool, SPLIT, 1, 6, '2020-02-05'))
        .resolves.toEqual({ isAvailable: false, probeFailed: false });
    });

    it('never matches by a date two episodes share', async () => {
      await expect(resolveEpisodeAvailabilityByTmdbId(pool, DOUBLE, 1, 2, '2021-05-01'))
        .resolves.toEqual({ isAvailable: false, probeFailed: false });
    });

    it('still matches by number without an air date on either side', async () => {
      await expect(resolveEpisodeAvailabilityByTmdbId(pool, SPLIT, 1, 2))
        .resolves.toMatchObject({ isAvailable: true, ratingKey: 's-1-2' });
      await expect(resolveEpisodeAvailabilityByTmdbId(pool, DOUBLE, 2, 1, '2021-06-01'))
        .resolves.toMatchObject({ isAvailable: true, ratingKey: 'legacy' });
    });
  });

  describe('reconcileEpisodeRequestsForShow', () => {
    const flipped = async (showTmdbId: number) => {
      const updateRequestToAvailable = jest.fn().mockResolvedValue(undefined);
      await reconcileEpisodeRequestsForShow(pool, { updateRequestToAvailable }, showTmdbId, ['wanted', 'acquiring'], 'test');
      return updateRequestToAvailable.mock.calls.map(([request, , keys]) => [request.id, keys.plexMovieKey]);
    };

    it('flips renumbered episodes by air date and agreeing ones by number', async () => {
      // 21 by date (Plex S2E2), 23 by number (no date); 22's Plex episode is inactive.
      expect(await flipped(SPLIT)).toEqual([['21', 's-2-2'], ['23', 's-1-2']]);
      expect(await flipped(FRIEREN)).toEqual([['11', 'f-1-1']]);
    });

    it('leaves a request whose air date two Plex episodes share', async () => {
      expect(await flipped(DOUBLE)).toEqual([]);
    });
  });
});
