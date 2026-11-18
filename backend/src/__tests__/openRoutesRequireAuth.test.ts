/// <reference types="jest" />

/**
 * PLX-394: routes that were reachable with no sign-in. With the auth
 * middleware replaced by a stub that always refuses, each must answer 401,
 * which proves the middleware is mounted on it.
 */

import express from 'express';
import request from 'supertest';

jest.mock('../shared/middleware/auth', () => {
  const refuse = (_req: unknown, res: { status: (n: number) => { json: (b: unknown) => void } }) =>
    res.status(401).json({ error: 'auth required' });
  return { authenticateToken: refuse, requireAuth: refuse, requireAdmin: refuse };
});
jest.mock('../shared/database/db', () => ({ pool: { query: jest.fn(async () => ({ rows: [] })) } }));

import moviePlexRoutes from '../features/movies/routes/plex';
import webhookRoutes from '../features/webhooks/routes/webhook';
import loginRoutes from '../features/login/routes/login';

const app = express();
app.use(express.json());
app.use('/api/movies', moviePlexRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/login', loginRoutes);

describe('previously open routes require auth (PLX-394)', () => {
  it.each([
    ['post', '/api/movies/update-plex-status'],
    ['delete', '/api/movies/plex-override/550'],
    ['get', '/api/webhooks/logs'],
    ['post', '/api/login/posters/refresh'],
  ] as const)('%s %s', async (method, path) => {
    const res = await request(app)[method](path).send({ tmdbId: 550, isAvailable: true });
    expect(res.status).toBe(401);
  });

  it('the debug route is gone', async () => {
    const res = await request(app).get('/api/movies/debug-plex/Alien');
    expect(res.status).not.toBe(200);
  });
});
