import React from 'react';
import type { PlexMismatch } from '../utils/apiTypes';
import { PLEX_MISSING_CAPTION, plexMismatchSentence } from '../utils/transferStageCaptions';

export type TransferStage =
  | 'putio_download' | 'putio_finalize' | 'library_download' | 'library_copy' | 'plex_scan';

interface Props {
  stage: TransferStage;
  putioProgress?: number;
  // put.io pins `percentDone` (putioProgress) at 100 for the entire COMPLETING
  // phase and reports the real finalize progress separately as
  // `completion_percent`. Null/absent means "not measured yet" — render
  // indeterminate, never fall back to putioProgress's misleading 100.
  putioCompletionProgress?: number | null;
  localProgress?: number | null;
  localSpeed?: number | null;
  localEta?: number | null;
  // put.io's own rate/ETA, used ONLY for the two put.io stages. The stepper
  // replaces the old single-bar rendering outright, so without these the user
  // loses the speed and ETA they see today for the whole (longest) put.io
  // download phase — the processor's local* fields are null until rclone
  // starts. Never consulted for library_copy: see the hard rule below.
  putioSpeed?: number | null;
  putioEta?: number | null;
  // Bytes for the CURRENT stage. The caller picks the right pair (put.io's
  // downloaded/size during the put.io stages, the processor's during the
  // library stages) — this component just renders whatever it is handed.
  bytesDone?: number | null;
  sizeBytes?: number | null;
  processorStale?: boolean;
  // Plex warnings (REST-only, from the downloading list). Either replaces the
  // stage caption: by then the stage is stale and the caption would mislead
  // ("Waiting to start the library download" for a file already on Plex).
  plexMissing?: boolean;
  plexMismatch?: PlexMismatch | null;
}

/** Five internal stages collapse to four displayed steps. */
const STEPS = [
  { id: 'putio', testId: 'step-putio', label: 'put.io', stages: ['putio_download'] },
  { id: 'finalize', testId: 'step-finalize', label: 'finalize', stages: ['putio_finalize'] },
  { id: 'library', testId: 'step-library', label: 'to library', stages: ['library_download', 'library_copy'] },
  { id: 'plex', testId: 'step-plex', label: 'on Plex', stages: ['plex_scan'] },
] as const;

const ORDER: TransferStage[] = [
  'putio_download', 'putio_finalize', 'library_download', 'library_copy', 'plex_scan',
];

const CAPTIONS: Record<TransferStage, string> = {
  putio_download: 'Downloading on put.io',
  putio_finalize: 'Finishing on put.io',
  library_download: 'Downloading to library',
  library_copy: 'Copying to media share',
  plex_scan: 'Waiting for Plex to index',
};

