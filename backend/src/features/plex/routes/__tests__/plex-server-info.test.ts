/// <reference types="jest" />

import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
  }),
}));

jest.mock('../../../../shared/middleware/auth', () => ({
  __esModule: true,
  authenticateToken: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireAdmin: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

// Must mock all heavy imports consumed transitively by plex.ts before importing it
jest.mock('../../services/plexService', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../../services/plexSearchService', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../../../requests/services/availabilityService', () => ({
  getAvailabilityService: jest.fn(),
}));

jest.mock('../../../requests/services/availabilityCheckService', () => ({
  createAvailabilityCheckService: jest.fn(),
}));

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../../../personalization/services/forYouAggregator', () => ({
  __esModule: true,
  default: { invalidate: jest.fn() },
}));

const mockGetServerInfo = jest.fn();

jest.mock('../../services/plexAuthService', () => ({
  __esModule: true,
  default: {
    getServerInfo: (...args: unknown[]) => mockGetServerInfo(...args),
  },
}));

import plexRouter from '../plex';

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/plex', plexRouter);
  return app;
};

describe('GET /api/plex/server-info', () => {
  beforeEach(() => {
    mockGetServerInfo.mockReset();
  });

  it('returns 200 with machineIdentifier and name', async () => {
    mockGetServerInfo.mockResolvedValue({
      machineIdentifier: 'machine-abc',
      name: 'Living Room',
    });

    const res = await request(buildApp()).get('/api/plex/server-info');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ machineIdentifier: 'machine-abc', name: 'Living Room' });
  });

  it('returns 503 when PMS info cannot be retrieved', async () => {
    mockGetServerInfo.mockResolvedValue(null);

    const res = await request(buildApp()).get('/api/plex/server-info');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: 'Plex server unavailable' });
  });
});
