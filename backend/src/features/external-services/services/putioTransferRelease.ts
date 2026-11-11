import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import putioService from './putioService';

const logger = createServiceLogger('PutioTransferRelease');

/** Request statuses that still depend on their put.io transfer. */
export const IN_FLIGHT_STATUSES = ['acquiring', 'approved'];

export type TransferReleaseResult = 'released' | 'in_use' | 'skipped' | 'failed';

/**
 * Remove a put.io transfer once no in-flight request references it any more.
 *
 * Call this AFTER unlinking or deleting the request that held the transfer.
 * A season pack is one transfer shared by every episode row, so the transfer
 * is only released by whichever row lets go of it last. Concurrent callers are
 * safe: each checks after its own write has committed, so the last one always
 * sees the others gone, and a duplicate delete just fails and is logged.
 *
 * Why release it at all: a transfer left behind makes put.io answer "already
 * exists" the next time the same torrent is added, and the download paths then
 * relink the finished transfer, so a re-request looks downloaded immediately.
 * Cancelling a put.io transfer does not delete its downloaded files.
 *
 * Never throws: releasing is cleanup, and must not fail the caller's request.
 */
export async function releaseTransferIfUnused(
  transferId: number | string | null | undefined
): Promise<TransferReleaseResult> {
  if (transferId === null || transferId === undefined || transferId === '') return 'skipped';
  const id = Number(transferId);

  try {
    const stillUsed = await pool.query(
      `SELECT id FROM requests
       WHERE putio_transfer_id = $1 AND status = ANY($2)
       LIMIT 1`,
      [id, IN_FLIGHT_STATUSES]
    );
    if (stillUsed.rows.length > 0) return 'in_use';

    if (!await putioService.isConfigured()) return 'skipped';

    await putioService.deleteTransfer(id);
    logger.info(`Released put.io transfer ${id}: no in-flight request references it`);
    return 'released';
  } catch (error) {
    logger.warn(`Could not release put.io transfer ${id} (it may already be gone):`, error);
    return 'failed';
  }
}

/**
 * Release the put.io transfers held by requests that were just deleted.
 * Only in-flight rows count: deleting a request that already finished must not
 * reach into put.io. Each distinct transfer is released once, since a season
 * pack's episodes all share one.
 */
export async function releaseInFlightTransfers(
  deletedRows: Array<{ status?: string | null; putio_transfer_id?: number | string | null }>
): Promise<void> {
  const transferIds = new Set<number>();
  for (const row of deletedRows) {
    if (row.putio_transfer_id && row.status && IN_FLIGHT_STATUSES.includes(row.status)) {
      transferIds.add(Number(row.putio_transfer_id));
    }
  }
  for (const transferId of transferIds) {
    await releaseTransferIfUnused(transferId);
  }
}
