jest.mock('../settingsService', () => ({ __esModule: true, default: {} }));
jest.mock('../nasStorageService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../plex/services/plexService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../external-services/services/processorStatusService', () => ({ processorStatusService: {} }));
jest.mock('../../../external-services/services/pushNotificationService', () => ({ __esModule: true, default: {} }));

import { HealthCheckService, HealthState } from '../healthCheckService';

describe('HealthCheckService', () => {
  it('reports each check with a fix link only for problems', async () => {
    const service = new HealthCheckService([
      ['plex', async () => ({ state: 'ok', message: 'Connected.' })],
      ['tmdb', async () => ({ state: 'problem', message: 'TMDB rejected the API key.' })],
      ['radarr', async () => ({ state: 'off', message: 'Not used.' })],
    ]);

    const report = await service.runNow();

    expect(report.checkedAt).not.toBeNull();
    expect(report.checks.map(c => [c.id, c.state, c.fixPath])).toEqual([
      ['plex', 'ok', null],
      ['tmdb', 'problem', '/settings/connections/metadata'],
      ['radarr', 'off', null],
    ]);
    expect(report.checks[1].label).toBe('TMDB');
    expect(service.getReport()).toBe(report);
  });

  it('turns a check that throws into a problem instead of failing the report', async () => {
    const service = new HealthCheckService([
      ['plex', async () => { throw new Error('boom'); }],
      ['disk', async () => ({ state: 'ok', message: '2 TB free.' })],
    ]);

    const report = await service.runNow();

    expect(report.checks[0]).toMatchObject({ id: 'plex', state: 'problem', fixPath: '/settings/connections/plex' });
    expect(report.checks[1].state).toBe('ok');
  });

  it('shares one run between overlapping callers', async () => {
    let calls = 0;
    const service = new HealthCheckService([
      ['plex', async () => { calls += 1; return { state: 'ok', message: 'Connected.' }; }],
    ]);

    const [a, b] = await Promise.all([service.runNow(), service.runNow()]);

    expect(calls).toBe(1);
    expect(a).toBe(b);
  });

  it('starts with an empty report', () => {
    expect(new HealthCheckService([]).getReport()).toEqual({ checkedAt: null, checks: [] });
  });

  describe('alerts', () => {
    const setup = () => {
      let state: HealthState = 'ok';
      const alert = jest.fn().mockResolvedValue(undefined);
      const service = new HealthCheckService(
        [['plex', async () => ({ state, message: state === 'problem' ? 'Plex is down.' : 'Connected.' })]],
        alert,
      );
      return { service, alert, set: (next: HealthState) => { state = next; } };
    };

    it('alerts once after two problem runs in a row, then once on recovery', async () => {
      const { service, alert, set } = setup();
      await service.runNow(); // baseline
      set('problem');
      await service.runNow();
      expect(alert).not.toHaveBeenCalled();
      await service.runNow();
      await service.runNow();
      expect(alert).toHaveBeenCalledTimes(1);
      expect(alert).toHaveBeenLastCalledWith({ checkId: 'plex', label: 'Plex', message: 'Plex is down.', recovered: false });
      set('ok');
      await service.runNow();
      expect(alert).toHaveBeenCalledTimes(2);
      expect(alert).toHaveBeenLastCalledWith(expect.objectContaining({ checkId: 'plex', recovered: true }));
    });

    it('does not alert on a one-run blip', async () => {
      const { service, alert, set } = setup();
      await service.runNow();
      set('problem');
      await service.runNow();
      set('ok');
      await service.runNow();
      expect(alert).not.toHaveBeenCalled();
    });

    it('does not re-alert a problem already there at boot, but says when it is fixed', async () => {
      const { service, alert, set } = setup();
      set('problem');
      await service.runNow();
      await service.runNow();
      await service.runNow();
      expect(alert).not.toHaveBeenCalled();
      set('ok');
      await service.runNow();
      expect(alert).toHaveBeenCalledWith(expect.objectContaining({ recovered: true }));
    });

    it('treats "not used" as fine', async () => {
      const { service, alert, set } = setup();
      await service.runNow();
      set('off');
      await service.runNow();
      await service.runNow();
      expect(alert).not.toHaveBeenCalled();
    });
  });
});
