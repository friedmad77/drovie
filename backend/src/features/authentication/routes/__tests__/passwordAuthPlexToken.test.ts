/// <reference types="jest" />

/**
 * Security regression tests for the `plexToken` branch of POST /api/auth/login.
 *
 * That branch used to accept a token valid for ANY plex.tv account, skip the
 * server-membership check, and create a brand-new user with is_admin = true
 * (plex_id = Date.now(), username taken from the request body). Anyone with a
 * free Plex account could mint themselves an admin session.
 *
 * Pinned here:
 *  - a token for an account that is not on the Plex server is refused (403)
 *    and no user is created;
 *  - an invalid token is refused (401) rather than silently falling through;
 *  - an authorized non-owner signs in WITHOUT admin, keyed by their real Plex
 *    identity (never a client-supplied username or a Date.now() id);
 *  - only the configured server owner is upserted as admin.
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

const strangerAccount = {
  id: 999001,
  uuid: 'stranger-uuid',
  username: 'stranger',
  title: 'Stranger',
  email: 'stranger@example.com',
  thumb: 'https://plex.tv/thumb',
};

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api/auth', passwordAuthRouter);
  return a;
}

describe('POST /api/auth/login with plexToken', () => {
  const savedEnv = { ...process.env };

  // jest.config sets resetMocks, which wipes factory implementations before
  // every test, so the collaborators' behaviour is (re)installed here.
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
    auth.createRefreshTokenIfNeeded.mockResolvedValue(undefined);
    auth.logAuthEvent.mockResolvedValue(undefined);
    auth.buildAuthResponse.mockImplementation((user: { id: number; username: string; is_admin: boolean }, token: string) => ({
      token,
      user: { id: user.id, username: user.username, isAdmin: user.is_admin },
    }));
    process.env.PLEX_SERVER_OWNER_EMAIL = 'owner@example.com';
    delete process.env.PLEX_SERVER_OWNER_USERNAME;
    auth.upsertUserWithToken.mockImplementation(async (u: { id: number; username: string }, _t: string, isAdmin: boolean) => ({
      id: 42, plex_id: String(u.id), username: u.username, is_admin: isAdmin, thumb: null,
    }));
  });

  afterAll(() => {
    process.env = savedEnv;
  });

  it('refuses a valid plex.tv token for an account not on the server, and creates no user', async () => {
    plex.validateUserToken.mockResolvedValue(strangerAccount);
    plex.isUserAuthorizedOnServer.mockResolvedValue(false);

    const res = await request(app())
      .post('/api/auth/login')
      .send({ plexToken: 'any-valid-plex-token', username: 'admin' });

    expect(res.status).toBe(403);
    expect(auth.upsertUserWithToken).not.toHaveBeenCalled();
    expect(res.body.token).toBeUndefined();
  });

  it('refuses an invalid token instead of falling through', async () => {
    plex.validateUserToken.mockResolvedValue(null);

    const res = await request(app())
      .post('/api/auth/login')
      .send({ plexToken: 'garbage' });

    expect(res.status).toBe(401);
    expect(auth.upsertUserWithToken).not.toHaveBeenCalled();
  });

  it('signs in an authorized non-owner without admin, keyed by their real Plex identity', async () => {
    plex.validateUserToken.mockResolvedValue(strangerAccount);
    plex.isUserAuthorizedOnServer.mockResolvedValue(true);
    plex.getSharedUserServerToken.mockResolvedValue('server-scoped-token');

    const res = await request(app())
      .post('/api/auth/login')
      // Client-supplied username must be ignored for identity.
      .send({ plexToken: 'friend-token', username: 'admin' });

    expect(res.status).toBe(200);
    expect(plex.isUserAuthorizedOnServer).toHaveBeenCalledWith(expect.objectContaining({
      email: 'stranger@example.com',
      username: 'stranger',
    }));
    expect(auth.upsertUserWithToken).toHaveBeenCalledTimes(1);
    const [upsertedUser, token, isAdmin] = auth.upsertUserWithToken.mock.calls[0];
    expect(isAdmin).toBe(false);
    expect(upsertedUser.id).toBe(999001);
    expect(upsertedUser.username).toBe('stranger');
    expect(token).toBe('server-scoped-token');
    expect(res.body.user.isAdmin).toBe(false);
  });

  it('grants admin only to the configured server owner', async () => {
    plex.validateUserToken.mockResolvedValue({ ...strangerAccount, id: 1, username: 'dave', email: 'Owner@Example.com' });
    plex.isUserAuthorizedOnServer.mockResolvedValue(true);

    const res = await request(app())
      .post('/api/auth/login')
      .send({ plexToken: 'owner-token' });

    expect(res.status).toBe(200);
    const [, token, isAdmin] = auth.upsertUserWithToken.mock.calls[0];
    expect(isAdmin).toBe(true);
    expect(token).toBe('owner-token');
    expect(plex.getSharedUserServerToken).not.toHaveBeenCalled();
  });

  it('denies access when the server-membership check throws', async () => {
    plex.validateUserToken.mockResolvedValue(strangerAccount);
    plex.isUserAuthorizedOnServer.mockRejectedValue(new Error('plex down'));

    const res = await request(app())
      .post('/api/auth/login')
      .send({ plexToken: 'friend-token' });

    expect(res.status).toBe(500);
    expect(auth.upsertUserWithToken).not.toHaveBeenCalled();
  });

  it('lets a first sign-in claim a fresh install, keeping its own token', async () => {
    delete process.env.PLEX_SERVER_OWNER_EMAIL;
    plex.validateUserToken.mockResolvedValue(strangerAccount);
    (ownerService.resolveServerOwner as jest.Mock).mockResolvedValue({ isOwner: true, claimed: true });

    const res = await request(app())
      .post('/api/auth/login')
      .send({ plexToken: 'first-token' });

    expect(res.status).toBe(200);
    expect(plex.isUserAuthorizedOnServer).not.toHaveBeenCalled();
    const [, token, isAdmin] = auth.upsertUserWithToken.mock.calls[0];
    expect(isAdmin).toBe(true);
    expect(token).toBe('first-token');
  });
});
