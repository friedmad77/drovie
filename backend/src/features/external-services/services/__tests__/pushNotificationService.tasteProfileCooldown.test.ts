/**
 * At most one "taste profile updated" notification per user per window
 * (PLX-358). The portrait regenerates every 10 taste signals, so a run of
 * ratings could rewrite it several times in a few minutes, and each rewrite
 * used to push. The summary still saves; only the announcement is limited.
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

describe('sendTasteProfileUpdatedNotification cooldown', () => {
  let sendToUser: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) =>
      key === 'push_notifications_enabled' ? { value: 'true' } : null
    );
    (notificationLogService.record as jest.Mock).mockResolvedValue(null);
    sendToUser = jest
      .spyOn(pushNotificationService as any, 'sendNotificationToUser')
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends when the user has not been told recently', async () => {
    jest.spyOn(pushNotificationService, 'wasTasteProfileUpdatedRecentlySent').mockResolvedValue(false);

    await pushNotificationService.sendTasteProfileUpdatedNotification({ userId: 1, headline: 'Hi' });

    expect(notificationLogService.record).toHaveBeenCalledTimes(1);
    expect(sendToUser).toHaveBeenCalledTimes(1);
  });

  it('suppresses both the push and the inbox row inside the window', async () => {
    jest.spyOn(pushNotificationService, 'wasTasteProfileUpdatedRecentlySent').mockResolvedValue(true);

    await pushNotificationService.sendTasteProfileUpdatedNotification({ userId: 1, headline: 'Hi' });

    expect(notificationLogService.record).not.toHaveBeenCalled();
    expect(sendToUser).not.toHaveBeenCalled();
  });

  it('scopes the lookup to this user and this type', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    expect(await pushNotificationService.wasTasteProfileUpdatedRecentlySent(7)).toBe(false);
    const [sql, params] = mockedQuery.mock.calls[0];
    expect(sql).toMatch(/FROM\s+notifications/i);
    expect(sql).toMatch(/taste_profile_updated/);
    expect(params[0]).toBe(7);
  });

  it('reports a hit when a row exists in the window', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ '?column?': 1 }], rowCount: 1 });
    expect(await pushNotificationService.wasTasteProfileUpdatedRecentlySent(7)).toBe(true);
  });

  it('fails open on a lookup error', async () => {
    mockedQuery.mockRejectedValueOnce(new Error('db offline'));
    expect(await pushNotificationService.wasTasteProfileUpdatedRecentlySent(7)).toBe(false);
  });
});
