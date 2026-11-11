/**
 * Integration coverage for the final-mile wiring inside syncTransferProgress:
 * the processor poll cadence, snapshot freshness, the safety valve's clock, and
 * the landing detector's key.
 *
 * These exercise the real transferStateTracker, landingDetector,
 * transferCorrelation, transferStage and delayedFlip modules against a mocked
 * put.io API and a mocked pg pool, so the assertions are about the poller's
 * observable behaviour (what it writes, what it broadcasts) rather than about
 * any single helper in isolation.
 *
 * The pool mock is a small stand-in for the row, not a stub: the main UPDATE
 * evaluates the REAL `putio_transfer_completed_at` stamping CASE out of the
 * emitted SQL and mutates the stored row accordingly, so a later tick reads
 * what Postgres would actually have persisted. That is what lets the valve be
 * tested across ticks instead of asserting on the implementation's own text.
 */

jest.mock('../../../../shared/middleware/auth', () => ({
  authenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

jest.mock('../../services/putioService', () => ({
  __esModule: true,
  default: {
    isConfigured: jest.fn(),
    getTransferProgress: jest.fn(),
    addTransfer: jest.fn(),
    getTransfer: jest.fn(),
  },
  PutioTransferAlreadyExistsError: class extends Error {},
}));

jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../../shared/services/sseManager', () => ({ sseManager: { broadcast: jest.fn() } }));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn(), getJackettConfig: jest.fn() },
}));
jest.mock('p-limit', () => ({
  __esModule: true,
  default: () => (fn: () => unknown) => fn(),
}));
jest.mock('../../../tv-shows/services/tvShowCacheService', () => ({
  __esModule: true,
  default: { invalidateTVShow: jest.fn() },
}));
jest.mock('../../../torrents/utils/screenerFlag', () => ({ syncScreenerFlag: jest.fn() }));
jest.mock('../../services/processorStatusService', () => ({
  processorStatusService: { getSnapshot: jest.fn(), setActive: jest.fn() },
}));

import { syncTransferProgress } from '../putio';
import putioService from '../../services/putioService';
import settingsService from '../../../admin/services/settingsService';
import { pool } from '../../../../shared/database/db';
import { sseManager } from '../../../../shared/services/sseManager';
import { processorStatusService } from '../../services/processorStatusService';
import { transferStateTracker, TransferProgressPayload } from '../../services/transferStateTracker';
import { landingDetector } from '../../services/landingDetector';
import { PutioStatus, PutioTransfer } from '../../types/processorStatus';

const mockedQuery = (pool as unknown as { query: jest.Mock }).query;
const mockedPutio = putioService as unknown as { isConfigured: jest.Mock; getTransferProgress: jest.Mock };
const mockedSettings = settingsService as unknown as { getSetting: jest.Mock };
const mockedProcessor = processorStatusService as unknown as { getSnapshot: jest.Mock; setActive: jest.Mock };
const mockedBroadcast = sseManager.broadcast as jest.Mock;

const TRANSFER_NAME = 'Some.Film.2026.2160p.WEB-DL';

interface StoredRow {
  id: string;
  putio_transfer_id: number;
  content_type: string;
  title: string;
  status: string;
  putio_transfer_status: string;
  putio_transfer_name: string | null;
  /**
   * The TRUE completion instant, i.e. what `LOCALTIMESTAMP - col` resolves to.
   * The SELECT derives putio_transfer_completed_age_ms from this.
   */
  completedAtEpochMs: number | null;
  /** putio_transfer_added_at. Every transfer-add site stamps this. */
  addedAtEpochMs: number | null;
  /**
   * The legacy naive `timestamp` column as node-postgres would hand it back:
   * built from LOCAL-time components, so it can disagree with the SQL-derived
   * age by the process/DB offset. Defaults to agreeing; the timezone test sets
   * the two deliberately out of step.
   */
  naiveCompletedAt: Date | null;
}

