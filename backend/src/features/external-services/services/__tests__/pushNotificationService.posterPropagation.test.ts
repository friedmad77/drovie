// Snapshot the payloads that pushNotificationService hands to apnsService /
// sendNotificationWithUserFiltering / sendNotificationToUser. Each builder
// must include posterUrl when the DB has a poster_path for the request.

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
import { pool } from '../../../../shared/database/db';
import settingsService from '../../../admin/services/settingsService';
import notificationLogService from '../../../notifications/services/notificationLogService';

const mockedQuery = pool.query as unknown as jest.Mock;
const mockedGetSetting = (settingsService as any).getSetting as jest.Mock;
const mockedRecord = (notificationLogService as any).record as jest.Mock;
const mockedRecordForAdmins = (notificationLogService as any).recordForAdmins as jest.Mock;

// Jest config sets `restoreMocks: true`, so spies are torn down after each
// test. Re-create them per test inside beforeEach.
let sendSpy: jest.SpyInstance;
let sendFilteredSpy: jest.SpyInstance;

beforeEach(() => {
  mockedQuery.mockReset();
  mockedGetSetting.mockReset();
  // Push notifications globally enabled + harmless template values.
  mockedGetSetting.mockResolvedValue({ value: 'true' });
  // Default: poster_path lookup succeeds.
  mockedQuery.mockResolvedValue({ rows: [{ poster_path: '/poster.jpg' }] });
  sendSpy = jest.spyOn(pushNotificationService as any, 'sendNotificationToUser')
    .mockResolvedValue({ sent: 1, failed: 0 });
  sendFilteredSpy = jest.spyOn(pushNotificationService as any, 'sendNotificationWithUserFiltering')
    .mockResolvedValue({ sent: 1, failed: 0 });
});

const baseMedia = {
  mediaTitle: 'Dune',
  mediaType: 'movie' as const,
  mediaId: 1,
  requestId: 42,
  userId: 7,
};

describe('posterUrl propagation', () => {
  it('sendMediaAvailableNotification includes posterUrl', async () => {
    await pushNotificationService.sendMediaAvailableNotification(baseMedia);
    const payload = sendSpy.mock.calls[0][0] as any;
    expect(payload.posterUrl).toBe('https://image.tmdb.org/t/p/w500/poster.jpg');
  });

  it('sendMediaRequestAcknowledgmentNotification includes posterUrl', async () => {
    await pushNotificationService.sendMediaRequestAcknowledgmentNotification(baseMedia);
    const payload = sendSpy.mock.calls[0][0] as any;
    expect(payload.posterUrl).toBe('https://image.tmdb.org/t/p/w500/poster.jpg');
  });

  it('sendAdminNewMediaRequestNotification includes posterUrl', async () => {
    await pushNotificationService.sendAdminNewMediaRequestNotification({
      ...baseMedia,
      requesterName: 'alice',
    });
    const payload = sendFilteredSpy.mock.calls[0][0] as any;
    expect(payload.posterUrl).toBe('https://image.tmdb.org/t/p/w500/poster.jpg');
  });

  it('sendAdminTorrentAvailableNotification includes posterUrl', async () => {
    await pushNotificationService.sendAdminTorrentAvailableNotification({
      ...baseMedia,
      requesterName: 'alice',
      torrentCount: 3,
    });
    const payload = sendFilteredSpy.mock.calls[0][0] as any;
    expect(payload.posterUrl).toBe('https://image.tmdb.org/t/p/w500/poster.jpg');
  });

  it('sendMovieRejectedNotification includes posterUrl', async () => {
    await pushNotificationService.sendMovieRejectedNotification({
      movieTitle: 'Dune',
      movieId: 1,
      requestId: 42,
      userId: 7,
      rejectionReason: 'duplicate',
    });
    const payload = sendSpy.mock.calls[0][0] as any;
    expect(payload.posterUrl).toBe('https://image.tmdb.org/t/p/w500/poster.jpg');
  });

  it('omits posterUrl when DB has no poster_path', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ poster_path: null }] });
    await pushNotificationService.sendMediaAvailableNotification(baseMedia);
    const payload = sendSpy.mock.calls[0][0] as any;
    expect(payload.posterUrl).toBeUndefined();
  });
});

describe('inbox poster_path propagation', () => {
  it('media_available row stores poster_path', async () => {
    await pushNotificationService.sendMediaAvailableNotification(baseMedia);
    expect(mockedRecord).toHaveBeenCalledWith(expect.objectContaining({
      type: 'media_available',
      data: expect.objectContaining({ poster_path: '/poster.jpg' })
    }));
  });

  it('request_acknowledgment row stores poster_path', async () => {
    await pushNotificationService.sendMediaRequestAcknowledgmentNotification(baseMedia);
    expect(mockedRecord).toHaveBeenCalledWith(expect.objectContaining({
      type: 'request_acknowledgment',
      data: expect.objectContaining({ poster_path: '/poster.jpg' })
    }));
  });

  it('admin_new_request row stores poster_path alongside requester_thumb', async () => {
    await pushNotificationService.sendAdminNewMediaRequestNotification({
      ...baseMedia,
      requesterName: 'alice',
    });
    expect(mockedRecordForAdmins).toHaveBeenCalledWith(expect.objectContaining({
      type: 'admin_new_request',
      data: expect.objectContaining({ poster_path: '/poster.jpg' })
    }));
  });

  it('admin_torrent_available row stores poster_path', async () => {
    await pushNotificationService.sendAdminTorrentAvailableNotification({
      ...baseMedia,
      requesterName: 'alice',
      torrentCount: 3,
    });
    expect(mockedRecordForAdmins).toHaveBeenCalledWith(expect.objectContaining({
      type: 'admin_torrent_available',
      data: expect.objectContaining({ poster_path: '/poster.jpg' })
    }));
  });

  it('request_rejected row stores poster_path', async () => {
    await pushNotificationService.sendMovieRejectedNotification({
      movieTitle: 'Dune',
      movieId: 1,
      requestId: 42,
      userId: 7,
      rejectionReason: 'duplicate',
    });
    expect(mockedRecord).toHaveBeenCalledWith(expect.objectContaining({
      type: 'request_rejected',
      data: expect.objectContaining({ poster_path: '/poster.jpg' })
    }));
  });

  it('row stores null poster_path when DB has no poster_path', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ poster_path: null }] });
    await pushNotificationService.sendMediaAvailableNotification(baseMedia);
    expect(mockedRecord).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ poster_path: null })
    }));
  });
});
