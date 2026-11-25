import { describe, it, expect } from 'vitest';
import {
  movieRequestProgress,
  showRequestProgress,
  type DownloadRow,
} from '../requestProgress';
import { aggregateCardProgress, deriveCardProgress } from '../../../../shared/utils/transferCardProgress';

/** A download row as the Downloading contexts store it for a Radarr/Sonarr item. */
const arrRow = (stage: string, progress: number, overrides: Partial<DownloadRow['putioTransfer']> = {}): DownloadRow => ({
  putioTransfer: {
    status: '',
    progress,
    completionProgress: null,
    isStalled: false,
    plexMissing: false,
    stage,
    localProgress: null,
    ...overrides,
  },
});

describe('movieRequestProgress', () => {
  it('shows a Radarr download as a measured ring with no caption', () => {
    const p = movieRequestProgress({ status: 'acquiring', acquisitionProvider: 'radarr' }, arrRow('arr_downloading', 42));
    expect(p).toMatchObject({ kind: 'downloading', caption: null });
    if (p?.kind !== 'downloading') throw new Error('expected downloading');
    expect(p.progress).toMatchObject({ displayProgress: 42, indeterminate: false, isDownloaded: false });
  });

  it('captions the Arr stages the same way the shelf cards do', () => {
    const queued = movieRequestProgress({ status: 'acquiring' }, arrRow('arr_queued', 0));
    const importing = movieRequestProgress({ status: 'acquiring' }, arrRow('arr_importing', 100));
    const plex = movieRequestProgress({ status: 'acquiring' }, arrRow('arr_plex', 100));
    expect(queued).toMatchObject({ caption: 'Queued', progress: { indeterminate: true } });
    expect(importing).toMatchObject({ caption: 'Importing to library', progress: { indeterminate: true, isDownloaded: false } });
    expect(plex).toMatchObject({ caption: 'Waiting for Plex', progress: { isDownloaded: true } });
  });

  it('says Radarr is searching for a wanted request Radarr owns', () => {
    expect(movieRequestProgress({ status: 'wanted', acquisitionProvider: 'radarr' }, undefined))
      .toEqual({ kind: 'searching', provider: 'radarr' });
  });

  it('shows nothing extra for pending, put.io-wanted or finished requests', () => {
    expect(movieRequestProgress({ status: 'pending', acquisitionProvider: null }, undefined)).toBeNull();
    expect(movieRequestProgress({ status: 'wanted', acquisitionProvider: 'putio' }, undefined)).toBeNull();
    expect(movieRequestProgress({ status: 'wanted' }, undefined)).toBeNull();
    expect(movieRequestProgress({ status: 'available', acquisitionProvider: 'radarr' }, undefined)).toBeNull();
  });
});

describe('showRequestProgress', () => {
  const wantedSonarr = { status: 'wanted', acquisitionProvider: 'sonarr' };
  const acquiring = { status: 'acquiring', acquisitionProvider: 'sonarr' };

  it('averages the episodes and counts them against the whole request', () => {
    const p = showRequestProgress(
      [arrRow('arr_downloading', 20), arrRow('arr_downloading', 60)],
      [acquiring, acquiring, wantedSonarr, wantedSonarr, wantedSonarr],
    );
    expect(p).toMatchObject({
      kind: 'downloading',
      caption: null,
      episodes: { downloading: 2, total: 5 },
      progress: { displayProgress: 40, indeterminate: false },
    });
  });

  it('captions only when every episode is at the same stage', () => {
    const same = showRequestProgress([arrRow('arr_importing', 100), arrRow('arr_importing', 100)], [acquiring, acquiring]);
    const mixed = showRequestProgress([arrRow('arr_importing', 100), arrRow('arr_downloading', 50)], [acquiring, acquiring]);
    expect(same).toMatchObject({ caption: 'Importing to library' });
    expect(mixed).toMatchObject({ caption: null, progress: { indeterminate: true } });
  });

  it('says Sonarr is searching when nothing is downloading yet', () => {
    expect(showRequestProgress([], [wantedSonarr, { status: 'pending' }])).toEqual({ kind: 'searching', provider: 'sonarr' });
    expect(showRequestProgress([], [{ status: 'pending' }])).toBeNull();
    expect(showRequestProgress([], [{ status: 'wanted', acquisitionProvider: 'putio' }])).toBeNull();
  });

  it('marks the group stalled only when every episode is', () => {
    const one = showRequestProgress([arrRow('arr_downloading', 10, { isStalled: true }), arrRow('arr_downloading', 10)], []);
    const all = showRequestProgress([arrRow('arr_downloading', 10, { isStalled: true }), arrRow('arr_downloading', 10, { isStalled: true })], []);
    expect(one).toMatchObject({ isStalled: false });
    expect(all).toMatchObject({ isStalled: true });
  });
});

describe('aggregateCardProgress', () => {
  const card = (stage: string, progress: number) =>
    deriveCardProgress({ status: '', progress, completionProgress: null, stage });

  it('is done only when every episode is done', () => {
    expect(aggregateCardProgress([card('arr_plex', 100), card('arr_downloading', 100)]).isDownloaded).toBe(false);
    expect(aggregateCardProgress([card('arr_plex', 100), card('arr_plex', 100)]).isDownloaded).toBe(true);
  });

  it('is unmeasured when any episode is', () => {
    expect(aggregateCardProgress([card('arr_queued', 0), card('arr_downloading', 80)]))
      .toMatchObject({ indeterminate: true, displayProgress: 80 });
  });

  it('reads empty for no episodes', () => {
    expect(aggregateCardProgress([])).toEqual({ displayProgress: 0, indeterminate: false, isDownloaded: false, plexMissing: false });
  });
});