const makeRow = (over: Partial<StoredRow> = {}): StoredRow => {
  const base: StoredRow = {
    id: '1',
    putio_transfer_id: 111,
    content_type: 'movie',
    title: 'Some Film',
    status: 'acquiring',
    putio_transfer_status: 'DOWNLOADING',
    putio_transfer_name: TRANSFER_NAME,
    completedAtEpochMs: null,
    addedAtEpochMs: null,
    naiveCompletedAt: null,
    ...over,
  };
  if (!('naiveCompletedAt' in over)) {
    base.naiveCompletedAt = base.completedAtEpochMs === null ? null : new Date(base.completedAtEpochMs);
  }
  return base;
};

const makeStatus = (over: Partial<PutioStatus> = {}): PutioStatus => ({
  schema: 1,
  generated_at: '2026-08-25T00:00:00Z',
  generated_epoch: 1,
  state: 'running',
  paused: { active: false, until_epoch: null, reason: null },
  run: { pid: 1, elapsed_seconds: 1 },
  transfers: [],
  last_run: { at: null, at_epoch: null, outcome: null },
  errors_in_log: 0,
  schedule: null,
  mount: { path: '/mnt', ok: true },
  disk: { free_bytes: 1 },
  stale_seconds: 2,
  ...over,
});

const makeProcessorTransfer = (over: Partial<PutioTransfer> = {}): PutioTransfer => ({
  name: `${TRANSFER_NAME}.mkv`,
  phase: 'download',
  dest: '/mnt/media',
  size_bytes: 1000,
  bytes_done: 500,
  percent: 50,
  speed_bps: 100,
  eta_seconds: 5,
  started_epoch: 1,
  elapsed_seconds: 1,
  ...over,
});

/**
 * Evaluate the REAL `putio_transfer_completed_at` stamping CASE that the poller
 * emitted, against the stored row, the way Postgres would (SET expressions see
 * the OLD row). Any atom this evaluator does not model throws rather than
 * silently returning false — otherwise a rewritten condition would quietly stop
 * being tested, which is exactly how a string-match assertion fails.
 */
const stampsCompletedAt = (sql: string, oldRow: StoredRow, writtenStatus: string): boolean => {
  const match = sql.match(
    /putio_transfer_completed_at = CASE\s*WHEN([\s\S]*?)THEN CURRENT_TIMESTAMP\s*ELSE\s+([\s\S]*?)\s*END/
  );
  if (!match) throw new Error('could not locate the putio_transfer_completed_at stamping CASE');
  // An ELSE that cleared the column would be invisible to a WHEN-only check and
  // would re-arm the IS NULL arm on every tick -- the same shape as P1.
  const elseBranch = match[2].trim();
  if (elseBranch !== 'putio_transfer_completed_at') {
    throw new Error(`stamping CASE must preserve the column in its ELSE, got: ${elseBranch}`);
  }
  const DONE_SET = ['COMPLETED', 'SEEDING'];
  const expr = match[1]
    .replace(/\$1::varchar = 'COMPLETED'/g, String(writtenStatus === 'COMPLETED'))
    // put.io parks a finished torrent in SEEDING without passing through
    // COMPLETED, so the stamp — the clock the landing valve runs on — has to
    // fire for both. The transition arm tests membership of that done-set
    // rather than equality, so a COMPLETED -> SEEDING move does not restart it.
    .replace(/\$1::varchar IN \('COMPLETED', 'SEEDING'\)/g, String(DONE_SET.includes(writtenStatus)))
    .replace(/putio_transfer_status IS NULL/g, String(oldRow.putio_transfer_status == null))
    .replace(
      /putio_transfer_status NOT IN \('COMPLETED', 'SEEDING'\)/g,
      String(!DONE_SET.includes(oldRow.putio_transfer_status))
    )
    .replace(/putio_transfer_status IS DISTINCT FROM 'COMPLETED'/g, String(oldRow.putio_transfer_status !== 'COMPLETED'))
    .replace(/putio_transfer_completed_at IS NULL/g, String(oldRow.completedAtEpochMs === null))
    .replace(
      /putio_transfer_completed_at < putio_transfer_added_at/g,
      String(oldRow.completedAtEpochMs !== null && oldRow.addedAtEpochMs !== null
        && oldRow.completedAtEpochMs < oldRow.addedAtEpochMs)
    )
    .replace(/\bAND\b/g, '&&')
    .replace(/\bOR\b/g, '||')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/^[()truefals&| !]+$/.test(expr)) throw new Error(`unmodelled SQL condition: ${expr}`);
  return Function(`"use strict";return (${expr});`)();
};

