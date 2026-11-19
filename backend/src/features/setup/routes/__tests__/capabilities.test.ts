/// <reference types="jest" />

/**
 * GET /api/capabilities: which optional integrations are set up.
 *
 * Pinned:
 *  - needs a signed-in user, but no admin role;
 *  - answers booleans only (no keys, URLs or tokens);
 *  - each flag follows its own integration, and a check that throws reads as
 *    "not set up" instead of failing the whole answer.
 *
 * GET /api/capabilities/reminders (admin): setup steps the owner skipped,
 * each dropping off once it is set up or dismissed.
 */

import express from 'express';
import request from 'supertest';

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
  }),
}));

jest.mock('../../../../shared/middleware/auth', () => ({
  authenticateToken: (req: { headers: Record<string, string> }, res: { status: (n: number) => { json: (b: unknown) => void } }, next: () => void) => {
    if (!req.headers.authorization) return res.status(401).json({ error: 'Access token required' });
    next();
  },
  requireAdmin: (req: { headers: Record<string, string> }, res: { status: (n: number) => { json: (b: unknown) => void } }, next: () => void) => {
    if (req.headers['x-test-admin'] !== 'yes') return res.status(403).json({ error: 'Admin access required' });
    next();
  },
}));

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: { getOmdbApiKey: jest.fn(), getTraktClientId: jest.fn() },
}));

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { isJackettConfigured: jest.fn(), isPutioConfigured: jest.fn(), getSetting: jest.fn(), getDownloadProvider: jest.fn() },
}));

jest.mock('../../../admin/services/emailService', () => ({
  __esModule: true,
  default: { isConfigured: jest.fn() },
}));

import configHelper from '../../../../shared/utils/configHelper';
import { pool } from '../../../../shared/database/db';
import settingsService from '../../../admin/services/settingsService';
import emailService from '../../../admin/services/emailService';
import capabilitiesRouter from '../capabilities';

const config = configHelper as unknown as Record<string, jest.Mock>;
const settingsMock = settingsService as unknown as Record<string, jest.Mock>;
const email = emailService as unknown as Record<string, jest.Mock>;

const query = pool.query as unknown as jest.Mock;

let settings: Record<string, string>;

function app() {
  const a = express();
  a.use('/api/capabilities', capabilitiesRouter);
  return a;
}

const get = () => request(app()).get('/api/capabilities').set('Authorization', 'Bearer x');

beforeEach(() => {
  jest.clearAllMocks();
  settings = {};
  settingsMock.getSetting.mockImplementation(async (key: string) =>
    key in settings ? { key, value: settings[key] } : null);
  settingsMock.isJackettConfigured.mockResolvedValue(false);
  settingsMock.isPutioConfigured.mockResolvedValue(false);
  settingsMock.getDownloadProvider.mockResolvedValue('none');
  config.getOmdbApiKey.mockResolvedValue(null);
  config.getTraktClientId.mockResolvedValue(null);
  email.isConfigured.mockResolvedValue(false);
  delete process.env.APP_URL;
  query.mockImplementation(async (sql: string, params: unknown[] = []) => {
    if (sql.includes("key IN ('download_provider_movies', 'download_provider_tv')")) {
      return { rows: ['download_provider_movies', 'download_provider_tv'].filter(k => k in settings).map(k => ({ value: settings[k] })) };
    }
    if (sql.startsWith('SELECT value FROM settings')) {
      const key = params[0] as string;
      return { rows: key in settings ? [{ value: settings[key] }] : [] };
    }
    if (sql.includes('INSERT INTO settings')) {
      settings[params[0] as string] = params[1] as string;
      return { rows: [] };
    }
    throw new Error(`unexpected query: ${sql}`);
  });
});

describe('GET /api/capabilities', () => {
  it('needs a signed-in user', async () => {
    const res = await request(app()).get('/api/capabilities');
    expect(res.status).toBe(401);
  });

  it('reports a fresh install as having nothing optional set up', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      torrentSearch: false, downloads: false, ratings: false, artwork: false,
      trakt: false, aiSummaries: false, plexSync: false, email: false,
      downloadWith: { movies: 'none', tv: 'none' },
    });
  });

  it('turns each flag on from its own integration, as booleans only', async () => {
    settingsMock.isJackettConfigured.mockResolvedValue(true);
    settingsMock.isPutioConfigured.mockResolvedValue(true);
    config.getOmdbApiKey.mockResolvedValue('omdb-secret');
    config.getTraktClientId.mockResolvedValue('trakt-secret');
    email.isConfigured.mockResolvedValue(true);
    settings = { fanart_api_key: 'fanart-secret', anthropic_api_key: 'sk-ant-secret', plex_sync_enabled: 'true' };

    const res = await get();
    expect(res.body).toEqual({
      torrentSearch: true, downloads: true, ratings: true, artwork: true,
      trakt: true, aiSummaries: true, plexSync: true, email: true,
      downloadWith: { movies: 'none', tv: 'none' },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/secret/);
  });

  it('treats a blank key and a sync value other than "true" as off', async () => {
    settings = { fanart_api_key: '   ', anthropic_api_key: '', plex_sync_enabled: 'yes' };
    const res = await get();
    expect(res.body).toMatchObject({ artwork: false, aiSummaries: false, plexSync: false });
  });

  it('reads a check that throws as not set up and still answers the rest', async () => {
    email.isConfigured.mockRejectedValue(new Error('smtp down'));
    settingsMock.isJackettConfigured.mockResolvedValue(true);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: false, torrentSearch: true });
  });
});

