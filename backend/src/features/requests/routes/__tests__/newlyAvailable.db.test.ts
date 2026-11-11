/// <reference types="jest" />

/**
 * Real-Postgres regression test for GET /api/movie-requests/newly-available.
 *
 * The sibling `newlyAvailable.test.ts` mocks `pool.query`, so it never exercises
 * the SQL itself. That masked a `UNION types integer and text cannot be matched`
 * parse error that made the endpoint return 500 in production. This suite runs
 * the real query against a live Postgres so that class of bug fails in CI
 * instead of on prod.
 *
 * Requires a reachable Postgres, resolved once per run by `jest.globalSetup.js`
 * and handed over as TEST_PG_CONFIG. In CI that's the postgres:15 service the
 * `backend-test` job provisions; locally it's the docker-compose.local stack
 * (role `plex_user`, database `plex_requests`). When nothing is reachable the
 * global setup fails the run in CI and skips this suite locally — see that file
 * for why the choice can't be made from configuration alone.
 */

import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import { Pool, PoolConfig } from 'pg';

const TEST_SCHEMA = `test_newly_available_${Date.now()}`;

const resolvedPgConfig: PoolConfig | null = process.env.TEST_PG_CONFIG
  ? (JSON.parse(process.env.TEST_PG_CONFIG) as PoolConfig)
  : null;

// Skipped rather than failed when there is no database: the global setup has
// already printed how to start one, and in CI it would have thrown instead.
const describeWithDb = resolvedPgConfig ? describe : describe.skip;

// Pin the test schema on the *pool*, never with a one-off `SET search_path`.
// `SET` is session-scoped, so it applies only to whichever pooled connection
// happened to run it. The moment that connection is recycled (pg's default
// idleTimeoutMillis is 10s) or a second one is opened, the handler's unqualified
// table names (`FROM requests`) resolve against the fresh connection's default
// path instead. That is not hypothetical: locally the global setup resolves to
// the docker-compose dev database, where `public.requests`, `users`, `tv_shows`
// and `request_follows` all exist and are full of real rows, so a drifted
// connection silently reads live data and the assertions below start depending
// on the developer's own request history. `options` is sent on every connection
// the pool opens, so it cannot drift — and it survives both config shapes the
// global setup publishes (discrete params and `connectionString`).
//
// `public` is deliberately absent from the path: a table this suite forgot to
// create must fail loudly and identically in both environments, rather than
// resolving to a real dev-database table locally while erroring in CI (whose
// `public` is an empty, unmigrated test_db).
const SEARCH_PATH_OPTION = `-c search_path=${TEST_SCHEMA}`;

