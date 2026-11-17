/// <reference types="jest" />

/**
 * POST /api/users/create-from-plex (PLX-375): the admin page's "Grant Access"
 * sends `plexId`, which the route used to ignore, so every add failed with
 * 400 "plexUserId is required".
 */

import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';

jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../../shared/middleware/auth', () => ({
  __esModule: true,
  authenticateToken: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireAdmin: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));
const mockGetServerUsers = jest.fn();
jest.mock('../../../plex/services/plexAuthService', () => ({
  __esModule: true,
  default: { getServerUsers: (...args: unknown[]) => mockGetServerUsers(...args) },
}));

const routerModule = require('../users');
const { pool } = require('../../../../shared/database/db');
const mockQuery = pool.query as jest.Mock;

const app = () => {
  const a = express();
  a.use(express.json());
  a.use('/api/users', routerModule.usersRouter);
  return a;
};

beforeEach(() => {
  mockQuery.mockReset();
  mockGetServerUsers.mockReset();
  mockGetServerUsers.mockResolvedValue([
    { id: '1001', username: 'owner', title: 'Owner', email: 'o@example.com' },
    { id: 2002, username: 'lsour3', title: 'L', email: 'l@example.com' },
  ]);
});

const created = { rows: [{ id: 7, username: 'lsour3', title: 'L', email: 'l@example.com', is_admin: false }] };

describe('POST /api/users/create-from-plex', () => {
  it('accepts plexId, which is what the admin page sends', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(created);

    const res = await request(app()).post('/api/users/create-from-plex').send({ plexId: '2002', username: 'lsour3' });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ username: 'lsour3' });
    expect(mockQuery.mock.calls[0][1]).toEqual(['2002']);
    expect(mockQuery.mock.calls[1][1][0]).toBe('2002');
  });

  it('still accepts plexUserId, and matches a string id to a numeric one', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(created);
    const res = await request(app()).post('/api/users/create-from-plex').send({ plexUserId: 2002 });
    expect(res.status).toBe(200);
  });

  it('400s with no id', async () => {
    const res = await request(app()).post('/api/users/create-from-plex').send({ username: 'x' });
    expect(res.status).toBe(400);
    expect(mockGetServerUsers).not.toHaveBeenCalled();
  });

  it('404s for an id not on the server', async () => {
    const res = await request(app()).post('/api/users/create-from-plex').send({ plexId: '9999' });
    expect(res.status).toBe(404);
  });

  it('409s when the user is already in the app', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 7 }] });
    const res = await request(app()).post('/api/users/create-from-plex').send({ plexId: '1001' });
    expect(res.status).toBe(409);
  });
});
