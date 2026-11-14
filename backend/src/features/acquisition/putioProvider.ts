import { pool } from '../../shared/database/db';
import { normalizeProgress } from '../../shared/utils/progressNormalization';
import { createServiceLogger } from '../../utils/logger';
import settingsService from '../admin/services/settingsService';
import putioService, { PutioTransferAlreadyExistsError } from '../external-services/services/putioService';
import { releaseInFlightTransfers } from '../external-services/services/putioTransferRelease';
import type {
  AcquisitionProvider,
  DeletedRequestRow,
  DownloadProgressSnapshot,
  StartDownloadInput,
  StartDownloadResult,
} from './types';

const logger = createServiceLogger('PutioProvider');

interface PutioTransfer {
  id: number;
  status: string;
  percent_done?: number | null;
  completion_percent?: number | null;
  down_speed?: number | null;
  name?: unknown;
}

/** A transfer name worth persisting: put.io sometimes returns a blank or non-string one. */
function usableName(transfer: PutioTransfer): string | null {
  return typeof transfer.name === 'string' && transfer.name.trim().length > 0 ? transfer.name : null;
}

/** Download a .torrent file from Jackett. put.io cannot fetch Jackett links itself. */
export async function downloadTorrentFromJackett(jackettUrl: string): Promise<Buffer> {
  try {
    logger.info('Downloading torrent file from Jackett:', jackettUrl);

    const response = await fetch(jackettUrl, {
      signal: AbortSignal.timeout(30000), // 30 second timeout
    });

    if (!response.ok) {
      throw new Error(`Failed to download torrent from Jackett: ${response.status}`);
    }

    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    logger.error('Error downloading torrent from Jackett:', error);
    throw new Error(`Failed to download torrent file: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/** Mark the request acquiring and record the put.io transfer that now owns it. */
async function linkTransfer(requestId: string, transfer: PutioTransfer): Promise<void> {
  await pool.query(`
    UPDATE requests
    SET
      status = 'acquiring',
      acquisition_provider = 'putio',
      putio_transfer_id = $2,
      putio_transfer_status = $3,
      putio_transfer_progress = $4,
      putio_transfer_name = COALESCE($5, putio_transfer_name),
      putio_transfer_added_at = CURRENT_TIMESTAMP
    WHERE id = $1
  `, [requestId, transfer.id, transfer.status, normalizeProgress(transfer.percent_done) || 0, usableName(transfer)]);
}

function snapshot(transfer: PutioTransfer, completionProgress: number | null): DownloadProgressSnapshot {
  return {
    transferId: transfer.id,
    status: transfer.status,
    progress: normalizeProgress(transfer.percent_done) || 0,
    completionProgress,
    speed: transfer.down_speed || 0,
    eta: null,
  };
}

function result(outcome: StartDownloadResult['outcome'], transfer: PutioTransfer, progress: DownloadProgressSnapshot): StartDownloadResult {
  return {
    outcome,
    transfer: { id: transfer.id, status: transfer.status, progress: progress.progress },
    progress,
  };
}

/**
 * put.io already had this torrent. Link the request to the existing transfer
 * rather than failing, so a re-pick of the same release just resumes tracking.
 */
async function linkExistingTransfer(requestId: string, existingTransferId: number): Promise<StartDownloadResult> {
  try {
    const existing = await putioService.getTransfer(existingTransferId) as PutioTransfer | null;
    if (existing) {
      await linkTransfer(requestId, existing);
      const completion = existing.completion_percent == null ? null : normalizeProgress(existing.completion_percent);
      return result('already_in_progress', existing, snapshot(existing, completion));
    }
  } catch (transferError) {
    logger.error('Error fetching existing transfer:', transferError);
  }

  // The existing transfer couldn't be read, so mark the request acquiring with
  // the known ID. There is no transfer object here, so no name to persist:
  // COALESCE leaves any existing name untouched.
  //
  // putio_transfer_status MUST be reset here. A request that was available
  // once and moved back to 'wanted' keeps putio_transfer_status = 'COMPLETED'
  // (only the admin cancel route clears it), so without this the row lands as
  // 'acquiring' + 'COMPLETED' — arm 2 of IN_FLIGHT_TRANSFER_PREDICATE selects
  // it, the poller treats it as already-done, and the uncorrelated degraded arm
  // of shouldFlipToAvailable flips it to 'available' on the very next tick while
  // put.io is still at 3%.
  //
  // 'DOWNLOADING', not NULL: `putio_transfer_status NOT IN ('COMPLETED', ...)`
  // evaluates to NULL for a NULL column, so a NULL here fails BOTH predicate
  // arms and the row becomes invisible to the poller forever.
  await pool.query(`
    UPDATE requests
    SET
      status = 'acquiring',
      acquisition_provider = 'putio',
      putio_transfer_id = $2,
      putio_transfer_status = 'DOWNLOADING',
      putio_transfer_name = COALESCE($3, putio_transfer_name),
      putio_transfer_added_at = CURRENT_TIMESTAMP
    WHERE id = $1
  `, [requestId, existingTransferId, null]);

  return {
    outcome: 'already_in_progress',
    transfer: { id: existingTransferId, status: 'DOWNLOADING', progress: 0 },
    progress: null,
  };
}

export const putioProvider: AcquisitionProvider = {
  id: 'putio',

  isConfigured: () => settingsService.isPutioConfigured(),

  async startDownload({ requestId, contentType, release }: StartDownloadInput): Promise<StartDownloadResult> {
    const jackettConfig = await settingsService.getJackettConfig();
    const isJackettUrl = !!jackettConfig.url && release.url.startsWith(jackettConfig.url);

    try {
      let transfer: PutioTransfer;
      if (isJackettUrl) {
        logger.info(`Detected Jackett URL for ${contentType} request ${requestId}, downloading torrent file first...`);
        const torrentBuffer = await downloadTorrentFromJackett(release.url);
        const filename = contentType === 'movie' ? `request-${requestId}.torrent` : `episode-${requestId}.torrent`;
        transfer = await putioService.addTransferFromBuffer(torrentBuffer, filename);
      } else {
        transfer = await putioService.addTransfer(release.url);
      }

      await linkTransfer(requestId, transfer);
      return result('started', transfer, snapshot(transfer, null));
    } catch (error) {
      if (error instanceof PutioTransferAlreadyExistsError) {
        logger.info(`Transfer already exists for ${contentType} request ${requestId} (existing transfer ID: ${error.existingTransferId})`);
        return linkExistingTransfer(requestId, error.existingTransferId);
      }
      throw error;
    }
  },

  releaseDeletedRequests: (rows: DeletedRequestRow[]) => releaseInFlightTransfers(rows),
};
