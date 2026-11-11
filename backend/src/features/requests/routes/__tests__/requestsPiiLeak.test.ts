/// <reference types="jest" />

/**
 * Regression guard: GET /api/movie-requests is unfiltered — every authenticated
 * caller sees every user's requests. That is intended, but it means the
 * requestor's email address must never ride along on those rows, or any
 * authenticated user could enumerate every household member's email.
 *
 * The mocked row deliberately carries requestor_email so these tests fail if the
 * response mapping starts emitting it again, even while the SQL still selects it.
 */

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

const LEAKED_EMAIL = 'bob@example.com';

const rowWithEmail = {
  id: 1, user_id: 99, tmdb_id: 550, title: 'Fight Club', status: 'wanted',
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
  // The PII the endpoint must not surface:
  requestor_email: LEAKED_EMAIL,
  torrent_count: null, torrent_best_quality: null,
  torrent_best_seeders: null, torrent_health_score: null, torrent_last_checked: null,
  content_type: 'movie', season_number: null, episode_number: null, show_id: null,
  tv_poster_path: null, show_title: null,
};

describe('GET /api/movie-requests does not leak requestor emails', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    (globalThis as unknown as { __testUser?: unknown }).__testUser = {
      id: 42,
      username: 'alice',
      isAdmin: false,
    };
  });

  it('omits requestorEmail from rows belonging to another user', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [rowWithEmail] });

    const res = await request(buildApp()).get('/api/movie-requests');

    expect(res.status).toBe(200);
    expect(res.body[0]).not.toHaveProperty('requestorEmail');
    expect(res.body[0]).not.toHaveProperty('requestor_email');
  });

  it('does not carry the email address anywhere in the serialized response', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [rowWithEmail] });

    const res = await request(buildApp()).get('/api/movie-requests');

    expect(JSON.stringify(res.body)).not.toContain(LEAKED_EMAIL);
  });

  it('does not select the requestor_email column', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [rowWithEmail] });

    await request(buildApp()).get('/api/movie-requests');

    expect(mockQuery.mock.calls[0][0]).not.toContain('requestor_email');
  });

  it('still returns the non-sensitive requester identity', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [rowWithEmail] });

    const res = await request(buildApp()).get('/api/movie-requests');

    // Removing the email must not change which rows are visible, nor the
    // username the clients use to render "requested by someone else".
    expect(res.body).toHaveLength(1);
    expect(res.body[0].requestedBy).toBe('bob');
  });
});
