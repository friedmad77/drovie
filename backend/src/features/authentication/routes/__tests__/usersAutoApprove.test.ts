/// <reference types="jest" />

/**
 * PATCH /api/users/:userId/auto-approve (PLX-220): per-user switches that let
 * a user's requests skip the approval queue in Radarr/Sonarr mode.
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
jest.mock('../../../plex/services/plexAuthService', () => ({ __esModule: true, default: {} }));

const routerModule = require('../users');
const { pool } = require('../../../../shared/database/db');
const mockQuery = pool.query as jest.Mock;

const app = () => {
  const a = express();
  a.use(express.json());
  a.use('/api/users', routerModule.usersRouter);
  return a;
};

beforeEach(() => mockQuery.mockReset());

describe('PATCH /api/users/:userId/auto-approve', () => {
  it('changes only the switches it is sent', async () => {
    mockQuery.mockResolvedValue({ rows: [{ id: 3, username: 'bob', is_admin: false, auto_approve_movies: true, auto_approve_tv: false }] });

    const res = await request(app()).patch('/api/users/3/auto-approve').send({ movies: true });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ auto_approve_movies: true, auto_approve_tv: false });
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/COALESCE\(\$1, auto_approve_movies\)/);
    expect(params).toEqual([true, null, '3']);
  });

  it.each([
    [{}],
    [{ movies: 'yes' }],
    [{ tv: 1 }],
  ])('400s for %j', async body => {
    const res = await request(app()).patch('/api/users/3/auto-approve').send(body);
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('404s for an unknown user', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const res = await request(app()).patch('/api/users/99/auto-approve').send({ tv: true });
    expect(res.status).toBe(404);
  });
});
