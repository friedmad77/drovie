/// <reference types="jest" />

/**
 * The delivery log must reflect what actually went out.
 *
 * `sendMediaAvailableNotification` ended with an unconditional
 *
 *     logger.info(`Sent ${type} available notification for "${title}" to user ${id}`)
 *
 * placed *after* the delivery call, with the `{ sent, failed }` result thrown
 * away. So a notification that reached nobody logged exactly like one that
 * reached every device. That line is what made a five-minute push outage look
 * healthy in production: the transports were uninitialized, every send failed,
 * and the log said "Sent ... to user 1" three times.
 *
 * A log line is the only signal here — push delivery has no other observable —
 * so it must not overstate. Regression pin for the wording *and* for the fact
 * that the result is consulted at all.
 */

const mockLogger = {
  error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
  status: jest.fn(), success: jest.fn(), batch: jest.fn(), serviceDebug: jest.fn(),
};

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => mockLogger,
}));

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn() },
}));

jest.mock('../../../admin/services/auditLogService', () => ({ __esModule: true, default: {} }));

jest.mock('../apnsService', () => ({
  __esModule: true,
  default: { isReady: jest.fn().mockReturnValue(false), sendToUser: jest.fn() },
}));

jest.mock('../../../notifications/services/notificationLogService', () => ({
  __esModule: true,
  default: { record: jest.fn().mockResolvedValue(null), recordForAdmins: jest.fn() },
}));

import pushNotificationService from '../pushNotificationService';
import settingsService from '../../../admin/services/settingsService';

const mockSettings = settingsService as jest.Mocked<typeof settingsService>;

type Svc = {
  getMediaNotificationTemplate: (...a: unknown[]) => Promise<unknown>;
  getPosterPathByRequestId: (...a: unknown[]) => Promise<string | null>;
  sendNotificationToUser: (...a: unknown[]) => Promise<{ sent: number; failed: number }>;
  wasMediaAvailableRecentlySent: (...a: unknown[]) => Promise<boolean>;
};

const svc = pushNotificationService as unknown as Svc;

const MEDIA = {
  mediaTitle: 'Lioness',
  mediaType: 'tvshow' as const,
  mediaId: 113962,
  requestId: '782',
  userId: 1,
};

describe('push delivery logging', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings.getSetting.mockResolvedValue({ value: 'true' } as never);

    jest.spyOn(svc, 'wasMediaAvailableRecentlySent').mockResolvedValue(false);
    jest.spyOn(svc, 'getMediaNotificationTemplate').mockResolvedValue({
      title: 'TV Show Available!', body: '"{{mediaTitle}}" is ready', url: '/plex/tv/113962',
    });
    jest.spyOn(svc, 'getPosterPathByRequestId').mockResolvedValue('/poster.jpg');
  });

  afterEach(() => jest.restoreAllMocks());

  it('does not claim a notification was sent when nothing was delivered', async () => {
    jest.spyOn(svc, 'sendNotificationToUser').mockResolvedValue({ sent: 0, failed: 1 });

    await pushNotificationService.sendMediaAvailableNotification(MEDIA);

    const claimedSent = mockLogger.info.mock.calls
      .map((c) => String(c[0]))
      .some((line) => /^Sent \w+ available notification/.test(line));

    expect(claimedSent).toBe(false);
  });

  it('warns, with the counts, when delivery reached nobody', async () => {
    jest.spyOn(svc, 'sendNotificationToUser').mockResolvedValue({ sent: 0, failed: 1 });

    await pushNotificationService.sendMediaAvailableNotification(MEDIA);

    const warned = mockLogger.warn.mock.calls.map((c) => String(c[0])).join('\n');
    expect(warned).toMatch(/Lioness/);
    expect(warned).toMatch(/0 sent/);
    expect(warned).toMatch(/1 failed/);
  });

  it('still reports success, with counts, when delivery worked', async () => {
    jest.spyOn(svc, 'sendNotificationToUser').mockResolvedValue({ sent: 2, failed: 0 });

    await pushNotificationService.sendMediaAvailableNotification(MEDIA);

    const info = mockLogger.info.mock.calls.map((c) => String(c[0])).join('\n');
    expect(info).toMatch(/Lioness/);
    expect(info).toMatch(/2 sent/);
  });
});
