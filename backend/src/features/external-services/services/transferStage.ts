/**
 * Derives the user-facing stage of a request's journey.
 *
 * Five internal stages collapse to four displayed steps in the UI --
 * library_download and library_copy both render as "to library".
 */
export type TransferStage =
  | 'putio_download'    // torrent -> put.io cloud
  | 'putio_finalize'    // put.io's own post-download COMPLETING phase
  | 'library_download'  // put.io cloud -> local disk (rclone)
  | 'library_copy'      // local disk -> media share (plain cp; NO speed, NO eta)
  | 'plex_scan';        // landed, awaiting Plex indexing

/*
 * ACCEPTED, NOT OVERLOOKED: `plex_scan` is transient by construction and will
 * rarely be seen.
 *
 * The same poll tick that yields `verdict === 'landed'` feeds BOTH this
 * function (producing `plex_scan`) and `shouldFlipToAvailable` (which returns
 * true on that tick). The UPDATE then sets `status = 'available'`, which drops
 * the row out of `/api/movie-requests/downloading` — the query behind the
 * cards — and out of the details-page render guard. So a client may paint one
 * `plex_scan` frame before `request:changed` moves it, or none at all.
 *
 * The alternative is holding the flip until Plex confirms indexing, which would
 * put `plex_available` in the critical path of the availability flip. That is a
 * far larger change than this feature warrants, and it would make an already
 * delayed flip depend on a second external system. Four displayed steps with a
 * near-instant fourth is the deliberate trade.
 */

export function computeStage(
  putioStatus: string,
  processorPhase: 'download' | 'copy' | null,
  landed: boolean
): TransferStage {
  // An active processor phase is the most specific fact available.
  if (processorPhase === 'download') return 'library_download';
  if (processorPhase === 'copy') return 'library_copy';
  if (landed) return 'plex_scan';
  if (putioStatus === 'COMPLETING') return 'putio_finalize';
  // put.io is done but the processor hasn't picked it up (every-5-minutes cron).
  //
  // SEEDING counts as done and is NOT an edge case: put.io moves a torrent it
  // has finished into SEEDING and leaves it there while it seeds. The file is
  // in put.io's cloud in both states, which is the only thing the final mile
  // cares about. Omitting it fell through to 'putio_download', which told the
  // cards to keep applying put.io's own rules — `SEEDING && progress >= 100`
  // reads as complete, so they drew a checkmark and a "Downloaded" badge for
  // the entire final mile, and the `stage !== 'putio_download'` emission gate
  // then stopped any further SSE, freezing the card until Plex indexed it.
  if (putioStatus === 'COMPLETED' || putioStatus === 'SEEDING') return 'library_download';
  return 'putio_download';
}
