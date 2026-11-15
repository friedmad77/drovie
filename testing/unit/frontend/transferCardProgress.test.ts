import { describe, it, expect } from 'vitest';
import { deriveCardProgress } from '../../../src/shared/utils/transferCardProgress';

/**
 * The shelf cards used to read the ring and the "Downloaded" badge straight off
 * put.io telemetry. put.io reporting COMPLETED is precisely when the
 * putio-plex-processor's work STARTS, so the ring hit 100% and drew a green
 * checkmark while the file still had minutes of travel left before it existed
 * on the server. These are the rules that fix that.
 */

/** put.io telemetry for a transfer put.io considers finished. */
const putioDone = {
  status: 'COMPLETED',
  progress: 100,
  completionProgress: null,
};

describe('deriveCardProgress — final-mile stages', () => {
  it('drives the ring from the processor, not from put.io, while downloading to the library', () => {
    const r = deriveCardProgress({ ...putioDone, stage: 'library_download', localProgress: 37 });
    expect(r.displayProgress).toBe(37);
    expect(r.indeterminate).toBe(false);
    // The file is NOT on the server yet — no checkmark, no "Downloaded" badge.
    expect(r.isDownloaded).toBe(false);
  });

  it('drives the ring from the processor while copying to the media share', () => {
    const r = deriveCardProgress({ ...putioDone, stage: 'library_copy', localProgress: 63 });
    expect(r.displayProgress).toBe(63);
    expect(r.indeterminate).toBe(false);
    expect(r.isDownloaded).toBe(false);
  });

  it('renders indeterminate rather than a fabricated 0% when the processor has no reading', () => {
    // library_download with null progress is the 5-minute-cron window before
    // rclone starts; library_copy is a plain `cp` and reports nothing at all.
    // Showing "0%" there invents a measurement the backend never made.
    for (const stage of ['library_download', 'library_copy'] as const) {
      const r = deriveCardProgress({ ...putioDone, stage, localProgress: null });
      expect(r.indeterminate).toBe(true);
      expect(r.isDownloaded).toBe(false);
    }
  });

  it('completes only once the file has landed on the server (plex_scan)', () => {
    // plex_scan means the file IS on the media share and only Plex indexing is
    // outstanding. That — not put.io's COMPLETED — is what the checkmark means.
    const r = deriveCardProgress({ ...putioDone, stage: 'plex_scan', localProgress: null });
    expect(r.isDownloaded).toBe(true);
    expect(r.displayProgress).toBe(100);
    expect(r.indeterminate).toBe(false);
  });

  it('clamps a processor reading that overshoots or goes negative', () => {
    expect(deriveCardProgress({ ...putioDone, stage: 'library_download', localProgress: 140 }).displayProgress).toBe(100);
    expect(deriveCardProgress({ ...putioDone, stage: 'library_download', localProgress: -5 }).displayProgress).toBe(0);
  });

  it('treats a non-finite processor reading as no reading, never as NaN%', () => {
    const r = deriveCardProgress({ ...putioDone, stage: 'library_copy', localProgress: Number.NaN });
    expect(r.indeterminate).toBe(true);
    expect(Number.isNaN(r.displayProgress)).toBe(false);
  });

  it('does not let a 100% local reading claim the file has landed', () => {
    // rclone hitting 100% means the library download finished, not that the
    // copy to the media share has run. Only plex_scan means landed.
    const r = deriveCardProgress({ ...putioDone, stage: 'library_download', localProgress: 100 });
    expect(r.isDownloaded).toBe(false);
  });
});

describe('deriveCardProgress — deployability guarantee (no stage present)', () => {
  /**
   * `stage` is populated ONLY by the SSE merge in the downloading contexts. On
   * first paint, on a backend with no processor, and on any emitter that does
   * not derive a stage, it is undefined — and the card must then render exactly
   * what it rendered before this feature existed.
   */
  it('reproduces the pre-existing put.io rules when no stage is present', () => {
    expect(deriveCardProgress({ status: 'DOWNLOADING', progress: 42, completionProgress: null }))
      .toEqual({ displayProgress: 42, indeterminate: false, isDownloaded: false, plexMissing: false });

    expect(deriveCardProgress({ status: 'COMPLETED', progress: 100, completionProgress: null }))
      .toEqual({ displayProgress: 100, indeterminate: false, isDownloaded: true, plexMissing: false });

    expect(deriveCardProgress({ status: 'SEEDING', progress: 100, completionProgress: null }))
      .toEqual({ displayProgress: 100, indeterminate: false, isDownloaded: true, plexMissing: false });
  });

  it('keeps the COMPLETING rule: ring follows completionProgress, never the pinned 100', () => {
    const r = deriveCardProgress({ status: 'COMPLETING', progress: 100, completionProgress: 18 });
    expect(r.displayProgress).toBe(18);
    expect(r.isDownloaded).toBe(false);
  });

  it('spins rather than printing 0% when COMPLETING has no completion reading yet', () => {
    // put.io can report the status a tick before the number, and a REST row on
    // first paint may carry none. `percent_done` is pinned at 100 throughout,
    // so there is nothing to fall back to — printing "0%" invents a reading and
    // reads as a transfer that went backwards.
    const r = deriveCardProgress({ status: 'COMPLETING', progress: 100, completionProgress: null });
    expect(r.indeterminate).toBe(true);
    expect(r.isDownloaded).toBe(false);
  });

  it('keeps the put.io stages untouched even when a stage IS present', () => {
    expect(deriveCardProgress({ status: 'DOWNLOADING', progress: 42, completionProgress: null, stage: 'putio_download' }))
      .toEqual({ displayProgress: 42, indeterminate: false, isDownloaded: false, plexMissing: false });

    expect(deriveCardProgress({ status: 'COMPLETING', progress: 100, completionProgress: 18, stage: 'putio_finalize' }).displayProgress)
      .toBe(18);
  });

  it('falls through to the put.io rules for a stage this build has never heard of', () => {
    // A newer backend emitting a stage we do not know must not crash or blank
    // the ring — it must render what it rendered before.
    const r = deriveCardProgress({ ...putioDone, stage: 'quantum_upload' as never, localProgress: 5 });
    expect(r).toEqual({ displayProgress: 100, indeterminate: false, isDownloaded: true, plexMissing: false });
  });
});

