/// <reference types="jest" />

/**
 * Route tests for the username/password branch of POST /api/auth/login
 * (PLX-184). The plexToken branch is pinned in passwordAuthPlexToken.test.ts.
 *
 * Pinned here:
 *  - missing fields are a 400 and never reach plex.tv;
 *  - a plex.tv auth failure is a 401 and creates no user;
 *  - an account that is not on the Plex server is refused (403);
 *  - a membership check that throws fails closed (500);
 *  - only the configured owner (by email or by username) is upserted as admin.
 */

import express from 'express';
import request from 'supertest';

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

jest.mock('../../../plex/services/plexAuthService', () => ({
  __esModule: true,
  default: {
    validateUserToken: jest.fn(),
    isUserAuthorizedOnServer: jest.fn(),
    getSharedUserServerToken: jest.fn(),
    authenticateUser: jest.fn(),
  },
}));

jest.mock('../../services/authService', () => ({
  authService: {
    upsertUserWithToken: jest.fn(),
    generateJwtToken: jest.fn(),
    createRefreshTokenIfNeeded: jest.fn(),
    logAuthEvent: jest.fn(),
    buildAuthResponse: jest.fn(),
  },
}));

jest.mock('../../../setup/services/ownerService', () => ({
  ...jest.requireActual('../../../setup/services/ownerService'),
  resolveServerOwner: jest.fn(),
  ensureAdmin: jest.fn(),
}));

import plexAuthService from '../../../plex/services/plexAuthService';
import { authService } from '../../services/authService';
import * as ownerService from '../../../setup/services/ownerService';
import { passwordAuthRouter } from '../passwordAuth';

const plex = plexAuthService as unknown as Record<string, jest.Mock>;
const auth = authService as unknown as Record<string, jest.Mock>;

const friend = {
  id: 555,
  uuid: 'friend-uuid',
  username: 'friend',
  title: 'Friend',
  email: 'friend@example.com',
  thumb: null,
};

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api/auth', passwordAuthRouter);
  return a;
}

const login = (body: Record<string, unknown>) =>
  request(app()).post('/api/auth/login').send(body);