const updateCalls: { sql: string; params: unknown[] }[] = [];
const selectSqls: string[] = [];
let activeRows: StoredRow[] = [];
let selectShouldThrow = false;
let harnessError: Error | null = null;

const installPool = () => {
  mockedQuery.mockImplementation(async (sql: string, params: unknown[] = []) => {
    if (sql.includes("'requests' as source_table")) {
      if (selectShouldThrow) throw new Error('connection terminated unexpectedly');
      selectSqls.push(sql);
      return {
        rows: activeRows.map((r) => ({
          id: r.id,
          putio_transfer_id: r.putio_transfer_id,
          content_type: r.content_type,
          title: r.title,
          status: r.status,
          putio_transfer_status: r.putio_transfer_status,
          putio_transfer_name: r.putio_transfer_name,
          // EXTRACT(EPOCH ...) is numeric, which node-postgres returns as a STRING.
          putio_transfer_completed_age_ms:
            r.completedAtEpochMs === null ? null : String(Date.now() - r.completedAtEpochMs),
          putio_transfer_added_age_ms:
            r.addedAtEpochMs === null ? null : String(Date.now() - r.addedAtEpochMs),
          putio_transfer_completed_at: r.naiveCompletedAt,
          source_table: 'requests',
        })),
      };
    }
    if (sql.includes('SELECT id::text AS id, putio_transfer_name')) {
      return { rows: activeRows.map((r) => ({ id: r.id, putio_transfer_name: r.putio_transfer_name })) };
    }
    if (sql.includes('UPDATE requests') && sql.includes('$1::varchar')) {
      updateCalls.push({ sql, params });
      const row = activeRows.find((r) => r.id === String(params[5]));
      const writtenStatus = String(params[0]);
      const flip = params[6] === true;
      if (row) {
        // syncTransferProgress wraps each row in a try/catch, so a throw from
        // this harness would be logged and swallowed, surfacing only as a
        // confusing assertion failure. Capture it and re-raise in afterEach.
        let stamps = false;
        try {
          stamps = stampsCompletedAt(sql, row, writtenStatus);
        } catch (harnessFailure) {
          harnessError = harnessFailure as Error;
          throw harnessFailure;
        }
        if (stamps) {
          row.completedAtEpochMs = Date.now();
          row.naiveCompletedAt = new Date(Date.now());
        }
        row.putio_transfer_status = writtenStatus;
        if (flip && ['acquiring', 'approved'].includes(row.status)) row.status = 'available';
      }
      return {
        rows: [{
          id: row?.id ?? '1',
          title: row?.title ?? 'Some Film',
          status: row?.status ?? 'acquiring',
          putio_transfer_status: writtenStatus,
          putio_transfer_progress: params[1],
          content_type: row?.content_type ?? 'movie',
          tmdb_id: 42,
        }],
      };
    }
    if (sql.includes('UPDATE requests')) {
      return { rows: [{ id: '1', title: 'Some Film', status: 'acquiring', content_type: 'movie', tmdb_id: 42 }] };
    }
    return { rows: [] };
  });
};

const setSnapshot = (over: {
  reachable?: boolean;
  transfers?: PutioTransfer[];
  snapshotAgeMs?: number | null;
  staleSeconds?: number;
  sourceError?: string;
} = {}) => {
  mockedProcessor.getSnapshot.mockReturnValue({
    reachable: over.reachable ?? true,
    unreachableReason: null,
    status: makeStatus({
      transfers: over.transfers ?? [],
      stale_seconds: over.staleSeconds ?? 2,
      ...(over.sourceError ? { source_error: over.sourceError } : {}),
    }),
    snapshotAgeMs: over.snapshotAgeMs === undefined ? 1_000 : over.snapshotAgeMs,
  });
};

