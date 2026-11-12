jest.mock('../settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn() },
}));

import settingsService from '../settingsService';
import {
  EMAIL_PREFERENCE_EVENT,
  NOTIFICATION_EVENT_KEYS,
  isNotificationEventEnabled,
} from '../notificationEventSettings';

const getSetting = settingsService.getSetting as jest.Mock;

describe('isNotificationEventEnabled', () => {
  beforeEach(() => getSetting.mockReset());

  it('is off only for an explicit false', async () => {
    getSetting.mockResolvedValue({ value: 'false' });
    expect(await isNotificationEventEnabled('push', 'media_available')).toBe(false);
    expect(getSetting).toHaveBeenCalledWith('push_notification_movie_available');
  });

  it('stays on for true, a missing row, or a failed read', async () => {
    getSetting.mockResolvedValueOnce({ value: 'true' });
    expect(await isNotificationEventEnabled('email', 'admin_request')).toBe(true);

    getSetting.mockResolvedValueOnce(null);
    expect(await isNotificationEventEnabled('email', 'torrent_available')).toBe(true);

    getSetting.mockRejectedValueOnce(new Error('db down'));
    expect(await isNotificationEventEnabled('email', 'user_request')).toBe(true);
  });

  it('maps every per-user email preference to an event with keys on both channels', () => {
    for (const event of Object.values(EMAIL_PREFERENCE_EVENT)) {
      expect(NOTIFICATION_EVENT_KEYS.email[event]).toMatch(/^email_notify_/);
      expect(NOTIFICATION_EVENT_KEYS.push[event]).toMatch(/^push_notification_/);
    }
  });
});
