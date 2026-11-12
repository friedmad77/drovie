/// <reference types="jest" />

/**
 * Saving a Plex sync setting through the generic Settings routes must reach
 * the running sync timer. Before this, the Settings page wrote
 * plex_sync_enabled / plex_sync_interval_minutes to the table and nothing told
 * the service, so its status read "Stopped" until the app restarted.
 */

import express from 'express';
import request from 'supertest';

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));
jest.mock('../../../../shared/middleware/auth', () => ({
  authenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../services/settingsService', () => ({
  __esModule: true,
  default: {
    updateSetting: jest.fn(),
    updateMultipleSettings: jest.fn(),
    getSetting: jest.fn(),
  },
}));
jest.mock('../../../../shared/utils/configHelper', () => ({ __esModule: true, default: { clearCache: jest.fn() } }));
jest.mock('../../../movies/routes/index', () => ({ clearAllCaches: jest.fn(), getCacheStats: jest.fn(), clearMovieCache: jest.fn() }));
const scheduler = { applyStoredSettings: jest.fn() };
jest.mock('../../services/schedulerService', () => ({ SchedulerService: { getInstance: () => scheduler } }));
jest.mock('../../services/emailService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/auditLogService', () => ({ __esModule: true, default: { logEvent: jest.fn() } }));
jest.mock('../../../webhooks/utils/webhookAuth', () => ({ WebhookAuth: {} }));
jest.mock('../../services/emailProviders', () => ({
  resendEmailProvider: {}, smtpEmailProvider: {}, getActiveProvider: jest.fn(), clearAllProviderCaches: jest.fn(),
}));
jest.mock('../../../movies/services/traktService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../plex/services/plexSearchService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/sectionConfigService', () => ({ buildSectionConfig: jest.fn() }));
jest.mock('../../../personalization/services/tasteSummaryService', () => ({
  __esModule: true, default: { invalidateApiKeyCache: jest.fn() },
}));
jest.mock('../../../personalization/services/forYouAggregator', () => ({ __esModule: true, default: {} }));

const plexSync = { applyStoredSettings: jest.fn() };
jest.mock('../../../plex/services/plexSyncService', () => ({ getPlexSyncService: () => plexSync }));

import settingsService from '../../services/settingsService';
import settingsRouter from '../settings';

const settings = settingsService as unknown as Record<string, jest.Mock>;

const app = () => {
  const a = express();
  a.use(express.json());
  a.use('/api/settings', settingsRouter);
  return a;
};

describe('Settings routes and the Plex sync timer', () => {
  // jest.config resets mock implementations between tests.
  beforeEach(() => {
    plexSync.applyStoredSettings.mockClear();
    scheduler.applyStoredSettings.mockClear();
    settings.updateSetting.mockImplementation(async (key: string, value: string) => ({ key, value, is_sensitive: false }));
    settings.updateMultipleSettings.mockImplementation(async (updates: Array<{ key: string; value: string }>) =>
      updates.map(u => ({ ...u, is_sensitive: false })));
  });

  it('re-applies the sync timer when a sync key is saved on its own', async () => {
    const res = await request(app()).put('/api/settings/plex_sync_enabled').send({ value: 'true' });
    expect(res.status).toBe(200);
    expect(plexSync.applyStoredSettings).toHaveBeenCalledTimes(1);
  });

  it('re-applies it once when a batch save includes sync keys', async () => {
    const res = await request(app()).put('/api/settings').send([
      { key: 'plex_sync_enabled', value: 'false' },
      { key: 'plex_sync_interval_minutes', value: '30' },
      { key: 'omdb_api_key', value: 'x' },
    ]);
    expect(res.status).toBe(200);
    expect(plexSync.applyStoredSettings).toHaveBeenCalledTimes(1);
  });

  it('leaves the timers alone for other settings', async () => {
    await request(app()).put('/api/settings/plex_sync_full_scan_hours').send({ value: '24' });
    await request(app()).put('/api/settings').send([{ key: 'omdb_api_key', value: 'x' }]);
    expect(plexSync.applyStoredSettings).not.toHaveBeenCalled();
    expect(scheduler.applyStoredSettings).not.toHaveBeenCalled();
  });

  it('re-applies the background scheduler when its switch or interval is saved', async () => {
    await request(app()).put('/api/settings/plex_auto_detection').send({ value: 'false' });
    expect(scheduler.applyStoredSettings).toHaveBeenCalledTimes(1);
    await request(app()).put('/api/settings').send([
      { key: 'plex_auto_detection', value: 'true' },
      { key: 'plex_detection_interval_minutes', value: '10' },
    ]);
    expect(scheduler.applyStoredSettings).toHaveBeenCalledTimes(2);
    expect(plexSync.applyStoredSettings).not.toHaveBeenCalled();
  });
});
