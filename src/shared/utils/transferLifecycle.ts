/**
 * Lifecycle of the movie-details "Download Progress" block.
 *
 * The block used to follow the PUT.IO TRANSFER: it was mounted only while the
 * transfer status was neither COMPLETED nor ERROR. But put.io reporting
 * COMPLETED is precisely the moment the putio-plex-processor's work STARTS —
 * so the block unmounted at the exact instant the final mile (library_download
 * → library_copy → plex_scan) became interesting, and those three stages could
 * never be rendered by anyone.
 *
 * It now follows the REQUEST instead: keep the block while the request itself
 * is still in flight, and let the delayed flip to `available` be what takes it
 * away. The render guard on the details pages already refuses to draw the block
 * once `status === 'available'`, so that flip is the single exit — do not add a
 * second one here.
 *
 * Extracted as a plain predicate because the two call sites live inside large
 * page components whose effects are not practically unit-testable; the
 * predicate is the part with the interesting behaviour, so it is the part that
 * is tested.
 */

/** Request statuses that mean "acquisition is underway, not finished". */
const IN_FLIGHT_REQUEST_STATUSES = new Set(['acquiring', 'approved']);

export interface TransferTrackingInput {
  /** put.io transfer status (DOWNLOADING / COMPLETING / SEEDING / COMPLETED / ERROR). */
  transferStatus: string | null | undefined;
  /** The request's own status (pending / wanted / acquiring / available / rejected). */
  requestStatus: string | null | undefined;
}

/**
 * Should the details page keep an `activeTransfer` for this request?
 *
 * true  — the request is still in flight; keep the progress block mounted even
 *         if put.io says COMPLETED, because the final mile is now running.
 * false — the request reached `available` (the delayed flip landed), or the
 *         put.io transfer errored, or the request never got to acquiring.
 */
export function shouldTrackTransferForRequest({
  transferStatus,
  requestStatus,
}: TransferTrackingInput): boolean {
  // A failed transfer has no final mile to wait for.
  if (typeof transferStatus === 'string' && transferStatus.toUpperCase() === 'ERROR') {
    return false;
  }
  if (typeof requestStatus !== 'string') return false;
  return IN_FLIGHT_REQUEST_STATUSES.has(requestStatus.toLowerCase());
}
