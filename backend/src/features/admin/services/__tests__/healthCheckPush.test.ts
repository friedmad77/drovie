// Push notifications row on the Status page (PLX-240). It reads what the
// server already knows and never contacts Apple or the push relay.

const settings: Record<string, string> = {};
const settingsService = { getSetting: jest.fn() };
jest.mock('../settingsService', () => ({ __esModule: true, default: settingsService }));
jest.mock('../nasStorageService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../plex/services/plexService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../external-services/services/processorStatusService', () => ({ processorStatusService: {} }));
const push = { isReady: jest.fn(), sendAdminHealthNotification: jest.fn() };
jest.mock('../../../external-services/services/pushNotificationService', () => ({ __esModule: true, default: push }));
const apns = { getHealth: jest.fn() };
jest.mock('../../../external-services/services/apnsService', () => ({ __esModule: true, default: apns }));
const email = { sendAdminHealthEmail: jest.fn() };
jest.mock('../emailService', () => ({ __esModule: true, default: email }));

import { HealthCheckService, iosPushOutcome } from '../healthCheckService';
import type { ApnsHealth } from '../../../external-services/services/apnsService';

const devices = (total: number, production = total, sandbox = 0) => ({ total, production, sandbox, active: total });

const relay = (over: Partial<ApnsHealth> = {}, lastAttempt: NonNullable<ApnsHealth['relay']>['lastAttempt'] = null): ApnsHealth => ({
  mode: 'relay', relayAvailable: true, keyConfigured: false, sandbox: true, production: true,
  devices: devices(4), encryptedDevices: 3,
  relay: { url: 'https://push.drovie.app', registered: true, lastAttempt },
  ...over,
});

const direct = (over: Partial<ApnsHealth> = {}): ApnsHealth => ({
  mode: 'direct', relayAvailable: false, keyConfigured: true, sandbox: true, production: true,
  devices: devices(2), encryptedDevices: 0, ...over,
});

