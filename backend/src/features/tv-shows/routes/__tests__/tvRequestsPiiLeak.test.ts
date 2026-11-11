/// <reference types="jest" />

/**
 * Regression guard: both TV request listings are unfiltered — the handlers take
 * `_req` and scope nothing to the caller, so every authenticated user sees every
 * other user's requests. That is intended (clients render "requested by someone
 * else" badges from it), but the requestor's email address must never ride along
 * or any authenticated user could enumerate every household member's email.
 *
 * The mocked rows deliberately carry requestor_email so these tests fail if the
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

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn(), getAllSettings: jest.fn() },
}));
jest.mock('../../../admin/services/emailService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../../external-services/services/putioService', () => ({
  __esModule: true,
  default: {},
  PutioTransferAlreadyExistsError: class PutioTransferAlreadyExistsError extends Error {},
}));
jest.mock('../../../requests/services/availabilityService', () => ({
  __esModule: true,
  getAvailabilityService: () => ({}),
}));
jest.mock('../../../../shared/services/sseManager', () => ({
  __esModule: true,
  sseManager: { broadcast: jest.fn() },
}));
jest.mock('../../../external-services/services/transferStateTracker', () => ({
  __esModule: true,
  transferStateTracker: { getStallStateByTransferId: () => new Map() },
}));

const routerModule = require('../tv-show-requests');
const { pool } = require('../../../../shared/database/db');

const mockQuery = pool.query as jest.Mock;

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/tv-requests', routerModule.default || routerModule);
  return app;
};

const LEAKED_EMAIL = 'bob@example.com';

const episodeRow = {
  request_id: 7, season_number: 1, episode_number: 2, episode_title: 'Diversity Day',
  episode_air_date: null, status: 'wanted', notes: null,
  requested_at: new Date('2026-01-01T00:00:00Z'), user_id: 99,
  // The PII the endpoint must not surface:
  requestor_email: LEAKED_EMAIL,
  archived_at: null, plex_available: false,
  putio_transfer_id: null, putio_transfer_status: null, putio_transfer_progress: null,
  putio_transfer_completion_progress: null, putio_transfer_speed: null,
  putio_transfer_eta: null, putio_transfer_added_at: null, putio_transfer_completed_at: null,
  notification_sent: null, notification_sent_at: null,
  torrent_count: null, torrent_best_quality: null, torrent_best_seeders: null,
  torrent_health_score: null, torrent_last_checked: null,
  username: 'bob', tmdb_id: 2316, show_title: 'The Office', show_overview: null,
  poster_path: null, backdrop_path: null, first_air_date: null, vote_average: 0,
  genre_ids: [], number_of_seasons: null, number_of_episodes: null,
  imdb_id: null, content_rating: null,
};

const showRow = {
  id: 3, tmdb_id: 2316, show_title: 'The Office', show_overview: null,
  poster_path: null, backdrop_path: null, first_air_date: null, vote_average: 0,
  genre_ids: [], number_of_seasons: null, number_of_episodes: null,
  imdb_id: null, content_rating: null,
  requested_seasons: [1], requested_episodes: [],
  requested_by: 'bob',
  // The PII the endpoint must not surface:
  requestor_email: LEAKED_EMAIL,
  requested_at: new Date('2026-01-01T00:00:00Z'),
  status: 'wanted', notes: null, archived_at: null, available_at: null,
  plex_available: false, user_id: 99,
  putio_transfer_id: null, putio_transfer_status: null, putio_transfer_progress: null,
  putio_transfer_speed: null, putio_transfer_eta: null,
  putio_transfer_added_at: null, putio_transfer_completed_at: null,
  notification_sent: null, notification_sent_at: null,
  torrent_count: null, torrent_best_quality: null, torrent_best_seeders: null,
  torrent_health_score: null, torrent_last_checked: null,
};

describe('TV request listings do not leak requestor emails', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    (globalThis as unknown as { __testUser?: unknown }).__testUser = {
      id: 42,
      username: 'alice',
      isAdmin: false,
    };
  });

  describe('GET /api/tv-requests/episodes', () => {
    it('omits requestorEmail from rows belonging to another user', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [episodeRow] });

      const res = await request(buildApp()).get('/api/tv-requests/episodes');

      expect(res.status).toBe(200);
      expect(res.body[0]).not.toHaveProperty('requestorEmail');
      expect(res.body[0]).not.toHaveProperty('requestor_email');
    });

    it('does not carry the email address anywhere in the serialized response', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [episodeRow] });

      const res = await request(buildApp()).get('/api/tv-requests/episodes');

      expect(JSON.stringify(res.body)).not.toContain(LEAKED_EMAIL);
    });

    it('does not select the requestor_email column', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [episodeRow] });

      await request(buildApp()).get('/api/tv-requests/episodes');

      expect(mockQuery.mock.calls[0][0]).not.toContain('requestor_email');
    });

    it('still returns the non-sensitive requester identity', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [episodeRow] });

      const res = await request(buildApp()).get('/api/tv-requests/episodes');

      expect(res.body).toHaveLength(1);
      expect(res.body[0].requestedBy).toBe('bob');
    });
  });

  describe('GET /api/tv-requests', () => {
    it('omits requestorEmail from rows belonging to another user', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [showRow] });

      const res = await request(buildApp()).get('/api/tv-requests');

      expect(res.status).toBe(200);
      expect(res.body[0]).not.toHaveProperty('requestorEmail');
      expect(res.body[0]).not.toHaveProperty('requestor_email');
    });

    it('does not carry the email address anywhere in the serialized response', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [showRow] });

      const res = await request(buildApp()).get('/api/tv-requests');

      expect(JSON.stringify(res.body)).not.toContain(LEAKED_EMAIL);
    });

    it('does not aggregate u.email in the grouped query', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [showRow] });

      await request(buildApp()).get('/api/tv-requests');

      expect(mockQuery.mock.calls[0][0]).not.toContain('u.email');
      expect(mockQuery.mock.calls[0][0]).not.toContain('requestor_email');
    });

    it('still returns the non-sensitive requester identity', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [showRow] });

      const res = await request(buildApp()).get('/api/tv-requests');

      expect(res.body).toHaveLength(1);
      expect(res.body[0].requestedBy).toBe('bob');
    });
  });
});