describe('POST /api/auth/login with username and password', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    // Owner resolution reads the database; here it follows the env override
    // only, the way an install with PLEX_SERVER_OWNER_* set behaves.
    (ownerService.resolveServerOwner as jest.Mock).mockImplementation(
      async (account: ownerService.OwnerCandidate, options?: { loginUsername?: string }) => ({
        isOwner: ownerService.matchesOwnerEnv(account, options?.loginUsername),
        claimed: false,
      }),
    );
    (ownerService.ensureAdmin as jest.Mock).mockResolvedValue(undefined);
    auth.generateJwtToken.mockReturnValue('jwt');
    auth.createRefreshTokenIfNeeded.mockResolvedValue('refresh');
    auth.logAuthEvent.mockResolvedValue(undefined);
    auth.buildAuthResponse.mockImplementation(
      (user: { id: number; username: string; is_admin: boolean }, token: string, refreshToken?: string) => ({
        token,
        refreshToken,
        user: { id: user.id, username: user.username, isAdmin: user.is_admin },
      }),
    );
    auth.upsertUserWithToken.mockImplementation(
      async (u: { id: number; username: string }, _t: string, isAdmin: boolean) => ({
        id: 7, plex_id: String(u.id), username: u.username, is_admin: isAdmin, thumb: 'thumb-url',
      }),
    );
    process.env.PLEX_SERVER_OWNER_EMAIL = 'owner@example.com';
    delete process.env.PLEX_SERVER_OWNER_USERNAME;
  });

  afterAll(() => {
    process.env = savedEnv;
  });

  it.each([
    [{}],
    [{ username: 'friend' }],
    [{ password: 'secret' }],
  ])('returns 400 when a field is missing (%j)', async (body) => {
    const res = await login(body);
    expect(res.status).toBe(400);
    expect(plex.authenticateUser).not.toHaveBeenCalled();
  });

  it('returns 401 when plex.tv rejects the credentials', async () => {
    plex.authenticateUser.mockResolvedValue(null);

    const res = await login({ username: 'friend', password: 'wrong' });

    expect(res.status).toBe(401);
    expect(auth.upsertUserWithToken).not.toHaveBeenCalled();
    expect(res.body.token).toBeUndefined();
  });

  it('returns 403 for a valid plex.tv account that is not on the server', async () => {
    plex.authenticateUser.mockResolvedValue({ user: friend, authToken: 'plex-token' });
    plex.isUserAuthorizedOnServer.mockResolvedValue(false);

    const res = await login({ username: 'friend', password: 'right' });

    expect(res.status).toBe(403);
    expect(plex.isUserAuthorizedOnServer).toHaveBeenCalledWith(expect.objectContaining({
      email: 'friend@example.com',
      loginUsername: 'friend',
    }));
    expect(auth.upsertUserWithToken).not.toHaveBeenCalled();
  });

  it('fails closed with 500 when the membership check throws', async () => {
    plex.authenticateUser.mockResolvedValue({ user: friend, authToken: 'plex-token' });
    plex.isUserAuthorizedOnServer.mockRejectedValue(new Error('plex down'));

    const res = await login({ username: 'friend', password: 'right' });

    expect(res.status).toBe(500);
    expect(auth.upsertUserWithToken).not.toHaveBeenCalled();
  });

  it('signs in an authorized non-owner without admin', async () => {
    plex.authenticateUser.mockResolvedValue({ user: friend, authToken: 'plex-token' });
    plex.isUserAuthorizedOnServer.mockResolvedValue(true);

    const res = await login({ username: 'friend', password: 'right', rememberMe: true });

    expect(res.status).toBe(200);
    const [, token, isAdmin] = auth.upsertUserWithToken.mock.calls[0];
    expect(isAdmin).toBe(false);
    expect(token).toBe('plex-token');
    expect(auth.createRefreshTokenIfNeeded).toHaveBeenCalledWith(true, 7, expect.anything());
    expect(auth.logAuthEvent).toHaveBeenCalledWith(
      'login', expect.anything(),
      { login_method: 'plex_credentials', remember_me: true },
      expect.anything(),
    );
    expect(res.body).toMatchObject({
      token: 'jwt',
      refreshToken: 'refresh',
      user: { isAdmin: false, thumb: 'thumb-url', hasPlexToken: true },
    });
  });

  it('grants admin to the owner matched by email, case-insensitively', async () => {
    plex.authenticateUser.mockResolvedValue({
      user: { ...friend, username: 'dave', email: 'Owner@Example.com' },
      authToken: 'owner-token',
    });
    plex.isUserAuthorizedOnServer.mockResolvedValue(true);

    const res = await login({ username: 'dave', password: 'right' });

    expect(res.status).toBe(200);
    expect(auth.upsertUserWithToken.mock.calls[0][2]).toBe(true);
    expect(res.body.user.isAdmin).toBe(true);
  });

  it('grants admin when the owner logs in with their email as the username', async () => {
    plex.authenticateUser.mockResolvedValue({
      user: { ...friend, username: 'dave', email: undefined },
      authToken: 'owner-token',
    });
    plex.isUserAuthorizedOnServer.mockResolvedValue(true);

    await login({ username: 'OWNER@example.com', password: 'right' });

    expect(auth.upsertUserWithToken.mock.calls[0][2]).toBe(true);
  });

  it('grants admin to the owner matched by username when no owner email is set', async () => {
    delete process.env.PLEX_SERVER_OWNER_EMAIL;
    process.env.PLEX_SERVER_OWNER_USERNAME = 'Dave';
    plex.authenticateUser.mockResolvedValue({ user: { ...friend, username: 'dave' }, authToken: 't' });
    plex.isUserAuthorizedOnServer.mockResolvedValue(true);

    await login({ username: 'dave', password: 'right' });

    expect(auth.upsertUserWithToken.mock.calls[0][2]).toBe(true);
  });

  it('grants admin to nobody when no owner is configured', async () => {
    delete process.env.PLEX_SERVER_OWNER_EMAIL;
    delete process.env.PLEX_SERVER_OWNER_USERNAME;
    plex.authenticateUser.mockResolvedValue({ user: friend, authToken: 't' });
    plex.isUserAuthorizedOnServer.mockResolvedValue(true);

    await login({ username: 'friend', password: 'right' });

    expect(auth.upsertUserWithToken.mock.calls[0][2]).toBe(false);
  });

  it('returns 500 when the user upsert throws', async () => {
    plex.authenticateUser.mockResolvedValue({ user: friend, authToken: 't' });
    plex.isUserAuthorizedOnServer.mockResolvedValue(true);
    auth.upsertUserWithToken.mockRejectedValue(new Error('db down'));

    const res = await login({ username: 'friend', password: 'right' });

    expect(res.status).toBe(500);
    expect(res.body.token).toBeUndefined();
  });

  it('lets the recorded owner in without a membership check', async () => {
    delete process.env.PLEX_SERVER_OWNER_EMAIL;
    plex.authenticateUser.mockResolvedValue({ user: friend, authToken: 'owner-token' });
    (ownerService.resolveServerOwner as jest.Mock).mockResolvedValue({ isOwner: true, claimed: false });

    const res = await login({ username: 'friend', password: 'right' });

    expect(res.status).toBe(200);
    expect(ownerService.resolveServerOwner).toHaveBeenCalledWith(friend, { loginUsername: 'friend' });
    expect(plex.isUserAuthorizedOnServer).not.toHaveBeenCalled();
    expect(auth.upsertUserWithToken.mock.calls[0][2]).toBe(true);
  });
});
