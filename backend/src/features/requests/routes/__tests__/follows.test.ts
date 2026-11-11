/// <reference types="jest" />

import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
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
    error: jest.fn(), warn: jest.fn(), info: jest.fn(),
    debug: jest.fn(), status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

const routerModule = require('../follows');
const { pool } = require('../../../../shared/database/db');
const mockQuery = pool.query as jest.Mock;

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/follows', routerModule.default || routerModule);
  return app;
};

describe('follows routes', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    (globalThis as unknown as { __testUser?: unknown }).__testUser = {
      id: 42, username: 'alice', isAdmin: false,
    };
  });

  describe('POST /api/follows/:contentType/:mediaId', () => {
    it('401 when unauthenticated', async () => {
      (globalThis as unknown as { __testUser?: unknown }).__testUser = undefined;
      const res = await request(buildApp()).post('/api/follows/movie/550');
      expect(res.status).toBe(401);
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('400 on unknown contentType', async () => {
      const res = await request(buildApp()).post('/api/follows/song/550');
      expect(res.status).toBe(400);
    });

    it('409 when no eligible other-user request exists', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ exists: false }] }); // eligibility check
      const res = await request(buildApp()).post('/api/follows/movie/550');
      expect(res.status).toBe(409);
    });

    it('inserts the follow and returns followerCount', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ exists: true }] })        // eligibility
        .mockResolvedValueOnce({ rows: [] })                        // insert (ON CONFLICT DO NOTHING)
        .mockResolvedValueOnce({ rows: [{ count: '3' }] });         // followerCount
      const res = await request(buildApp()).post('/api/follows/movie/550');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ following: true, followerCount: 3 });
      const insertSql = mockQuery.mock.calls[1][0] as string;
      expect(insertSql).toMatch(/INSERT INTO request_follows/i);
      expect(insertSql).toMatch(/ON CONFLICT/i);
      expect(mockQuery.mock.calls[1][1]).toEqual([42, 'movie', 550]);
    });

    it('400 on non-numeric mediaId', async () => {
      const res = await request(buildApp()).post('/api/follows/movie/abc');
      expect(res.status).toBe(400);
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('follows a show when an eligible episode request exists', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ exists: true }] })  // eligibility
        .mockResolvedValueOnce({ rows: [] })                   // insert
        .mockResolvedValueOnce({ rows: [{ count: '1' }] });   // followerCount
      const res = await request(buildApp()).post('/api/follows/show/1399');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ following: true, followerCount: 1 });
      const eligibilitySql = mockQuery.mock.calls[0][0] as string;
      expect(eligibilitySql).toMatch(/tv_shows/i);
      expect(eligibilitySql).toMatch(/content_type = 'episode'/i);
      expect(mockQuery.mock.calls[0][1]).toEqual([1399, 42]);
      expect(mockQuery.mock.calls[1][1]).toEqual([42, 'show', 1399]);
    });

    it('500 when the database errors', async () => {
      mockQuery.mockRejectedValueOnce(new Error('db down'));
      const res = await request(buildApp()).post('/api/follows/movie/550');
      expect(res.status).toBe(500);
    });
  });

  describe('DELETE /api/follows/:contentType/:mediaId', () => {
    it('401 when unauthenticated', async () => {
      (globalThis as unknown as { __testUser?: unknown }).__testUser = undefined;
      const res = await request(buildApp()).delete('/api/follows/movie/550');
      expect(res.status).toBe(401);
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('deletes only the caller row and returns followerCount', async () => {
      mockQuery
        .mockResolvedValueOnce({ rowCount: 1 })                     // delete
        .mockResolvedValueOnce({ rows: [{ count: '2' }] });        // followerCount
      const res = await request(buildApp()).delete('/api/follows/movie/550');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ following: false, followerCount: 2 });
      const delSql = mockQuery.mock.calls[0][0] as string;
      expect(delSql).toMatch(/DELETE FROM request_follows/i);
      expect(delSql).toMatch(/follower_user_id = \$1/i);
      expect(mockQuery.mock.calls[0][1]).toEqual([42, 'movie', 550]);
    });
  });

  describe('GET /api/follows', () => {
    it('401 when unauthenticated', async () => {
      (globalThis as unknown as { __testUser?: unknown }).__testUser = undefined;
      const res = await request(buildApp()).get('/api/follows');
      expect(res.status).toBe(401);
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('returns the caller follows', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          { content_type: 'movie', media_id: 550 },
          { content_type: 'show', media_id: 1399 },
        ],
      });
      const res = await request(buildApp()).get('/api/follows');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        { contentType: 'movie', mediaId: 550 },
        { contentType: 'show', mediaId: 1399 },
      ]);
      expect(mockQuery.mock.calls[0][1]).toEqual([42]);
    });
  });

  describe('GET /api/follows/requests', () => {
    it('401 when unauthenticated', async () => {
      (globalThis as unknown as { __testUser?: unknown }).__testUser = undefined;
      const res = await request(buildApp()).get('/api/follows/requests');
      expect(res.status).toBe(401);
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('returns followed movies and shows in { movies, shows } shape', async () => {
      mockQuery
        // movie query
        .mockResolvedValueOnce({
          rows: [{
            id: 1, tmdb_id: 550, title: 'Fight Club', overview: 'x',
            poster_path: '/p.jpg', backdrop_path: '/b.jpg',
            release_date: '1999-10-15', vote_average: 8.4, imdb_id: 'tt0137523',
            username: 'bob', requested_at: '2026-01-01T00:00:00Z', status: 'wanted',
            torrent_count: 3, torrent_best_quality: '1080p', torrent_best_seeders: 42,
            torrent_health_score: 3, torrent_last_checked: '2026-01-02T00:00:00Z',
            follower_count: 2,
          }],
        })
        // show query
        .mockResolvedValueOnce({
          rows: [{
            id: 'show-uuid-1', tmdb_id: 1399, show_title: 'Game of Thrones',
            show_overview: 'y', poster_path: '/got.jpg', backdrop_path: '/gotb.jpg',
            first_air_date: '2011-04-17', vote_average: 9.2, imdb_id: 'tt0944947',
            requested_by: 'carol', requested_at: '2026-02-01T00:00:00Z',
            status: 'acquiring', follower_count: 1,
          }],
        });

      const res = await request(buildApp()).get('/api/follows/requests');
      expect(res.status).toBe(200);
      expect(res.body.movies).toHaveLength(1);
      expect(res.body.movies[0]).toMatchObject({
        id: 1, requestedBy: 'bob', status: 'wanted',
        isFollowedByMe: true, followerCount: 2,
        movie: { id: 550, title: 'Fight Club', poster_path: '/p.jpg' },
      });
      expect(res.body.movies[0].torrentAvailability).toMatchObject({ count: 3, bestQuality: '1080p' });
      expect(res.body.shows).toHaveLength(1);
      expect(res.body.shows[0]).toMatchObject({
        id: 'show-uuid-1', requestedBy: 'carol', status: 'acquiring',
        isFollowedByMe: true, followerCount: 1,
        tvshow: { id: 1399, name: 'Game of Thrones', poster_path: '/got.jpg' },
      });

      // movie query filters by caller + content_type 'movie'
      expect(mockQuery.mock.calls[0][1]).toEqual([42]);
      expect(mockQuery.mock.calls[0][0]).toMatch(/request_follows/i);
      expect(mockQuery.mock.calls[0][0]).toMatch(/DISTINCT ON \(r\.tmdb_id\)/i);
      // follower_count is a grouped join, not a per-row correlated subquery
      expect(mockQuery.mock.calls[0][0]).toMatch(/LEFT JOIN \(\s*SELECT media_id, COUNT/i);
      // show query aggregates episode statuses, furthest-along (available wins, all-rejected last)
      const showSql = mockQuery.mock.calls[1][0] as string;
      expect(showSql).toMatch(/ARRAY_AGG\(r\.status\)/i);
      expect(showSql).toMatch(/WHEN 'available'[\s\S]*WHEN 'acquiring'[\s\S]*ELSE 'rejected'/i);
      expect(showSql).toMatch(/LEFT JOIN \(\s*SELECT media_id, COUNT/i);
    });

    it('returns empty arrays when the user follows nothing', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
      const res = await request(buildApp()).get('/api/follows/requests');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ movies: [], shows: [] });
    });
  });
});
