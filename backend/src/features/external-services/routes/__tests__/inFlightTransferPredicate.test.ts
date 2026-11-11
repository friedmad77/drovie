import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * `IN_FLIGHT_TRANSFER_PREDICATE` decides which requests the put.io poller looks
 * at. A row it excludes is never ticked again: no stage is computed, no SSE goes
 * out, and the card is frozen wherever it happened to be.
 *
 * Arm 1 deliberately excludes terminal put.io statuses. Arm 2 exists to pull
 * BACK the rows that are terminal at put.io but still mid-final-mile — put.io is
 * done, the processor has not finished landing the file, and `status` is still
 * 'acquiring'. Arm 2 originally covered only 'COMPLETED', which silently
 * excluded every torrent that seeds: put.io parks a finished torrent in SEEDING
 * and leaves it there, so those requests dropped out of polling the moment
 * put.io finished, and their cards showed put.io's own "done" rendering — a
 * checkmark and a "Downloaded" badge — until Plex indexed the file minutes
 * later.
 *
 * Executed against a live database this would be an integration test; the SQL is
 * a module-private template literal, so this asserts on the source the way
 * putioAlreadyExistsResetsTransferStatus.test.ts does for its UPDATE.
 */
const SOURCE = readFileSync(join(__dirname, '..', 'putio.ts'), 'utf8');

const PREDICATE = (() => {
  const match = SOURCE.match(/const IN_FLIGHT_TRANSFER_PREDICATE = `([\s\S]*?)`/);
  return match?.[1] ?? '';
})();

describe('putio_transfer_completed_at stamping', () => {
  // putio.ts has more than one `putio_transfer_completed_at = CASE` block; the
  // poller's is the one keyed on the status being written ($1).
  const STAMP = (() => {
    const blocks = [...SOURCE.matchAll(/putio_transfer_completed_at = CASE([\s\S]*?)END,/g)]
      .map((m) => m[1]);
    return blocks.find((b) => b.includes('$1::varchar')) ?? '';
  })();

  it('is present and recognisable', () => {
    expect(STAMP).toContain('CURRENT_TIMESTAMP');
  });

  it('stamps on SEEDING as well as COMPLETED', () => {
    // The stamp is the clock the landing timeout runs on. Guarded on COMPLETED
    // alone it stayed NULL forever for a torrent that went straight to SEEDING,
    // so completedAtMs fell back to Date.now() every tick, the timeout restarted
    // each time, and the verdict could never reach 'timed_out'.
    expect(STAMP).toMatch(/\$1::varchar IN \('COMPLETED', 'SEEDING'\)/);
  });

  it('does not re-stamp on a move within the done-set', () => {
    // COMPLETED -> SEEDING must not restart the clock, so the transition arm
    // tests membership rather than equality against a single status.
    expect(STAMP).toMatch(/putio_transfer_status NOT IN \('COMPLETED', 'SEEDING'\)/);
    // NOT IN yields NULL for a NULL column, so the null case stays explicit —
    // this is what the original `IS DISTINCT FROM` gave us for free.
    expect(STAMP).toMatch(/putio_transfer_status IS NULL/);
  });
});

describe('IN_FLIGHT_TRANSFER_PREDICATE', () => {
  it('is present and recognisable', () => {
    expect(PREDICATE).not.toBe('');
    expect(PREDICATE).toContain('putio_transfer_id IS NOT NULL');
  });

  it('keeps excluding terminal put.io statuses in the active arm', () => {
    // Unchanged: a seeding row whose request is NOT awaiting a flip must still
    // fall out, or the 5-second sync would run for as long as the torrent seeds.
    expect(PREDICATE).toMatch(
      /putio_transfer_status NOT IN \('COMPLETED', 'ERROR', 'NOT_FOUND', 'SEEDING'\)/
    );
  });

  it('pulls back completed rows that are awaiting the flip', () => {
    expect(PREDICATE).toMatch(
      /putio_transfer_status = 'COMPLETED'\s*AND status IN \('acquiring', 'approved'\)/
    );
  });

  it('pulls back seeding rows that are awaiting the flip', () => {
    // SEEDING belongs here for the same reason COMPLETED does: put.io is
    // finished, the file is in its cloud, and the final mile has started.
    expect(PREDICATE).toMatch(/putio_transfer_status = 'SEEDING'/);
    expect(PREDICATE).toMatch(/putio_transfer_status = 'SEEDING'[\s\S]*status IN \('acquiring', 'approved'\)/);
  });

  it('time-bounds the seeding arm, which cannot rely on the flip to end it', () => {
    // A COMPLETED row is self-limiting: it flips within
    // processor_landing_timeout_minutes and falls out. A seeding row is not —
    // shouldFlipToAvailable returns false for anything but 'COMPLETED', so no
    // poller path can end it. Without this backstop a request whose file never
    // reaches Plex sits in 'acquiring' forever and is polled every 5 seconds
    // forever with it, holding hasActiveTransfers() open against the put.io API.
    expect(PREDICATE).toMatch(
      /putio_transfer_status = 'SEEDING'[\s\S]*putio_transfer_completed_at IS NOT NULL[\s\S]*putio_transfer_completed_at > CURRENT_TIMESTAMP - INTERVAL '24 hours'/
    );
  });
});
