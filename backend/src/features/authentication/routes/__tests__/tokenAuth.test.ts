/// <reference types="jest" />

/**
 * Route tests for refresh-token sign-in (PLX-184): /refresh,
 * /check-auto-login and /complete-auto-login.
 *
 * Pinned:
 *  - a missing or rejected refresh token never yields a session;
 *  - every endpoint rotates the token and hands back the new one;
 *  - /check-auto-login never issues a JWT, and never errors (it answers false);
 *  - the JWT issued by /complete-auto-login carries the user's real admin flag.
 */

import express from 'express';
import jwt from 'jsonwebtoken';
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

jest.mock('../../services/refreshTokenService', () => ({
  refreshTokenService: {
    validateAndRotateToken: jest.fn(),
    generateDeviceId: jest.fn(),
  },
}));

jest.mock('../../services/authService', () => ({
  authService: {
    getUserById: jest.fn(),
    generateJwtToken: jest.fn(),
    updateLastLogin: jest.fn(),
    buildAuthResponse: jest.fn(),
  },
}));

import { pool } from '../../../../shared/database/db';
import { refreshTokenService } from '../../services/refreshTokenService';
import { authService } from '../../services/authService';
import { tokenAuthRouter } from '../tokenAuth';

const query = pool.query as unknown as jest.Mock;
const refresh = refreshTokenService as unknown as Record<string, jest.Mock>;
const auth = authService as unknown as Record<string, jest.Mock>;

const dbUser = {
  id: 3,
  plex_id: '321',
  username: 'friend',
  title: 'Friend',
  email: 'friend@example.com',
  thumb: 'thumb-url',
  is_admin: false,
  plex_token: 'stored-plex-token',
};

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api/auth', tokenAuthRouter);
  return a;
}

const post = (path: string, body: Record<string, unknown>) =>
  request(app()).post(`/api/auth${path}`).set('User-Agent', 'jest-agent').send(body);

describe('refresh-token routes', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret';
    refresh.generateDeviceId.mockReturnValue('device-1');
    auth.generateJwtToken.mockReturnValue('jwt');
    auth.updateLastLogin.mockResolvedValue(undefined);
    auth.buildAuthResponse.mockImplementation(
      (user: typeof dbUser, token: string, refreshToken?: string, message?: string) => ({
        message,
        token,
        refreshToken,
        user: { id: user.id, username: user.username, isAdmin: user.is_admin },
      }),
    );
  });

  afterAll(() => {
    process.env = savedEnv;
  });

  describe('POST /refresh', () => {
    it('returns 401 without a refresh token', async () => {
      const res = await post('/refresh', {});
      expect(res.status).toBe(401);
      expect(refresh.validateAndRotateToken).not.toHaveBeenCalled();
    });

    it('returns 401 for an invalid or expired token', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: false });

      const res = await post('/refresh', { refreshToken: 'stale' });

      expect(res.status).toBe(401);
      expect(auth.generateJwtToken).not.toHaveBeenCalled();
    });

    it('passes device info from the request to the rotation', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: false });

      await post('/refresh', { refreshToken: 'rt' });

      expect(refresh.validateAndRotateToken).toHaveBeenCalledWith('rt', expect.objectContaining({
        deviceId: 'device-1',
        userAgent: 'jest-agent',
      }));
    });

    it('returns 404 when the token belongs to a deleted user', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: true, userId: 3, newToken: 'rt2' });
      auth.getUserById.mockResolvedValue(null);

      const res = await post('/refresh', { refreshToken: 'rt' });

      expect(res.status).toBe(404);
    });

    it('issues a new JWT and the rotated refresh token', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: true, userId: 3, newToken: 'rt2' });
      auth.getUserById.mockResolvedValue(dbUser);

      const res = await post('/refresh', { refreshToken: 'rt' });

      expect(res.status).toBe(200);
      expect(auth.updateLastLogin).toHaveBeenCalledWith(3);
      expect(res.body).toMatchObject({
        token: 'jwt',
        refreshToken: 'rt2',
        user: { id: 3, isAdmin: false, thumb: 'thumb-url', hasPlexToken: true },
      });
    });

    it('returns 500 when rotation throws', async () => {
      refresh.validateAndRotateToken.mockRejectedValue(new Error('db down'));

      const res = await post('/refresh', { refreshToken: 'rt' });

      expect(res.status).toBe(500);
    });
  });

  describe('POST /check-auto-login', () => {
    it('answers false without a token', async () => {
      const res = await post('/check-auto-login', {});
      expect(res.body).toEqual({ canAutoLogin: false });
    });

    it('answers false for an invalid token', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: false });

      const res = await post('/check-auto-login', { refreshToken: 'stale' });

      expect(res.body).toEqual({ canAutoLogin: false });
    });

    it('answers false when the user no longer exists', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: true, userId: 3, newToken: 'rt2' });
      query.mockResolvedValue({ rows: [] });

      const res = await post('/check-auto-login', { refreshToken: 'rt' });

      expect(res.body).toEqual({ canAutoLogin: false });
    });

    it('answers false instead of erroring when rotation throws', async () => {
      refresh.validateAndRotateToken.mockRejectedValue(new Error('db down'));

      const res = await post('/check-auto-login', { refreshToken: 'rt' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ canAutoLogin: false });
    });

    it('returns the user and the rotated token, but no JWT', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: true, userId: 3, newToken: 'rt2' });
      query.mockResolvedValue({ rows: [dbUser] });

      const res = await post('/check-auto-login', { refreshToken: 'rt' });

      expect(query).toHaveBeenCalledWith(expect.stringContaining('FROM users'), [3]);
      expect(res.body).toEqual({
        canAutoLogin: true,
        refreshToken: 'rt2',
        user: {
          id: 3, username: 'friend', title: 'Friend', email: 'friend@example.com',
          thumb: 'thumb-url', isAdmin: false,
        },
      });
      expect(res.body.token).toBeUndefined();
    });
  });

  describe('POST /complete-auto-login', () => {
    it('returns 401 without a token', async () => {
      const res = await post('/complete-auto-login', {});
      expect(res.status).toBe(401);
    });

    it('returns 401 for an invalid token', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: true, userId: 3 });

      const res = await post('/complete-auto-login', { refreshToken: 'rt' });

      expect(res.status).toBe(401);
      expect(query).not.toHaveBeenCalled();
    });

    it('returns 404 when the user no longer exists', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: true, userId: 3, newToken: 'rt2' });
      query.mockResolvedValue({ rows: [] });

      const res = await post('/complete-auto-login', { refreshToken: 'rt' });

      expect(res.status).toBe(404);
    });

    it('issues a JWT signed with the user identity and real admin flag', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: true, userId: 3, newToken: 'rt2' });
      query
        .mockResolvedValueOnce({ rows: [{ ...dbUser, is_admin: true }] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await post('/complete-auto-login', { refreshToken: 'rt' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        refreshToken: 'rt2',
        user: { id: 3, isAdmin: true, hasPlexToken: true },
      });
      const claims = jwt.verify(res.body.token, 'test-secret') as Record<string, unknown>;
      expect(claims).toMatchObject({ userId: 3, plexId: '321', username: 'friend', isAdmin: true });
      expect(query).toHaveBeenLastCalledWith(expect.stringContaining('last_login'), [3]);
    });

    it('returns 500 when the database throws', async () => {
      refresh.validateAndRotateToken.mockResolvedValue({ valid: true, userId: 3, newToken: 'rt2' });
      query.mockRejectedValue(new Error('db down'));

      const res = await post('/complete-auto-login', { refreshToken: 'rt' });

      expect(res.status).toBe(500);
    });
  });
});
