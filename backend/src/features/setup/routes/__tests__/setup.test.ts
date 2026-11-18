/// <reference types="jest" />

/**
 * Setup wizard routes (PLX-212).
 *
 * Pinned:
 *  - /status is public and reveals only claimed/completed;
 *  - every step needs an admin session and locks (409) once setup is complete;
 *  - the server step stores the server's own access token, only for a server
 *    on the owner's plex.tv account, only at an address plex.tv lists, and
 *    only after the server answers there;
 *  - the TMDB key is checked before it is stored;
 *  - setup cannot complete without a Plex server and a TMDB key;
 *  - optional integrations save only the keys given, never wipe stored ones,
 *    and put.io cannot be switched on without a token.
 */

import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
  }),
}));

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../../../../shared/tmdb/tmdbClient', () => ({
  tmdbGet: jest.fn(),
}));

jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: {
    getPlexToken: jest.fn(),
    getTmdbApiKey: jest.fn(),
    getOmdbApiKey: jest.fn(),
    getTraktClientId: jest.fn(),
    clearCache: jest.fn(),
  },
}));

jest.mock('../../../plex/services/plexAuthService', () => ({
  __esModule: true,
  default: { resetCaches: jest.fn() },
}));

const syncService = { stop: jest.fn(), startWithSettings: jest.fn() };
jest.mock('../../../plex/services/plexSyncService', () => ({
  getPlexSyncService: () => syncService,
}));

jest.mock('../../../personalization/services/tasteSummaryService', () => ({
  __esModule: true,
  default: { invalidateApiKeyCache: jest.fn() },
}));

const bundled = { detect: jest.fn(), key: jest.fn() };
jest.mock('../../services/bundledJackettService', () => ({
  detectBundledJackett: (...args: unknown[]) => bundled.detect(...args),
  readBundledApiKey: (...args: unknown[]) => bundled.key(...args),
}));

const emailProvider = { testConnection: jest.fn() };
jest.mock('../../../admin/services/emailProviders', () => ({
  getActiveProvider: jest.fn(async () => emailProvider),
  clearAllProviderCaches: jest.fn(),
}));

const relay = { available: true, mode: 'off' as string, setRelayEnabled: jest.fn() };
jest.mock('../../../external-services/services/apnsService', () => ({
  __esModule: true,
  default: {
    isRelayAvailable: () => relay.available,
    getMode: () => relay.mode,
    setRelayEnabled: (...args: unknown[]) => relay.setRelayEnabled(...args),
  },
}));

import { pool } from '../../../../shared/database/db';
import { clearAllProviderCaches, getActiveProvider } from '../../../admin/services/emailProviders';
import tasteSummaryService from '../../../personalization/services/tasteSummaryService';
import { tmdbGet } from '../../../../shared/tmdb/tmdbClient';
import configHelper from '../../../../shared/utils/configHelper';
import setupRouter from '../setup';

const query = pool.query as unknown as jest.Mock;
const tmdb = tmdbGet as unknown as jest.Mock;
const config = configHelper as unknown as Record<string, jest.Mock>;

const ownerRow = { id: 1, plex_id: '321', username: 'owner', email: 'o@example.com', is_admin: true, plex_token: 'owner-plex-token' };
const friendRow = { ...ownerRow, id: 2, username: 'friend', is_admin: false };

let settings: Record<string, string>;
let users: Record<number, typeof ownerRow>;
let fetchMock: jest.Mock;

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api/setup', setupRouter);
  return a;
}

const bearer = (userId: number) => `Bearer ${jwt.sign({ userId }, 'test-secret')}`;

const json = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

const resources = [
  {
    name: 'Basement', clientIdentifier: 'machine-1', provides: 'server', owned: true, accessToken: 'server-token',
    connections: [
      { uri: 'https://1-2-3-4.abc.plex.direct:32400', local: false, relay: false },
      { uri: 'http://192.168.1.10:32400', local: true, relay: false },
    ],
  },
  { name: 'Friend server', clientIdentifier: 'machine-2', provides: 'server', owned: false, accessToken: 'x', connections: [] },
  { name: 'My phone', clientIdentifier: 'phone', provides: 'client,player', owned: true, accessToken: 'y', connections: [] },
];

