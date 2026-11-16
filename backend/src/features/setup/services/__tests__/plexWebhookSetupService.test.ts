/// <reference types="jest" />
// PLX-343: the wizard's Plex webhook card.

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn(), updateSetting: jest.fn() },
}));

import settingsService from '../../../admin/services/settingsService';
import { WebhookAuth } from '../../../webhooks/utils/webhookAuth';
import { plexWebhookSetupService, plexWebhookUrl } from '../plexWebhookSetupService';

const getSetting = settingsService.getSetting as jest.Mock;
const updateSetting = settingsService.updateSetting as jest.Mock;

beforeEach(() => {
  getSetting.mockReset();
  updateSetting.mockReset();
});

describe('plexWebhookUrl', () => {
  it('puts the key in the query, since Plex cannot send headers, at the origin root', () => {
    expect(plexWebhookUrl('https://example.com/drovie/', 'a+b'))
      .toBe('https://example.com/api/webhooks/plex-event?api_key=a%2Bb');
  });
});

describe('plexWebhookSetupService', () => {
  it('reports status without revealing the key', async () => {
    getSetting.mockImplementation(async (key: string) =>
      key === 'webhook_enabled' ? { value: 'false' } : { value: '$2b$hash' });
    expect(await plexWebhookSetupService.getStatus()).toEqual({ enabled: false, keyConfigured: true });
  });

  it('issues a fresh key that verifies against what it stores, and turns webhooks on', async () => {
    const result = await plexWebhookSetupService.enable('https://example.com');

    const key = new URL(result.url).searchParams.get('api_key')!;
    expect(result.url.startsWith('https://example.com/api/webhooks/plex-event?api_key=')).toBe(true);
    const storedHash = updateSetting.mock.calls.find(c => c[0] === 'webhook_api_key')![1];
    expect(storedHash).not.toBe(key);
    expect(await WebhookAuth.verifyApiKey(key, storedHash)).toBe(true);
    expect(updateSetting).toHaveBeenCalledWith('webhook_enabled', 'true');
    expect(result.enabled).toBe(true);
  });

  it('turns webhooks off and forgets the key, so the old URL stops working', async () => {
    expect(await plexWebhookSetupService.disable()).toEqual({ enabled: false, keyConfigured: false });
    expect(updateSetting).toHaveBeenCalledWith('webhook_enabled', 'false');
    expect(updateSetting).toHaveBeenCalledWith('webhook_api_key', '');
  });
});
