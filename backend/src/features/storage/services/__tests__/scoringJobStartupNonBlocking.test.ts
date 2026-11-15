/// <reference types="jest" />

/**
 * `startWithSettings` must return as soon as the interval is armed — it must NOT
 * await the startup recalculation.
 *
 * `index.ts` calls `await scoringJobService.start()` in the middle of the boot
 * sequence, so anything that awaits inside it serializes the rest of startup
 * behind it. The startup recalculation walks the whole library: measured at
 * 4m44s in production for 1727 movies + 89 TV shows. During that window boot
 * never reached `pushNotificationService.initialize()` or
 * `apnsService.initialize()`, both ordered after it — while the availability
 * scheduler, ordered *before* it, was already running checks and emitting
 * notifications. Those notifications sent email (no init needed) and silently
 * lost both push channels: web push logged "Push service not initialized" and
 * APNs was skipped mutely because `isReady()` was false.
 *
 * The original `await` carried the comment "Await to prevent race condition
 * with interval setup". That concern is real but is satisfied by arming the
 * interval *first*, which is what the implementation now does — not by making
 * the caller wait for a multi-minute batch job.
 */

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn() },
}));

jest.mock('../mediaDataAggregationService', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../deletionScoringService', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

import { ScoringJobService } from '../scoringJobService';

describe('scoring job startup', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns before the startup recalculation finishes', async () => {
    const service = ScoringJobService.getInstance();
    service.stop();

    let releaseRecalc: () => void = () => {};
    let recalcStarted = false;
    const recalcDone = new Promise<void>((resolve) => { releaseRecalc = resolve; });

    jest
      .spyOn(service as unknown as { recalculateAllScores: () => Promise<void> }, 'recalculateAllScores')
      .mockImplementation(() => { recalcStarted = true; return recalcDone; });
    jest
      .spyOn(service as unknown as { getStartupPlan: (h: number) => Promise<{ runNow: boolean; delayMs: number }> }, 'getStartupPlan')
      .mockResolvedValue({ runNow: true, delayMs: 24 * 60 * 60 * 1000 });

    // The whole point: this await must resolve while the recalculation is still
    // in flight. Before the fix it hung here until releaseRecalc() was called.
    await service.startWithSettings(true, 24);

    expect(recalcStarted).toBe(true);

    releaseRecalc();
    await recalcDone;
    service.stop();
  });

  it('arms the repeating interval even though the recalculation is still running', async () => {
    const service = ScoringJobService.getInstance();
    service.stop();

    let releaseRecalc: () => void = () => {};
    const recalcDone = new Promise<void>((resolve) => { releaseRecalc = resolve; });

    jest
      .spyOn(service as unknown as { recalculateAllScores: () => Promise<void> }, 'recalculateAllScores')
      .mockImplementation(() => recalcDone);
    jest
      .spyOn(service as unknown as { getStartupPlan: (h: number) => Promise<{ runNow: boolean; delayMs: number }> }, 'getStartupPlan')
      .mockResolvedValue({ runNow: true, delayMs: 24 * 60 * 60 * 1000 });

    await service.startWithSettings(true, 24);

    // `isRunning` is only set once the interval is armed, so it is the observable
    // proxy for "startup finished wiring this service up".
    expect(service.getStatus().isRunning).toBe(true);

    releaseRecalc();
    await recalcDone;
    service.stop();
  });
});
