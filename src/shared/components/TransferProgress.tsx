import React, { useState, useEffect, useCallback } from 'react';
import { Download, CheckCircle, AlertCircle, Loader2, HardDrive, Clock, X } from './ui/icons';
import { Card } from './ui/Card';
import type { PlexMismatch } from '../utils/apiTypes';
import { PLEX_MISSING_CAPTION, plexMismatchSentence } from '../utils/transferStageCaptions';
import { TransferStageStepper, type TransferStage } from './TransferStageStepper';
import { useServerEvents, type TransferProgressEvent } from '../contexts/ServerEventsContext';

interface StageState {
  stage: TransferStage;
  // The SSE payload's `completionProgress` is a long-standing field (not one
  // of the new stage/local* additions). Captured here so the finalize bar
  // can stay live between the 10s REST polls; render falls back to the
  // polled `transfer.completionProgress` whenever this is null.
  completionProgress: number | null;
  localProgress: number | null;
  localSpeed: number | null;
  localEta: number | null;
  localBytesDone: number | null;
  localSizeBytes: number | null;
  // put.io's own rate/ETA off the same SSE payload. The REST poll below also
  // carries them, but only every 10s and it stops entirely at 100% — the SSE
  // copy is the live one, so prefer it and fall back to the poll.
  putioSpeed: number | null;
  putioEta: number | null;
  processorStale: boolean;
}

interface TransferProgressProps {
  transferId: number;
  initialName?: string;
  initialStatus?: string;
  initialProgress?: number;
  /**
   * Seed values for the fields the SSE payload carries but the initial render
   * has no other source for. They matter only in SSE-only mode: an admin's
   * REST poll overwrites them on its first tick, but a non-admin has nothing
   * else until an event arrives — and `shouldEmit` only fires on a
   * progress/completion/status change or a stall transition, a stalled
   * transfer backs off to 5 minutes, and a put.io-COMPLETED transfer on a
   * no-processor deployment stops emitting altogether. Seeding these from the
   * request row is what stops a requester staring at a fabricated
   * "DOWNLOADING 0.0% / 0 KB/s" for the whole delayed-flip window.
   */
  initialSpeed?: number;
  initialEta?: number | null;
  /**
   * Whether this viewer may call `GET /api/putio/transfers/:id`.
   *
   * The whole `/api/putio` router is `requireAdmin` on the backend, so a
   * non-admin requester watching their own download gets a 403. Passing false
   * puts the component in SSE-only mode: no REST poll at all, and the numbers
   * come off the `transfer:progress` broadcast (which every authenticated
   * client receives). Defaults to true so the admin path is unchanged.
   */
  restAccess?: boolean;
  /**
   * Plex warnings from the downloading list (REST-only, never on SSE): Plex
   * never indexed the file, or indexed it as a different movie. Shown whether
   * or not a final-mile `stage` has arrived, since a deployment without the
   * processor never sends one.
   */
  plexMissing?: boolean;
  plexMismatch?: PlexMismatch | null;
  onComplete?: (transferId: number) => void;
  onError?: (error: string) => void;
  onDismiss?: () => void;
}

interface TransferDetails {
  id: number;
  name: string;
  status: string;
  percentDone: number;
  // Progress of put.io's post-download "Finishing" phase. Null outside
  // the COMPLETING status.
  completionProgress: number | null;
  downloadSpeed: number;
  eta: number | null;
  size: number;
  downloaded: number;
}