describe('/api/setup', () => {
  const savedEnv = { ...process.env };
  const savedFetch = global.fetch;

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret';
    delete process.env.APP_URL;
    settings = { setup_completed: 'false', plex_owner_id: '321' };
    users = { 1: ownerRow, 2: friendRow };
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    config.getPlexToken.mockResolvedValue(null);
    config.getTmdbApiKey.mockResolvedValue(null);
    config.getOmdbApiKey.mockResolvedValue(null);
    config.getTraktClientId.mockResolvedValue(null);
    (tasteSummaryService.invalidateApiKeyCache as jest.Mock).mockClear();
    syncService.stop.mockClear();
    syncService.startWithSettings.mockClear();

    query.mockImplementation(async (sql: string, params: unknown[] = []) => {
      if (sql.startsWith('SELECT * FROM users WHERE id')) {
        const row = users[params[0] as number];
        return { rows: row ? [row] : [] };
      }
      if (sql.startsWith('SELECT value FROM settings')) {
        const key = params[0] as string;
        return { rows: key in settings ? [{ value: settings[key] }] : [] };
      }
      if (sql.includes('COUNT(*)')) return { rows: [{ count: 1 }] };
      if (sql.includes('INSERT INTO settings')) {
        settings[params[0] as string] = params[1] as string;
        return { rows: [] };
      }
      if (sql.includes("WHERE key IN ('download_provider_movies', 'download_provider_tv') AND value IN ('putio', 'none')")) {
        for (const key of ['download_provider_movies', 'download_provider_tv']) {
          if (settings[key] === 'putio' || settings[key] === 'none') settings[key] = params[0] as string;
        }
        return { rows: [] };
      }
      throw new Error(`unexpected query: ${sql}`);
    });
  });

  afterAll(() => {
    process.env = savedEnv;
    global.fetch = savedFetch;
  });

  describe('GET /status', () => {
    it('is public and reveals only whether the install is claimed, complete and needs a setup code', async () => {
      const res = await request(app()).get('/api/setup/status');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ claimed: true, completed: false, setupCodeRequired: false });
      expect(res.headers['cache-control']).toBe('no-store');
    });
  });

  describe('owner-only steps', () => {
    it('require a session', async () => {
      const res = await request(app()).get('/api/setup/servers');
      expect(res.status).toBe(401);
    });

    it('refuse a non-admin', async () => {
      const res = await request(app()).get('/api/setup/servers').set('Authorization', bearer(2));
      expect(res.status).toBe(403);
    });

    it('lock once setup is complete', async () => {
      settings.setup_completed = 'true';

      const res = await request(app())
        .post('/api/setup/tmdb')
        .set('Authorization', bearer(1))
        .send({ apiKey: 'k' });

      expect(res.status).toBe(409);
      expect(tmdb).not.toHaveBeenCalled();
    });
  });

  describe('GET /servers', () => {
    it("lists only servers the owner owns, local addresses first, without access tokens", async () => {
      fetchMock.mockResolvedValue(json(resources));

      const res = await request(app()).get('/api/setup/servers').set('Authorization', bearer(1));

      expect(res.status).toBe(200);
      expect(fetchMock.mock.calls[0][1].headers['X-Plex-Token']).toBe('owner-plex-token');
      expect(res.body.servers).toEqual([{
        name: 'Basement',
        machineIdentifier: 'machine-1',
        connections: [
          { uri: 'http://192.168.1.10:32400', local: true, relay: false },
          { uri: 'https://1-2-3-4.abc.plex.direct:32400', local: false, relay: false },
        ],
      }]);
      expect(JSON.stringify(res.body)).not.toContain('server-token');
    });

    it('answers 401 when plex.tv rejects the owner token', async () => {
      fetchMock.mockResolvedValue(json({}, 401));

      const res = await request(app()).get('/api/setup/servers').set('Authorization', bearer(1));

      expect(res.status).toBe(401);
    });
  });

  describe('POST /server', () => {
    const select = (body: Record<string, unknown>) =>
      request(app()).post('/api/setup/server').set('Authorization', bearer(1)).send(body);

    it("stores the address and the server's own token after the server answers", async () => {
      fetchMock
        .mockResolvedValueOnce(json(resources))
        .mockResolvedValueOnce(json({ MediaContainer: { machineIdentifier: 'machine-1' } }));

      const res = await select({ machineIdentifier: 'machine-1', uri: 'http://192.168.1.10:32400/' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ name: 'Basement', uri: 'http://192.168.1.10:32400' });
      expect(fetchMock.mock.calls[1][0]).toBe('http://192.168.1.10:32400/identity');
      expect(fetchMock.mock.calls[1][1].headers['X-Plex-Token']).toBe('server-token');
      expect(settings.plex_server_url).toBe('http://192.168.1.10:32400');
      expect(settings.plex_token).toBe('server-token');
    });

    it('refuses a server the owner does not own', async () => {
      fetchMock.mockResolvedValueOnce(json(resources));

      const res = await select({ machineIdentifier: 'machine-2', uri: 'http://x' });

      expect(res.status).toBe(404);
      expect(settings.plex_token).toBeUndefined();
    });

    it('refuses an address plex.tv does not list, without contacting it', async () => {
      fetchMock.mockResolvedValueOnce(json(resources));

      const res = await select({ machineIdentifier: 'machine-1', uri: 'http://attacker.example:32400' });

      expect(res.status).toBe(400);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(settings.plex_token).toBeUndefined();
    });

    it('saves nothing when the server does not answer', async () => {
      fetchMock
        .mockResolvedValueOnce(json(resources))
        .mockRejectedValueOnce(new Error('ECONNREFUSED'));

      const res = await select({ machineIdentifier: 'machine-1', uri: 'http://192.168.1.10:32400' });

      expect(res.status).toBe(502);
      expect(settings.plex_token).toBeUndefined();
    });

    it('saves nothing when a different server answers', async () => {
      fetchMock
        .mockResolvedValueOnce(json(resources))
        .mockResolvedValueOnce(json({ MediaContainer: { machineIdentifier: 'someone-else' } }));

      const res = await select({ machineIdentifier: 'machine-1', uri: 'http://192.168.1.10:32400' });

      expect(res.status).toBe(502);
      expect(settings.plex_token).toBeUndefined();
    });

    it('requires both fields', async () => {
      const res = await select({ machineIdentifier: 'machine-1' });
      expect(res.status).toBe(400);
    });
  });

  describe('POST /tmdb', () => {
    const save = (apiKey: unknown) =>
      request(app()).post('/api/setup/tmdb').set('Authorization', bearer(1)).send({ apiKey });

    it('checks the key with TMDB, passing it as a param, before storing it', async () => {
      tmdb.mockResolvedValue({ data: {} });

      const res = await save('  abc123  ');

      expect(res.status).toBe(200);
      expect(tmdb).toHaveBeenCalledWith('/configuration', expect.objectContaining({ params: { api_key: 'abc123' } }));
      expect(settings.tmdb_api_key).toBe('abc123');
    });

    it('refuses a key TMDB rejects', async () => {
      tmdb.mockRejectedValue({ response: { status: 401 } });

      const res = await save('bad');

      expect(res.status).toBe(400);
      expect(settings.tmdb_api_key).toBeUndefined();
    });

    it('refuses an empty key without calling TMDB', async () => {
      const res = await save('   ');
      expect(res.status).toBe(400);
      expect(tmdb).not.toHaveBeenCalled();
    });
  });

  describe('POST /app-url', () => {
    const save = (appUrl: unknown) =>
      request(app()).post('/api/setup/app-url').set('Authorization', bearer(1)).send({ appUrl });

    it('normalizes and stores the address', async () => {
      const res = await save(' https://requests.example.com/plex/?x=1 ');

      expect(res.status).toBe(200);
      expect(res.body.appUrl).toBe('https://requests.example.com/plex');
      expect(settings.email_app_url).toBe('https://requests.example.com/plex');
    });

    it.each(['not a url', 'ftp://example.com', 'javascript:alert(1)'])('refuses %s', async (value) => {
      const res = await save(value);
      expect(res.status).toBe(400);
    });
  });

  describe('POST /complete', () => {
    const complete = () => request(app()).post('/api/setup/complete').set('Authorization', bearer(1));

    it('refuses while the Plex server or TMDB key is missing', async () => {
      config.getPlexToken.mockResolvedValue('server-token');

      const res = await complete();

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('TMDB');
      expect(settings.setup_completed).toBe('false');
    });

    it('marks setup complete, after which the steps lock', async () => {
      config.getPlexToken.mockResolvedValue('server-token');
      config.getTmdbApiKey.mockResolvedValue('abc123');

      const res = await complete();

      expect(res.status).toBe(200);
      expect(settings.setup_completed).toBe('true');
      const again = await complete();
      expect(again.status).toBe(409);
    });
  });
  describe('integrations', () => {
    const save = (body: unknown) =>
      request(app()).post('/api/setup/integrations').set('Authorization', bearer(1)).send(body as object);

    it('reports what is configured, counting env-provided keys', async () => {
      config.getOmdbApiKey.mockResolvedValue('from-env');
      settings.putio_enabled = 'false';
      settings.jackett_url = 'http://jackett:9117';

      const res = await request(app()).get('/api/setup/integrations').set('Authorization', bearer(1));

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        omdb: true, fanart: false, trakt: false, anthropic: false,
        putio: { enabled: false, tokenConfigured: false },
        jackett: { url: 'http://jackett:9117', apiKeyConfigured: false },
        plexSync: { enabled: false, intervalMinutes: 60 },
      });
    });

    it('stores only the keys given and leaves the rest alone', async () => {
      settings.fanart_api_key = 'existing-fanart';

      const res = await save({ omdbApiKey: ' omdb-key ', fanartApiKey: '', anthropicApiKey: 'sk-ant-x' });

      expect(res.status).toBe(200);
      expect(settings.omdb_api_key).toBe('omdb-key');
      expect(settings.fanart_api_key).toBe('existing-fanart');
      expect(settings.anthropic_api_key).toBe('sk-ant-x');
      expect(settings).not.toHaveProperty('putio_enabled');
      expect(syncService.stop).not.toHaveBeenCalled();
      expect(tasteSummaryService.invalidateApiKeyCache).toHaveBeenCalled();
      expect(res.body.fanart).toBe(true);
      expect(res.body.anthropic).toBe(true);
    });

    it('refuses to turn put.io on without a token', async () => {
      const res = await save({ putioEnabled: true });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('put.io');
      expect(settings).not.toHaveProperty('putio_enabled');
    });

    it('turns put.io on with a token and a normalized Jackett address', async () => {
      const res = await save({
        putioEnabled: true, putioOauthToken: 'tok', jackettUrl: 'http://jackett:9117/', jackettApiKey: 'jk',
      });

      expect(res.status).toBe(200);
      expect(settings).toMatchObject({
        putio_enabled: 'true', putio_oauth_token: 'tok', jackett_url: 'http://jackett:9117', jackett_api_key: 'jk',
        enable_torrent_search: 'true',
      });
    });

    it('points "Download with" at put.io without overriding a Radarr choice', async () => {
      settings.download_provider_movies = 'radarr';
      settings.download_provider_tv = 'none';
      const res = await save({ putioEnabled: true, putioOauthToken: 'tok' });

      expect(res.status).toBe(200);
      expect(settings.download_provider_movies).toBe('radarr');
      expect(settings.download_provider_tv).toBe('putio');
    });

    it('leaves torrent search off when Jackett has an address but no key', async () => {
      const res = await save({ jackettUrl: 'http://jackett:9117' });

      expect(res.status).toBe(200);
      expect(settings.jackett_url).toBe('http://jackett:9117');
      expect(settings).not.toHaveProperty('enable_torrent_search');
    });

    it('turns torrent search on when a key joins a stored Jackett address', async () => {
      settings.jackett_url = 'http://jackett:9117';

      const res = await save({ jackettApiKey: 'jk' });

      expect(res.status).toBe(200);
      expect(settings.enable_torrent_search).toBe('true');
    });

    it('rejects a Jackett address that is not a URL, saving nothing', async () => {
      const res = await save({ omdbApiKey: 'k', jackettUrl: 'jackett:9117' });

      expect(res.status).toBe(400);
      expect(settings).not.toHaveProperty('omdb_api_key');
    });

    it('saves the library sync schedule and restarts the sync on it', async () => {
      settings.plex_sync_enabled = 'true';

      const res = await save({ plexSyncEnabled: true, plexSyncIntervalMinutes: 30 });

      expect(res.status).toBe(200);
      expect(settings).toMatchObject({ plex_sync_enabled: 'true', plex_sync_interval_minutes: '30' });
      expect(syncService.stop).toHaveBeenCalled();
      expect(syncService.startWithSettings).toHaveBeenCalledWith(true, 30);
      expect(res.body.plexSync).toEqual({ enabled: true, intervalMinutes: 30 });
    });

    it('stops the sync when it is switched off', async () => {
      const res = await save({ plexSyncEnabled: false });

      expect(res.status).toBe(200);
      expect(settings.plex_sync_enabled).toBe('false');
      expect(syncService.stop).toHaveBeenCalled();
      expect(syncService.startWithSettings).not.toHaveBeenCalled();
    });

    it('refuses a sync interval under 15 minutes', async () => {
      const res = await save({ plexSyncEnabled: true, plexSyncIntervalMinutes: 5 });

      expect(res.status).toBe(400);
      expect(settings).not.toHaveProperty('plex_sync_interval_minutes');
    });

    it('locks once setup is complete', async () => {
      settings.setup_completed = 'true';

      const res = await save({ omdbApiKey: 'k' });

      expect(res.status).toBe(409);
    });
  });

  describe('email', () => {
    const save = (body: unknown) =>
      request(app()).post('/api/setup/email').set('Authorization', bearer(1)).send(body as object);
    const smtp = {
      provider: 'smtp', smtpHost: 'smtp.example.com', smtpPort: 587, smtpUsername: 'me',
      smtpPassword: 'app-password', fromAddress: 'requests@example.com', fromName: 'Requests',
    };

    beforeEach(() => {
      (clearAllProviderCaches as jest.Mock).mockClear();
      emailProvider.testConnection.mockReset();
      (getActiveProvider as jest.Mock).mockImplementation(async () => emailProvider);
    });

    it('reports a fresh install as not set up, without secrets', async () => {
      settings.smtp_password = 'stored-secret';
      const res = await request(app()).get('/api/setup/email').set('Authorization', bearer(1));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ provider: 'smtp', configured: false, smtp: { port: 587, passwordSet: true } });
      expect(JSON.stringify(res.body)).not.toContain('stored-secret');
    });

    it('stores SMTP settings, switches email on and clears the provider cache', async () => {
      const res = await save(smtp);
      expect(res.status).toBe(200);
      expect(res.body.configured).toBe(true);
      expect(settings).toMatchObject({
        email_provider: 'smtp', email_notifications_enabled: 'true', smtp_host: 'smtp.example.com',
        smtp_port: '587', smtp_secure: 'false', smtp_username: 'me', smtp_password: 'app-password',
        email_from_address: 'requests@example.com', email_from_name: 'Requests',
      });
      expect(clearAllProviderCaches).toHaveBeenCalled();
    });

    it('defaults to TLS on port 465 and keeps a stored password when none is sent', async () => {
      settings.smtp_password = 'old-password';
      const res = await save({ ...smtp, smtpPort: 465, smtpPassword: '' });
      expect(res.status).toBe(200);
      expect(settings.smtp_secure).toBe('true');
      expect(settings.smtp_password).toBe('old-password');
    });

    it.each([
      [{ smtpHost: '' }, /SMTP server/],
      [{ smtpPort: 70000 }, /port/],
      [{ fromAddress: 'not-an-address' }, /sent from/],
      [{ smtpSecure: 'yes' }, /smtpSecure/],
      [{ provider: 'carrier-pigeon' }, /SMTP or Resend/],
    ])('refuses %j and saves nothing', async (change, message) => {
      const res = await save({ ...smtp, ...change });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(message);
      expect(settings.email_notifications_enabled).toBeUndefined();
      expect(settings.smtp_host).toBeUndefined();
    });

    it('stores Resend settings, and requires a key the first time', async () => {
      const missingKey = await save({ provider: 'resend', resendFromEmail: 'hi@example.com' });
      expect(missingKey.status).toBe(400);
      expect(missingKey.body.error).toMatch(/Resend API key/);

      const res = await save({ provider: 'resend', resendApiKey: 're_123', resendFromEmail: 'hi@example.com' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ provider: 'resend', configured: true, resend: { apiKeySet: true } });
      expect(JSON.stringify(res.body)).not.toContain('re_123');
      expect(settings).toMatchObject({ email_provider: 'resend', resend_api_key: 're_123', resend_from_email: 'hi@example.com' });
    });

    it("tests the saved settings with the provider and passes on its answer", async () => {
      emailProvider.testConnection.mockResolvedValue({ success: false, message: 'Invalid login' });
      const res = await request(app()).post('/api/setup/email/test').set('Authorization', bearer(1)).send({});
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: false, message: 'Invalid login' });
      expect(clearAllProviderCaches).toHaveBeenCalled();
    });

    it('reports a provider that cannot be built as a failed test', async () => {
      (getActiveProvider as jest.Mock).mockRejectedValue(new Error('SMTP host is not set'));
      const res = await request(app()).post('/api/setup/email/test').set('Authorization', bearer(1)).send({});
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: false, message: 'SMTP host is not set' });
    });

    it('is owner-only', async () => {
      const res = await request(app()).post('/api/setup/email').set('Authorization', bearer(2)).send(smtp);
      expect(res.status).toBe(403);
    });
  });

  describe('POST /skip', () => {
    const skip = (step: unknown) =>
      request(app()).post('/api/setup/skip').set('Authorization', bearer(1)).send({ step });

    it('records each skipped step once', async () => {
      await skip('email');
      await skip('email');
      await skip('appUrl');
      const res = await skip('downloads');
      expect(res.status).toBe(200);
      expect(JSON.parse(settings.setup_reminders)).toEqual(['email', 'appUrl', 'downloads']);
    });

    it('refuses a step that cannot be skipped', async () => {
      const res = await skip('plex');
      expect(res.status).toBe(400);
      expect(settings.setup_reminders).toBeUndefined();
    });

    it('refuses jackett, which is a standing reminder rather than a wizard step', async () => {
      const res = await skip('jackett');
      expect(res.status).toBe(400);
      expect(settings.setup_reminders).toBeUndefined();
    });
  });

  describe('bundled Jackett', () => {
    const found = { found: true, url: 'http://jackett:9117', apiKeyFound: true, indexerCount: 2, uiPort: 9117 };

    it('reports what it found', async () => {
      bundled.detect.mockResolvedValue(found);
      const res = await request(app()).get('/api/setup/jackett/bundled').set('Authorization', bearer(1));
      expect(res.status).toBe(200);
      expect(res.body).toEqual(found);
    });

    it('stores its address and key when the owner chooses it', async () => {
      bundled.detect.mockResolvedValue(found);
      bundled.key.mockResolvedValue('bundled-key');
      const res = await request(app()).post('/api/setup/integrations').set('Authorization', bearer(1)).send({ useBundledJackett: true });
      expect(res.status).toBe(200);
      expect(settings).toMatchObject({ jackett_url: 'http://jackett:9117', jackett_api_key: 'bundled-key' });
      expect(JSON.stringify(res.body)).not.toContain('bundled-key');
    });

    it('refuses when the bundled Jackett is not running, saving nothing', async () => {
      bundled.detect.mockResolvedValue({ ...found, found: false });
      bundled.key.mockResolvedValue('bundled-key');
      const res = await request(app()).post('/api/setup/integrations').set('Authorization', bearer(1)).send({ useBundledJackett: true });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/--profile jackett/);
      expect(settings.jackett_url).toBeUndefined();
    });

    it('refuses a non-boolean switch', async () => {
      const res = await request(app()).post('/api/setup/integrations').set('Authorization', bearer(1)).send({ useBundledJackett: 'yes' });
      expect(res.status).toBe(400);
    });
  });

  describe('NAS storage', () => {
    let media: string;

    beforeEach(async () => {
      media = await fs.mkdtemp(path.join(os.tmpdir(), 'media-'));
      await fs.mkdir(path.join(media, 'Movies'));
      await fs.mkdir(path.join(media, 'TV'));
    });

    afterEach(async () => {
      await fs.rm(media, { recursive: true, force: true });
    });

    const post = (route: string, body: unknown) =>
      request(app()).post(`/api/setup${route}`).set('Authorization', bearer(1)).send(body as object);

    it('reports the stored paths and that the default ones are missing', async () => {
      settings.nas_storage_enabled = 'false';
      const res = await request(app()).get('/api/setup/storage').set('Authorization', bearer(1));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ enabled: false, moviesPath: '/media/Movies', tvPath: '/media/TV' });
      expect(res.body.checks.every((c: { ok: boolean }) => !c.ok)).toBe(true);
    });

    it('checks folders without saving them', async () => {
      const res = await post('/storage/check', { moviesPath: `${media}/Movies/`, tvPath: 'relative/tv' });
      expect(res.status).toBe(200);
      expect(res.body.checks[0]).toMatchObject({ library: 'movies', path: `${media}/Movies`, ok: true });
      expect(res.body.checks[1]).toMatchObject({ library: 'tv', ok: false });
      expect(res.body.checks[1].problem).toMatch(/starting with \//);
      expect(settings.nas_movies_path).toBeUndefined();
    });

    it('turns monitoring on once both folders exist', async () => {
      const res = await post('/storage', { enabled: true, moviesPath: `${media}/Movies`, tvPath: `${media}/TV`, capacityGb: 8000 });
      expect(res.status).toBe(200);
      expect(settings).toMatchObject({
        nas_storage_enabled: 'true',
        nas_movies_path: `${media}/Movies`,
        nas_tv_path: `${media}/TV`,
        nas_total_capacity_gb: '8000',
      });
      expect(res.body.enabled).toBe(true);
    });

    it('refuses to turn on with a missing folder, saving nothing', async () => {
      const res = await post('/storage', { enabled: true, moviesPath: `${media}/Movies`, tvPath: `${media}/Nope` });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/doesn't exist in the container/);
      expect(settings.nas_storage_enabled).toBeUndefined();
      expect(settings.nas_movies_path).toBeUndefined();
    });

    it('turns monitoring off without needing the folders', async () => {
      settings.nas_storage_enabled = 'true';
      const res = await post('/storage', { enabled: false });
      expect(res.status).toBe(200);
      expect(settings.nas_storage_enabled).toBe('false');
    });

    it('refuses a bad switch or drive size', async () => {
      expect((await post('/storage', { enabled: 'yes' })).status).toBe(400);
      expect((await post('/storage', { enabled: false, capacityGb: -1 })).status).toBe(400);
    });

    it('locks once setup is complete', async () => {
      settings.setup_completed = 'true';
      expect((await post('/storage', { enabled: false })).status).toBe(409);
    });
  });

  describe('push relay', () => {
    const post = (body: unknown) =>
      request(app()).post('/api/setup/push-relay').set('Authorization', bearer(1)).send(body as object);

    beforeEach(() => {
      relay.available = true;
      relay.mode = 'off';
      relay.setRelayEnabled.mockReset();
      relay.setRelayEnabled.mockImplementation(async (enabled: boolean) => { relay.mode = enabled ? 'relay' : 'off'; });
    });

    it('reports that the relay is offered and off by default', async () => {
      const res = await request(app()).get('/api/setup/push-relay').set('Authorization', bearer(1));
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ available: true, enabled: false });
    });

    it('tells the wizard to skip the step on a server with its own Apple key', async () => {
      relay.available = false;
      relay.mode = 'direct';
      const res = await request(app()).get('/api/setup/push-relay').set('Authorization', bearer(1));
      expect(res.body).toEqual({ available: false, enabled: false });
    });

    it('turns the relay on and off for the owner', async () => {
      const on = await post({ enabled: true });
      expect(on.status).toBe(200);
      expect(on.body).toEqual({ available: true, enabled: true });
      expect(relay.setRelayEnabled).toHaveBeenCalledWith(true);

      const offRes = await post({ enabled: false });
      expect(offRes.body.enabled).toBe(false);
    });

    it('refuses anything but true or false', async () => {
      expect((await post({ enabled: 'yes' })).status).toBe(400);
      expect(relay.setRelayEnabled).not.toHaveBeenCalled();
    });

    it('refuses a non-admin', async () => {
      const res = await request(app()).post('/api/setup/push-relay').set('Authorization', bearer(2)).send({ enabled: true });
      expect(res.status).toBe(403);
      expect(relay.setRelayEnabled).not.toHaveBeenCalled();
    });
  });
});
