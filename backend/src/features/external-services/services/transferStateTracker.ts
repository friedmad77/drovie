import { createServiceLogger } from '../../../utils/logger';
import { TransferStage } from './transferStage';

const logger = createServiceLogger('TransferStateTracker');

export const STALL_WINDOW_MS = 180_000;
export const STALL_POLL_BACKOFF_MS = 300_000;
export const ACTIVE_POLL_INTERVAL_MS = 5_000;

export interface PutioProgressShape {
  status: string;
  percentDone: number;
  completionProgress: number | null;
  downloadSpeed: number;
  eta: number | null;
}

export interface RecordPollInput {
  transferId: number;
  requestId: string;
  title: string;
  progress: PutioProgressShape;
  now: number;
}

export interface TransferProgressPayload {
  requestId: string;
  title: string;
  transferId: number;
  status: string;
  progress: number;
  completionProgress: number | null;
  speed: number;
  eta: number | null;
  isStalled: boolean;
  stalledSince: number | null;
  timestamp: number;
  // --- Additive processor fields (added 2026-08). ALL optional: older payloads
  // omit them, native clients decode them as absent, and getActiveSnapshots()
  // replay of a pre-overlay payload stays valid. Never make one required.
  /** Stage of the end-to-end journey. Added 2026-08; absent on older servers. */
  stage?: TransferStage;
  /** Final-mile percent 0-100. null before rclone's first stats tick. */
  localProgress?: number | null;
  /** ALWAYS null during library_copy -- a plain cp reports no rate. */
  localSpeed?: number | null;
  /** ALWAYS null during library_copy. */
  localEta?: number | null;
  localBytesDone?: number | null;
  localSizeBytes?: number | null;
  /** True when the processor reading is stale or errored -- show, but flag. */
  processorStale?: boolean;
}

export interface RecordPollResult {
  transitioned: 'stalled' | 'resumed' | null;
  shouldEmit: boolean;
  payload: TransferProgressPayload;
}

interface TransferState {
  transferId: number;
  requestId: string;
  title: string;
  lastProgress: number;
  lastCompletion: number;
  lastProgressChangeAt: number;
  lastStatus: string;
  isStalled: boolean;
  stalledSince: number | null;
  nextPollAt: number;
  lastEmittedPayload: TransferProgressPayload | null;
}

export class TransferStateTracker {
  private states = new Map<number, TransferState>();

  recordPoll(input: RecordPollInput): RecordPollResult {
    const { transferId, requestId, title, progress, now } = input;
    const priorProgress = this.states.get(transferId)?.lastProgress ?? progress.percentDone;
    let state = this.states.get(transferId);
    const isNew = !state;

    if (!state) {
      state = {
        transferId,
        requestId,
        title,
        lastProgress: progress.percentDone,
        lastCompletion: progress.completionProgress ?? 0,
        lastProgressChangeAt: now,
        lastStatus: progress.status,
        isStalled: false,
        stalledSince: null,
        nextPollAt: now + ACTIVE_POLL_INTERVAL_MS,
        lastEmittedPayload: null,
      };
      this.states.set(transferId, state);
    }

    const currentCompletion = progress.completionProgress ?? 0;
    const progressAdvanced = progress.percentDone > state.lastProgress;
    const completionAdvanced = currentCompletion > state.lastCompletion;
    const statusChanged = progress.status !== state.lastStatus;

    if (progressAdvanced) {
      state.lastProgress = progress.percentDone;
      state.lastProgressChangeAt = now;
    }
    if (completionAdvanced) {
      state.lastCompletion = currentCompletion;
    }

    let transitioned: 'stalled' | 'resumed' | null = null;

    // Resume: previously stalled, now seeing progress advance.
    if (state.isStalled && progressAdvanced) {
      state.isStalled = false;
      state.stalledSince = null;
      transitioned = 'resumed';
      logger.info(`Transfer ${transferId} resumed (${priorProgress}% → ${progress.percentDone}%)`);
    }

    // Implicit clear: status leaving DOWNLOADING also un-stalls (no explicit transition;
    // the statusChanged flag already triggers emission).
    const isDownloading = progress.status === 'DOWNLOADING';
    if (state.isStalled && !isDownloading) {
      state.isStalled = false;
      state.stalledSince = null;
    }

    // Stall: still downloading, still no progress for STALL_WINDOW_MS.
    const noProgressFor = now - state.lastProgressChangeAt;
    if (isDownloading && !state.isStalled && !progressAdvanced && noProgressFor >= STALL_WINDOW_MS) {
      state.isStalled = true;
      state.stalledSince = now;
      transitioned = 'stalled';
      logger.info(`Transfer ${transferId} marked stalled at ${progress.percentDone}% after ${noProgressFor}ms of no progress`);
    }

    state.lastStatus = progress.status;
    state.nextPollAt = now + (state.isStalled ? STALL_POLL_BACKOFF_MS : ACTIVE_POLL_INTERVAL_MS);

    const payload = this.buildPayload(state, progress, now);
    const shouldEmit = isNew || progressAdvanced || completionAdvanced || statusChanged || transitioned !== null;
    if (shouldEmit) state.lastEmittedPayload = payload;

    return { transitioned, shouldEmit, payload };
  }

