/**
 * plexMismatchSweep against real Postgres. The once-per-request guarantee is a
 * guarded UPDATE, so it is asserted as SQL, including two sweeps racing.
 * See the TESTING section of backend/src/CLAUDE.md for the pinned search_path.
 */
import { Pool, PoolConfig } from 'pg';

jest.mock('../pushNotificationService', () => ({
  __esModule: true,
  default: { sendAdminPlexMismatchNotification: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));

import pushNotificationService from '../pushNotificationService';
import { plexMismatchSweep } from '../plexMismatchSweep';

const notify = (pushNotificationService as any).sendAdminPlexMismatchNotification as jest.Mock;

const TEST_SCHEMA = `test_plex_mismatch_sweep_${Date.now()}`;

const resolvedPgConfig: PoolConfig | null = process.env.TEST_PG_CONFIG
  ? (JSON.parse(process.env.TEST_PG_CONFIG) as PoolConfig)
  : null;

const describeWithDb = resolvedPgConfig ? describe : describe.skip;

describeWithDb('plexMismatchSweep.runOnce (real Postgres)', () => {
  let pool: Pool;
  const C = `(LOCALTIMESTAMP - INTERVAL '1 hour')`;

  beforeAll(async () => {
    pool = new Pool({
      ...(resolvedPgConfig as PoolConfig),
      connectionTimeoutMillis: 2_000,
      options: `-c search_path=${TEST_SCHEMA}`,
    });
    await pool.query(`CREATE SCHEMA ${TEST_SCHEMA}`);
    await pool.query(`
      CREATE TABLE ${TEST_SCHEMA}.requests (
        id INTEGER PRIMARY KEY,
        title VARCHAR(500),
        year INTEGER,
        tmdb_id INTEGER,
        content_type VARCHAR(20),
        status VARCHAR(50),
        plex_available BOOLEAN,
        putio_transfer_completed_at TIMESTAMP,
        plex_mismatch_notified_at TIMESTAMPTZ
      )
    `);
    await pool.query(`
      CREATE TABLE ${TEST_SCHEMA}.plex_movies (
        id SERIAL PRIMARY KEY, title VARCHAR(500) NOT NULL, year INTEGER,
        tmdb_id INTEGER, is_active BOOLEAN DEFAULT true, added_at TIMESTAMP, created_at TIMESTAMP
      )
    `);
    await pool.query(`
      INSERT INTO ${TEST_SCHEMA}.plex_movies (title, year, tmdb_id, added_at, created_at) VALUES
        ('The Runner', 2026, 1386315, ${C} + INTERVAL '20 minutes', ${C} + INTERVAL '24 minutes'),
        ('Heist',      2026, 50,      ${C} + INTERVAL '20 minutes', ${C} + INTERVAL '24 minutes')
    `);
  });

  beforeEach(async () => {
    notify.mockClear();
    await pool.query(`DELETE FROM ${TEST_SCHEMA}.requests`);
  });

  afterAll(async () => {
    if (!pool) return;
    try {
      await pool.query(`DROP SCHEMA IF EXISTS ${TEST_SCHEMA} CASCADE`);
    } finally {
      await pool.end();
    }
  });

  const insert = (id: number, title: string, tmdbId: number) => pool.query(
    `INSERT INTO ${TEST_SCHEMA}.requests
       (id, title, year, tmdb_id, content_type, status, plex_available, putio_transfer_completed_at)
     VALUES ($1, $2, 2026, $3, 'movie', 'acquiring', false, ${C})`,
    [id, title, tmdbId]
  );

  it('notifies a mismatched request once, naming what Plex matched', async () => {
    await insert(1109, 'Runner', 1377237);

    expect(await plexMismatchSweep.runOnce(pool)).toBe(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({
      requestId: '1109',
      requestTitle: 'Runner',
      requestTmdbId: 1377237,
      match: { title: 'The Runner', year: 2026, tmdbId: 1386315 },
    });

    expect(await plexMismatchSweep.runOnce(pool)).toBe(0);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('notifies exactly once when two sweeps race', async () => {
    await insert(1109, 'Runner', 1377237);

    // Hold the first sweep's claim open so the second one's snapshot still
    // sees the row unstamped and has to wait on its row lock: that wait is the
    // only window where the guard in the UPDATE's own WHERE matters.
    const first = await pool.connect();
    try {
      await first.query('BEGIN');
      const firstCount = await plexMismatchSweep.runOnce(first as unknown as Pool);
      const second = plexMismatchSweep.runOnce(pool);
      await new Promise(resolve => setTimeout(resolve, 200));
      await first.query('COMMIT');

      expect(firstCount + (await second)).toBe(1);
    } finally {
      first.release();
    }
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('leaves a correctly matched request unstamped', async () => {
    await insert(7, 'Heist', 50);

    expect(await plexMismatchSweep.runOnce(pool)).toBe(0);
    const { rows } = await pool.query(`SELECT plex_mismatch_notified_at FROM ${TEST_SCHEMA}.requests WHERE id = 7`);
    expect(rows[0].plex_mismatch_notified_at).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });

  it('keeps going when one notification throws', async () => {
    await insert(1109, 'Runner', 1377237);
    await insert(1110, 'The Runner', 9);
    notify.mockRejectedValueOnce(new Error('push down'));

    expect(await plexMismatchSweep.runOnce(pool)).toBe(2);
    expect(notify).toHaveBeenCalledTimes(2);
  });
});
