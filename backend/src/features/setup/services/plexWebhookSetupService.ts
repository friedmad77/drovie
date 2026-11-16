import settingsService from '../../admin/services/settingsService';
import { WebhookAuth } from '../../webhooks/utils/webhookAuth';

/**
 * The Plex webhook card on the setup wizard's Extras step (PLX-343).
 *
 * Plex's webhook form takes a URL and nothing else, so the key rides in the
 * `api_key` query parameter the webhook route already accepts. The key is
 * stored hashed, which means the full URL can only be shown at the moment
 * the key is made: turning the webhook on always issues a fresh key.
 */

export const PLEX_WEBHOOK_PATH = '/api/webhooks/plex-event';

export interface PlexWebhookSetupStatus {
  enabled: boolean;
  keyConfigured: boolean;
}

export interface PlexWebhookEnableResult extends PlexWebhookSetupStatus {
  /** The URL to paste into Plex, key included. Shown once. */
  url: string;
}

/**
 * The API lives at the root of the app's origin even when the app is under a
 * sub-path such as /drovie (as Settings › Webhooks builds it), so only the
 * origin of the saved address is used.
 */
export function plexWebhookUrl(appUrl: string, apiKey: string): string {
  return `${new URL(appUrl).origin}${PLEX_WEBHOOK_PATH}?api_key=${encodeURIComponent(apiKey)}`;
}

class PlexWebhookSetupService {
  async getStatus(): Promise<PlexWebhookSetupStatus> {
    const [enabled, key] = await Promise.all([
      settingsService.getSetting('webhook_enabled'),
      settingsService.getSetting('webhook_api_key'),
    ]);
    return { enabled: enabled?.value === 'true', keyConfigured: !!key?.value };
  }

  /** Issue a new key, turn webhooks on, and return the full URL for Plex. */
  async enable(appUrl: string): Promise<PlexWebhookEnableResult> {
    const apiKey = WebhookAuth.generateApiKey();
    await settingsService.updateSetting('webhook_api_key', await WebhookAuth.hashApiKey(apiKey));
    await settingsService.updateSetting('webhook_enabled', 'true');
    return { enabled: true, keyConfigured: true, url: plexWebhookUrl(appUrl, apiKey) };
  }

  /**
   * Turn the webhook off and forget its key, so the URL saved in Plex stops
   * working at once. Turning it on again issues a new URL.
   */
  async disable(): Promise<PlexWebhookSetupStatus> {
    await settingsService.updateSetting('webhook_enabled', 'false');
    await settingsService.updateSetting('webhook_api_key', '');
    return { enabled: false, keyConfigured: false };
  }
}

export const plexWebhookSetupService = new PlexWebhookSetupService();
