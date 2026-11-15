/// <reference types="jest" />

/**
 * Without Jackett there is no torrent search, so nothing may claim one ran.
 *
 * Pinned:
 *  - creating a request skips the availability check and returns
 *    torrentAvailability: null, not a made-up "0 found";
 *  - POST /:id/check-availability answers 409 with
 *    code 'torrent_search_not_configured' instead of a 500.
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
  default: { getSetting: jest.fn(), getAllSettings: jest.fn(), isJackettConfigured: jest.fn(), getDownloadProvider: jest.fn().mockResolvedValue('putio') },
}));
jest.mock('../../../admin/services/emailService', () => ({ __esModule: true, default: new Proxy({}, { get: () => jest.fn().mockResolvedValue(undefined) }) }));
jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => jest.fn().mockResolvedValue(undefined) }),
}));
const mockManualCheck = jest.fn();
jest.mock('../../services/availabilityService', () => {
  class TorrentSearchNotConfiguredError extends Error {
    constructor() {
      super('Torrent search is not set up. Add Jackett in Settings to check for sources.');
      this.name = 'TorrentSearchNotConfiguredError';
    }
  }
  return {
    __esModule: true,
    TorrentSearchNotConfiguredError,
    getAvailabilityService: () => ({ manualCheck: (...args: unknown[]) => mockManualCheck(...args) }),
  };
});
jest.mock('../../../admin/services/auditLogService', () => ({ __esModule: true, default: { extractRequestContext: () => ({}), logEventDirect: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('../../../../shared/services/sseManager', () => ({
  __esModule: true,
  sseManager: { broadcast: jest.fn() },
}));
jest.mock('../../../external-services/services/fanartService', () => ({
  __esModule: true,
  default: { getMovieImages: jest.fn().mockResolvedValue(null) },
}));

const routerModule = require('../requests');
const { pool } = require('../../../../shared/database/db');
const settingsService = require('../../../admin/services/settingsService').default;

const mockQuery = pool.query as jest.Mock;

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/movie-requests', routerModule.default || routerModule);
  return app;
};

const movie = { id: 550, title: 'Fight Club', overview: '', poster_path: null, release_date: '1999-10-15', vote_average: 8, genre_ids: [] };

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as unknown as { __testUser?: unknown }).__testUser = { id: 42, username: 'alice', isAdmin: true };
  mockQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT id FROM requests WHERE tmdb_id')) return { rows: [] };
    if (sql.includes('INSERT INTO requests')) {
      return { rows: [{ id: 7, requested_at: new Date(), status: 'wanted', notes: null }] };
    }
    return { rows: [] };
  });
  settingsService.getSetting.mockResolvedValue(null);
});

describe('creating a request', () => {
  it('skips the availability check when torrent search is not set up', async () => {
    settingsService.isJackettConfigured.mockResolvedValue(false);
    const res = await request(buildApp()).post('/api/movie-requests').send({ movie, checkAvailability: true });
    expect(res.status).toBe(201);
    expect(mockManualCheck).not.toHaveBeenCalled();
    expect(res.body.torrentAvailability).toBeNull();
  });

  it('still runs the check when torrent search is set up', async () => {
    settingsService.isJackettConfigured.mockResolvedValue(true);
    mockManualCheck.mockResolvedValue({ torrentCount: 3, healthScore: 2, bestQuality: '1080p', bestSeeders: 12 });
    const res = await request(buildApp()).post('/api/movie-requests').send({ movie, checkAvailability: true });
    expect(res.status).toBe(201);
    expect(mockManualCheck).toHaveBeenCalledWith(7, true);
    expect(res.body.torrentAvailability).toMatchObject({ count: 3, bestQuality: '1080p' });
  });
});

describe('POST /:id/check-availability', () => {
  it('answers 409 with a code when torrent search is not set up', async () => {
    const { TorrentSearchNotConfiguredError } = require('../../services/availabilityService');
    mockManualCheck.mockRejectedValue(new TorrentSearchNotConfiguredError());
    const res = await request(buildApp()).post('/api/movie-requests/7/check-availability');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('torrent_search_not_configured');
  });
});