const setPutioStatus = (status: string, percent = 100) => {
  mockedPutio.getTransferProgress.mockImplementation(async (id: number) => ({
    id, name: `${TRANSFER_NAME}.mkv`, status,
    percentDone: percent, completionProgress: null, downloadSpeed: 0, eta: null,
    size: 1000, downloaded: 1000,
  }));
};

const setTimeoutMinutes = (minutes: string) => {
  mockedSettings.getSetting.mockImplementation(async (key: string) =>
    key === 'processor_status_enabled' ? { value: 'true' } :
    key === 'processor_landing_timeout_minutes' ? { value: minutes } : null
  );
};

const lastFlip = (): boolean => updateCalls[updateCalls.length - 1].params[6] as boolean;
const lastProgressPayload = (): TransferProgressPayload => {
  const call = [...mockedBroadcast.mock.calls].reverse()
    .find((c) => String(c[0]).startsWith('transfer:'));
  return call![1] as TransferProgressPayload;
};
/**
 * Only Date.now() is controlled, via a spy rather than jest.useFakeTimers().
 * These tests never need to RUN a timer, and faking the global timer set for a
 * suite that awaits real promises leaves pending fake timers at teardown, which
 * shows up as an intermittent "worker process failed to exit gracefully".
 */
let clockMs = 0;
const advance = (ms: number) => { clockMs += ms; };
const tick = async (advanceMs = 6_000) => {
  advance(advanceMs);
  await syncTransferProgress();
};