const formatBytes = (bytes: number, decimals = 0): string => {
  if (bytes <= 0) return '0 B'; // Math.log(0) is -Infinity -> "NaN undefined"
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.max(Math.floor(Math.log(bytes) / Math.log(1024)), 0), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(decimals)} ${units[i]}`;
};

const formatEta = (seconds: number): string => {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}m ${seconds % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

export const TransferStageStepper: React.FC<Props> = ({
  stage, putioProgress = 0, putioCompletionProgress = null, localProgress = null,
  localSpeed = null, localEta = null, putioSpeed = null, putioEta = null,
  bytesDone = null, sizeBytes = null, processorStale = false,
  plexMissing = false, plexMismatch = null,
}) => {
  const currentIndex = ORDER.indexOf(stage);

  // Progress is null for the first seconds of a transfer and for a copy that
  // hasn't been measured yet. Render indeterminate — NEVER NaN%.
  // putio_finalize is its own case: putioProgress is pinned at 100 for the
  // whole COMPLETING phase, so it must use putioCompletionProgress instead —
  // and a null/absent value there means indeterminate, not a fallback to the
  // pinned 100 (or a fabricated 0%).
  const value =
    stage === 'putio_finalize' ? putioCompletionProgress
    : stage === 'putio_download' ? putioProgress
    : localProgress;
  const indeterminate = value === null || !Number.isFinite(value);
  const percentText = indeterminate
    ? null
    : `${Math.min(Math.max(value!, 0), 100).toFixed(0)}%`;

  // The put.io stages have no processor reading yet (rclone hasn't started), so
  // local* is null for the whole of the longest phase. Falling back to put.io's
  // own numbers there is what stops the stepper from silently dropping the
  // speed/ETA the single-bar rendering has always shown.
  //
  // HARD RULE: library_copy is a plain `cp` and reports NEITHER. It must fall
  // back to nothing — a stale put.io rate shown against a local copy is a
  // fabricated number, which is worse than no number.
  // `computeStage` reports library_download the moment put.io says COMPLETED,
  // but the processor runs on a 5-minute cron and may not have touched this
  // transfer yet. Saying "Downloading to library" then asserts an activity the
  // backend knows is not happening. `localProgress` being null is the proxy for
  // "nothing is moving" — imprecise for the first few seconds of a real
  // download (rclone has not emitted stats yet), which is the cheap direction
  // to be wrong in. Kept in step with the card captions in
  // shared/utils/transferStageCaptions.ts; the wording differs (this is a
  // full-width panel) but the RULE must not.
  const plexWarning = plexMismatch ? plexMismatchSentence(plexMismatch)
    : plexMissing ? PLEX_MISSING_CAPTION
    : null;
  const caption = plexWarning
    ?? (stage === 'library_download' && localProgress == null
      ? 'Waiting to start the library download'
      : CAPTIONS[stage]);

  const isPutioStage = stage === 'putio_download' || stage === 'putio_finalize';
  const speed = localSpeed ?? (isPutioStage ? putioSpeed : null);
  const eta = localEta ?? (isPutioStage ? putioEta : null);
  const showBytes = sizeBytes != null && sizeBytes > 0 && bytesDone != null;

  return (
    <div className="space-y-2">
      <ol className="flex items-center gap-3 text-xs">
        {STEPS.map((step) => {
          const stepIndices = step.stages.map((s) => ORDER.indexOf(s as TransferStage));
          const firstIndex = Math.min(...stepIndices);
          const lastIndex = Math.max(...stepIndices);
          const state =
            currentIndex > lastIndex ? 'complete'
            : currentIndex >= firstIndex && currentIndex <= lastIndex ? 'active'
            : 'pending';
          return (
            <li key={step.id} data-testid={step.testId} data-state={state}
                className={
                  state === 'complete' ? 'text-green-400'
                  : state === 'active' ? 'text-blue-400 font-medium'
                  : 'text-gray-500'
                }>
              <span aria-hidden="true" className="mr-1">
                {state === 'complete' ? '●' : state === 'active' ? '◐' : '○'}
              </span>
              {step.label}
            </li>
          );
        })}
      </ol>

      <div className="w-full bg-gray-700 rounded-full h-2 overflow-hidden">
        <div
          data-testid="progress-bar"
          data-indeterminate={indeterminate ? 'true' : 'false'}
          className={`h-2 rounded-full transition-all duration-300 ${
            indeterminate ? 'w-1/3 animate-pulse bg-blue-400' : 'bg-blue-400'
          }`}
          style={indeterminate ? undefined : { width: `${Math.min(Math.max(value!, 0), 100)}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-xs text-gray-400">
        <span data-testid="stage-caption" className={plexWarning ? 'text-amber-400 font-medium' : undefined}>{caption}</span>
        <span className="flex items-center gap-3">
          {percentText !== null && (
            <span data-testid="transfer-percent">{percentText}</span>
          )}
          {showBytes && (
            <span data-testid="transfer-bytes">
              {formatBytes(bytesDone!, 1)} / {formatBytes(sizeBytes!, 1)}
            </span>
          )}
          {/* Absent for the WHOLE copy phase by design — a plain cp reports no rate. */}
          {speed != null && speed > 0 && (
            <span data-testid="transfer-speed">{formatBytes(speed)}/s</span>
          )}
          {eta != null && eta > 0 && (
            <span data-testid="transfer-eta">{formatEta(eta)}</span>
          )}
        </span>
      </div>

      {processorStale && (
        <p
          data-testid="stale-flag"
          className="text-xs text-yellow-200 bg-yellow-900/20 border border-yellow-700/30 rounded-lg px-3 py-2"
        >
          Possibly out of date — the processor status hasn&apos;t refreshed recently.
        </p>
      )}
    </div>
  );
};

TransferStageStepper.displayName = 'TransferStageStepper';

export default TransferStageStepper;
