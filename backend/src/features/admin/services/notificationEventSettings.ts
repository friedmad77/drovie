import settingsService from './settingsService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('NotificationEvents');

/**
 * The events an admin can switch on or off server-wide, per channel, in
 * Settings › Notifications › What gets sent. A user's own preferences still
 * apply on top: an event that is on here can still be off for one person.
 */
export type NotificationEvent = 'user_request' | 'admin_request' | 'media_available' | 'torrent_available';
export type NotificationChannel = 'email' | 'push';

export const NOTIFICATION_EVENT_KEYS: Record<NotificationChannel, Record<NotificationEvent, string>> = {
  email: {
    user_request: 'email_notify_user_on_request',
    admin_request: 'email_notify_admin_on_request',
    media_available: 'email_notify_user_on_available',
    torrent_available: 'email_notify_admin_on_torrent_available',
  },
  push: {
    user_request: 'push_notification_user_request',
    admin_request: 'push_notification_admin_request',
    media_available: 'push_notification_movie_available',
    torrent_available: 'push_notification_torrent_available',
  },
};

/** Which event a per-user email preference column belongs to. */
export const EMAIL_PREFERENCE_EVENT: Record<string, NotificationEvent> = {
  email_on_my_requests: 'user_request',
  email_on_new_requests: 'admin_request',
  email_on_movie_available: 'media_available',
  email_on_media_available: 'media_available',
  email_on_torrent_available: 'torrent_available',
};

/**
 * Whether the admin left this event on for this channel. Only an explicit
 * 'false' turns it off: a missing row or a failed read keeps the event on,
 * so a settings outage never silently drops notifications.
 */
export async function isNotificationEventEnabled(
  channel: NotificationChannel,
  event: NotificationEvent
): Promise<boolean> {
  const key = NOTIFICATION_EVENT_KEYS[channel][event];
  try {
    const setting = await settingsService.getSetting(key);
    return setting?.value !== 'false';
  } catch (error) {
    logger.warn(`Could not read ${key}; leaving the event on:`, error);
    return true;
  }
}
