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

  describe('stale reports (PLX-359)', () => {
    const counting = () => {
      let key = '';
      let runs = 0;
      const service = new HealthCheckService([
        ['tmdb', async () => { runs += 1; return key ? { state: 'ok', message: 'Connected.' } : { state: 'problem', message: 'No TMDB key.' }; }],
      ]);
      return { service, runs: () => runs, setKey: (k: string) => { key = k; } };
    };

    it('runs the checks on first look, then serves the cached report', async () => {
      const { service, runs } = counting();
      expect(service.isStale()).toBe(true);
      await service.getFreshReport();
      await service.getFreshReport();
      expect(runs()).toBe(1);
      expect(service.isStale()).toBe(false);
    });

    it('does not alert from an on-demand run', async () => {
      const alert = jest.fn().mockResolvedValue(undefined);
      let state: HealthState = 'ok';
      const service = new HealthCheckService([['plex', async () => ({ state, message: 'x' })]], alert);
      await service.runNow(); // baseline
      state = 'problem';
      for (let i = 0; i < 3; i += 1) { service.markStale(); await service.getFreshReport(); }
      expect(alert).not.toHaveBeenCalled();
    });

    it('re-runs after a setting changes, so a key saved in setup clears "No TMDB key"', async () => {
      const { service, runs, setKey } = counting();
      expect((await service.getFreshReport()).checks[0].state).toBe('problem');
      setKey('abc');
      service.markStale();
      expect((await service.getFreshReport()).checks[0].state).toBe('ok');
      expect(runs()).toBe(2);
    });

    it('does not trust a run that was already going when the setting changed', async () => {
      let release!: () => void;
      let key = '';
      let runs = 0;
      const service = new HealthCheckService([
        ['tmdb', async () => {
          runs += 1;
          const seen = key;
          if (runs === 1) await new Promise<void>(resolve => { release = resolve; });
          return seen ? { state: 'ok', message: 'Connected.' } : { state: 'problem', message: 'No TMDB key.' };
        }],
      ]);
      const timed = service.runNow();
      await Promise.resolve();
      key = 'abc';
      service.markStale();
      const fresh = service.getFreshReport();
      release();
      await timed;
      expect((await fresh).checks[0].state).toBe('ok');
      expect(runs).toBe(2);
    });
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
