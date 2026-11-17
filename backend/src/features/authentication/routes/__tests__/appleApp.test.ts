/// <reference types="jest" />

/**
 * GET /api/auth/apple-app (PLX-364): tells the web app whether the account
 * already uses the iPhone or Apple TV app, so it can stop showing the banner.
 */

import express from 'express';
import request from 'supertest';

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../../services/authService', () => ({
  authService: { verifyJwtToken: jest.fn() },
}));

import { pool } from '../../../../shared/database/db';
import { authService } from '../../services/authService';
import { deviceAuthRouter } from '../deviceAuth';
import { usesAppleApp } from '../../services/appleAppUsage';

const query = pool.query as unknown as jest.Mock;
const verify = authService.verifyJwtToken as unknown as jest.Mock;

const app = express();
app.use(deviceAuthRouter);

beforeEach(() => {
  query.mockReset();
  verify.mockReset();
});

describe('GET /apple-app', () => {
  it('needs a valid token', async () => {
    expect((await request(app).get('/apple-app')).status).toBe(401);
    verify.mockReturnValue(null);
    expect((await request(app).get('/apple-app').set('Authorization', 'Bearer bad')).status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  it.each([true, false])('answers usesAppleApp=%s for the signed-in user', async (uses) => {
    verify.mockReturnValue({ userId: 7 });
    query.mockResolvedValue({ rows: [{ uses }] });

    const res = await request(app).get('/apple-app').set('Authorization', 'Bearer ok');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ usesAppleApp: uses });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(query.mock.calls[0][1]).toEqual([7]);
  });
});

describe('usesAppleApp', () => {
  it('looks for a live native sign-in or a push registration', async () => {
    query.mockResolvedValue({ rows: [{ uses: true }] });
    await usesAppleApp(1);
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain("user_agent LIKE '%CFNetwork%'");
    expect(sql).toContain('revoked = false');
    expect(sql).toContain('expires_at > NOW()');
    expect(sql).toContain('apns_subscriptions');
  });

  it('answers false when the lookup fails, so the banner still shows', async () => {
    query.mockRejectedValue(new Error('db down'));
    await expect(usesAppleApp(1)).resolves.toBe(false);
  });
});