export const TransferProgress: React.FC<TransferProgressProps> = ({
  transferId,
  initialName = 'Transfer',
  initialStatus = 'DOWNLOADING',
  initialProgress = 0,
  initialSpeed = 0,
  initialEta = null,
  restAccess = true,
  plexMissing = false,
  plexMismatch = null,
  onComplete,
  onError,
  onDismiss
}) => {
  const [transfer, setTransfer] = useState<TransferDetails>({
    id: transferId,
    name: initialName,
    status: initialStatus,
    percentDone: typeof initialProgress === 'number' ? initialProgress : 0,
    completionProgress: null,
    downloadSpeed: typeof initialSpeed === 'number' ? initialSpeed : 0,
    eta: typeof initialEta === 'number' ? initialEta : null,
    size: 0,
    downloaded: 0
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasCalledComplete, setHasCalledComplete] = useState(false);
  // Final-mile stage data arrives only over SSE (the REST poll below never
  // carries it). `stageState` stays null on an older backend that never
  // emits `stage` — that's the fallback that keeps today's rendering intact.
  const [stageState, setStageState] = useState<StageState | null>(null);
  const plexWarning = plexMismatch ? plexMismatchSentence(plexMismatch)
    : plexMissing ? PLEX_MISSING_CAPTION
    : null;
  // True once we know the REST endpoint is off-limits for this viewer. Set from
  // the `restAccess` prop up front, and defensively on a 401/403 so an
  // unexpected auth answer degrades to SSE-only instead of painting a red
  // error card over a perfectly healthy download.
  const [restBlocked, setRestBlocked] = useState(!restAccess);
  const { subscribe } = useServerEvents();

  const fetchTransferProgress = useCallback(async () => {
    if (restBlocked) return;
    try {
      setLoading(true);
      setError(null);

      const response = await fetch(`/api/putio/transfers/${transferId}`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
        },
      });

      if (response.status === 401 || response.status === 403) {
        // Not an error state: /api/putio is admin-only, so a requester
        // watching their own download lands here. Fall through to SSE.
        setRestBlocked(true);
        return;
      }

      if (!response.ok) {
        throw new Error(`Failed to fetch transfer progress: ${response.status}`);
      }

      const data = await response.json();
      
      if (data.status === 'success' && data.transfer) {
        // Ensure numeric values are properly set with defaults
        const transferData = {
          ...data.transfer,
          percentDone: typeof data.transfer.percentDone === 'number' ? data.transfer.percentDone : 0,
          completionProgress: typeof data.transfer.completionProgress === 'number'
            ? data.transfer.completionProgress
            : null,
          downloadSpeed: typeof data.transfer.downloadSpeed === 'number' ? data.transfer.downloadSpeed : 0,
          size: typeof data.transfer.size === 'number' ? data.transfer.size : 0,
          downloaded: typeof data.transfer.downloaded === 'number' ? data.transfer.downloaded : 0,
          eta: typeof data.transfer.eta === 'number' ? data.transfer.eta : null
        };
        
        setTransfer(transferData);

        // Call onComplete when transfer is finished (100% or completed status)
        // Only call once to prevent infinite loops. NOTE: COMPLETING is the
        // post-download finalization stage where percentDone is pinned at
        // 100 but put.io is still processing — don't flip complete yet.
        const isTransferComplete = transferData.status !== 'COMPLETING' && (
                                 transferData.status === 'COMPLETED' ||
                                 transferData.percentDone >= 100 ||
                                 (transferData.status === 'SEEDING' && transferData.percentDone >= 100));

        if (isTransferComplete && onComplete && !hasCalledComplete) {
          console.log(`Transfer ${transferId}: Calling onComplete - Status: ${transferData.status}, Progress: ${transferData.percentDone}%`);
          setHasCalledComplete(true);
          onComplete(transferId);
        }
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch transfer progress';
      setError(errorMessage);
      if (onError) {
        onError(errorMessage);
      }
    } finally {
      setLoading(false);
    }
  }, [transferId, onComplete, onError, hasCalledComplete, restBlocked]);

  useEffect(() => {
    // Initial fetch
    fetchTransferProgress();
  }, [transferId, fetchTransferProgress]); // Include fetchTransferProgress dependency

  useEffect(() => {
    // Set up polling every 5 seconds if transfer is not complete.
    // COMPLETING keeps percentDone at 100 while put.io reports a separate
    // completion_percent — keep polling so the finalization bar updates.
    const progressValue = transfer.percentDone || 0;
    const isComplete = transfer.status !== 'COMPLETING' && (
                      transfer.status === 'COMPLETED' ||
                      transfer.status === 'ERROR' ||
                      progressValue >= 100 ||
                      (transfer.status === 'SEEDING' && progressValue >= 100));
    
    if (restBlocked) return; // SSE-only viewer: nothing to poll.

    if (!isComplete) {
      const interval = setInterval(fetchTransferProgress, 10000); // More frequent updates for better user experience
      return () => clearInterval(interval);
    } else {
      // Log when we stop polling
      console.log(`Transfer ${transferId}: Stopping polling - Status: ${transfer.status}, Progress: ${progressValue}%`);
    }
  }, [transfer.status, transfer.percentDone, transferId, fetchTransferProgress, restBlocked]); // Include fetchTransferProgress dependency

  useEffect(() => {
    // The stage/local* fields only ride the SSE payload — the REST poll
    // above never carries them (put.io has no notion of our library-side
    // stages). Filter by transferId since these events are broadcast for
    // every in-flight transfer, not just this component's.
    const applyStageUpdate = (data: TransferProgressEvent) => {
      if (data.transferId !== transferId) return;

      // SSE-only viewers (non-admins — /api/putio is requireAdmin) have no REST
      // poll to move the base numbers, so drive them from the broadcast. The
      // payload has no size/downloaded, which is fine: both renderings guard
      // their byte readout on `size > 0`. Admins are untouched — their REST
      // poll stays the single source for these fields.
      if (restBlocked) {
        setTransfer(prev => ({
          ...prev,
          status: data.status || prev.status,
          percentDone: typeof data.progress === 'number' ? data.progress : prev.percentDone,
          completionProgress: data.completionProgress ?? prev.completionProgress,
          downloadSpeed: typeof data.speed === 'number' ? data.speed : prev.downloadSpeed,
          eta: typeof data.eta === 'number' ? data.eta : prev.eta,
        }));
      }

      if (!data.stage) return;
      setStageState({
        stage: data.stage,
        completionProgress: data.completionProgress ?? null,
        localProgress: data.localProgress ?? null,
        localSpeed: data.localSpeed ?? null,
        localEta: data.localEta ?? null,
        localBytesDone: data.localBytesDone ?? null,
        localSizeBytes: data.localSizeBytes ?? null,
        putioSpeed: typeof data.speed === 'number' ? data.speed : null,
        putioEta: typeof data.eta === 'number' ? data.eta : null,
        processorStale: data.processorStale ?? false,
      });
    };

    const unsubscribeProgress = subscribe<TransferProgressEvent>('transfer:progress', applyStageUpdate);
    const unsubscribeStalled = subscribe<TransferProgressEvent>('transfer:stalled', applyStageUpdate);
    const unsubscribeResumed = subscribe<TransferProgressEvent>('transfer:resumed', applyStageUpdate);

    return () => {
      unsubscribeProgress();
      unsubscribeStalled();
      unsubscribeResumed();
    };
  }, [transferId, subscribe, restBlocked]);

  const formatBytes = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const formatSpeed = (bytesPerSecond: number): string => {
    if (bytesPerSecond === 0) return '0 KB/s';
    return formatBytes(bytesPerSecond) + '/s';
  };

  const formatEta = (seconds: number | null): string => {
    if (!seconds || seconds <= 0) return 'Unknown';
    
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    } else if (minutes > 0) {
      return `${minutes}m ${secs}s`;
    } else {
      return `${secs}s`;
    }
  };

  const isPutioStage = stageState?.stage === 'putio_download' || stageState?.stage === 'putio_finalize';
  const isFinalizing = transfer.status === 'COMPLETING';
  // In the finalization phase put.io keeps percentDone at 100 and reports
  // a separate completion_percent; the bar should track that instead.
  const displayProgress = isFinalizing
    ? (transfer.completionProgress ?? 0)
    : (transfer.percentDone || 0);
  const statusLabel = isFinalizing ? 'FINALIZING' : transfer.status;

  const getStatusIcon = () => {
    switch (transfer.status) {
      case 'DOWNLOADING':
        return <Download className="w-4 h-4 text-blue-500" />;
      case 'COMPLETING':
        return <Loader2 className="w-4 h-4 text-purple-500 animate-spin" />;
      case 'SEEDING':
        return transfer.percentDone === 100 ?
          <CheckCircle className="w-4 h-4 text-green-500" /> :
          <Download className="w-4 h-4 text-blue-500" />;
      case 'COMPLETED':
        return <CheckCircle className="w-4 h-4 text-green-500" />;
      case 'ERROR':
        return <AlertCircle className="w-4 h-4 text-red-500" />;
      default:
        return <HardDrive className="w-4 h-4 text-gray-500" />;
    }
  };

  const getStatusColor = () => {
    switch (transfer.status) {
      case 'DOWNLOADING':
        return 'text-blue-600';
      case 'COMPLETING':
        return 'text-purple-600';
      case 'SEEDING':
        return transfer.percentDone === 100 ? 'text-green-600' : 'text-blue-600';
      case 'COMPLETED':
        return 'text-green-600';
      case 'ERROR':
        return 'text-red-600';
      default:
        return 'text-gray-600';
    }
  };

  const getProgressBarColor = () => {
    switch (transfer.status) {
      case 'DOWNLOADING':
        return 'bg-blue-500';
      case 'COMPLETING':
        return 'bg-purple-500';
      case 'SEEDING':
        return transfer.percentDone === 100 ? 'bg-green-500' : 'bg-blue-500';
      case 'COMPLETED':
        return 'bg-green-500';
      case 'ERROR':
        return 'bg-red-500';
      default:
        return 'bg-gray-500';
    }
  };

  if (error) {
    return (
      <Card className="p-4 border-red-200 bg-red-50">
        <div className="flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 text-red-500" />
          <span className="text-sm text-red-700">Transfer Error: {error}</span>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="space-y-3">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            {getStatusIcon()}
            <span className="font-medium text-gray-900">{transfer.name}</span>
            {loading && <Loader2 className="w-3 h-3 animate-spin text-gray-400" />}
          </div>
          <div className="flex items-center space-x-2">
            <span className={`text-sm font-medium ${getStatusColor()}`}>
              {statusLabel}
            </span>
            {onDismiss && (
              <button
                onClick={onDismiss}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-md transition-colors"
                title="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Stage stepper (final-mile progress) when the backend reports a `stage`;
            older backends that omit it keep the original single-bar rendering below,
            unchanged — that fallback is what makes this safe to deploy in either order. */}
        {stageState ? (
          <TransferStageStepper
            stage={stageState.stage}
            putioProgress={transfer.percentDone}
            // Prefer the live SSE value; fall back to the REST-polled one so
            // the bar stays live between the 10s polls rather than freezing.
            putioCompletionProgress={stageState.completionProgress ?? transfer.completionProgress}
            localProgress={stageState.localProgress}
            localSpeed={stageState.localSpeed}
            localEta={stageState.localEta}
            // Live SSE value first, REST poll as the fallback.
            putioSpeed={stageState.putioSpeed ?? transfer.downloadSpeed}
            putioEta={stageState.putioEta ?? transfer.eta}
            // Bytes for whichever stage is current: put.io's own
            // downloaded/size for the put.io phases, the processor's for the
            // library phases.
            bytesDone={isPutioStage ? transfer.downloaded : stageState.localBytesDone}
            sizeBytes={isPutioStage ? transfer.size : stageState.localSizeBytes}
            processorStale={stageState.processorStale}
            plexMissing={plexMissing}
            plexMismatch={plexMismatch}
          />
        ) : (
          <>
            {/* Progress Bar */}
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-gray-600">
                <span>{displayProgress.toFixed(1)}% {isFinalizing ? 'finalizing' : 'complete'}</span>
                {!isFinalizing && transfer.size > 0 && (
                  <span>{formatBytes(transfer.downloaded)} / {formatBytes(transfer.size)}</span>
                )}
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div
                  className={`h-2 rounded-full transition-all duration-300 ${getProgressBarColor()}`}
                  style={{ width: `${Math.min(displayProgress, 100)}%` }}
                />
              </div>
            </div>

            {/* Transfer Details */}
            {transfer.status === 'DOWNLOADING' && (
              <div className="grid grid-cols-2 gap-4 text-xs text-gray-600">
                <div className="flex items-center space-x-1">
                  <Download className="w-3 h-3" />
                  <span>Speed: {formatSpeed(transfer.downloadSpeed)}</span>
                </div>
                {transfer.eta && (
                  <div className="flex items-center space-x-1">
                    <Clock className="w-3 h-3" />
                    <span>ETA: {formatEta(transfer.eta)}</span>
                  </div>
                )}
              </div>
            )}

            {/* Finalization Message */}
            {isFinalizing && (
              <div className="text-xs text-purple-600 font-medium">
                Finishing on put.io…
              </div>
            )}

            {/* Plex warning. Replaces the completion message: the transfer is
                done, but "completed successfully" would lie about the file
                being in the library. */}
            {plexWarning && (
              <div data-testid="plex-warning" className="text-xs text-amber-500 font-medium">
                {plexWarning}
              </div>
            )}

            {/* Completion Message */}
            {!plexWarning && !isFinalizing && (transfer.status === 'COMPLETED' || transfer.percentDone >= 100 || (transfer.status === 'SEEDING' && transfer.percentDone >= 100)) && (
              <div className="text-xs text-green-600 font-medium">
                ✓ Transfer completed successfully
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
};