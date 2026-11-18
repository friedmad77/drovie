/**
 * SSE credentials (PLX-399): one-time tickets, Bearer header, legacy ?token=,
 * and revoked tokens refused.
 */
import express from 'express';
import request from 'supertest';

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));
jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../../shared/middleware/auth', () => ({
  authenticateToken: (req: { user?: unknown }, _res: unknown, next: () => void) => {
    req.user = { id: 7, username: 'kid', isAdmin: false };
    next();
  },
}));
jest.mock('../../../../shared/services/sseManager', () => ({
  sseManager: { addClient: jest.fn(), removeClient: jest.fn(), getStats: jest.fn(() => ({ totalClients: 0 })) },
}));

import jwt from 'jsonwebtoken';
import { pool } from '../../../../shared/database/db';
import sseRouter, { issueSseTicket, redeemSseTicket } from '../sse';

const query = pool.query as unknown as jest.Mock;
const SECRET = 'test-secret-for-sse-auth';

function app() {
  const a = express();
  a.use('/api/sse', sseRouter);
  // Stop before the stream opens: the handler is what's under test elsewhere.
  return a;
}

describe('SSE auth (PLX-399)', () => {
  const saved = process.env.JWT_SECRET;
  beforeAll(() => { process.env.JWT_SECRET = SECRET; });
  afterAll(() => { process.env.JWT_SECRET = saved; });
  beforeEach(() => {
    query.mockResolvedValue({ rows: [{ id: 7, username: 'kid', is_admin: false, token_version: 2 }] });
  });

  it('issues a ticket that works once and expires', () => {
    const t = issueSseTicket(7, 1_000);
    expect(redeemSseTicket(t, 1_001)).toBe(7);
    expect(redeemSseTicket(t, 1_002)).toBeNull();

    const late = issueSseTicket(7, 1_000);
    expect(redeemSseTicket(late, 1_000 + 61_000)).toBeNull();
  });

  it('POST /ticket returns a ticket for the signed-in user', async () => {
    const res = await request(app()).post('/api/sse/ticket').expect(200);
    expect(typeof res.body.ticket).toBe('string');
    expect(redeemSseTicket(res.body.ticket)).toBe(7);
  });

  it('refuses an unknown ticket', async () => {
    await request(app()).get('/api/sse/events?ticket=nope').expect(401);
  });

  it('refuses a token whose version was bumped by sign-out-everywhere', async () => {
    const stale = jwt.sign({ userId: 7, tv: 1 }, SECRET);
    await request(app()).get(`/api/sse/events?token=${stale}`).expect(401);
    await request(app()).get('/api/sse/events').set('Authorization', `Bearer ${stale}`).expect(401);
  });

  it('refuses a request with no credentials', async () => {
    await request(app()).get('/api/sse/events').expect(401);
  });
});
