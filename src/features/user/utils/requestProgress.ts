/**
 * What the My requests page shows for one request beyond its status label:
 * the live download (ring + stage caption) or, for a request Radarr/Sonarr
 * already owns but hasn't grabbed, that it is being searched for.
 *
 * The ring and caption come from the same rules every other surface uses
 * (`deriveCardProgress`, `getTransferStageCaption`), so My requests cannot
 * disagree with the home shelves or the details page about the same download.
 * Inputs are the rows the Downloading* contexts already poll and merge from
 * SSE; this adds no fetches.
 */
import {
  aggregateCardProgress,
  deriveCardProgress,
  type CardProgress,
} from '../../../shared/utils/transferCardProgress';
import { getTransferStageCaption } from '../../../shared/utils/transferStageCaptions';

/** The slice of a Downloading{Movies,Episodes}Context row this reads. */
export interface DownloadRow {
  putioTransfer: {
    status: string;
    progress: number;
    completionProgress: number | null;
    isStalled: boolean;
    plexMissing: boolean;
    stage?: string | null;
    localProgress: number | null;
  };
}

export type RequestProgress =
  | {
      kind: 'downloading';
      progress: CardProgress;
      /** Stage caption ("Queued", "Importing to library", ...), or null. */
      caption: string | null;
      /** put.io status for the ring's finalizing variant; empty for a group. */
      status: string;
      isStalled: boolean;
      /** TV only: how many of the requester's episodes are downloading. */
      episodes?: { downloading: number; total: number };
    }
  | { kind: 'searching'; provider: 'radarr' | 'sonarr' };

export const SEARCHING_CAPTION: Record<'radarr' | 'sonarr', string> = {
  radarr: 'Searching in Radarr',
  sonarr: 'Searching in Sonarr',
};

const cardProgressOf = (row: DownloadRow): CardProgress =>
  deriveCardProgress({
    status: row.putioTransfer.status,
    progress: row.putioTransfer.progress,
    completionProgress: row.putioTransfer.completionProgress,
    stage: row.putioTransfer.stage,
    localProgress: row.putioTransfer.localProgress,
    plexMissing: row.putioTransfer.plexMissing,
  });

const captionOf = (row: DownloadRow, plexMissing: boolean): string | null =>
  getTransferStageCaption(row.putioTransfer.stage, {
    started: row.putioTransfer.localProgress != null,
    plexMissing,
  });

/** A movie request: its download row (matched by request id), if any. */
export function movieRequestProgress(
  request: { status: string; acquisitionProvider?: string | null },
  download: DownloadRow | undefined,
): RequestProgress | null {
  if (download) {
    const progress = cardProgressOf(download);
    return {
      kind: 'downloading',
      progress,
      caption: captionOf(download, progress.plexMissing),
      status: download.putioTransfer.status,
      isStalled: download.putioTransfer.isStalled,
    };
  }
  if (request.status === 'wanted' && request.acquisitionProvider === 'radarr') {
    return { kind: 'searching', provider: 'radarr' };
  }
  return null;
}

/**
 * A show request: the requester's own episodes of it. `downloads` are those
 * episodes' download rows; `episodes` are all of them, for the count and to
 * tell whether Sonarr is still searching for any.
 */
export function showRequestProgress(
  downloads: DownloadRow[],
  episodes: Array<{ status: string; acquisitionProvider?: string | null }>,
): RequestProgress | null {
  if (downloads.length > 0) {
    const progress = aggregateCardProgress(downloads.map(cardProgressOf));
    // A caption only when every episode is at the same stage: "Importing to
    // library" over a group where one episode is still downloading would lie.
    const captions = new Set(downloads.map(d => captionOf(d, false)));
    const caption = progress.plexMissing
      ? captionOf(downloads[0], true)
      : captions.size === 1 ? [...captions][0] : null;
    return {
      kind: 'downloading',
      progress,
      caption,
      status: downloads.length === 1 ? downloads[0].putioTransfer.status : '',
      isStalled: downloads.every(d => d.putioTransfer.isStalled),
      episodes: { downloading: downloads.length, total: Math.max(episodes.length, downloads.length) },
    };
  }
  if (episodes.some(e => e.status === 'wanted' && e.acquisitionProvider === 'sonarr')) {
    return { kind: 'searching', provider: 'sonarr' };
  }
  return null;
}
