/// <reference types="jest" />

import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';

jest.mock('../../../../shared/database/db', () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock('../../../../shared/middleware/auth', () => ({
  __esModule: true,
  authenticateToken: (req: Request & { user?: unknown }, _res: Response, next: NextFunction) => {
    req.user = (globalThis as unknown as { __testUser?: unknown }).__testUser;
    next();
  },
  requireAdmin: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    status: jest.fn(),
    success: jest.fn(),
    batch: jest.fn(),
  }),
}));

jest.mock('../../../external-services/services/putioService', () => ({
  __esModule: true,
  default: {},
  PutioTransferAlreadyExistsError: class PutioTransferAlreadyExistsError extends Error {},
}));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn(), getAllSettings: jest.fn() },
}));
jest.mock('../../../admin/services/emailService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../services/availabilityService', () => ({
  __esModule: true,
  getAvailabilityService: () => ({}),
}));
jest.mock('../../../admin/services/auditLogService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../../shared/services/sseManager', () => ({
  __esModule: true,
  sseManager: { broadcast: jest.fn() },
}));
jest.mock('../../../external-services/services/fanartService', () => ({
  __esModule: true,
  default: {},
}));

const routerModule = require('../requests');
const { pool } = require('../../../../shared/database/db');

const mockQuery = pool.query as jest.Mock;

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/movie-requests', routerModule.default || routerModule);
  return app;
};

