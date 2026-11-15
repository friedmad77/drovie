/// <reference types="jest" />

/**
 * A restart (every deploy) must not rescore the whole library when the last
 * full run finished within the scoring interval.
 *
 * The old check inferred the last run from media_deletion_scores (MIN vs MAX of
 * last_calculated). Rows a run never rewrites keep old timestamps, so it always
 * looked "partial" and every restart rescored. The last run is now stamped in
 * `deletion_scoring_last_completed_at` when a full run finishes.
 */

// Plain functions, not jest.fn(): jest.config sets resetMocks, which would
// wipe a jest.fn() implementation before every test.
const mockSettings: Record<string, string> = {};
const settings = mockSettings;

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: {
    getSetting: async (key: string) =>
      key in mockSettings ? { key, value: mockSettings[key] } : null,
    updateSetting: async (key: string, value: string) => {
      mockSettings[key] = value;
      return { key, value };
    },
  },
}));

const mockQuery = jest.fn();
jest.mock('../../../../shared/database/db', () => ({
  pool: { query: (...args: unknown[]) => mockQuery(...args) },
}));

jest.mock('../mediaDataAggregationService', () => ({
  __esModule: true,
  default: {
    getAllMediaForScoring: async () => [],
    buildWatchAggregationContext: async () => undefined,
  },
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

import { ScoringJobService, SCORING_RULES_VERSION } from '../scoringJobService';

const HOUR = 60 * 60 * 1000;
type Plan = { runNow: boolean; delayMs: number };
type Internals = {
  getStartupPlan: (h: number) => Promise<Plan>;
  recalculateAllScores: () => Promise<unknown>;
};

const hoursAgo = (h: number) => new Date(Date.now() - h * HOUR).toISOString();

describe('scoring job skips a recent run on restart', () => {
  const service = ScoringJobService.getInstance();
  const internals = service as unknown as Internals;

  beforeEach(() => {
    for (const key of Object.keys(settings)) delete settings[key];
    mockQuery.mockResolvedValue({ rows: [{ newest: null }] });
    service.stop();
  });

  afterEach(() => {
    service.stop();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('skips the startup run when the last run finished within the interval', async () => {
    settings.deletion_scoring_last_completed_at = hoursAgo(2);
    settings.deletion_scoring_rules_version = SCORING_RULES_VERSION;

    const plan = await internals.getStartupPlan(24);

    expect(plan.runNow).toBe(false);
    // Next run is due 22h from now, not 24h after boot.
    expect(plan.delayMs).toBeGreaterThan(21.9 * HOUR);
    expect(plan.delayMs).toBeLessThanOrEqual(22 * HOUR);
  });

  it('ignores stale score rows once a run has been stamped', async () => {
    // The old heuristic's failure case: some rows are weeks old.
    settings.deletion_scoring_last_completed_at = hoursAgo(1);
    settings.deletion_scoring_rules_version = SCORING_RULES_VERSION;

    const plan = await internals.getStartupPlan(24);

    expect(plan.runNow).toBe(false);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('runs when the last run is older than the interval', async () => {
    settings.deletion_scoring_last_completed_at = hoursAgo(25);
    settings.deletion_scoring_rules_version = SCORING_RULES_VERSION;

    expect((await internals.getStartupPlan(24)).runNow).toBe(true);
  });

  it('runs when the recorded scoring rules version differs', async () => {
    settings.deletion_scoring_last_completed_at = hoursAgo(1);
    settings.deletion_scoring_rules_version = `${SCORING_RULES_VERSION}-old`;

    expect((await internals.getStartupPlan(24)).runNow).toBe(true);
  });

  it('falls back to the newest score row before the first stamped run', async () => {
    settings.deletion_scoring_last_completed_at = '';
    settings.deletion_scoring_rules_version = '';
    mockQuery.mockResolvedValue({ rows: [{ newest: new Date(Date.now() - 3 * HOUR) }] });

    expect((await internals.getStartupPlan(24)).runNow).toBe(false);
  });

  it('runs when nothing has ever been scored', async () => {
    settings.deletion_scoring_last_completed_at = '';

    expect((await internals.getStartupPlan(24)).runNow).toBe(true);
  });

  it('a forced start runs even when the last run was recent', async () => {
    settings.deletion_scoring_last_completed_at = hoursAgo(1);
    settings.deletion_scoring_rules_version = SCORING_RULES_VERSION;
    const recalc = jest.spyOn(internals, 'recalculateAllScores').mockResolvedValue({});

    await service.startWithSettings(true, 24, true);

    expect(recalc).toHaveBeenCalledTimes(1);
  });

  it('a skipped startup still runs when the next run comes due', async () => {
    jest.useFakeTimers();
    settings.deletion_scoring_last_completed_at = hoursAgo(23);
    settings.deletion_scoring_rules_version = SCORING_RULES_VERSION;
    const recalc = jest.spyOn(internals, 'recalculateAllScores').mockResolvedValue({});

    await service.startWithSettings(true, 24);
    expect(recalc).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1 * HOUR);
    expect(recalc).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(24 * HOUR);
    expect(recalc).toHaveBeenCalledTimes(2);
  });

  it('stamps the completion time and rules version after a full run', async () => {
    await internals.recalculateAllScores();

    expect(settings.deletion_scoring_rules_version).toBe(SCORING_RULES_VERSION);
    const stamped = new Date(settings.deletion_scoring_last_completed_at).getTime();
    expect(Date.now() - stamped).toBeLessThan(5000);
  });
});
