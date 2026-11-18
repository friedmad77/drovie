/// <reference types="jest" />

/**
 * Route tests for the Plex OAuth endpoints (PLX-184).
 *
 * plex.tv is reached with global fetch, which is stubbed per test. Pinned:
 *  - PIN creation asks for a strong code for web and a short code for TV links;
 *  - PIN polling reports claimed/unclaimed and surfaces plex.tv failures as 500;
 *  - oauth-login enforces server membership (403), fails closed when the check
 *    throws (500), gives non-owners their server-scoped token without admin,
 *    and grants admin only to the configured owner.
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
    isUserAuthorizedOnServer: jest.fn(),
    getSharedUserServerToken: jest.fn(),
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

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

import { pool } from '../../../../shared/database/db';
import { __resetPinRegistryForTests } from '../../services/plexPinRegistry';
import plexAuthService from '../../../plex/services/plexAuthService';
import { authService } from '../../services/authService';
import * as ownerService from '../../../setup/services/ownerService';
import { oauthAuthRouter } from '../oauthAuth';

const plex = plexAuthService as unknown as Record<string, jest.Mock>;
const auth = authService as unknown as Record<string, jest.Mock>;

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api/auth', oauthAuthRouter);
  return a;
}

const jsonResponse = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

const plexAccount = {
  id: 321,
  uuid: 'acct-uuid',
  username: 'friend',
  title: 'Friend',
  email: 'friend@example.com',
  thumb: 'https://plex.tv/thumb',
};

describe('Plex OAuth routes', () => {
  const savedEnv = { ...process.env };
  const savedFetch = global.fetch;
  let fetchMock: jest.Mock;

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
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    __resetPinRegistryForTests();
    delete process.env.PLEX_CLIENT_IDENTIFIER;
    (pool.query as jest.Mock).mockReset();
    auth.generateJwtToken.mockReturnValue('jwt');
    auth.createRefreshTokenIfNeeded.mockResolvedValue(undefined);
    auth.logAuthEvent.mockResolvedValue(undefined);
    auth.buildAuthResponse.mockImplementation(
      (user: { id: number; username: string; is_admin: boolean }, token: string) => ({
        token,
        user: { id: user.id, username: user.username, isAdmin: user.is_admin },
      }),
    );
    auth.upsertUserWithToken.mockImplementation(
      async (u: { id: number; username: string }, _t: string, isAdmin: boolean) => ({
        id: 9, plex_id: String(u.id), username: u.username, is_admin: isAdmin, thumb: null,
      }),
    );
    process.env.PLEX_SERVER_OWNER_EMAIL = 'owner@example.com';
    delete process.env.PLEX_SERVER_OWNER_USERNAME;
  });

  afterAll(() => {
    process.env = savedEnv;
    global.fetch = savedFetch;
  });

  describe('POST /plex/pin', () => {
    it('creates a strong PIN for the web flow', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ id: 1, code: 'longcode', expiresAt: 'later', extra: 'x' }));

      const res = await request(app()).post('/api/auth/plex/pin');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: 1, code: 'longcode', expiresAt: 'later' });
      expect(fetchMock.mock.calls[0][0]).toBe('https://plex.tv/api/v2/pins?strong=true');
      expect(fetchMock.mock.calls[0][1].headers['X-Plex-Client-Identifier']).toBe('plex-request-app');
    });

    it('v2: creates the PIN under this install\'s identifier and returns a poll secret', async () => {
      (pool.query as jest.Mock).mockResolvedValue({ rows: [{ value: 'drovie-install-1' }] });
      fetchMock.mockResolvedValue(jsonResponse({ id: 7, code: 'longcode', expiresAt: 'later' }));

      const res = await request(app()).post('/api/auth/plex/pin').send({ flow: 2 });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: 7, code: 'longcode', clientIdentifier: 'drovie-install-1' });
      expect(typeof res.body.pollSecret).toBe('string');
      expect(res.body.pollSecret.length).toBeGreaterThanOrEqual(32);
      expect(fetchMock.mock.calls[0][1].headers['X-Plex-Client-Identifier']).toBe('drovie-install-1');
    });

    it('v2: generates and stores an identifier on first use', async () => {
      (pool.query as jest.Mock)
        .mockResolvedValueOnce({ rows: [] })           // first read: none yet
        .mockResolvedValueOnce({ rows: [] })           // insert
        .mockResolvedValueOnce({ rows: [{ value: 'drovie-generated' }] }); // re-read
      fetchMock.mockResolvedValue(jsonResponse({ id: 8, code: 'c', expiresAt: 'later' }));

      const res = await request(app()).post('/api/auth/plex/pin').set('X-Drovie-Pin-Flow', '2');

      expect(res.body.clientIdentifier).toBe('drovie-generated');
      const insert = (pool.query as jest.Mock).mock.calls[1];
      expect(insert[0]).toMatch(/INSERT INTO settings[\s\S]*ON CONFLICT \(key\) DO NOTHING/);
      expect(insert[1][1]).toMatch(/^drovie-[0-9a-f-]{36}$/);
    });

    it.each([
      ['query', (r: request.Test) => r.query({ forLink: 'true' })],
      ['body', (r: request.Test) => r.send({ forLink: true })],
      ['header', (r: request.Test) => r.set('X-PlexDrop-For-Link', 'true')],
    ])('creates a short link PIN when forLink is set in the %s', async (_where, apply) => {
      fetchMock.mockResolvedValue(jsonResponse({ id: 2, code: 'ABCD', expiresAt: 'later' }));

      const res = await apply(request(app()).post('/api/auth/plex/pin'));

      expect(res.status).toBe(200);
      expect(fetchMock.mock.calls[0][0]).toBe('https://plex.tv/api/v2/pins');
    });

    it('returns 500 when plex.tv refuses', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, 503));

      const res = await request(app()).post('/api/auth/plex/pin');

      expect(res.status).toBe(500);
    });
  });

  describe('GET /plex/pin/:pinId', () => {
    const issueLegacyPin = async (id: number) => {
      fetchMock.mockResolvedValueOnce(jsonResponse({ id, code: 'c', expiresAt: 'later' }));
      await request(app()).post('/api/auth/plex/pin');
    };
    const issueV2Pin = async (id: number): Promise<string> => {
      (pool.query as jest.Mock).mockResolvedValue({ rows: [{ value: 'drovie-install-1' }] });
      fetchMock.mockResolvedValueOnce(jsonResponse({ id, code: 'c', expiresAt: 'later' }));
      const res = await request(app()).post('/api/auth/plex/pin').send({ flow: 2 });
      return res.body.pollSecret as string;
    };

    it('returns the token once the PIN is claimed', async () => {
      await issueLegacyPin(5);
      fetchMock.mockResolvedValue(jsonResponse({ id: 5, authToken: 'claimed-token' }));

      const res = await request(app()).get('/api/auth/plex/pin/5');

      expect(res.body).toEqual({ authToken: 'claimed-token', claimed: true });
      expect(fetchMock.mock.calls[1][0]).toBe('https://plex.tv/api/v2/pins/5');
    });

    it('reports an unclaimed PIN without a token', async () => {
      await issueLegacyPin(5);
      fetchMock.mockResolvedValue(jsonResponse({ id: 5, authToken: null }));

      const res = await request(app()).get('/api/auth/plex/pin/5');

      expect(res.body).toEqual({ claimed: false });
    });

    it('returns 500 when plex.tv no longer knows an issued PIN', async () => {
      await issueLegacyPin(999);
      fetchMock.mockResolvedValue(jsonResponse({ error: 'not found' }, 404));

      const res = await request(app()).get('/api/auth/plex/pin/999');

      expect(res.status).toBe(500);
    });

    it('refuses a PIN this server never issued, without asking plex.tv', async () => {
      const res = await request(app()).get('/api/auth/plex/pin/123456');

      expect(res.status).toBe(404);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses a non-numeric PIN id', async () => {
      const res = await request(app()).get('/api/auth/plex/pin/..%2Fuser');

      expect(res.status).toBe(404);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('v2: answers only the caller holding the poll secret', async () => {
      const secret = await issueV2Pin(42);
      fetchMock.mockResolvedValue(jsonResponse({ id: 42, authToken: 'claimed-token' }));

      const noSecret = await request(app()).get('/api/auth/plex/pin/42');
      const wrongSecret = await request(app()).get('/api/auth/plex/pin/42').set('X-Drovie-Pin-Secret', 'guess');
      expect(noSecret.status).toBe(404);
      expect(wrongSecret.status).toBe(404);
      expect(fetchMock).toHaveBeenCalledTimes(1); // only the PIN creation

      const res = await request(app()).get('/api/auth/plex/pin/42').set('X-Drovie-Pin-Secret', secret);
      expect(res.body).toEqual({ authToken: 'claimed-token', claimed: true });
      expect(fetchMock.mock.calls[1][1].headers['X-Plex-Client-Identifier']).toBe('drovie-install-1');
    });
  });

  describe('GET /plex/oauth-callback', () => {
    it('serves an uncached HTML page', async () => {
      const res = await request(app()).get('/api/auth/plex/oauth-callback');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/html/);
      expect(res.headers['cache-control']).toBe('no-store');
    });
  });

  describe('POST /plex/oauth-login', () => {
    const oauthLogin = (body: Record<string, unknown>) =>
      request(app()).post('/api/auth/plex/oauth-login').send(body);

    it('returns 400 without an auth token', async () => {
      const res = await oauthLogin({});
      expect(res.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns 500 and creates no user when plex.tv rejects the token', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ error: 'unauthorized' }, 401));

      const res = await oauthLogin({ authToken: 'bad' });

      expect(res.status).toBe(500);
      expect(plex.isUserAuthorizedOnServer).not.toHaveBeenCalled();
      expect(auth.upsertUserWithToken).not.toHaveBeenCalled();
    });

    it('refuses an account that is not on the server', async () => {
      fetchMock.mockResolvedValue(jsonResponse(plexAccount));
      plex.isUserAuthorizedOnServer.mockResolvedValue(false);

      const res = await oauthLogin({ authToken: 'stranger-token' });

      expect(res.status).toBe(403);
      expect(fetchMock.mock.calls[0][1].headers['X-Plex-Token']).toBe('stranger-token');
      expect(auth.upsertUserWithToken).not.toHaveBeenCalled();
      expect(res.body.token).toBeUndefined();
    });

    it('fails closed when the membership check throws', async () => {
      fetchMock.mockResolvedValue(jsonResponse(plexAccount));
      plex.isUserAuthorizedOnServer.mockRejectedValue(new Error('plex down'));

      const res = await oauthLogin({ authToken: 't' });

      expect(res.status).toBe(500);
      expect(auth.upsertUserWithToken).not.toHaveBeenCalled();
    });

    it('signs in a non-owner without admin, using their server-scoped token', async () => {
      fetchMock.mockResolvedValue(jsonResponse(plexAccount));
      plex.isUserAuthorizedOnServer.mockResolvedValue(true);
      plex.getSharedUserServerToken.mockResolvedValue('server-scoped');

      const res = await oauthLogin({ authToken: 'oauth-token' });

      expect(res.status).toBe(200);
      expect(plex.getSharedUserServerToken).toHaveBeenCalledWith(321);
      const [user, token, isAdmin] = auth.upsertUserWithToken.mock.calls[0];
      expect(user).toMatchObject({ id: 321, username: 'friend', email: 'friend@example.com' });
      expect(token).toBe('server-scoped');
      expect(isAdmin).toBe(false);
      expect(res.body.user).toMatchObject({ isAdmin: false, hasPlexToken: true });
    });

    it('falls back to the OAuth token when no shared token exists', async () => {
      fetchMock.mockResolvedValue(jsonResponse(plexAccount));
      plex.isUserAuthorizedOnServer.mockResolvedValue(true);
      plex.getSharedUserServerToken.mockResolvedValue(null);

      await oauthLogin({ authToken: 'oauth-token' });

      expect(auth.upsertUserWithToken.mock.calls[0][1]).toBe('oauth-token');
    });

    it('derives a username from the email when plex.tv sends none', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ ...plexAccount, username: undefined, title: undefined }));
      plex.isUserAuthorizedOnServer.mockResolvedValue(true);

      await oauthLogin({ authToken: 't' });

      expect(auth.upsertUserWithToken.mock.calls[0][0]).toMatchObject({ username: 'friend', title: 'friend' });
    });

    it('grants admin only to the configured owner, keeping their own token', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ ...plexAccount, id: 1, username: 'dave', email: 'OWNER@example.com' }));
      plex.isUserAuthorizedOnServer.mockResolvedValue(true);

      const res = await oauthLogin({ authToken: 'owner-token', rememberMe: true });

      expect(res.status).toBe(200);
      const [, token, isAdmin] = auth.upsertUserWithToken.mock.calls[0];
      expect(isAdmin).toBe(true);
      expect(token).toBe('owner-token');
      expect(plex.getSharedUserServerToken).not.toHaveBeenCalled();
      expect(auth.logAuthEvent).toHaveBeenCalledWith(
        'login', expect.anything(),
        { login_method: 'plex_oauth', remember_me: true },
        expect.anything(),
      );
    });

    it('matches the owner by username when no owner email is configured', async () => {
      delete process.env.PLEX_SERVER_OWNER_EMAIL;
      process.env.PLEX_SERVER_OWNER_USERNAME = 'DAVE';
      fetchMock.mockResolvedValue(jsonResponse({ ...plexAccount, username: 'dave' }));
      plex.isUserAuthorizedOnServer.mockResolvedValue(true);

      await oauthLogin({ authToken: 't' });

      expect(auth.upsertUserWithToken.mock.calls[0][2]).toBe(true);
    });

    it('makes the first sign-in on a fresh install the owner, without a membership check', async () => {
      delete process.env.PLEX_SERVER_OWNER_EMAIL;
      fetchMock.mockResolvedValue(jsonResponse(plexAccount));
      (ownerService.resolveServerOwner as jest.Mock).mockResolvedValue({ isOwner: true, claimed: true });

      const res = await oauthLogin({ authToken: 'first-token' });

      expect(res.status).toBe(200);
      expect(plex.isUserAuthorizedOnServer).not.toHaveBeenCalled();
      expect(plex.getSharedUserServerToken).not.toHaveBeenCalled();
      const [, token, isAdmin] = auth.upsertUserWithToken.mock.calls[0];
      expect(isAdmin).toBe(true);
      expect(token).toBe('first-token');
      expect(res.body.user.isAdmin).toBe(true);
    });

    it('passes the setup code through and refuses a claim without it (PLX-396)', async () => {
      delete process.env.PLEX_SERVER_OWNER_EMAIL;
      fetchMock.mockResolvedValue(jsonResponse(plexAccount));
      (ownerService.resolveServerOwner as jest.Mock).mockResolvedValue({
        isOwner: false, claimed: false, setupCodeProblem: 'setup_code_required',
      });

      const res = await oauthLogin({ authToken: 't', setupCode: 'ABCD-EFGH' });

      expect(ownerService.resolveServerOwner).toHaveBeenCalledWith(expect.anything(), { setupCode: 'ABCD-EFGH' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('setup_code_required');
      expect(plex.isUserAuthorizedOnServer).not.toHaveBeenCalled();
      expect(auth.upsertUserWithToken).not.toHaveBeenCalled();
    });

    it('promotes an existing non-admin row when that account is the owner', async () => {
      fetchMock.mockResolvedValue(jsonResponse(plexAccount));
      (ownerService.resolveServerOwner as jest.Mock).mockResolvedValue({ isOwner: true, claimed: false });
      auth.upsertUserWithToken.mockResolvedValue({ id: 9, plex_id: '321', username: 'friend', is_admin: false, thumb: null });

      const res = await oauthLogin({ authToken: 't' });

      expect(ownerService.ensureAdmin).toHaveBeenCalledWith(9);
      expect(auth.generateJwtToken).toHaveBeenCalledWith(expect.objectContaining({ is_admin: true }));
      expect(res.body.user.isAdmin).toBe(true);
    });
  });
});
