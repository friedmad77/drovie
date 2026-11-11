// backend/src/features/external-services/services/__tests__/transferStateTracker.test.ts
import { TransferStateTracker } from '../transferStateTracker';

describe('TransferStateTracker', () => {
  let tracker: TransferStateTracker;

  beforeEach(() => {
    tracker = new TransferStateTracker();
  });

  describe('initial observation', () => {
    it('records first poll with shouldEmit=true (status change from none → DOWNLOADING)', () => {
      const now = 1_000_000;
      const result = tracker.recordPoll({
        transferId: 42,
        requestId: 'req-1',
        title: 'Movie',
        progress: { status: 'DOWNLOADING', percentDone: 0, completionProgress: null, downloadSpeed: 0, eta: null },
        now,
      });

      expect(result.transitioned).toBeNull();
      expect(result.shouldEmit).toBe(true);
      expect(result.payload).toEqual(expect.objectContaining({
        requestId: 'req-1',
        transferId: 42,
        title: 'Movie',
        status: 'DOWNLOADING',
        progress: 0,
        isStalled: false,
        stalledSince: null,
      }));
    });
  });

  describe('progress advance', () => {
    const baseProgress = { status: 'DOWNLOADING', percentDone: 10, completionProgress: null, downloadSpeed: 1024, eta: 60 };

    it('emits when percentDone increases', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: baseProgress, now: 0 });
      const next = tracker.recordPoll({
        transferId: 1, requestId: 'r', title: 't',
        progress: { ...baseProgress, percentDone: 11 },
        now: 5_000,
      });
      expect(next.shouldEmit).toBe(true);
      expect(next.transitioned).toBeNull();
      expect(next.payload.progress).toBe(11);
    });

    it('does not emit when nothing meaningful changes (speed/ETA jitter only)', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: baseProgress, now: 0 });
      const next = tracker.recordPoll({
        transferId: 1, requestId: 'r', title: 't',
        progress: { ...baseProgress, downloadSpeed: 2048, eta: 30 }, // speed/eta changed, percent unchanged
        now: 5_000,
      });
      expect(next.shouldEmit).toBe(false);
      expect(next.transitioned).toBeNull();
    });

    it('emits when status changes', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: baseProgress, now: 0 });
      const next = tracker.recordPoll({
        transferId: 1, requestId: 'r', title: 't',
        progress: { ...baseProgress, status: 'COMPLETING' },
        now: 5_000,
      });
      expect(next.shouldEmit).toBe(true);
    });

    it('emits when completionProgress advances', () => {
      tracker.recordPoll({
        transferId: 1, requestId: 'r', title: 't',
        progress: { status: 'COMPLETING', percentDone: 100, completionProgress: 10, downloadSpeed: 0, eta: null },
        now: 0,
      });
      const next = tracker.recordPoll({
        transferId: 1, requestId: 'r', title: 't',
        progress: { status: 'COMPLETING', percentDone: 100, completionProgress: 20, downloadSpeed: 0, eta: null },
        now: 5_000,
      });
      expect(next.shouldEmit).toBe(true);
    });
  });

  describe('stall detection', () => {
    const dl = { status: 'DOWNLOADING', percentDone: 25, completionProgress: null, downloadSpeed: 500, eta: 120 };

    it('flips to stalled after STALL_WINDOW_MS of unchanged progress while DOWNLOADING', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 0 });
      // ~179s later, not yet stalled
      const before = tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 179_000 });
      expect(before.transitioned).toBeNull();
      expect(before.payload.isStalled).toBe(false);

      // 180s later, stalled
      const stalled = tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 180_000 });
      expect(stalled.transitioned).toBe('stalled');
      expect(stalled.shouldEmit).toBe(true);
      expect(stalled.payload.isStalled).toBe(true);
      expect(stalled.payload.stalledSince).toBe(180_000);
    });

    it('does NOT flip to stalled when status is not DOWNLOADING', () => {
      const completing = { ...dl, status: 'COMPLETING' };
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: completing, now: 0 });
      const result = tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: completing, now: 300_000 });
      expect(result.transitioned).toBeNull();
      expect(result.payload.isStalled).toBe(false);
    });

    it('does not re-emit stall after already stalled (idempotent)', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 0 });
      const first = tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 180_000 });
      expect(first.transitioned).toBe('stalled');
      const second = tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 200_000 });
      expect(second.transitioned).toBeNull();
      expect(second.shouldEmit).toBe(false);
      expect(second.payload.isStalled).toBe(true);
    });
  });

  describe('resume detection', () => {
    const dl = (pct: number) => ({ status: 'DOWNLOADING', percentDone: pct, completionProgress: null, downloadSpeed: 0, eta: null });

    it('flips back to not-stalled when progress advances', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl(25), now: 0 });
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl(25), now: 180_000 }); // stalled
      const resumed = tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl(26), now: 200_000 });
      expect(resumed.transitioned).toBe('resumed');
      expect(resumed.shouldEmit).toBe(true);
      expect(resumed.payload.isStalled).toBe(false);
      expect(resumed.payload.stalledSince).toBeNull();
    });

    it('clears stalled flag when status leaves DOWNLOADING', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl(25), now: 0 });
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl(25), now: 180_000 }); // stalled
      const completing = tracker.recordPoll({
        transferId: 1, requestId: 'r', title: 't',
        progress: { status: 'COMPLETING', percentDone: 25, completionProgress: 5, downloadSpeed: 0, eta: null },
        now: 200_000,
      });
      expect(completing.payload.isStalled).toBe(false);
      expect(completing.payload.stalledSince).toBeNull();
      expect(completing.shouldEmit).toBe(true); // status change alone is meaningful
    });
  });

  describe('shouldPoll', () => {
    const dl = { status: 'DOWNLOADING', percentDone: 10, completionProgress: null, downloadSpeed: 100, eta: 60 };

    it('returns true for unknown transferId', () => {
      expect(tracker.shouldPoll(999, 0)).toBe(true);
    });

    it('returns false until ACTIVE_POLL_INTERVAL_MS elapses for healthy transfer', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 0 });
      expect(tracker.shouldPoll(1, 4_999)).toBe(false);
      expect(tracker.shouldPoll(1, 5_000)).toBe(true);
    });

    it('uses STALL_POLL_BACKOFF_MS once stalled', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 0 });
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 180_000 }); // stalled
      // nextPollAt = 180_000 + 300_000 = 480_000
      expect(tracker.shouldPoll(1, 479_999)).toBe(false);
      expect(tracker.shouldPoll(1, 480_000)).toBe(true);
    });
  });

  describe('cleanup', () => {
    const dl = { status: 'DOWNLOADING', percentDone: 0, completionProgress: null, downloadSpeed: 0, eta: null };

    it('forget removes a single transfer', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 0 });
      tracker.forget(1);
      // After forget, shouldPoll returns true (unknown)
      expect(tracker.shouldPoll(1, 0)).toBe(true);
    });

    it('forgetAllExcept removes transfers not in the active set', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 0 });
      tracker.recordPoll({ transferId: 2, requestId: 'r', title: 't', progress: dl, now: 0 });
      tracker.recordPoll({ transferId: 3, requestId: 'r', title: 't', progress: dl, now: 0 });

      tracker.forgetAllExcept(new Set([2]));

      // 1 and 3 forgotten → unknown → shouldPoll true at t=0
      expect(tracker.shouldPoll(1, 0)).toBe(true);
      expect(tracker.shouldPoll(3, 0)).toBe(true);
      // 2 retained → known → shouldPoll false until nextPollAt
      expect(tracker.shouldPoll(2, 0)).toBe(false);
    });
  });

  describe('getActiveSnapshots', () => {
    const dl = { status: 'DOWNLOADING', percentDone: 42, completionProgress: null, downloadSpeed: 1024, eta: 60 };

    it('returns the last emitted payload for each tracked transfer', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'rA', title: 'A', progress: dl, now: 1_000 });
      tracker.recordPoll({ transferId: 2, requestId: 'rB', title: 'B', progress: dl, now: 1_000 });
      const snapshots = tracker.getActiveSnapshots();
      expect(snapshots).toHaveLength(2);
      expect(snapshots.map(s => s.transferId).sort()).toEqual([1, 2]);
      expect(snapshots[0]).toEqual(expect.objectContaining({
        progress: 42, isStalled: false, stalledSince: null,
      }));
    });

    it('reflects current stalled state in snapshots', () => {
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 0 });
      tracker.recordPoll({ transferId: 1, requestId: 'r', title: 't', progress: dl, now: 180_000 });
      const [snap] = tracker.getActiveSnapshots();
      expect(snap.isStalled).toBe(true);
      expect(snap.stalledSince).toBe(180_000);
    });
  });
});
