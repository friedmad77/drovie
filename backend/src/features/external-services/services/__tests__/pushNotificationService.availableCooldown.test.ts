/**
 * Backstop against runaway "Movie Available!" notifications.
 *
 * The hourly duplicate loop (see plexAvailabilityService.ratingKeySync.test.ts)
 * reached the user because nothing between the availability detectors and the
 * device checked whether we had *just* told them the same thing. The guarded
 * flip in `updateRequestToAvailable` is the correctness mechanism; this is the
 * blast-radius limiter for whatever re-arms it next. A user should not be told
 * the same request is available twice inside the cooldown window, no matter how
 * many detectors fire.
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

describe('sendMediaAvailableNotification cooldown', () => {
  let sendToUser: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedQuery.mockResolvedValue({ rows: [], rowCount: 0 });

    (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) =>
      key === 'push_notifications_enabled' ? { value: 'true' } : null
    );
    (notificationLogService.record as jest.Mock).mockResolvedValue(null);

    // Stub the delivery boundary so we assert on intent, not on web-push.
    sendToUser = jest
      .spyOn(pushNotificationService as any, 'sendNotificationToUser')
      .mockResolvedValue(undefined);
    jest
      .spyOn(pushNotificationService as any, 'getMediaNotificationTemplate')
      .mockResolvedValue({ title: '{{mediaTitle}}', body: 'ready', url: '/x' });
    jest.spyOn(pushNotificationService as any, 'getPosterPathByRequestId').mockResolvedValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends when the user has no recent notification for this request', async () => {
    jest
      .spyOn(pushNotificationService as any, 'wasMediaAvailableRecentlySent')
      .mockResolvedValue(false);

    await pushNotificationService.sendMediaAvailableNotification(NOTIFICATION);

    expect(sendToUser).toHaveBeenCalledTimes(1);
    expect(notificationLogService.record).toHaveBeenCalledTimes(1);
  });

  it('suppresses a repeat for the same user and request inside the window', async () => {
    jest
      .spyOn(pushNotificationService as any, 'wasMediaAvailableRecentlySent')
      .mockResolvedValue(true);

    await pushNotificationService.sendMediaAvailableNotification(NOTIFICATION);

    expect(sendToUser).not.toHaveBeenCalled();
    // No inbox row either — a suppressed notification never happened.
    expect(notificationLogService.record).not.toHaveBeenCalled();
  });

  it('scopes the cooldown lookup to this user, this request and this type', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const recent = await (pushNotificationService as any).wasMediaAvailableRecentlySent(4, 760);

    expect(recent).toBe(false);
    const [sql, params] = mockedQuery.mock.calls[0];
    expect(sql).toMatch(/FROM\s+notifications/i);
    expect(sql).toMatch(/media_available/);
    expect(sql).toMatch(/request_id/);
    expect(params).toEqual(expect.arrayContaining([4, '760']));
  });

  it('reports a hit when a matching row exists in the window', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 337 }], rowCount: 1 });

    const recent = await (pushNotificationService as any).wasMediaAvailableRecentlySent(4, 760);

    expect(recent).toBe(true);
  });

  it('fails open — a cooldown lookup error must not swallow the notification', async () => {
    mockedQuery.mockRejectedValueOnce(new Error('db offline'));

    const recent = await (pushNotificationService as any).wasMediaAvailableRecentlySent(4, 760);

    expect(recent).toBe(false);
  });
});
