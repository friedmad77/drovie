/// <reference types="jest" />

/**
 * Movie requests while "Download with" for movies is Radarr (PLX-220): they
 * wait for approval unless auto-approved, approval goes through
 * POST /:id/approve, requesters can cancel a pending one, and hand-picked
 * releases are refused.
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
jest.mock('../../../admin/services/auditLogService', () => ({ __esModule: true, default: { extractRequestContext: () => ({}), logEventDirect: jest.fn().mockResolvedValue(undefined), logEvent: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('../../../../shared/services/sseManager', () => ({
  __esModule: true,
  sseManager: { broadcast: jest.fn() },
}));
jest.mock('../../../external-services/services/fanartService', () => ({
  __esModule: true,
  default: { getMovieImages: jest.fn().mockResolvedValue(null) },
}));

const mockAdmission = jest.fn();
const mockApprove = jest.fn();
jest.mock('../../../acquisition/movieApproval', () => {
  const actual = jest.requireActual('../../../acquisition/movieApproval');
  return {
    ...actual,
    movieRequestAdmission: (...args: unknown[]) => mockAdmission(...args),
    approveMovieRequest: (...args: unknown[]) => mockApprove(...args),
  };
});
const mockUnmonitor = jest.fn().mockResolvedValue(undefined);
jest.mock('../../../acquisition/radarrProvider', () => ({
  unmonitorDeletedRadarrRequests: (...args: unknown[]) => mockUnmonitor(...args),
}));
jest.mock('../../../external-services/services/putioTransferRelease', () => ({
  releaseInFlightTransfers: jest.fn().mockResolvedValue(undefined),
}));

const routerModule = require('../requests');
const { pool } = require('../../../../shared/database/db');
const settingsService = require('../../../admin/services/settingsService').default;
const { MovieApprovalError } = jest.requireActual('../../../acquisition/movieApproval');

const mockQuery = pool.query as jest.Mock;

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/movie-requests', routerModule.default || routerModule);
  return app;
};

const movie = { id: 550, title: 'Fight Club', overview: '', poster_path: null, release_date: '1999-10-15', vote_average: 8, genre_ids: [] };
let insertParams: unknown[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as unknown as { __testUser?: unknown }).__testUser = { id: 42, username: 'alice', isAdmin: false };
  mockQuery.mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.includes('SELECT id FROM requests WHERE tmdb_id')) return { rows: [] };
    if (sql.includes('INSERT INTO requests')) {
      insertParams = params;
      return { rows: [{ id: 7, requested_at: new Date(), status: params[16], notes: null }] };
    }
    return { rows: [] };
  });
  settingsService.getSetting.mockResolvedValue(null);
  settingsService.isJackettConfigured.mockResolvedValue(true);
  settingsService.getDownloadProvider.mockResolvedValue('radarr');
});

describe('creating a movie request in Radarr mode', () => {
  it('holds it for approval and skips the torrent check', async () => {
    mockAdmission.mockResolvedValue({ status: 'pending', autoApprove: false });

    const res = await request(buildApp()).post('/api/movie-requests').send({ movie, checkAvailability: true });

    expect(res.status).toBe(201);
    expect(insertParams[16]).toBe('pending');
    expect(res.body.status).toBe('pending');
    expect(mockApprove).not.toHaveBeenCalled();
    expect(mockManualCheck).not.toHaveBeenCalled();
  });

  it('sends an auto-approved request to Radarr straight away', async () => {
    mockAdmission.mockResolvedValue({ status: 'pending', autoApprove: true });
    mockApprove.mockResolvedValue({ requestId: '7', status: 'wanted', radarrMovieId: 17, alreadyInRadarr: false });

    const res = await request(buildApp()).post('/api/movie-requests').send({ movie });

    expect(res.status).toBe(201);
    expect(mockApprove).toHaveBeenCalledWith(7, { source: 'AutoApprove' });
    expect(res.body.status).toBe('wanted');
  });

  it('leaves an auto-approved request pending when Radarr fails', async () => {
    mockAdmission.mockResolvedValue({ status: 'pending', autoApprove: true });
    mockApprove.mockRejectedValue(new MovieApprovalError('radarr_failed', 'Radarr rejected the API key.'));

    const res = await request(buildApp()).post('/api/movie-requests').send({ movie });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending');
  });
});

describe('POST /:id/approve', () => {
  it('returns what Radarr did', async () => {
    mockApprove.mockResolvedValue({ requestId: '7', title: 'Fight Club', status: 'wanted', radarrMovieId: 17, alreadyInRadarr: true });
    const res = await request(buildApp()).post('/api/movie-requests/7/approve');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'wanted', radarrMovieId: 17, alreadyInRadarr: true });
    expect(mockApprove).toHaveBeenCalledWith('7');
  });

  it('passes Radarr\'s error through with a 502 and the request left pending', async () => {
    mockApprove.mockRejectedValue(new MovieApprovalError('radarr_failed', 'Radarr rejected the API key.', 'unauthorized'));
    const res = await request(buildApp()).post('/api/movie-requests/7/approve');
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: 'Radarr rejected the API key.', code: 'radarr_failed', kind: 'unauthorized' });
  });

  it('409s for a request that is not pending', async () => {
    mockApprove.mockRejectedValue(new MovieApprovalError('not_pending', 'This request is wanted, not waiting for approval.'));
    const res = await request(buildApp()).post('/api/movie-requests/7/approve');
    expect(res.status).toBe(409);
  });
});

describe('cancelling your own request', () => {
  it('lets a requester cancel a pending request and stops Radarr for a wanted one', async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT user_id, status FROM requests')) return { rows: [{ user_id: 42, status: 'pending' }] };
      if (sql.startsWith('DELETE FROM requests')) return { rows: [{ id: 7, status: 'pending', acquisition_provider: null }] };
      return { rows: [] };
    });
    const res = await request(buildApp()).delete('/api/movie-requests/7');
    expect(res.status).toBe(200);
    expect(mockUnmonitor).toHaveBeenCalledWith([expect.objectContaining({ id: 7 })]);
  });
});

describe('picking a release by hand in Radarr mode', () => {
  it('answers 409 instead of sending it to put.io', async () => {
    (globalThis as unknown as { __testUser?: unknown }).__testUser = { id: 1, username: 'admin', isAdmin: true };
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id, status, title FROM requests')) return { rows: [{ id: 7, status: 'wanted', title: 'Fight Club' }] };
      return { rows: [] };
    });
    const res = await request(buildApp()).post('/api/movie-requests/7/download').send({ magnetUri: 'magnet:?xt=urn:btih:abc' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('manual_download_unavailable');
  });
});
