/// <reference types="jest" />

/**
 * syncDueLists previously left `next_sync_at` untouched on failure so the list
 * would retry on the next scheduler run. That is correct for a transient blip
 * and pathological for a persistent one: when Trakt's Cloudflare edge began
 * returning 403 in Aug 2026, five production lists retried every hour for days,
 * each failure emitting three full AxiosError stack dumps (getTraktListItems →
 * syncCuratedList → syncDueLists) — ~15 stack traces per scheduler tick, none
 * of them new information.
 *
 * These cover the backoff that replaces it, and the single-line logging for a
 * failure mode no amount of retrying can fix.
 */

const mockLogger = {
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
  status: jest.fn(),
  success: jest.fn(),
  batch: jest.fn(),
};

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => mockLogger,
  Timer: class { end() { /* no-op */ } },
}));

import traktService, { syncRetryBackoffHours } from '../traktService';
import { pool } from '../../../../shared/database/db';

const blockedError = () => ({
  isAxiosError: true,
  message: 'Request failed with status code 403',
  response: { status: 403, statusText: 'Forbidden' },
});

/** Find the UPDATE issued for a given list id. */
const updateFor = (listId: number) =>
  (pool.query as jest.Mock).mock.calls.find(
    ([sql, params]) =>
      typeof sql === 'string' &&
      sql.includes('UPDATE curated_lists') &&
      Array.isArray(params) &&
      params.includes(listId)
  );

/** The due-list SELECT, then one UPDATE per list. */
const arrangeDueList = (overrides: Record<string, unknown> = {}) => {
  const row = {
    id: 11,
    name: 'IMDB: Top Rated TV Shows',
    sync_interval_hours: 24,
    sync_failure_count: 0,
    ...overrides,
  };
  (pool.query as jest.Mock).mockResolvedValueOnce({ rows: [row], rowCount: 1 });
  return row;
};

describe('syncRetryBackoffHours', () => {
  it('grows the delay with each consecutive failure', () => {
    expect(syncRetryBackoffHours(1)).toBe(1);
    expect(syncRetryBackoffHours(2)).toBe(2);
    expect(syncRetryBackoffHours(3)).toBe(4);
    expect(syncRetryBackoffHours(4)).toBe(8);
  });

  it('caps the delay so a list still retries about once a day', () => {
    expect(syncRetryBackoffHours(10)).toBe(24);
    expect(syncRetryBackoffHours(500)).toBe(24);
  });

  it('treats a first failure as one hour rather than zero', () => {
    // A zero would reschedule into the past and reproduce the hourly storm.
    expect(syncRetryBackoffHours(0)).toBeGreaterThan(0);
  });
});

describe('syncDueLists: failure backoff', () => {
  it('advances next_sync_at on failure instead of retrying every tick', async () => {
    arrangeDueList({ sync_failure_count: 0 });
    jest.spyOn(traktService, 'syncCuratedList').mockRejectedValue(blockedError());

    const result = await traktService.syncDueLists();

    expect(result).toEqual({ synced: 0, errors: 1 });

    const update = updateFor(11);
    expect(update).toBeDefined();
    // The bug was that no next_sync_at write happened at all on failure.
    expect(update![0]).toMatch(/next_sync_at/);
  });

  it('records the consecutive failure count so backoff can grow', async () => {
    arrangeDueList({ sync_failure_count: 2 });
    jest.spyOn(traktService, 'syncCuratedList').mockRejectedValue(blockedError());

    await traktService.syncDueLists();

    const update = updateFor(11);
    expect(update![0]).toMatch(/sync_failure_count/);
    // Third consecutive failure -> 4 hours.
    expect(update![1]).toEqual(expect.arrayContaining([3, 4]));
  });

  it('resets the failure count and uses the normal interval after a success', async () => {
    arrangeDueList({ sync_failure_count: 5, sync_interval_hours: 24 });
    jest.spyOn(traktService, 'syncCuratedList').mockResolvedValue(undefined);

    const result = await traktService.syncDueLists();

    expect(result).toEqual({ synced: 1, errors: 0 });

    const update = updateFor(11);
    expect(update![0]).toMatch(/sync_failure_count\s*=\s*0/);
    // Back on its own cadence, not the backoff schedule.
    expect(update![1]).toEqual(expect.arrayContaining([24]));
  });

  it('keeps syncing the remaining lists when one fails', async () => {
    (pool.query as jest.Mock).mockResolvedValueOnce({
      rows: [
        { id: 11, name: 'Blocked list', sync_interval_hours: 24, sync_failure_count: 0 },
        { id: 12, name: 'Healthy list', sync_interval_hours: 24, sync_failure_count: 0 },
      ],
      rowCount: 2,
    });
    jest
      .spyOn(traktService, 'syncCuratedList')
      .mockRejectedValueOnce(blockedError())
      .mockResolvedValueOnce(undefined);

    const result = await traktService.syncDueLists();

    expect(result).toEqual({ synced: 1, errors: 1 });
    expect(updateFor(12)).toBeDefined();
  });
});

describe('syncDueLists: log volume for a blocked Trakt', () => {
  it('logs a blocked list once, as a single line, with no stack dump', async () => {
    arrangeDueList();
    jest.spyOn(traktService, 'syncCuratedList').mockRejectedValue(blockedError());

    await traktService.syncDueLists();

    // The regression: three logger.error(msg, axiosError) calls per list per
    // tick, each rendering a full stack trace.
    const dumpedAnError = [...mockLogger.error.mock.calls, ...mockLogger.warn.mock.calls]
      .some(args => args.slice(1).some((arg: unknown) => arg && typeof arg === 'object'));
    expect(dumpedAnError).toBe(false);

    const lines = [...mockLogger.error.mock.calls, ...mockLogger.warn.mock.calls]
      .map(args => String(args[0]))
      .filter(line => line.includes('11') || line.toLowerCase().includes('blocked'));

    expect(lines.length).toBeGreaterThan(0);
    expect(lines.some(line => line.includes('403'))).toBe(true);
  });

  it('still reports an unexpected error with its detail attached', async () => {
    // Backoff must not turn a real bug into a silent one-liner.
    arrangeDueList();
    const bug = new TypeError('cannot read property ids of undefined');
    jest.spyOn(traktService, 'syncCuratedList').mockRejectedValue(bug);

    await traktService.syncDueLists();

    const reported = mockLogger.error.mock.calls.some(args =>
      args.some((arg: unknown) => arg === bug || String(arg).includes('cannot read property'))
    );
    expect(reported).toBe(true);
  });
});
