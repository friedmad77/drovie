jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn().mockResolvedValue(null) },
}));

import { ProcessorStatusService, ACTIVE_POLL_MS, IDLE_POLL_MS } from '../processorStatusService';
import * as client from '../processorStatusClient';
import { PutioStatus } from '../../types/processorStatus';

const status = (over: Partial<PutioStatus> = {}): PutioStatus => ({
  schema: 1, generated_at: 'x', generated_epoch: 1, state: 'idle',
  paused: { active: false, until_epoch: null, reason: null },
  run: null, transfers: [],
  last_run: { at: null, at_epoch: null, outcome: null },
  errors_in_log: 0, schedule: null,
  mount: { path: null, ok: true }, disk: { free_bytes: 1 },
  stale_seconds: 1, ...over,
});

describe('ProcessorStatusService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('starts unreachable with no status before any poll', () => {
    const svc = new ProcessorStatusService('http://x:9494');
    const snap = svc.getSnapshot();
    expect(snap.reachable).toBe(false);
    expect(snap.status).toBeNull();
  });

  it('caches the last good status after a successful refresh', async () => {
    const body = status({ errors_in_log: 7 });
    jest.spyOn(client, 'fetchProcessorStatus').mockResolvedValue({ reachable: true, status: body });
    const svc = new ProcessorStatusService('http://x:9494');
    await svc.refreshNow();
    expect(svc.getSnapshot().status?.errors_in_log).toBe(7);
    expect(svc.getSnapshot().reachable).toBe(true);
  });

  it('RETAINS the last good status when a later refresh fails', async () => {
    const body = status({ errors_in_log: 7 });
    const spy = jest.spyOn(client, 'fetchProcessorStatus')
      .mockResolvedValueOnce({ reachable: true, status: body })
      .mockResolvedValueOnce({ reachable: false, reason: 'refused' });
    const svc = new ProcessorStatusService('http://x:9494');
    await svc.refreshNow();
    await svc.refreshNow();
    expect(spy).toHaveBeenCalledTimes(2);
    // Data deliberately NOT blanked — a momentary failure should age it, not erase it.
    expect(svc.getSnapshot().status?.errors_in_log).toBe(7);
    expect(svc.getSnapshot().reachable).toBe(false);
    expect(svc.getSnapshot().unreachableReason).toBe('refused');
  });

  it('never throws when the client rejects unexpectedly', async () => {
    jest.spyOn(client, 'fetchProcessorStatus').mockRejectedValue(new Error('boom'));
    const svc = new ProcessorStatusService('http://x:9494');
    await expect(svc.refreshNow()).resolves.toBeUndefined();
    expect(svc.getSnapshot().reachable).toBe(false);
  });

  it('polls faster when active than when idle', () => {
    const svc = new ProcessorStatusService('http://x:9494');
    svc.setActive(false);
    expect(svc.currentIntervalMs()).toBe(IDLE_POLL_MS);
    svc.setActive(true);
    expect(svc.currentIntervalMs()).toBe(ACTIVE_POLL_MS);
    expect(ACTIVE_POLL_MS).toBeLessThan(IDLE_POLL_MS);
  });

  it('reports snapshot age', async () => {
    jest.spyOn(client, 'fetchProcessorStatus').mockResolvedValue({ reachable: true, status: status() });
    const svc = new ProcessorStatusService('http://x:9494');
    await svc.refreshNow();
    expect(svc.getSnapshot().snapshotAgeMs).toBeGreaterThanOrEqual(0);
  });

  it('does not spawn a second timer chain when setActive races an in-flight refresh', async () => {
    jest.useFakeTimers();
    try {
      const body = status();
      let resolveSecond!: (value: { reachable: true; status: PutioStatus }) => void;
      const secondCall = new Promise<{ reachable: true; status: PutioStatus }>((resolve) => {
        resolveSecond = resolve;
      });
      jest.spyOn(client, 'fetchProcessorStatus')
        .mockResolvedValueOnce({ reachable: true, status: body })
        .mockReturnValueOnce(secondCall);

      const svc = new ProcessorStatusService('http://x:9494');
      svc.start();
      // Let the initial (direct) refresh from start() settle.
      await Promise.resolve();
      await Promise.resolve();

      // Fire the scheduled poll — its refreshNow() suspends on the in-flight fetch below.
      jest.advanceTimersByTime(IDLE_POLL_MS);

      // Race: flip active while the scheduled refresh is still in flight.
      svc.setActive(true);

      // Let the in-flight refresh resolve and its continuation run.
      resolveSecond({ reachable: true, status: body });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      // Exactly one timer chain should survive the race — not two.
      expect(jest.getTimerCount()).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
