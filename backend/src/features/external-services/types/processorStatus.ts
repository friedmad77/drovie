/**
 * Types mirroring putio-plex-processor's STATUS_API.md (schema 1).
 *
 * Fields are ADDED upstream without a schema bump — treat unknown fields as
 * ignorable and never assume this interface is exhaustive.
 */

export interface PutioTransfer {
  name: string;
  phase: 'download' | 'copy';
  dest: string;
  size_bytes: number;
  /** null until rclone's first stats tick (~5s). */
  bytes_done: number | null;
  /** Integer 0-100. null until the first stats tick. */
  percent: number | null;
  /** ALWAYS null for the whole `copy` phase — a plain cp reports nothing. */
  speed_bps: number | null;
  /** ALWAYS null for the whole `copy` phase. */
  eta_seconds: number | null;
  started_epoch: number;
  elapsed_seconds: number | null;
}

export interface PutioStatus {
  schema: number;
  generated_at: string;
  generated_epoch: number;
  state: 'idle' | 'running' | 'paused';
  paused: { active: boolean; until_epoch: number | null; reason: string | null };
  run: { pid: number; elapsed_seconds: number | null } | null;
  transfers: PutioTransfer[];
  last_run: { at: string | null; at_epoch: number | null; outcome: string | null };
  errors_in_log: number;
  schedule: string | null;
  mount: { path: string | null; ok: boolean | null };
  disk: { free_bytes: number | null };
  stale_seconds: number;
  /** Present ONLY when the most recent refresh failed. Data alongside it is
   *  the last good reading, deliberately not blanked. */
  source_error?: string;
}

export type ProcessorUnreachableReason =
  | 'refused'      // daemon not running
  | 'timeout'      // no answer inside our budget
  | 'no_reading'   // 503, daemon booted but first refresh unfinished
  | 'bad_response'; // non-JSON or unparseable

export type ProcessorFetchResult =
  | { reachable: true; status: PutioStatus }
  | { reachable: false; reason: ProcessorUnreachableReason };

/** A snapshot is only trustworthy enough to drive STATE if it is fresh. */
// Also mirrored by the admin UI: src/features/settings/components/ProcessorStatusPanel.tsx
// keeps a copy of this value to decide when to show its "last known reading" banner. Tighten
// it here and that copy must be tightened too, or the panel will draw a reading green that
// this predicate has already rejected.
export const MAX_TRUSTED_STALE_SECONDS = 30;

export function isSnapshotUsable(status: PutioStatus): boolean {
  return status.source_error === undefined && status.stale_seconds <= MAX_TRUSTED_STALE_SECONDS;
}
