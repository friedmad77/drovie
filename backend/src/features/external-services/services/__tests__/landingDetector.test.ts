import { LandingDetector, LandingInput } from '../landingDetector';

const input = (over: Partial<LandingInput> = {}): LandingInput => ({
  requestId: 'r1',
  seenInTransfers: false,
  snapshotUsable: true,
  completedAtMs: 1_000,
  now: 2_000,
  timeoutMs: 30 * 60 * 1000,
  ...over,
});

describe('LandingDetector', () => {
  let d: LandingDetector;
  beforeEach(() => { d = new LandingDetector(); });

  it('waits while the transfer is visible', () => {
    expect(d.record(input({ seenInTransfers: true }))).toBe('waiting');
  });

  it('does NOT treat never-seen absence as landed (processor cron has not started it yet)', () => {
    expect(d.record(input())).toBe('waiting');
    expect(d.record(input())).toBe('waiting');
    expect(d.record(input())).toBe('waiting');
  });

  it('requires TWO consecutive absent polls after being seen', () => {
    expect(d.record(input({ seenInTransfers: true }))).toBe('waiting');
    expect(d.record(input({ seenInTransfers: false }))).toBe('waiting');
    expect(d.record(input({ seenInTransfers: false }))).toBe('landed');
  });

  it('resets the absent run if the transfer reappears', () => {
    d.record(input({ seenInTransfers: true }));
    d.record(input({ seenInTransfers: false }));
    d.record(input({ seenInTransfers: true }));
    expect(d.record(input({ seenInTransfers: false }))).toBe('waiting');
  });

  it('never evaluates landing from an UNUSABLE snapshot', () => {
    d.record(input({ seenInTransfers: true }));
    expect(d.record(input({ seenInTransfers: false, snapshotUsable: false }))).toBe('waiting');
    expect(d.record(input({ seenInTransfers: false, snapshotUsable: false }))).toBe('waiting');
    // The stale polls must not have counted toward the absent run.
    expect(d.record(input({ seenInTransfers: false }))).toBe('waiting');
    expect(d.record(input({ seenInTransfers: false }))).toBe('landed');
  });

  it('times out when the valve expires and nothing was ever seen', () => {
    expect(d.record(input({ now: 1_000 + 30 * 60 * 1000 }))).toBe('timed_out');
  });

  it('times out even while the snapshot is unusable (a dead daemon must not strand a request)', () => {
    expect(d.record(input({ snapshotUsable: false, now: 1_000 + 30 * 60 * 1000 })))
      .toBe('timed_out');
  });

  it('forgets state so a re-download starts clean', () => {
    d.record(input({ seenInTransfers: true }));
    d.forget('r1');
    expect(d.record(input({ seenInTransfers: false }))).toBe('waiting');
  });
});