describe('GET /api/capabilities downloadWith', () => {
  it('reports "Download with" per media type', async () => {
    settingsMock.getDownloadProvider.mockImplementation(async (type: string) => (type === 'movie' ? 'radarr' : 'sonarr'));
    expect((await get()).body.downloadWith).toEqual({ movies: 'radarr', tv: 'sonarr' });
  });

  it('never reports a provider that does not fit the media type', async () => {
    settingsMock.getDownloadProvider.mockResolvedValue('sonarr');
    expect((await get()).body.downloadWith).toEqual({ movies: 'none', tv: 'sonarr' });
  });

  it('reads a provider lookup that throws as off and still answers', async () => {
    settingsMock.getDownloadProvider.mockRejectedValue(new Error('db down'));
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.downloadWith).toEqual({ movies: 'none', tv: 'none' });
  });
});

describe('setup reminders', () => {
  const admin = (r: request.Test) => r.set('Authorization', 'Bearer x').set('x-test-admin', 'yes');
  const list = () => admin(request(app()).get('/api/capabilities/reminders'));

  // Jackett's standing reminder dismissed, so these tests see only skipped steps.
  beforeEach(() => { settings.setup_reminders_dismissed = JSON.stringify(['jackett']); });

  it('is admin-only', async () => {
    const res = await request(app()).get('/api/capabilities/reminders').set('Authorization', 'Bearer x');
    expect(res.status).toBe(403);
  });

  it('lists nothing when no step was skipped', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reminders: [] });
  });

  it('lists skipped steps that still are not set up', async () => {
    settings.setup_reminders = JSON.stringify(['appUrl', 'email', 'integrations']);
    const res = await list();
    expect(res.body).toEqual({ reminders: ['appUrl', 'email', 'integrations'] });
  });

  it('drops a step once it is set up', async () => {
    settings.setup_reminders = JSON.stringify(['appUrl', 'email', 'integrations']);
    settings.email_app_url = 'https://requests.example.com';
    email.isConfigured.mockResolvedValue(true);
    config.getOmdbApiKey.mockResolvedValue('omdb-key');
    const res = await list();
    expect(res.body).toEqual({ reminders: [] });
  });

  it('drops the downloads reminder once a download client is chosen', async () => {
    settings.setup_reminders = JSON.stringify(['downloads']);
    settings.download_provider_movies = 'none';
    settings.download_provider_tv = 'none';
    expect((await list()).body).toEqual({ reminders: ['downloads'] });
    settings.download_provider_tv = 'sonarr';
    expect((await list()).body).toEqual({ reminders: [] });
  });

  it('counts an APP_URL from the environment as an address', async () => {
    process.env.APP_URL = 'https://env.example.com';
    settings.setup_reminders = JSON.stringify(['appUrl']);
    const res = await list();
    expect(res.body).toEqual({ reminders: [] });
  });

  it('ignores an unreadable stored value and unknown items', async () => {
    settings.setup_reminders = 'not json';
    expect((await list()).body).toEqual({ reminders: [] });
    settings.setup_reminders = JSON.stringify(['email', 'bogus']);
    expect((await list()).body).toEqual({ reminders: ['email'] });
  });

  it('dismisses one reminder and keeps the rest', async () => {
    settings.setup_reminders = JSON.stringify(['email', 'integrations']);
    const res = await admin(request(app()).post('/api/capabilities/reminders/email/dismiss'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reminders: ['integrations'] });
    expect(JSON.parse(settings.setup_reminders)).toEqual(['integrations']);
  });

  it('refuses to dismiss an unknown reminder', async () => {
    const res = await admin(request(app()).post('/api/capabilities/reminders/bogus/dismiss'));
    expect(res.status).toBe(400);
  });
});

describe('Jackett needs-setup reminder', () => {
  const admin = (r: request.Test) => r.set('Authorization', 'Bearer x').set('x-test-admin', 'yes');
  const list = () => admin(request(app()).get('/api/capabilities/reminders'));

  it('flags Jackett while torrent search is not set up, with no skipped step stored', async () => {
    const res = await list();
    expect(res.body).toEqual({ reminders: ['jackett'] });
  });

  it('lists it after the skipped steps', async () => {
    settings.setup_reminders = JSON.stringify(['email']);
    expect((await list()).body).toEqual({ reminders: ['email', 'jackett'] });
  });

  it('drops it once Jackett is set up and switched on', async () => {
    settingsMock.isJackettConfigured.mockResolvedValue(true);
    expect((await list()).body).toEqual({ reminders: [] });
  });

  it('drops it when Radarr and Sonarr download both media types', async () => {
    settingsMock.getDownloadProvider.mockImplementation(async (type: string) => (type === 'movie' ? 'radarr' : 'sonarr'));
    expect((await list()).body).toEqual({ reminders: [] });
  });

  it('keeps it while either media type still downloads with put.io', async () => {
    settingsMock.getDownloadProvider.mockImplementation(async (type: string) => (type === 'movie' ? 'radarr' : 'putio'));
    expect((await list()).body).toEqual({ reminders: ['jackett'] });
  });

  it('stays dismissed, without touching the skipped steps', async () => {
    settings.setup_reminders = JSON.stringify(['email']);
    const res = await admin(request(app()).post('/api/capabilities/reminders/jackett/dismiss'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reminders: ['email'] });
    expect(JSON.parse(settings.setup_reminders_dismissed)).toEqual(['jackett']);
    expect(JSON.parse(settings.setup_reminders)).toEqual(['email']);
    expect((await list()).body).toEqual({ reminders: ['email'] });
  });

  it('ignores a stored jackett entry, so only the live state decides', async () => {
    settings.setup_reminders = JSON.stringify(['jackett']);
    settingsMock.isJackettConfigured.mockResolvedValue(true);
    expect((await list()).body).toEqual({ reminders: [] });
  });
});