describe('syncTransferProgress — final-mile integration', () => {
  beforeEach(() => {
    updateCalls.length = 0;
    selectSqls.length = 0;
    activeRows = [];
    selectShouldThrow = false;
    harnessError = null;
    // Both are process singletons whose whole subject is remembered history.
    // Clearing only one leaks everSeen from case to case.
    transferStateTracker.forgetAllExcept(new Set());
    landingDetector.reset();
    clockMs = Date.parse('2026-08-25T12:00:00Z');
    jest.spyOn(Date, 'now').mockImplementation(() => clockMs);
    mockedPutio.isConfigured.mockResolvedValue(true);
    setTimeoutMinutes('30');
    setSnapshot();
    setPutioStatus('DOWNLOADING', 50);
    installPool();
  });

  afterEach(() => {
    if (harnessError) throw harnessError;
  });

  // ------------------------------------------------------------ cadence ----
  it('parks the processor poll cadence at idle when nothing is in flight', async () => {
    activeRows = [];
    await syncTransferProgress();
    expect(mockedProcessor.setActive).toHaveBeenCalledWith(false);
  });

  it('drives the processor poll cadence active while a transfer is due', async () => {
    activeRows = [makeRow()];
    await syncTransferProgress();
    expect(mockedProcessor.setActive).toHaveBeenLastCalledWith(true);
  });

  it('parks the cadence when the tick throws, since the scheduler then stops polling', async () => {
    activeRows = [makeRow()];
    selectShouldThrow = true;

    const result = await syncTransferProgress();

    expect(result.status).toBe('error');
    // activeCount 0 is what schedulerService uses to stop the 5s interval, so
    // nothing will call this function again to undo a latched active flag.
    expect(result.activeCount).toBe(0);
    expect(mockedProcessor.setActive).toHaveBeenLastCalledWith(false);
  });

  // -------------------------------------------------- snapshot freshness ----
  it('flags a snapshot that OUR poll fetched too long ago, even when the daemon calls itself fresh', async () => {
    activeRows = [makeRow({ putio_transfer_status: 'COMPLETED', completedAtEpochMs: Date.now() - 1_000 })];
    setPutioStatus('COMPLETED');
    setSnapshot({ transfers: [makeProcessorTransfer()], snapshotAgeMs: 45_000, staleSeconds: 2 });

    await syncTransferProgress();

    expect(lastProgressPayload().processorStale).toBe(true);
  });

  it('treats a snapshot we fetched recently as usable', async () => {
    activeRows = [makeRow({ putio_transfer_status: 'COMPLETED', completedAtEpochMs: Date.now() - 1_000 })];
    setPutioStatus('COMPLETED');
    setSnapshot({ transfers: [makeProcessorTransfer()], snapshotAgeMs: 3_000, staleSeconds: 2 });

    await syncTransferProgress();

    expect(lastProgressPayload().processorStale).toBe(false);
  });

  // ------------------------------------------------------- the valve clock --
  it('does not expire the safety valve from a stale completed_at left by an earlier download', async () => {
    // Re-download: the request completed months ago (so the column is stamped),
    // was moved back to wanted, and is being downloaded again. put.io reports
    // COMPLETED for the FIRST time on this transfer, so the persisted timestamp
    // describes the previous download and must not start this valve.
    activeRows = [makeRow({
      putio_transfer_status: 'DOWNLOADING',
      completedAtEpochMs: Date.now() - 90 * 24 * 60 * 60 * 1000,
    })];
    setPutioStatus('COMPLETED');
    setSnapshot({ transfers: [makeProcessorTransfer()] });

    await syncTransferProgress();

    expect(lastFlip()).toBe(false);
  });

  it('re-stamps the completion time on the transition into COMPLETED', async () => {
    activeRows = [makeRow({
      putio_transfer_status: 'DOWNLOADING',
      completedAtEpochMs: Date.now() - 90 * 24 * 60 * 60 * 1000,
    })];
    setPutioStatus('COMPLETED');
    setSnapshot({ transfers: [makeProcessorTransfer()] });

    await syncTransferProgress();

    // The stored row now carries a fresh stamp, so the NEXT tick reads an age
    // measured from this completion rather than from the previous download.
    expect(activeRows[0].completedAtEpochMs).toBe(Date.now());
  });

  it('stamps the completion time when put.io goes straight to SEEDING', async () => {
    // put.io parks a finished torrent in SEEDING and often never reports
    // COMPLETED at all. Stamped only on COMPLETED, the column stayed NULL for
    // such a row forever, so completedAtMs fell back to the current time on
    // every tick, the landing timeout restarted each time and could never
    // expire — and with nothing able to end it, the row was polled every five
    // seconds for as long as the request stayed 'acquiring'.
    activeRows = [makeRow({ putio_transfer_status: 'DOWNLOADING', completedAtEpochMs: null })];
    setPutioStatus('SEEDING');
    setSnapshot({ transfers: [makeProcessorTransfer()] });

    await syncTransferProgress();

    expect(activeRows[0].completedAtEpochMs).toBe(Date.now());
  });

  it('does not restart the clock when a stamped transfer moves COMPLETED -> SEEDING', async () => {
    const stampedAt = Date.now() - 5 * 60 * 1000;
    activeRows = [makeRow({ putio_transfer_status: 'COMPLETED', completedAtEpochMs: stampedAt })];
    setPutioStatus('SEEDING');
    setSnapshot({ transfers: [makeProcessorTransfer()] });

    await syncTransferProgress();

    // Both are in the done-set, so this is not a new completion episode.
    expect(activeRows[0].completedAtEpochMs).toBe(stampedAt);
  });

  it('arms the valve for a transfer that was ALREADY COMPLETED when it was added', async () => {
    // put.io hands back an existing/instantly-cached transfer whose status is
    // already COMPLETED, and every transfer-add site writes that status
    // verbatim. Such a row is never a COMPLETED "transition", so a stamp keyed
    // only on the transition would never fire, leaving completed_at NULL and
    // the valve unarmable.
    activeRows = [makeRow({
      putio_transfer_status: 'COMPLETED', completedAtEpochMs: null,
      addedAtEpochMs: Date.now() - 1_000,
    })];
    setPutioStatus('COMPLETED');
    setTimeoutMinutes('1');
    // The processor keeps working this transfer and never finishes it, so the
    // verdict stays 'waiting' and ONLY the valve can end the wait. That is what
    // makes this a test of the valve arming rather than of a degraded path.
    setSnapshot({ transfers: [makeProcessorTransfer()] });

    await syncTransferProgress();      // stamps completed_at
    await tick(30_000);                // age 30s, under the 1 minute valve
    await tick(30_000);                // age 60s, valve expires

    expect(updateCalls.map((c) => c.params[6])).toEqual([false, false, true]);
  });

  it('reads the completion age as epoch milliseconds from SQL, never as a naive timestamp', async () => {
    activeRows = [makeRow({
      putio_transfer_status: 'COMPLETED',
      completedAtEpochMs: Date.now() - 120_000,
      // The naive column reads as 5 seconds old. Same row, two answers — that
      // is the shape of the timezone shift. Only the SQL-derived age is
      // trustworthy, so a 1 minute valve must expire.
      naiveCompletedAt: new Date(Date.now() - 5_000),
    })];
    setTimeoutMinutes('1');
    setPutioStatus('COMPLETED');
    setSnapshot({ transfers: [makeProcessorTransfer()] });

    await syncTransferProgress();

    expect(selectSqls[0]).toContain('EXTRACT(EPOCH');
    expect(lastFlip()).toBe(true);
  });

  it('ignores a completion stamp that predates the current transfer being added', async () => {
    // Completed months ago, moved back to wanted, re-added -- and put.io handed
    // back a transfer that is ALREADY COMPLETED, so there is no transition to
    // stamp on and the column still holds the previous download's time.
    activeRows = [makeRow({
      putio_transfer_status: 'COMPLETED',
      completedAtEpochMs: Date.now() - 90 * 24 * 60 * 60 * 1000,
      addedAtEpochMs: Date.now() - 1_000,
    })];
    setPutioStatus('COMPLETED');
    setSnapshot({ transfers: [makeProcessorTransfer()] });

    await syncTransferProgress();

    // The stale stamp must not start the valve...
    expect(updateCalls.map((c) => c.params[6])).toEqual([false]);
    // ...and the column must be repaired for the ticks that follow.
    expect(activeRows[0].completedAtEpochMs).toBe(Date.now());
  });

  // ------------------------------------------- the never-blocked guarantee --
  it('still flips immediately for a season pack, whose rows are ambiguous and never correlate', async () => {
    // One shared transfer name across many episode rows: correlateTransfer sees
    // 2+ candidates and rejects, so these are never trustworthily seen and must
    // take the uncorrelated degraded arm rather than waiting on the processor.
    activeRows = [
      makeRow({ id: '11', putio_transfer_id: 501, putio_transfer_status: 'COMPLETED', completedAtEpochMs: Date.now() - 1_000, addedAtEpochMs: Date.now() - 2_000 }),
      makeRow({ id: '12', putio_transfer_id: 502, putio_transfer_status: 'COMPLETED', completedAtEpochMs: Date.now() - 1_000, addedAtEpochMs: Date.now() - 2_000 }),
    ];
    setPutioStatus('COMPLETED');
    setSnapshot({ transfers: [makeProcessorTransfer()] });

    await syncTransferProgress();

    expect(updateCalls.map((c) => c.params[6])).toEqual([true, true]);
  });

  // ------------------------------------------------------- detector keying --
  it('does not let a re-download inherit the previous transfer\'s everSeen state', async () => {
    activeRows = [makeRow({ id: '7', putio_transfer_id: 111, putio_transfer_status: 'COMPLETED', completedAtEpochMs: Date.now() - 1_000 })];
    setPutioStatus('COMPLETED');
    setSnapshot({ transfers: [makeProcessorTransfer()] });
    await syncTransferProgress();

    // Re-downloaded under a NEW transfer id; the processor's list is empty
    // because the new download has not reached it yet.
    setSnapshot({ transfers: [] });
    activeRows = [makeRow({ id: '7', putio_transfer_id: 222, putio_transfer_status: 'COMPLETED', completedAtEpochMs: Date.now() - 1_000 })];

    // Two absent polls is exactly REQUIRED_ABSENT_POLLS: with the old
    // request-only key the second one returns 'landed' and the stage jumps to
    // plex_scan while the new download has barely started.
    for (let i = 0; i < 2; i++) await tick();

    expect(lastProgressPayload().stage).toBe('library_download');
  });

  it('waits out REQUIRED_ABSENT_POLLS before flipping, and flips on the landed tick', async () => {
    activeRows = [makeRow({
      id: '9', putio_transfer_id: 333, putio_transfer_status: 'COMPLETED',
      completedAtEpochMs: Date.now() - 1_000, addedAtEpochMs: Date.now() - 2_000,
    })];
    setPutioStatus('COMPLETED');
    setSnapshot({ transfers: [makeProcessorTransfer()] });
    await syncTransferProgress();

    // The transfer disappears. The FIRST absent poll is the one the two-poll
    // debounce exists to absorb -- it must not flip. Only the second, which
    // yields 'landed', may. Deriving "correlated" from this tick's match
    // instead of from everSeen collapses the first absent poll into the
    // uncorrelated degraded arm and flips there, giving [false, true, false].
    setSnapshot({ transfers: [] });
    for (let i = 0; i < 2; i++) await tick();

    expect(updateCalls.map((c) => c.params[6])).toEqual([false, false, true]);
    expect(lastProgressPayload().stage).toBe('plex_scan');
  });
  // ----------------------------------------------------- degraded emission ----
  // The web client branches on `data.stage` being PRESENT. Attaching it (and
  // processorStale) unconditionally switches every download to the stepper and
  // pins a permanent "Possibly out of date" banner on a deployment where the
  // daemon is switched off or was never installed -- the opposite of the
  // degradation matrix, which says an unreachable daemon hides the stage UI and
  // falls back to put.io-only progress.

  it('attaches no stage or stale flag when the kill switch is off', async () => {
    mockedSettings.getSetting.mockImplementation(async (key: string) =>
      key === 'processor_status_enabled' ? { value: 'false' } :
      key === 'processor_landing_timeout_minutes' ? { value: '30' } : null
    );
    activeRows = [makeRow()];
    setPutioStatus('COMPLETED');
    await syncTransferProgress();

    const payload = lastProgressPayload();
    expect(payload.stage).toBeUndefined();
    expect(payload.processorStale).toBeUndefined();
    expect(payload.localProgress).toBeUndefined();
  });

  it('attaches no stage or stale flag when the daemon is unreachable', async () => {
    setSnapshot({ reachable: false });
    activeRows = [makeRow()];
    setPutioStatus('COMPLETED');
    await syncTransferProgress();

    const payload = lastProgressPayload();
    expect(payload.stage).toBeUndefined();
    expect(payload.processorStale).toBeUndefined();
  });

  it('still attaches the stage when the processor is enabled and reachable', async () => {
    activeRows = [makeRow()];
    setPutioStatus('COMPLETED');
    await syncTransferProgress();

    const payload = lastProgressPayload();
    expect(payload.stage).toBe('library_download');
    expect(payload.processorStale).toBe(false);
  });

  it('does not emit an unchanged payload every tick when the processor is absent', async () => {
    // The extra `stage !== putio_download` emission trigger exists to keep the
    // final mile moving. With no processor there is no final mile, so the
    // cadence must fall back to shouldEmit alone rather than broadcasting an
    // identical payload every 5 seconds forever.
    setSnapshot({ reachable: false });
    activeRows = [makeRow({ putio_transfer_status: 'COMPLETED', completedAtEpochMs: Date.now() - 1_000, addedAtEpochMs: Date.now() - 2_000 })];
    setPutioStatus('COMPLETED');
    await syncTransferProgress();
    const afterFirst = mockedBroadcast.mock.calls.filter((c) => String(c[0]).startsWith('transfer:')).length;

    await tick();

    const afterSecond = mockedBroadcast.mock.calls.filter((c) => String(c[0]).startsWith('transfer:')).length;
    expect(afterSecond).toBe(afterFirst);
  });
});