  shouldPoll(transferId: number, now: number): boolean {
    const state = this.states.get(transferId);
    if (!state) return true;
    return now >= state.nextPollAt;
  }

  forget(transferId: number): void {
    if (this.states.delete(transferId)) {
      logger.info(`Transfer ${transferId} forgotten (no longer active)`);
    }
  }

  forgetAllExcept(activeIds: Set<number>): void {
    for (const id of this.states.keys()) {
      if (!activeIds.has(id)) {
        this.states.delete(id);
        logger.info(`Transfer ${id} forgotten (no longer active)`);
      }
    }
  }

  /**
   * Lightweight lookup of live stall state indexed by transferId. REST routes
   * use this to overlay isStalled/stalledSince onto DB rows (those fields
   * aren't persisted — they live only in this tracker). Cheaper than
   * getActiveSnapshots() when callers only need the stall fields.
   */
  getStallStateByTransferId(): Map<number, { isStalled: boolean; stalledSince: number | null }> {
    const out = new Map<number, { isStalled: boolean; stalledSince: number | null }>();
    for (const state of this.states.values()) {
      out.set(state.transferId, { isStalled: state.isStalled, stalledSince: state.stalledSince });
    }
    return out;
  }

  getActiveSnapshots(): TransferProgressPayload[] {
    const out: TransferProgressPayload[] = [];
    for (const state of this.states.values()) {
      if (state.lastEmittedPayload) {
        // Replay the last broadcast payload with current stall state overlaid.
        // progress/speed/eta intentionally reflect the last-emitted values (a stalled
        // transfer hasn't broadcast since the stall fired, so its lastEmittedPayload
        // already shows the frozen-at-stall numbers — exactly what the client needs).
        out.push({
          ...state.lastEmittedPayload,
          isStalled: state.isStalled,
          stalledSince: state.stalledSince,
        });
      }
    }
    return out;
  }

  /**
   * Overlay processor-derived fields onto a payload. Kept separate from
   * recordPoll so the put.io stall logic and the processor data stay
   * independently testable.
   */
  withProcessorData(
    payload: TransferProgressPayload,
    data: {
      stage: TransferStage;
      transfer: { percent: number | null; speed_bps: number | null; eta_seconds: number | null;
                  bytes_done: number | null; size_bytes: number } | null;
      processorStale: boolean;
    }
  ): TransferProgressPayload {
    return {
      ...payload,
      stage: data.stage,
      localProgress: data.transfer?.percent ?? null,
      localSpeed: data.transfer?.speed_bps ?? null,
      localEta: data.transfer?.eta_seconds ?? null,
      localBytesDone: data.transfer?.bytes_done ?? null,
      localSizeBytes: data.transfer?.size_bytes ?? null,
      processorStale: data.processorStale,
    };
  }

  private buildPayload(state: TransferState, progress: PutioProgressShape, now: number): TransferProgressPayload {
    return {
      requestId: state.requestId,
      title: state.title,
      transferId: state.transferId,
      status: progress.status,
      progress: progress.percentDone,
      completionProgress: progress.completionProgress,
      speed: progress.downloadSpeed,
      eta: progress.eta,
      isStalled: state.isStalled,
      stalledSince: state.stalledSince,
      timestamp: now,
    };
  }
}

export const transferStateTracker = new TransferStateTracker();
