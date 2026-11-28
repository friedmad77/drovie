import { describe, it, expect } from 'vitest';
import {
  FINAL_MILE_CARD_CAPTIONS,
  LIBRARY_QUEUED_CAPTION,
  PLEX_MISSING_CAPTION,
  PLEX_MISMATCH_CAPTION,
  getTransferStageCaption,
  plexWarningFlags,
} from '../../../src/shared/utils/transferStageCaptions';

describe('getTransferStageCaption', () => {
  it('captions the three final-mile stages', () => {
    expect(getTransferStageCaption('library_download')).toBe('Downloading to library');
    expect(getTransferStageCaption('library_copy')).toBe('Copying to media share');
    expect(getTransferStageCaption('plex_scan')).toBe('Waiting for Plex');
  });

  it('returns null for the put.io stages so their rendering is untouched', () => {
    // These two already have a rendering today (the ring + FINALIZING state);
    // adding a caption for them would change existing behaviour.
    expect(getTransferStageCaption('putio_download')).toBeNull();
    expect(getTransferStageCaption('putio_finalize')).toBeNull();
  });

  it('returns null when no stage is present — the deployability guarantee', () => {
    // A backend with no processor, and every card on first paint before the
    // first SSE tick, land here. Null must mean "render exactly what we
    // rendered before this feature existed".
    expect(getTransferStageCaption(undefined)).toBeNull();
    expect(getTransferStageCaption(null)).toBeNull();
    expect(getTransferStageCaption('')).toBeNull();
  });

  it('returns null for an unknown stage from a newer backend', () => {
    expect(getTransferStageCaption('some_future_stage')).toBeNull();
  });

  it('exposes exactly the three final-mile stages', () => {
    expect(Object.keys(FINAL_MILE_CARD_CAPTIONS).sort()).toEqual([
      'library_copy',
      'library_download',
      'plex_scan',
    ]);
  });
});

describe('getTransferStageCaption — queued vs downloading', () => {
  it('says queued when the library download has not started', () => {
    // computeStage reports library_download the instant put.io says COMPLETED,
    // but the processor is on a 5-minute cron. Claiming "Downloading to
    // library" through that window asserts an activity that is not happening.
    expect(getTransferStageCaption('library_download', { started: false }))
      .toBe(LIBRARY_QUEUED_CAPTION);
  });

  it('says downloading once bytes are actually moving', () => {
    expect(getTransferStageCaption('library_download', { started: true }))
      .toBe('Downloading to library');
  });

  it('defaults to downloading when the caller cannot tell', () => {
    // Absent information must not silently relabel every transfer as queued.
    expect(getTransferStageCaption('library_download')).toBe('Downloading to library');
  });

  it('does not apply the queued wording to the other final-mile stages', () => {
    // copy and plex_scan are only ever reported once the processor is
    // demonstrably working on the transfer, so there is no queued window.
    expect(getTransferStageCaption('library_copy', { started: false }))
      .toBe('Copying to media share');
    expect(getTransferStageCaption('plex_scan', { started: false }))
      .toBe('Waiting for Plex');
  });

  it('still returns null with no stage, whatever started says', () => {
    expect(getTransferStageCaption(undefined, { started: false })).toBeNull();
    expect(getTransferStageCaption(null, { started: true })).toBeNull();
  });
});

describe('getTransferStageCaption — plexMissing', () => {
  it("returns 'Not found on Plex' whatever the stage", () => {
    expect(PLEX_MISSING_CAPTION).toBe('Not found on Plex');
    for (const stage of ['library_download', 'library_copy', 'plex_scan', 'putio_download', undefined, null]) {
      expect(getTransferStageCaption(stage, { plexMissing: true })).toBe('Not found on Plex');
    }
  });

  it('is unchanged when plexMissing is false or absent', () => {
    expect(getTransferStageCaption('plex_scan', { plexMissing: false })).toBe('Waiting for Plex');
    expect(getTransferStageCaption(undefined, { plexMissing: false })).toBeNull();
  });
});

describe('getTransferStageCaption — Radarr/Sonarr stages', () => {
  it('captions queued, importing and waiting for Plex', () => {
    expect(getTransferStageCaption('arr_queued')).toBe('Queued');
    expect(getTransferStageCaption('arr_importing')).toBe('Importing to library');
    expect(getTransferStageCaption('arr_plex')).toBe('Waiting for Plex');
  });

  it('leaves a plain download uncaptioned, like put.io', () => {
    expect(getTransferStageCaption('arr_downloading')).toBeNull();
  });
});

describe('getTransferStageCaption — plexMismatch', () => {
  it('names a wrong Plex match, ahead of plexMissing and every stage', () => {
    expect(PLEX_MISMATCH_CAPTION).toBe('Plex matched a different movie');
    for (const stage of ['library_download', 'library_copy', 'plex_scan', undefined]) {
      expect(getTransferStageCaption(stage, { plexMismatch: true, plexMissing: true })).toBe('Plex matched a different movie');
    }
  });

  it('is unchanged when plexMismatch is false', () => {
    expect(getTransferStageCaption('plex_scan', { plexMismatch: false })).toBe('Waiting for Plex');
  });
});

describe('plexWarningFlags', () => {
  const runner = { title: 'The Runner', year: 2026, tmdbId: 1386315 };

  it('turns a mismatch into the plexMissing warning too, keeping what Plex matched', () => {
    expect(plexWarningFlags({ plexMissing: false, plexMismatch: runner }))
      .toEqual({ plexMissing: true, plexMismatch: runner });
  });

  it('reads absent fields (older servers) as no warning', () => {
    expect(plexWarningFlags(undefined)).toEqual({ plexMissing: false, plexMismatch: null });
    expect(plexWarningFlags({})).toEqual({ plexMissing: false, plexMismatch: null });
  });

  it('keeps a plain plexMissing', () => {
    expect(plexWarningFlags({ plexMissing: true })).toEqual({ plexMissing: true, plexMismatch: null });
  });
});