describeWithDb('GET /api/movie-requests/newly-available (real Postgres)', () => {
  let pool: Pool;
  let app: express.Express;

  beforeAll(async () => {
    pool = new Pool({
      ...(resolvedPgConfig as PoolConfig),
      connectionTimeoutMillis: 2_000,
      options: SEARCH_PATH_OPTION,
    });

    // No `SET search_path` here — it is pinned per-connection above. A path
    // naming a not-yet-created schema is ignored by Postgres, so pinning it
    // before this CREATE is safe.
    await pool.query(`CREATE SCHEMA ${TEST_SCHEMA}`);

    // Column types must match production — the original bug was an
    // integer/text mismatch across a UNION ALL, only tripped when the real
    // column types differ.
    await pool.query(`
      CREATE TABLE ${TEST_SCHEMA}.users (
        id integer PRIMARY KEY,
        last_availability_seen_at timestamptz
      );
      CREATE TABLE ${TEST_SCHEMA}.tv_shows (
        id            text PRIMARY KEY,
        tmdb_id       integer NOT NULL,
        show_title    text NOT NULL,
        show_overview text,
        poster_path   text,
        backdrop_path text,
        first_air_date date
      );
      CREATE TABLE ${TEST_SCHEMA}.requests (
        id            serial PRIMARY KEY,
        user_id       integer NOT NULL,
        tmdb_id       integer NOT NULL,
        title         text NOT NULL,
        overview      text,
        poster_path   text,
        backdrop_path text,
        year          integer,
        status        text NOT NULL,
        content_type  text,
        show_id       text REFERENCES ${TEST_SCHEMA}.tv_shows(id),
        requested_at  timestamp DEFAULT now(),
        available_at  timestamptz
      );
      CREATE TABLE ${TEST_SCHEMA}.request_follows (
        id                    serial PRIMARY KEY,
        follower_user_id      integer NOT NULL REFERENCES ${TEST_SCHEMA}.users(id) ON DELETE CASCADE,
        content_type          varchar(16) NOT NULL,
        media_id              integer NOT NULL,
        available_notified_at timestamptz,
        acknowledged_at       timestamptz,
        created_at            timestamptz NOT NULL DEFAULT now(),
        UNIQUE (follower_user_id, content_type, media_id)
      );
    `);

    await pool.query(`
      INSERT INTO ${TEST_SCHEMA}.users (id, last_availability_seen_at) VALUES (42, NULL);

      INSERT INTO ${TEST_SCHEMA}.tv_shows
        (id, tmdb_id, show_title, show_overview, poster_path, backdrop_path, first_air_date)
      VALUES
        ('tvshow-1', 1399, 'Game of Thrones', 'Dragons', '/got.jpg', '/got-bg.jpg', '2011-04-17');

      INSERT INTO ${TEST_SCHEMA}.requests
        (user_id, tmdb_id, title, overview, poster_path, backdrop_path, year, status, content_type, available_at)
      VALUES
        (42, 550, 'Fight Club', 'A movie', '/fc.jpg', '/fc-bg.jpg', 1999, 'available', 'movie', now());

      INSERT INTO ${TEST_SCHEMA}.requests
        (user_id, tmdb_id, title, status, content_type, show_id, available_at)
      VALUES
        (42, 1399, 'GoT S1E1', 'available', 'episode', 'tvshow-1', now() - interval '1 minute');

      -- Request with NULL available_at — should only surface in preview mode.
      INSERT INTO ${TEST_SCHEMA}.requests
        (user_id, tmdb_id, title, overview, poster_path, backdrop_path, year, status, content_type)
      VALUES
        (42, 603, 'The Matrix', 'redpill', '/m.jpg', '/m-bg.jpg', 1999, 'available', 'movie');
    `);

    // Re-wire db module to the schema-scoped pool, then require the router.
    jest.resetModules();
    jest.doMock('../../../../shared/database/db', () => ({ pool }));
    jest.doMock('../../../../shared/middleware/auth', () => ({
      __esModule: true,
      authenticateToken: (req: Request & { user?: unknown }, _res: Response, next: NextFunction) => {
        req.user = { id: 42, username: 'alice', isAdmin: false };
        next();
      },
      requireAdmin: (_req: Request, _res: Response, next: NextFunction) => next(),
    }));
    jest.doMock('../../../../utils/logger', () => ({
      createServiceLogger: () => ({
        error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
        status: jest.fn(), success: jest.fn(), batch: jest.fn(),
      }),
    }));
    jest.doMock('../../../external-services/services/putioService', () => ({
      __esModule: true, default: {},
      PutioTransferAlreadyExistsError: class extends Error {},
    }));
    jest.doMock('../../../admin/services/settingsService', () => ({
      __esModule: true, default: { getSetting: jest.fn(), getAllSettings: jest.fn() },
    }));
    jest.doMock('../../../admin/services/emailService', () => ({ __esModule: true, default: {} }));
    jest.doMock('../../../external-services/services/pushNotificationService', () => ({
      __esModule: true, default: {},
    }));
    jest.doMock('../../services/availabilityService', () => ({
      __esModule: true, getAvailabilityService: () => ({}),
    }));
    jest.doMock('../../../admin/services/auditLogService', () => ({ __esModule: true, default: {} }));
    jest.doMock('../../../../shared/services/sseManager', () => ({
      __esModule: true, sseManager: { broadcast: jest.fn() },
    }));
    jest.doMock('../../../external-services/services/fanartService', () => ({
      __esModule: true, default: {},
    }));

    const routerModule = require('../requests');
    const router = routerModule.default || routerModule;

    app = express();
    app.use(express.json());
    app.use('/api/movie-requests', router);
  });

  afterAll(async () => {
    if (!pool) return;
    try {
      await pool.query(`DROP SCHEMA IF EXISTS ${TEST_SCHEMA} CASCADE`);
    } finally {
      await pool.end();
    }
  });

  it('returns both movies and TV rows without hitting the UNION type mismatch', async () => {
    const res = await request(app).get('/api/movie-requests/newly-available');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);

    const mediaTypes = new Set(res.body.map((r: { mediaType: string }) => r.mediaType));
    expect(mediaTypes.has('movie')).toBe(true);
    expect(mediaTypes.has('tv')).toBe(true);
  });

  it('returns string ids so the response matches AvailableTitle.id', async () => {
    const res = await request(app).get('/api/movie-requests/newly-available');
    expect(res.status).toBe(200);
    for (const row of res.body) {
      expect(typeof row.id).toBe('string');
    }
  });

  it('preview=1 surfaces rows with NULL available_at and caps at 3', async () => {
    const res = await request(app).get('/api/movie-requests/newly-available?preview=1');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeLessThanOrEqual(3);

    const titles = res.body.map((r: { title: string }) => r.title);
    expect(titles).toEqual(expect.arrayContaining(['The Matrix']));
  });

  // Exercises the followed-titles branch against real Postgres: a movie the
  // caller follows (but does not own) that is available, notified, and
  // unacknowledged must surface. Inserting into ${TEST_SCHEMA}.request_follows
  // also proves the handler resolves request_follows from the test schema
  // (not a leaked public table), which is what fails in a clean CI database.
  it('surfaces a followed movie the caller does not own', async () => {
    await pool.query(`
      INSERT INTO ${TEST_SCHEMA}.requests
        (user_id, tmdb_id, title, overview, poster_path, backdrop_path, year, status, content_type, available_at)
      VALUES
        (99, 680, 'Pulp Fiction', 'A followed movie', '/pf.jpg', '/pf-bg.jpg', 1994, 'available', 'movie', now());
      INSERT INTO ${TEST_SCHEMA}.request_follows
        (follower_user_id, content_type, media_id, available_notified_at, acknowledged_at)
      VALUES
        (42, 'movie', 680, now(), NULL);
    `);

    try {
      const res = await request(app).get('/api/movie-requests/newly-available');
      expect(res.status).toBe(200);
      const followed = res.body.find((r: { tmdbId: number }) => r.tmdbId === 680);
      expect(followed).toBeDefined();
      expect(followed.mediaType).toBe('movie');
      expect(typeof followed.id).toBe('string');
      expect(followed.id).toMatch(/^follow-/);
    } finally {
      await pool.query(`
        DELETE FROM ${TEST_SCHEMA}.request_follows WHERE media_id = 680;
        DELETE FROM ${TEST_SCHEMA}.requests WHERE tmdb_id = 680;
      `);
    }
  });
});
