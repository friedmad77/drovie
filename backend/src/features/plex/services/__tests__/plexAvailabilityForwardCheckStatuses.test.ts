import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Source-order scan, same approach as startupNotificationTransportOrder.test.ts.
 *
 * The forward check must see 'acquiring'. Holding a request at 'acquiring'
 * during the final mile (the delayed-flip change) drops it out of this query
 * otherwise, and the scheduler stops checking it for Plex availability
 * entirely. This is the CLAUDE.md "keep them in sync" trap.
 */
describe('plexAvailabilityService forward-check statuses', () => {
  const source = readFileSync(
    join(__dirname, '..', 'plexAvailabilityService.ts'),
    'utf8'
  );

  it("includes 'acquiring' in the forward-check status list", () => {
    const match = source.match(/r\.status IN \(([^)]*)\)/);
    expect(match).not.toBeNull();
    expect(match![1]).toContain("'acquiring'");
  });

  it("still includes the two statuses the forward check originally existed for", () => {
    // Asserting only on 'acquiring' would pass against IN ('acquiring') alone.
    // Dropping 'pending'/'wanted' here is what caused a six-month notification
    // outage on this exact query, so the list is pinned in both directions.
    const match = source.match(/r\.status IN \(([^)]*)\)/);
    expect(match).not.toBeNull();
    expect(match![1]).toContain("'pending'");
    expect(match![1]).toContain("'wanted'");
  });

  it('still carries the available-but-not-yet-on-Plex arm', () => {
    expect(source).toContain("r.status = 'available' AND r.plex_available = false");
  });
});
