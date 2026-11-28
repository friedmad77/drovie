// "Plex matched the wrong movie" alerts (see services/plexMismatch.ts). Same
// shape as health alerts: an inbox row for every admin even with push off,
// and a push under notify_on_admin_health. Channels are isolated, so a failed
// inbox write must not swallow the push.

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn().mockResolvedValue({ rows: [] }) }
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

const runner = {
  requestId: '1109',
  requestTitle: 'Runner',
  requestTmdbId: 1377237,
  match: { title: 'The Runner', year: 2026, tmdbId: 1386315 },
};

describe('sendAdminPlexMismatchNotification', () => {
  it('writes an admin inbox row naming what Plex matched', async () => {
    await pushNotificationService.sendAdminPlexMismatchNotification(runner);

    expect(mockedRecordForAdmins).toHaveBeenCalledWith(expect.objectContaining({
      type: 'admin_plex_mismatch',
      title: 'Runner matched the wrong movie on Plex',
      body: 'Plex identified the download as The Runner (2026). Fix the match in Plex.',
      data: expect.objectContaining({
        url: '/movie/1377237',
        tag: 'admin-plex-mismatch-1109',
        request_id: '1109',
        matched_title: 'The Runner',
        matched_year: 2026,
        matched_tmdb_id: 1386315,
      }),
    }));
  });

  it('pushes to admins under notify_on_admin_health', async () => {
    await pushNotificationService.sendAdminPlexMismatchNotification(runner);

    expect(sendFilteredSpy).toHaveBeenCalledTimes(1);
    const [payload, type, options] = sendFilteredSpy.mock.calls[0];
    expect(type).toBe('notify_on_admin_health');
    expect(options).toEqual({ adminOnly: true });
    expect(payload).toMatchObject({
      type: 'admin_plex_mismatch',
      tag: 'admin-plex-mismatch-1109',
      url: '/movie/1377237',
      title: 'Runner matched the wrong movie on Plex',
    });
  });

  it('omits the year when Plex has none', async () => {
    await pushNotificationService.sendAdminPlexMismatchNotification({
      ...runner, match: { title: 'The Runner', year: null, tmdbId: null },
    });

    expect(mockedRecordForAdmins.mock.calls[0][0].body)
      .toBe('Plex identified the download as The Runner. Fix the match in Plex.');
  });

  it('still writes the inbox row when push is off globally, but sends nothing', async () => {
    mockedGetSetting.mockResolvedValue({ value: 'false' });

    await pushNotificationService.sendAdminPlexMismatchNotification(runner);

    expect(mockedRecordForAdmins).toHaveBeenCalledTimes(1);
    expect(sendFilteredSpy).not.toHaveBeenCalled();
  });

  it('still pushes when the inbox write throws', async () => {
    mockedRecordForAdmins.mockRejectedValue(new Error('db down'));

    await expect(pushNotificationService.sendAdminPlexMismatchNotification(runner)).resolves.toBeUndefined();

    expect(sendFilteredSpy).toHaveBeenCalledTimes(1);
  });
});
