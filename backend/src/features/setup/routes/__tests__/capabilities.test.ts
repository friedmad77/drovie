/// <reference types="jest" />

/**
 * GET /api/capabilities: which optional integrations are set up.
 *
 * Pinned:
 *  - needs a signed-in user, but no admin role;
 *  - answers booleans only (no keys, URLs or tokens);
 *  - each flag follows its own integration, and a check that throws reads as
 *    "not set up" instead of failing the whole answer.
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
}));

jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: { getOmdbApiKey: jest.fn(), getTraktClientId: jest.fn() },
}));

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { isJackettConfigured: jest.fn(), isPutioConfigured: jest.fn(), getSetting: jest.fn() },
}));

jest.mock('../../../admin/services/emailService', () => ({
  __esModule: true,
  default: { isConfigured: jest.fn() },
}));

import configHelper from '../../../../shared/utils/configHelper';
import settingsService from '../../../admin/services/settingsService';
import emailService from '../../../admin/services/emailService';
import capabilitiesRouter from '../capabilities';

const config = configHelper as unknown as Record<string, jest.Mock>;
const settingsMock = settingsService as unknown as Record<string, jest.Mock>;
const email = emailService as unknown as Record<string, jest.Mock>;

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
  config.getOmdbApiKey.mockResolvedValue(null);
  config.getTraktClientId.mockResolvedValue(null);
  email.isConfigured.mockResolvedValue(false);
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
