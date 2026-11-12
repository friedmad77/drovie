/**
 * Settings › Notifications › What gets sent: an event the admin turned off for
 * push sends nothing, while the other events still go out.
 */

import { pool } from '../../../../shared/database/db';
import pushNotificationService from '../pushNotificationService';
import settingsService from '../../../admin/services/settingsService';
import notificationLogService from '../../../notifications/services/notificationLogService';

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() }
}));
jest.mock('../../../admin/services/settingsService');
jest.mock('../../../notifications/services/notificationLogService');

const mockedQuery = pool.query as unknown as jest.Mock;

const NOTIFICATION = {
  mediaTitle: 'Kung Fu Hustle',
  mediaType: 'movie' as const,
  mediaYear: '2004',
  mediaId: 9470,
  requestId: 760,
  userId: 4,
};

function withSettings(values: Record<string, string>) {
  (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) =>
    key in values ? { value: values[key] } : null
  );
}

describe('push notification event switches', () => {
  let sendToUser: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    (notificationLogService.record as jest.Mock).mockResolvedValue(null);
    sendToUser = jest
      .spyOn(pushNotificationService as any, 'sendNotificationToUser')
      .mockResolvedValue(undefined);
    jest
      .spyOn(pushNotificationService as any, 'getMediaNotificationTemplate')
      .mockResolvedValue({ title: '{{mediaTitle}}', body: 'ready', url: '/x' });
    jest.spyOn(pushNotificationService as any, 'getPosterPathByRequestId').mockResolvedValue(null);
    jest.spyOn(pushNotificationService as any, 'wasMediaAvailableRecentlySent').mockResolvedValue(false);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends "ready to watch" when its switch is on', async () => {
    withSettings({ push_notifications_enabled: 'true', push_notification_movie_available: 'true' });

    await pushNotificationService.sendMediaAvailableNotification(NOTIFICATION);

    expect(sendToUser).toHaveBeenCalledTimes(1);
  });

  it('sends nothing, inbox included, when "ready to watch" is switched off', async () => {
    withSettings({ push_notifications_enabled: 'true', push_notification_movie_available: 'false' });

    await pushNotificationService.sendMediaAvailableNotification(NOTIFICATION);

    expect(sendToUser).not.toHaveBeenCalled();
    expect(notificationLogService.record).not.toHaveBeenCalled();
  });

  it('a different event switched off does not stop this one', async () => {
    withSettings({ push_notifications_enabled: 'true', push_notification_admin_request: 'false' });

    await pushNotificationService.sendMediaAvailableNotification(NOTIFICATION);

    expect(sendToUser).toHaveBeenCalledTimes(1);
  });
});
