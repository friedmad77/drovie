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
describe('unseen-available badge routes', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    (globalThis as unknown as { __testUser?: unknown }).__testUser = {
      id: 42,
      username: 'alice',
      isAdmin: false,
    };
  });

  it('counts the caller\'s requests on Plex since their Requests watermark', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ count: '3' }] });

    const res = await request(buildApp()).get('/api/movie-requests/unseen-available-count');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ count: 3 });
    const [sql, params] = mockQuery.mock.calls[0];
    expect(params).toEqual([42]);
    expect(sql).toContain("r.status = 'available'");
    expect(sql).toContain('r.plex_available = true');
    expect(sql).toContain('u.last_requests_seen_at');
    // Must not share the "now available" modal's watermark.
    expect(sql).not.toContain('last_availability_seen_at');
    expect(sql).toContain('COUNT(DISTINCT r.show_id)');
  });

  it('returns 0 when nothing is new', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ count: null }] });
    const res = await request(buildApp()).get('/api/movie-requests/unseen-available-count');
    expect(res.body).toEqual({ count: 0 });
  });

  it('marks requests seen for the caller only', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ last_requests_seen_at: '2026-11-14T19:30:00Z' }] });

    const res = await request(buildApp()).post('/api/movie-requests/seen');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('SET last_requests_seen_at = CURRENT_TIMESTAMP');
    expect(params).toEqual([42]);
  });
});
