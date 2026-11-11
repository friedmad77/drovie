/**
 * Decides when a correlated transfer has finished landing on the media share.
 *
 * The processor's `transfers` array holds only ACTIVE transfers, so a
 * completed one simply disappears. That makes disappearance the signal — with
 * two guards, because disappearance is also what "hasn't started yet" and
 * "the reading is stale" look like:
 *
 *   1. Only a transfer we PREVIOUSLY SAW can land. The processor runs on a
 *      5-minute cron, so an empty array between put.io completing and the
 *      processor starting is normal and means nothing.
 *   2. Never judge from an unusable snapshot (stale or source_error) — stale
 *      data can manufacture a false disappearance.
 *
 * The timeout is checked regardless of either guard: the daemon is optional
 * infrastructure and must never be able to strand a request.
 */

export const REQUIRED_ABSENT_POLLS = 2;

export type LandingVerdict = 'landed' | 'waiting' | 'timed_out';

export interface LandingInput {
  requestId: string;
  /** Was this request's correlated transfer present in `transfers` this poll? */
  seenInTransfers: boolean;
  /** reachable && !source_error && stale_seconds <= 30 */
  snapshotUsable: boolean;
  /** When put.io reported COMPLETED, in ms. */
  completedAtMs: number;
  now: number;
  timeoutMs: number;
}

interface LandingState {
  everSeen: boolean;
  absentPolls: number;
}

export class LandingDetector {
  private states = new Map<string, LandingState>();

  record(input: LandingInput): LandingVerdict {
    const { requestId, seenInTransfers, snapshotUsable, completedAtMs, now, timeoutMs } = input;
    const expired = now - completedAtMs >= timeoutMs;

    let state = this.states.get(requestId);
    if (!state) {
      state = { everSeen: false, absentPolls: 0 };
      this.states.set(requestId, state);
    }

    // A stale or errored reading is not evidence of anything. Bail before
    // touching the absent counter — but still honour the valve.
    if (!snapshotUsable) return expired ? 'timed_out' : 'waiting';

    if (seenInTransfers) {
      state.everSeen = true;
      state.absentPolls = 0;
      return expired ? 'timed_out' : 'waiting';
    }

    if (state.everSeen) {
      state.absentPolls += 1;
      if (state.absentPolls >= REQUIRED_ABSENT_POLLS) return 'landed';
    }

    return expired ? 'timed_out' : 'waiting';
  }

  /**
   * Have we EVER seen this transfer in a usable reading?
   *
   * Callers use this as the definition of "correlated". Asking whether the
   * CURRENT poll matched is wrong: the whole point of REQUIRED_ABSENT_POLLS is
   * that a transfer is expected to be absent for a poll or two before it has
   * really landed, so a per-tick test reports "uncorrelated" on the first
   * absent poll and hands the decision to the caller's degraded path — which
   * skips the debounce entirely.
   *
   * Only set from a usable snapshot, so this means "correlated on evidence we
   * trust", never "correlated on a stale reading".
   */
  hasSeen(requestId: string): boolean {
    return this.states.get(requestId)?.everSeen ?? false;
  }

  forget(requestId: string): void {
    this.states.delete(requestId);
  }

  /**
   * Drop all state. Exists for tests: this is a process singleton whose whole
   * subject is remembered history, so a suite that does not clear it between
   * cases silently leaks `everSeen` from one test into the next.
   */
  reset(): void {
    this.states.clear();
  }
}

export const landingDetector = new LandingDetector();