describe('iosPushOutcome', () => {
  const now = new Date('2026-11-16T12:00:00Z');

  it('is fine when the owner chose not to use the relay', () => {
    expect(iosPushOutcome({ ...relay(), mode: 'off', relay: undefined }, now)).toMatchObject({ state: 'ok', message: expect.stringMatching(/iPhone push is off/) });
  });

  it('flags an Apple key that is set but did not load', () => {
    expect(iosPushOutcome(direct({ mode: 'off', production: false, sandbox: false }), now).state).toBe('problem');
    expect(iosPushOutcome(direct({ production: false, sandbox: false }), now).state).toBe('problem');
  });

  it('flags phones whose kind of key did not load', () => {
    expect(iosPushOutcome(direct({ production: false, devices: devices(12, 12, 0) }), now))
      .toMatchObject({ state: 'problem', message: expect.stringMatching(/^12 App Store or TestFlight iPhones get no pushes/) });
    expect(iosPushOutcome(direct({ sandbox: false, devices: devices(3, 2, 1) }), now))
      .toMatchObject({ state: 'problem', message: expect.stringMatching(/^1 Xcode build get/) });
  });

  it('reports direct mode as fine when the keys loaded', () => {
    expect(iosPushOutcome(direct(), now)).toEqual({ state: 'ok', message: 'iPhone pushes go straight to Apple (2 iPhones registered).' });
  });

  it('reports relay mode with how many phones get full content', () => {
    expect(iosPushOutcome(relay({}, { at: now, ok: true, status: 200 }), now))
      .toEqual({ state: 'ok', message: 'iPhone pushes go through push.drovie.app. 3 of 4 iPhones get full notifications.' });
  });

  it('is fine before the first registration', () => {
    const h = relay();
    h.relay!.registered = false;
    expect(iosPushOutcome(h, now)).toMatchObject({ state: 'ok', message: expect.stringMatching(/registers with it the first time/) });
  });

  it('flags a relay that switched this server off, is unreachable, or refused', () => {
    expect(iosPushOutcome(relay({}, { at: now, ok: false, status: 403, error: 'install_disabled' }), now).message).toMatch(/switched this server off/);
    expect(iosPushOutcome(relay({}, { at: now, ok: false, status: 0, error: 'relay unreachable' }), now).message).toMatch(/can't reach push.drovie.app/);
    expect(iosPushOutcome(relay({}, { at: now, ok: false, status: 503 }), now).message).toMatch(/can't reach/);
    expect(iosPushOutcome(relay({}, { at: now, ok: false, status: 400, error: 'bad_request' }), now).message).toMatch(/refused the last iPhone push \(bad_request\)/);
  });

  it('flags the daily cap only on the day it was hit', () => {
    const capped = (at: Date) => relay({}, { at, ok: false, status: 429, error: 'daily_cap_reached' });
    expect(iosPushOutcome(capped(new Date('2026-11-16T01:00:00Z')), now).message).toMatch(/resume tomorrow/);
    expect(iosPushOutcome(capped(new Date('2026-11-15T23:00:00Z')), now).state).toBe('ok');
  });
});

describe('push health check', () => {
  beforeEach(() => {
    for (const key of Object.keys(settings)) delete settings[key];
    settings.push_notifications_enabled = 'true';
    // jest.config resets mock implementations before every test.
    settingsService.getSetting.mockImplementation(async (key: string) => (key in settings ? { value: settings[key] } : null));
    push.isReady.mockReturnValue(true);
    push.sendAdminHealthNotification.mockReset();
    email.sendAdminHealthEmail.mockReset();
    apns.getHealth.mockResolvedValue(relay());
  });

  const pushRow = async (service = new HealthCheckService()) =>
    (await service.runNow()).checks.find(c => c.id === 'push')!;

  it('is off when push is turned off, and never asks the relay anything', async () => {
    settings.push_notifications_enabled = 'false';
    const row = await pushRow(new HealthCheckService(undefined, jest.fn()));
    expect(row).toMatchObject({ state: 'off', label: 'Push notifications', fixPath: null });
    expect(apns.getHealth).not.toHaveBeenCalled();
  });

  it('reports browser and iPhone push together when both work', async () => {
    const row = await pushRow(new HealthCheckService(undefined, jest.fn()));
    expect(row).toMatchObject({ state: 'ok', message: 'Browser push works. iPhone pushes go through push.drovie.app. 3 of 4 iPhones get full notifications.' });
  });

  it('flags browser push keys that failed to load and links to Settings › Push', async () => {
    push.isReady.mockReturnValue(false);
    const row = await pushRow(new HealthCheckService(undefined, jest.fn()));
    expect(row).toMatchObject({ state: 'problem', fixPath: '/settings/notifications/push' });
    expect(row.message).toMatch(/Browser push isn't working/);
  });

  it('emails admins as well as pushing when push breaks and when it recovers', async () => {
    let healthy = true;
    const service = new HealthCheckService([
      ['push', async () => (healthy ? { state: 'ok', message: 'fine' } : { state: 'problem', message: "Drovie can't reach push.drovie.app." })],
    ]);
    await service.runNow();
    healthy = false;
    await service.runNow();
    await service.runNow();
    expect(push.sendAdminHealthNotification).toHaveBeenCalledTimes(1);
    expect(email.sendAdminHealthEmail).toHaveBeenCalledWith({
      subject: 'Push notifications need attention',
      text: "Drovie can't reach push.drovie.app.",
    });

    healthy = true;
    // "Working again" waits for six good runs in a row (PLX-387).
    for (let i = 0; i < 6; i += 1) await service.runNow();
    expect(email.sendAdminHealthEmail).toHaveBeenLastCalledWith(expect.objectContaining({ subject: 'Push notifications are working again' }));
  });

  it('does not email for other checks', async () => {
    let healthy = true;
    const service = new HealthCheckService([
      ['plex', async () => (healthy ? { state: 'ok', message: 'fine' } : { state: 'problem', message: 'down' })],
    ]);
    await service.runNow();
    healthy = false;
    await service.runNow();
    await service.runNow();
    expect(push.sendAdminHealthNotification).toHaveBeenCalledTimes(1);
    expect(email.sendAdminHealthEmail).not.toHaveBeenCalled();
  });
});