describe('deriveCardProgress — plexMissing', () => {
  it('wins over put.io COMPLETED, SEEDING and 100%: a warning, never a checkmark', () => {
    const expected = { displayProgress: 100, indeterminate: false, isDownloaded: false, plexMissing: true };
    expect(deriveCardProgress({ ...putioDone, plexMissing: true })).toEqual(expected);
    expect(deriveCardProgress({ status: 'SEEDING', progress: 100, completionProgress: null, plexMissing: true }))
      .toEqual(expected);
    expect(deriveCardProgress({ status: 'DOWNLOADING', progress: 100, completionProgress: null, plexMissing: true }))
      .toEqual(expected);
  });

  it('wins over every final-mile stage, including the landed plex_scan', () => {
    for (const stage of ['library_download', 'library_copy', 'plex_scan']) {
      const r = deriveCardProgress({ ...putioDone, stage, localProgress: 40, plexMissing: true });
      expect(r).toEqual({ displayProgress: 100, indeterminate: false, isDownloaded: false, plexMissing: true });
    }
  });

  it('leaves prior outputs unchanged when absent or false', () => {
    const plain = deriveCardProgress({ ...putioDone });
    expect(plain).toEqual({ displayProgress: 100, indeterminate: false, isDownloaded: true, plexMissing: false });
    expect(deriveCardProgress({ ...putioDone, plexMissing: false })).toEqual(plain);
    expect(deriveCardProgress({ ...putioDone, stage: 'plex_scan', plexMissing: false }).isDownloaded).toBe(true);
    expect(deriveCardProgress({ ...putioDone, stage: 'library_copy', localProgress: 63 }).plexMissing).toBe(false);
  });
});

describe('deriveCardProgress — Radarr/Sonarr stages', () => {
  it('maps Radarr queue states to stages', async () => {
    const { arrStageFromQueueState } = await import('../../../src/shared/utils/transferCardProgress');
    expect(arrStageFromQueueState('queued')).toBe('arr_queued');
    expect(arrStageFromQueueState('delay')).toBe('arr_queued');
    expect(arrStageFromQueueState('downloading')).toBe('arr_downloading');
    expect(arrStageFromQueueState('warning')).toBe('arr_downloading');
    expect(arrStageFromQueueState('importPending')).toBe('arr_importing');
    expect(arrStageFromQueueState('importing')).toBe('arr_importing');
    expect(arrStageFromQueueState('imported')).toBe('arr_plex');
    // A state this build has never heard of still shows its progress.
    expect(arrStageFromQueueState('somethingNew')).toBe('arr_downloading');
  });

  it('spins without a number while queued', () => {
    const r = deriveCardProgress({ status: 'queued', progress: 0, completionProgress: null, stage: 'arr_queued' });
    expect(r).toEqual({ displayProgress: 0, indeterminate: true, isDownloaded: false, plexMissing: false });
  });

  it('shows Radarr\'s progress while downloading, and 100% is not done yet', () => {
    expect(deriveCardProgress({ status: 'downloading', progress: 42, completionProgress: null, stage: 'arr_downloading' }).displayProgress).toBe(42);
    const full = deriveCardProgress({ status: 'downloading', progress: 100, completionProgress: null, stage: 'arr_downloading' });
    expect(full.isDownloaded).toBe(false);
  });

  it('does not claim the file is in the library while Radarr imports it', () => {
    const r = deriveCardProgress({ status: 'importing', progress: 100, completionProgress: null, stage: 'arr_importing' });
    expect(r.isDownloaded).toBe(false);
    expect(r.indeterminate).toBe(true);
  });

  it('draws the checkmark once Radarr has imported it', () => {
    expect(deriveCardProgress({ status: 'imported', progress: 100, completionProgress: null, stage: 'arr_plex' }).isDownloaded).toBe(true);
  });

  it('still lets plexMissing win', () => {
    expect(deriveCardProgress({ status: 'imported', progress: 100, completionProgress: null, stage: 'arr_plex', plexMissing: true }).isDownloaded).toBe(false);
  });
});
