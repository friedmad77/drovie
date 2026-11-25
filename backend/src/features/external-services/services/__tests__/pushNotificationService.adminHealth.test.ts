// Health alerts have their own push preference (notify_on_admin_health).
// They used to ride on notify_on_new_requests, so muting new-request pushes
// silently muted outage alerts too.

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() }
}));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn() }
}));
jest.mock('../../../admin/services/auditLogService', () => ({
  __esModule: true,
  default: { log: jest.fn() }
}));
jest.mock('../../../notifications/services/notificationLogService', () => ({
  __esModule: true,
  default: { record: jest.fn(), recordForAdmins: jest.fn() }
}));

import pushNotificationService from '../pushNotificationService';
import settingsService from '../../../admin/services/settingsService';
import notificationLogService from '../../../notifications/services/notificationLogService';

const mockedGetSetting = (settingsService as any).getSetting as jest.Mock;
const mockedRecordForAdmins = (notificationLogService as any).recordForAdmins as jest.Mock;

let sendFilteredSpy: jest.SpyInstance;

beforeEach(() => {
  mockedGetSetting.mockReset();
  mockedRecordForAdmins.mockReset();
  mockedGetSetting.mockResolvedValue({ value: 'true' });
  sendFilteredSpy = jest.spyOn(pushNotificationService as any, 'sendNotificationWithUserFiltering')
    .mockResolvedValue({ sent: 1, failed: 0 });
});

const alert = { checkId: 'plex', label: 'Plex', message: 'Drovie can\'t reach your Plex server.', recovered: false };

describe('sendAdminHealthNotification', () => {
  it('pushes to admins under notify_on_admin_health, not notify_on_new_requests', async () => {
    await pushNotificationService.sendAdminHealthNotification(alert);

    expect(sendFilteredSpy).toHaveBeenCalledTimes(1);
    const [payload, type, options] = sendFilteredSpy.mock.calls[0];
    expect(type).toBe('notify_on_admin_health');
    expect(options).toEqual({ adminOnly: true });
    expect(payload).toMatchObject({ type: 'admin_health', tag: 'admin-health-plex', title: 'Plex needs attention' });
  });

  it('still writes the inbox row when push is off globally, but sends nothing', async () => {
    mockedGetSetting.mockResolvedValue({ value: 'false' });

    await pushNotificationService.sendAdminHealthNotification({ ...alert, recovered: true });

    expect(mockedRecordForAdmins).toHaveBeenCalledWith(expect.objectContaining({
      type: 'admin_health',
      data: expect.objectContaining({ check_id: 'plex', recovered: true }),
    }));
    expect(sendFilteredSpy).not.toHaveBeenCalled();
  });
});
