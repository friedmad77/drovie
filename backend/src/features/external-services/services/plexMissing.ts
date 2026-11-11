/**
 * "Downloaded, but Plex never found it."
 *
 * put.io finished the transfer, yet hours later the request still isn't on
 * Plex. Usually the wrong release was downloaded (Magnum P.I. 2018 for the 1980
 * show, Sept 2026), so Plex indexed it under a different title and no detector
 * will ever match it. Nothing flips such a row: a SEEDING transfer is never
 * flipped by the poller and drops out of polling after 24h, and a COMPLETED one
 * flips to `available` with `plex_available` still false. Either way the card
 * kept drawing a green "download complete" checkmark forever.
 *
 * The threshold sits well past the 30-minute landing valve and a normal Plex
 * scan, so a slow but healthy final mile is not flagged.
 */
export const PLEX_MISSING_AFTER_HOURS = 2;

/**
 * SQL boolean expression for the flag, over the `requests` row aliased `alias`.
 *
 * `putio_transfer_completed_at` is a naive timestamp (legacy migration 006), so
 * it is compared against LOCALTIMESTAMP rather than NOW(): both sides share the
 * session's basis. See the matching note in routes/putio.ts.
 */
export const plexMissingSql = (alias = 'r'): string => `(
  ${alias}.putio_transfer_completed_at IS NOT NULL
  AND ${alias}.putio_transfer_completed_at < LOCALTIMESTAMP - INTERVAL '${PLEX_MISSING_AFTER_HOURS} hours'
  AND (
    ${alias}.status IN ('acquiring', 'approved')
    OR (${alias}.status = 'available' AND ${alias}.plex_available IS NOT TRUE)
  )
)`;