describe('newly-available routes', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    (globalThis as unknown as { __testUser?: unknown }).__testUser = {
      id: 42,
      username: 'alice',
      isAdmin: false,
    };
    // Default fallback so tests that only mock the first (owner) query don't
    // break when the handler issues a second (followed-titles) query.
    mockQuery.mockResolvedValue({ rows: [] });
  });

  describe('GET /api/movie-requests/newly-available', () => {
    it('returns 401 when user is not authenticated', async () => {
      (globalThis as unknown as { __testUser?: unknown }).__testUser = undefined;
      const app = buildApp();
      const res = await request(app).get('/api/movie-requests/newly-available');
      expect(res.status).toBe(401);
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('returns movies and deduped TV shows in the AvailableTitle shape', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            id: 'req-movie-1',
            media_type: 'movie',
            tmdb_id: 550,
            title: 'Fight Club',
            overview: 'insomniac',
            poster_path: '/fc-poster.jpg',
            backdrop_path: '/fc-backdrop.jpg',
            year: 1999,
            available_at: new Date('2026-04-21T12:00:00Z'),
          },
          {
            id: 'show-99',
            media_type: 'tv',
            tmdb_id: 1399,
            title: 'Game of Thrones',
            overview: 'seven families',
            poster_path: '/got-poster.jpg',
            backdrop_path: '/got-backdrop.jpg',
            year: 2011,
            available_at: new Date('2026-04-20T12:00:00Z'),
          },
        ],
      });

      const app = buildApp();
      const res = await request(app).get('/api/movie-requests/newly-available');

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
      expect(res.body[0]).toMatchObject({
        id: 'req-movie-1',
        mediaType: 'movie',
        tmdbId: 550,
        title: 'Fight Club',
        posterPath: '/fc-poster.jpg',
        backdropPath: '/fc-backdrop.jpg',
        year: 1999,
      });
      expect(res.body[1]).toMatchObject({
        id: 'show-99',
        mediaType: 'tv',
        tmdbId: 1399,
        title: 'Game of Thrones',
        posterPath: '/got-poster.jpg',
      });
    });

    it('scopes the query to the current user and applies the watermark clause', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });
      const app = buildApp();

      await request(app).get('/api/movie-requests/newly-available');

      expect(mockQuery).toHaveBeenCalledTimes(2);
      const [sql, params] = mockQuery.mock.calls[0];
      expect(sql).toContain("'movie'::text AS media_type");
      expect(sql).toContain("'tv'::text AS media_type");
      expect(sql).toContain('JOIN tv_shows ts ON r.show_id = ts.id');
      expect(sql).toContain("r.content_type = 'episode'");
      expect(sql).toContain('DISTINCT ON (ts.id)');
      expect(sql).toContain("AND r.available_at > COALESCE(u.last_availability_seen_at");
      expect(params).toEqual([42]);
    });

    it('returns an empty array when no requests match', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });
      const app = buildApp();
      const res = await request(app).get('/api/movie-requests/newly-available');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('returns 500 when the database query fails', async () => {
      mockQuery.mockRejectedValueOnce(new Error('db down'));
      const app = buildApp();
      const res = await request(app).get('/api/movie-requests/newly-available');
      expect(res.status).toBe(500);
    });

    it('bypasses the watermark and limits to 3 when preview=1', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });
      const app = buildApp();

      await request(app).get('/api/movie-requests/newly-available?preview=1');

      expect(mockQuery).toHaveBeenCalledTimes(2);
      const [sql, params] = mockQuery.mock.calls[0];
      expect(sql).not.toContain('last_availability_seen_at');
      expect(sql).toContain('LIMIT 3');
      expect(params).toEqual([42]);
    });

    // Rows that transitioned to 'available' via code paths that don't stamp
    // available_at would otherwise silently drop out of preview. We coalesce
    // to requested_at so the "test" experience actually surfaces them.
    it('does not require available_at to be stamped', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });
      const app = buildApp();

      await request(app).get('/api/movie-requests/newly-available?preview=1');

      const [sql] = mockQuery.mock.calls[0];
      expect(sql).not.toContain('r.available_at IS NOT NULL');
      expect(sql).toContain('COALESCE(r.available_at, r.requested_at)');
    });

    it('includes followed titles that became available and are unacknowledged', async () => {
      // The handler runs the owner query, then a followed-titles query.
      mockQuery
        .mockResolvedValueOnce({ rows: [] })                 // owner movie+tv rows
        .mockResolvedValueOnce({                              // followed rows
          rows: [{
            id: 'follow-550', media_type: 'movie', tmdb_id: 550,
            title: 'Fight Club', overview: 'x', poster_path: '/p.jpg',
            backdrop_path: '/b.jpg', year: 1999,
            available_at: new Date('2026-04-21T12:00:00Z'),
          }],
        });

      const res = await request(buildApp()).get('/api/movie-requests/newly-available');
      expect(res.status).toBe(200);
      expect(res.body.some((r: { tmdbId: number }) => r.tmdbId === 550)).toBe(true);
      const followedSql = mockQuery.mock.calls[1][0] as string;
      expect(followedSql).toMatch(/request_follows/i);
      expect(followedSql).toMatch(/acknowledged_at IS NULL/i);
      // Issue 1: GET must gate on available_notified_at IS NOT NULL so the
      // feed only surfaces titles that flipped to available WHILE the user was
      // following — matching exactly what ack clears.
      expect(followedSql).toMatch(/available_notified_at IS NOT NULL/i);
    });

    it('does not dedupe a followed show against an owned movie with the same tmdb id', async () => {
      // Issue 2: TMDB ids are namespaced per media type. movie 550 != tv 550.
      // A followed TV show should NOT be dropped because the user owns a movie
      // that happens to share the same numeric tmdb_id.
      mockQuery
        .mockResolvedValueOnce({
          // Owner query returns one MOVIE row with tmdb_id 550.
          // Column names match the CTE SELECT list (id, media_type, tmdb_id, …).
          rows: [{
            id: 'req-movie-550',
            media_type: 'movie',
            tmdb_id: 550,
            title: 'Fight Club',
            overview: 'insomniac',
            poster_path: '/fc-poster.jpg',
            backdrop_path: '/fc-backdrop.jpg',
            year: 1999,
            available_at: new Date('2026-04-21T12:00:00Z'),
          }],
        })
        .mockResolvedValueOnce({
          // Followed query returns one TV row with tmdb_id 550 (different media type).
          rows: [{
            id: 'follow-show-550',
            media_type: 'tv',
            tmdb_id: 550,
            title: 'Some TV Show',
            overview: 'a series',
            poster_path: '/tv-poster.jpg',
            backdrop_path: '/tv-backdrop.jpg',
            year: 2020,
            available_at: new Date('2026-04-20T12:00:00Z'),
          }],
        });

      const res = await request(buildApp()).get('/api/movie-requests/newly-available');
      expect(res.status).toBe(200);
      // Both should appear — the TV row must NOT be dropped as a dupe of the movie.
      const withId550 = res.body.filter((r: { tmdbId: number }) => r.tmdbId === 550);
      expect(withId550).toHaveLength(2);
      expect(withId550.some((r: { mediaType: string }) => r.mediaType === 'movie')).toBe(true);
      expect(withId550.some((r: { mediaType: string }) => r.mediaType === 'tv')).toBe(true);
    });

    it('dedupes a followed movie when the user already owns it as a movie', async () => {
      // Sanity check: same tmdb_id AND same media_type should still be deduped.
      mockQuery
        .mockResolvedValueOnce({
          rows: [{
            id: 'req-movie-550',
            media_type: 'movie',
            tmdb_id: 550,
            title: 'Fight Club',
            overview: 'insomniac',
            poster_path: '/fc-poster.jpg',
            backdrop_path: '/fc-backdrop.jpg',
            year: 1999,
            available_at: new Date('2026-04-21T12:00:00Z'),
          }],
        })
        .mockResolvedValueOnce({
          rows: [{
            id: 'follow-550',
            media_type: 'movie',
            tmdb_id: 550,
            title: 'Fight Club',
            overview: 'insomniac',
            poster_path: '/fc-poster.jpg',
            backdrop_path: '/fc-backdrop.jpg',
            year: 1999,
            available_at: new Date('2026-04-21T12:00:00Z'),
          }],
        });

      const res = await request(buildApp()).get('/api/movie-requests/newly-available');
      expect(res.status).toBe(200);
      // Only the owned movie row — the followed dupe is dropped.
      const withId550 = res.body.filter((r: { tmdbId: number }) => r.tmdbId === 550);
      expect(withId550).toHaveLength(1);
    });
  });

  describe('POST /api/movie-requests/newly-available/ack', () => {
    it('advances the watermark to NOW() for the current user', async () => {
      const updatedAt = new Date('2026-04-22T00:00:00Z');
      mockQuery.mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ last_availability_seen_at: updatedAt }],
      });

      const app = buildApp();
      const res = await request(app).post('/api/movie-requests/newly-available/ack');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(new Date(res.body.lastAvailabilitySeenAt).toISOString()).toBe(updatedAt.toISOString());
      const [sql, params] = mockQuery.mock.calls[0];
      expect(sql).toMatch(/UPDATE\s+users/);
      expect(sql).toContain('last_availability_seen_at = CURRENT_TIMESTAMP');
      expect(params).toEqual([42]);
    });

    it('returns 401 when unauthenticated', async () => {
      (globalThis as unknown as { __testUser?: unknown }).__testUser = undefined;
      const app = buildApp();
      const res = await request(app).post('/api/movie-requests/newly-available/ack');
      expect(res.status).toBe(401);
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('returns 404 when the user row is missing', async () => {
      mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });
      const app = buildApp();
      const res = await request(app).post('/api/movie-requests/newly-available/ack');
      expect(res.status).toBe(404);
    });

    it('also stamps acknowledged_at on the caller follows', async () => {
      mockQuery
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ last_availability_seen_at: new Date('2026-04-22T00:00:00Z') }] }) // users update
        .mockResolvedValueOnce({ rowCount: 2 }); // request_follows update
      const res = await request(buildApp()).post('/api/movie-requests/newly-available/ack');
      expect(res.status).toBe(200);
      const followsSql = mockQuery.mock.calls[1][0] as string;
      expect(followsSql).toMatch(/UPDATE request_follows/i);
      expect(followsSql).toMatch(/acknowledged_at = CURRENT_TIMESTAMP/i);
      expect(mockQuery.mock.calls[1][1]).toEqual([42]);
    });
  });
});
