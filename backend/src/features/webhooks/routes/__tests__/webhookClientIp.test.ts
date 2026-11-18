import express from 'express';
import request from 'supertest';

const logWebhookCall = jest.fn().mockResolvedValue(undefined);

jest.mock('../../utils/webhookAuth', () => ({
  WebhookAuth: {
    isWebhookEnabled: jest.fn().mockResolvedValue(false),
    logWebhookCall: (...args: unknown[]) => logWebhookCall(...args),
  },
}));
jest.mock('../../middleware/rateLimiter', () => ({
  webhookRateLimiter: { middleware: (_req: unknown, _res: unknown, next: () => void) => next() },
}));
jest.mock('../../../admin/services/settingsService', () => ({ __esModule: true, default: { getSetting: jest.fn() } }));
jest.mock('../../../admin/services/schedulerService', () => ({ SchedulerService: {} }));
jest.mock('../../../plex/services/plexAvailabilityService', () => ({ getPlexAvailabilityService: jest.fn() }));
jest.mock('../../../plex/services/plexSyncService', () => ({ getPlexSyncService: jest.fn() }));
jest.mock('../../../plex/services/plexSearchService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../personalization/services/plexScrobbleSignalService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../requests/services/availabilityCheckService', () => ({ createAvailabilityCheckService: jest.fn() }));
jest.mock('../../services/tvRequestReconciler', () => ({}));
jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../../shared/middleware/auth', () => ({
  authenticateToken: (_req: unknown, res: { status: (n: number) => { json: (b: unknown) => void } }) => res.status(401).json({}),
  requireAdmin: jest.fn(),
}));
jest.mock('../../../../shared/services/sseManager', () => ({ sseManager: {} }));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));

import webhookRouter from '../webhook';

function app(trustProxy: boolean | number) {
  const a = express();
  a.set('trust proxy', trustProxy);
  a.use(express.json());
  a.use('/api/webhooks', webhookRouter);
  return a;
}

const loggedIp = () => (logWebhookCall.mock.calls.at(-1)?.[0] as { ipAddress: string }).ipAddress;

describe('webhook client IP (PLX-397)', () => {
  beforeEach(() => logWebhookCall.mockClear());

  it('ignores a spoofed X-Forwarded-For when no proxy is trusted', async () => {
    await request(app(false)).post('/api/webhooks/plex-check').set('X-Forwarded-For', '10.9.9.9').send({}).expect(503);
    expect(loggedIp()).not.toBe('10.9.9.9');
  });

  it('uses the forwarded address once a proxy is trusted', async () => {
    await request(app(1)).post('/api/webhooks/plex-check').set('X-Forwarded-For', '10.9.9.9').send({}).expect(503);
    expect(loggedIp()).toBe('10.9.9.9');
  });

  it('answers 413 for an oversized Plex upload', async () => {
    await request(app(false))
      .post('/api/webhooks/plex-event')
      .attach('thumb', Buffer.alloc(6 * 1024 * 1024), 'thumb.jpg')
      .expect(413);
  });
});
