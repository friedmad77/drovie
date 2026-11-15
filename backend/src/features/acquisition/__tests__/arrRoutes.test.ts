/**
 * POST /api/arr/:app/test (PLX-219): the settings page's Test button and the
 * source of its quality profile / root folder / tag pickers.
 */
import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';

jest.mock('../../../shared/middleware/auth', () => ({
  __esModule: true,
  authenticateToken: (req: Request & { user?: unknown }, _res: Response, next: NextFunction) => {
    req.user = { id: 1, username: 'admin', isAdmin: true };
    next();
  },
  requireAdmin: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
  }),
}));

jest.mock('../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getArrConfig: jest.fn() },
}));

import settingsService from '../../admin/services/settingsService';
import { ArrClient } from '../arr/arrClient';
import { createArrRouter } from '../routes/arr';

const getArrConfig = settingsService.getArrConfig as jest.Mock;

function savedConfig(overrides: Record<string, unknown> = {}) {
  return {
    url: 'http://saved-radarr:7878',
    apiKey: 'saved-key',
    qualityProfileId: null,
    rootFolder: null,
    tags: [],
    minimumAvailability: 'released',
    seriesType: 'standard',
    seasonFolder: true,
    ...overrides,
  };
}

function appWith(fetchImpl: jest.Mock) {
  const app = express();
  app.use(express.json());
  app.use('/api/arr', createArrRouter((arrApp, url, apiKey) =>
    new ArrClient(arrApp, { url, apiKey }, 1000, fetchImpl as unknown as typeof fetch)));
  return app;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

function healthyRadarr() {
  return jest.fn(async (url: string) => {
    if (url.endsWith('/system/status')) return json({ appName: 'Radarr', version: '5.14.0' });
    if (url.endsWith('/qualityprofile')) return json([{ id: 4, name: 'HD-1080p' }]);
    if (url.endsWith('/rootfolder')) return json([{ id: 1, path: '/movies', freeSpace: 100, accessible: true }]);
    if (url.endsWith('/tag')) return json([{ id: 2, label: 'drovie' }]);
    return json({}, 404);
  });
}

beforeEach(() => {
  getArrConfig.mockReset().mockResolvedValue(savedConfig());
});

describe('POST /api/arr/:app/test', () => {
  it('returns the version and the picker options', async () => {
    const fetchImpl = healthyRadarr();
    const res = await request(appWith(fetchImpl))
      .post('/api/arr/radarr/test')
      .send({ url: 'http://radarr:7878/', apiKey: 'typed-key' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      app: 'radarr',
      url: 'http://radarr:7878',
      appName: 'Radarr',
      version: '5.14.0',
      qualityProfiles: [{ id: 4, name: 'HD-1080p' }],
      rootFolders: [{ id: 1, path: '/movies', freeSpace: 100, accessible: true }],
      tags: [{ id: 2, label: 'drovie' }],
    });
    const [firstUrl, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(firstUrl).toBe('http://radarr:7878/api/v3/system/status');
    expect((init.headers as Record<string, string>)['X-Api-Key']).toBe('typed-key');
  });

  it('falls back to the saved address and key when the body has none', async () => {
    const fetchImpl = healthyRadarr();
    const res = await request(appWith(fetchImpl)).post('/api/arr/radarr/test').send({});

    expect(res.status).toBe(200);
    expect(getArrConfig).toHaveBeenCalledWith('radarr');
    const [firstUrl, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(firstUrl).toBe('http://saved-radarr:7878/api/v3/system/status');
    expect((init.headers as Record<string, string>)['X-Api-Key']).toBe('saved-key');
  });

  it('treats the masked placeholder as "use the saved key"', async () => {
    const fetchImpl = healthyRadarr();
    await request(appWith(fetchImpl)).post('/api/arr/radarr/test').send({ apiKey: '••••••••' });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)['X-Api-Key']).toBe('saved-key');
  });

  it('answers 400 with the admin-facing message when nothing is configured', async () => {
    getArrConfig.mockResolvedValue(savedConfig({ url: null, apiKey: null }));
    const fetchImpl = jest.fn();
    const res = await request(appWith(fetchImpl)).post('/api/arr/sonarr/test').send({});

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, kind: 'not_configured', error: 'Add the Sonarr address and API key first.' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('answers 400 when the key is rejected', async () => {
    const fetchImpl = jest.fn(async () => json({}, 401));
    const res = await request(appWith(fetchImpl)).post('/api/arr/radarr/test').send({});
    expect(res.status).toBe(400);
    expect(res.body.kind).toBe('unauthorized');
  });

  it('answers 404 for an app it does not know', async () => {
    const res = await request(appWith(jest.fn())).post('/api/arr/lidarr/test').send({});
    expect(res.status).toBe(404);
  });

  it('answers 500 without detail for an unexpected failure', async () => {
    getArrConfig.mockRejectedValue(new Error('db down'));
    const res = await request(appWith(jest.fn())).post('/api/arr/radarr/test').send({});
    expect(res.status).toBe(500);
    expect(res.body.error).not.toMatch(/db down/);
  });
});

describe('POST /api/arr/radarr/webhook (PLX-222)', () => {
  function webhookApp() {
    const pollSoon = jest.fn();
    const sonarrPollSoon = jest.fn();
    const app = express();
    app.use(express.json());
    app.use('/api/arr', createArrRouter(undefined, { radarr: { pollSoon }, sonarr: { pollSoon: sonarrPollSoon } }));
    return { app, pollSoon, sonarrPollSoon };
  }

  beforeEach(() => getArrConfig.mockReset().mockResolvedValue(savedConfig()));

  it('polls the queue now when Radarr grabs or imports a movie', async () => {
    const { app, pollSoon } = webhookApp();
    await request(app).post('/api/arr/radarr/webhook').set('X-Api-Key', 'saved-key').send({ eventType: 'Grab' }).expect(200);
    await request(app).post('/api/arr/radarr/webhook?apikey=saved-key').send({ eventType: 'Download' }).expect(200);
    await request(app).post('/api/arr/radarr/webhook').auth('radarr', 'saved-key').send({ eventType: 'Download' }).expect(200);
    expect(pollSoon).toHaveBeenCalledTimes(3);
  });

  it('answers Radarr\'s Test event without polling', async () => {
    const { app, pollSoon } = webhookApp();
    await request(app).post('/api/arr/radarr/webhook').set('X-Api-Key', 'saved-key').send({ eventType: 'Test' }).expect(200, { ok: true });
    expect(pollSoon).not.toHaveBeenCalled();
  });

  it('rejects a missing or wrong key', async () => {
    const { app, pollSoon } = webhookApp();
    await request(app).post('/api/arr/radarr/webhook').send({ eventType: 'Grab' }).expect(401);
    await request(app).post('/api/arr/radarr/webhook').set('X-Api-Key', 'wrong').send({ eventType: 'Grab' }).expect(401);
    getArrConfig.mockResolvedValue(savedConfig({ apiKey: null }));
    await request(app).post('/api/arr/radarr/webhook').set('X-Api-Key', '').send({ eventType: 'Grab' }).expect(401);
    expect(pollSoon).not.toHaveBeenCalled();
  });

  it('polls the Sonarr queue for Sonarr\'s events, checked against Sonarr\'s key (PLX-221)', async () => {
    const { app, pollSoon, sonarrPollSoon } = webhookApp();
    await request(app).post('/api/arr/sonarr/webhook').set('X-Api-Key', 'saved-key').send({ eventType: 'Download' }).expect(200);
    await request(app).post('/api/arr/sonarr/webhook').set('X-Api-Key', 'saved-key').send({ eventType: 'Test' }).expect(200);
    expect(sonarrPollSoon).toHaveBeenCalledTimes(1);
    expect(pollSoon).not.toHaveBeenCalled();
    expect(getArrConfig).toHaveBeenCalledWith('sonarr');
  });

  it('404s for an unknown app', async () => {
    const { app } = webhookApp();
    await request(app).post('/api/arr/lidarr/webhook').set('X-Api-Key', 'saved-key').send({ eventType: 'Grab' }).expect(404);
  });
});
