/// <reference types="jest" />

/**
 * GET /api/movie-requests/user/:username feeds the My requests page, which
 * says "Searching in Radarr" for a wanted request Radarr owns. That needs the
 * row's acquisition_provider on the response.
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

const row = (overrides: Record<string, unknown>) => ({
  id: 1, user_id: 7, tmdb_id: 550, title: 'Fight Club', status: 'wanted',
  username: 'alice', requested_at: new Date('2026-01-01T00:00:00Z'),
  overview: null, poster_path: null, backdrop_path: null, release_date: null, year: null,
  vote_average: 0, genre_ids: '[]', content_rating: null, imdb_id: null,
  rotten_tomatoes_critics: null, rotten_tomatoes_audience: null, popularity: null,
  notes: null, rejection_reason: null, putio_transfer_id: null,
  putio_transfer_status: null, putio_transfer_progress: null,
  putio_transfer_speed: null, putio_transfer_eta: null,
  putio_transfer_added_at: null, putio_transfer_completed_at: null,
  notification_sent: null, notification_sent_at: null, archived_at: null, available_at: null,
  requestor_email: null, torrent_count: null, torrent_best_quality: null,
  torrent_best_seeders: null, torrent_health_score: null, torrent_last_checked: null,
  ...overrides,
});

describe('GET /api/movie-requests/user/:username acquisitionProvider', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    (globalThis as unknown as { __testUser?: unknown }).__testUser = { id: 7, username: 'alice', isAdmin: false };
  });

  it('selects the column', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(buildApp()).get('/api/movie-requests/user/alice').expect(200);
    expect(String(mockQuery.mock.calls[0][0])).toMatch(/r\.acquisition_provider/);
  });

  it('returns the owner, and null when nothing owns it yet', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [row({ id: 1, acquisition_provider: 'radarr' }), row({ id: 2, acquisition_provider: null })],
    });
    const res = await request(buildApp()).get('/api/movie-requests/user/alice').expect(200);
    expect(res.body.map((r: { acquisitionProvider: unknown }) => r.acquisitionProvider)).toEqual(['radarr', null]);
  });
});
