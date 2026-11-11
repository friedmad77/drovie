/**
 * plexMissingSql against real Postgres: the rule is SQL, so assert it as SQL.
 * See the TESTING section of backend/src/CLAUDE.md for why the schema is
 * pinned on the pool and `public` is left off the path.
 */
import { Pool, PoolConfig } from 'pg';
import { plexMissingSql } from '../plexMissing';

const TEST_SCHEMA = `test_plex_missing_${Date.now()}`;

const resolvedPgConfig: PoolConfig | null = process.env.TEST_PG_CONFIG
  ? (JSON.parse(process.env.TEST_PG_CONFIG) as PoolConfig)
  : null;

const describeWithDb = resolvedPgConfig ? describe : describe.skip;

describeWithDb('plexMissingSql (real Postgres)', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({
      ...(resolvedPgConfig as PoolConfig),
      connectionTimeoutMillis: 2_000,
      options: `-c search_path=${TEST_SCHEMA}`,
    });
    await pool.query(`CREATE SCHEMA ${TEST_SCHEMA}`);
    // Types match production: putio_transfer_completed_at is a NAIVE timestamp.
    await pool.query(`
      CREATE TABLE ${TEST_SCHEMA}.requests (
        id INTEGER PRIMARY KEY,
        status VARCHAR(50),
        plex_available BOOLEAN,
        putio_transfer_completed_at TIMESTAMP
      )
    `);
    await pool.query(`
      INSERT INTO ${TEST_SCHEMA}.requests (id, status, plex_available, putio_transfer_completed_at) VALUES
        (1, 'acquiring', NULL,  LOCALTIMESTAMP - INTERVAL '3 hours'),  -- stranded seeding row
        (2, 'acquiring', NULL,  LOCALTIMESTAMP - INTERVAL '1 hour'),   -- still inside the grace period
        (3, 'acquiring', NULL,  NULL),                                 -- put.io not finished
        (4, 'available', false, LOCALTIMESTAMP - INTERVAL '3 hours'),  -- flipped by the valve, never on Plex
        (5, 'available', true,  LOCALTIMESTAMP - INTERVAL '3 hours'),  -- genuinely on Plex
        (6, 'available', NULL,  LOCALTIMESTAMP - INTERVAL '3 hours'),  -- unknown counts as not on Plex
        (7, 'wanted',    NULL,  LOCALTIMESTAMP - INTERVAL '3 hours'),  -- reset/cancelled
        (8, 'approved',  NULL,  LOCALTIMESTAMP - INTERVAL '3 hours')   -- legacy in-flight status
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

  it('flags exactly the finished-but-never-on-Plex rows', async () => {
    const { rows } = await pool.query(
      `SELECT r.id, ${plexMissingSql('r')} AS plex_missing FROM requests r ORDER BY r.id`
    );
    const flagged = rows.filter(row => row.plex_missing === true).map(row => row.id);

    expect(flagged).toEqual([1, 4, 6, 8]);
    // Always a real boolean, never NULL, so the API can pass it straight through.
    expect(rows.every(row => typeof row.plex_missing === 'boolean')).toBe(true);
  });
});
