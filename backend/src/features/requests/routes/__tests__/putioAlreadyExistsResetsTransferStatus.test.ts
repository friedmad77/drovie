import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Source-order scan, same approach as plexAvailabilityForwardCheckStatuses.test.ts.
 *
 * The "transfer already exists, and getTransfer() failed" fallback writes
 * status = 'acquiring' with the known transfer id. They must ALSO reset
 * putio_transfer_status.
 *
 * A request that was available once and was moved back to 'wanted' keeps
 * putio_transfer_status = 'COMPLETED' -- only the admin cancel route clears it.
 * Without a reset here the row lands as 'acquiring' + 'COMPLETED', which arm 2
 * of IN_FLIGHT_TRANSFER_PREDICATE selects; the poller then reads it as
 * already-done, `correlated` is false because the landing detector has never
 * seen the transfer, and shouldFlipToAvailable returns true through its
 * uncorrelated degraded arm. The request goes 'available' with an SSE broadcast
 * while put.io is still at 3%.
 *
 * The value must be 'DOWNLOADING', not NULL:
 * `putio_transfer_status NOT IN ('COMPLETED', ...)` evaluates to NULL for a
 * NULL column, and so does `putio_transfer_status = 'COMPLETED'` -- the row
 * would fail BOTH predicate arms and become invisible to the poller entirely.
 */
// Both manual-download routes (movie and episode) reach it through the put.io
// acquisition provider, which is the only place it lives.
const FILES: [string, string][] = [
  ['putioProvider', join(__dirname, '..', '..', '..', 'acquisition', 'putioProvider.ts')],
];

describe.each(FILES)('%s: transfer-already-exists fallback UPDATE', (_name, file) => {
  const source = readFileSync(file, 'utf8');

  // The fallback is the only `UPDATE requests ... WHERE id = $1` SET clause that
  // carries putio_transfer_name = COALESCE(...) but no putio_transfer_progress
  // (no transfer object is in scope there, so there are no numbers to write).
  const setClauses = [...source.matchAll(/UPDATE requests\s+SET([\s\S]*?)WHERE id = \$1/g)]
    .map((m) => m[1]);
  const fallback = setClauses.find((clause) =>
    clause.includes("status = 'acquiring'")
    && clause.includes('putio_transfer_name = COALESCE(')
    && !clause.includes('putio_transfer_progress')
  );

  it('exists and is recognisable', () => {
    expect(fallback).toBeDefined();
  });

  it("resets putio_transfer_status to 'DOWNLOADING'", () => {
    expect(fallback).toContain("putio_transfer_status = 'DOWNLOADING'");
  });

  it('does not reset it to NULL, which would hide the row from the poller', () => {
    expect(fallback).not.toMatch(/putio_transfer_status\s*=\s*NULL/i);
  });
});
