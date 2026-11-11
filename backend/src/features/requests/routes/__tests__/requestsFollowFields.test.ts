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

describe('GET /api/movie-requests follow fields', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    (globalThis as unknown as { __testUser?: unknown }).__testUser = {
      id: 42,
      username: 'alice',
      isAdmin: false,
    };
  });

  it('GET / returns isFollowedByMe and followerCount per request', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 1, user_id: 99, tmdb_id: 550, title: 'Fight Club', status: 'wanted',
        username: 'bob', requested_at: new Date('2026-01-01T00:00:00Z'),
        is_followed_by_me: true, follower_count: '4',
        // Minimal columns the mapping touches without throwing:
        overview: null, poster_path: null, release_date: null, year: null,
        vote_average: 0, genre_ids: '[]', content_rating: null, imdb_id: null,
        rotten_tomatoes_critics: null, rotten_tomatoes_audience: null, popularity: null,
        notes: null, rejection_reason: null, putio_transfer_id: null,
        putio_transfer_status: null, putio_transfer_progress: null,
        putio_transfer_speed: null, putio_transfer_eta: null,
        putio_transfer_added_at: null, putio_transfer_completed_at: null,
        notification_sent: null, notification_sent_at: null, archived_at: null,
        requestor_email: null, torrent_count: null, torrent_best_quality: null,
        torrent_best_seeders: null, torrent_health_score: null, torrent_last_checked: null,
        content_type: 'movie', season_number: null, episode_number: null, show_id: null,
        tv_poster_path: null, show_title: null,
      }],
    });
    const res = await request(buildApp()).get('/api/movie-requests');
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ isFollowedByMe: true, followerCount: 4 });
  });

  it('defaults isFollowedByMe to false and followerCount to 0 for an unfollowed request', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 2, user_id: 99, tmdb_id: 551, title: 'The Matrix', status: 'wanted',
        username: 'bob', requested_at: new Date('2026-01-01T00:00:00Z'),
        is_followed_by_me: false, follower_count: '0',
        overview: null, poster_path: null, release_date: null, year: null,
        vote_average: 0, genre_ids: '[]', content_rating: null, imdb_id: null,
        rotten_tomatoes_critics: null, rotten_tomatoes_audience: null, popularity: null,
        notes: null, rejection_reason: null, putio_transfer_id: null,
        putio_transfer_status: null, putio_transfer_progress: null,
        putio_transfer_speed: null, putio_transfer_eta: null,
        putio_transfer_added_at: null, putio_transfer_completed_at: null,
        notification_sent: null, notification_sent_at: null, archived_at: null,
        requestor_email: null, torrent_count: null, torrent_best_quality: null,
        torrent_best_seeders: null, torrent_health_score: null, torrent_last_checked: null,
        content_type: 'movie', season_number: null, episode_number: null, show_id: null,
        tv_poster_path: null, show_title: null,
      }],
    });
    const res = await request(buildApp()).get('/api/movie-requests');
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ isFollowedByMe: false, followerCount: 0 });
  });

  it('coerces a null follower_count to 0 and a non-true is_followed_by_me to false', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 3, user_id: 99, tmdb_id: 552, title: 'Inception', status: 'wanted',
        username: 'bob', requested_at: new Date('2026-01-01T00:00:00Z'),
        is_followed_by_me: null, follower_count: null,
        overview: null, poster_path: null, release_date: null, year: null,
        vote_average: 0, genre_ids: '[]', content_rating: null, imdb_id: null,
        rotten_tomatoes_critics: null, rotten_tomatoes_audience: null, popularity: null,
        notes: null, rejection_reason: null, putio_transfer_id: null,
        putio_transfer_status: null, putio_transfer_progress: null,
        putio_transfer_speed: null, putio_transfer_eta: null,
        putio_transfer_added_at: null, putio_transfer_completed_at: null,
        notification_sent: null, notification_sent_at: null, archived_at: null,
        requestor_email: null, torrent_count: null, torrent_best_quality: null,
        torrent_best_seeders: null, torrent_health_score: null, torrent_last_checked: null,
        content_type: 'movie', season_number: null, episode_number: null, show_id: null,
        tv_poster_path: null, show_title: null,
      }],
    });
    const res = await request(buildApp()).get('/api/movie-requests');
    expect(res.body[0]).toMatchObject({ isFollowedByMe: false, followerCount: 0 });
  });

  it('passes the caller id as the query parameter', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 1, user_id: 99, tmdb_id: 550, title: 'Fight Club', status: 'wanted',
        username: 'bob', requested_at: new Date('2026-01-01T00:00:00Z'),
        is_followed_by_me: true, follower_count: '4',
        overview: null, poster_path: null, release_date: null, year: null,
        vote_average: 0, genre_ids: '[]', content_rating: null, imdb_id: null,
        rotten_tomatoes_critics: null, rotten_tomatoes_audience: null, popularity: null,
        notes: null, rejection_reason: null, putio_transfer_id: null,
        putio_transfer_status: null, putio_transfer_progress: null,
        putio_transfer_speed: null, putio_transfer_eta: null,
        putio_transfer_added_at: null, putio_transfer_completed_at: null,
        notification_sent: null, notification_sent_at: null, archived_at: null,
        requestor_email: null, torrent_count: null, torrent_best_quality: null,
        torrent_best_seeders: null, torrent_health_score: null, torrent_last_checked: null,
        content_type: 'movie', season_number: null, episode_number: null, show_id: null,
        tv_poster_path: null, show_title: null,
      }],
    });
    await request(buildApp()).get('/api/movie-requests');
    expect(mockQuery.mock.calls[0][1]).toEqual([42]);
  });
});
