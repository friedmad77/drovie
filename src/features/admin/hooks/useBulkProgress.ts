import { useState, useEffect, useCallback } from 'react';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';
import type { BulkOperation } from '../../../shared/utils/apiTypes';

/**
 * Progress tracking state for search operations
 */
export interface SearchProgress {
  current: string;
  completed: number;
  total: number;
}

/**
 * Progress tracking state for transfer operations
 */
export interface TransferProgress {
  completed: number;
  total: number;
  current: string;
}

/**
 * Individual request transfer status tracking
 */
export interface RequestTransferStatus {
  status: 'queued' | 'transferring' | 'completed' | 'error';
  progress: number;
  transferId?: number;
  error?: string;
}

/**
 * Custom hook for tracking bulk operation progress via Server-Sent Events
 *
 * Handles:
 * - Search progress tracking
 * - Transfer progress tracking
 * - Individual request transfer status
 * - SSE subscriptions for all progress events
 * - Automatic cleanup of subscriptions
 */
export const useBulkProgress = (
  operation: BulkOperation | null,
  onOperationRefresh: () => Promise<void>,
  onTransferComplete: (data: { successful: number; duplicates: number; errors: number }) => void,
  onTransferError: (error: string) => void,
  onSetExecuting: (executing: boolean) => void
) => {
  const [searchProgress, setSearchProgress] = useState<SearchProgress | null>(null);
  const [transferProgress, setTransferProgress] = useState<TransferProgress | null>(null);
  const [requestTransferStatus, setRequestTransferStatus] = useState<Map<number, RequestTransferStatus>>(new Map());
  const { subscribe } = useServerEvents();

  /**
   * Initialize search progress when operation starts
   */
  const initializeSearchProgress = useCallback((op: BulkOperation) => {
    if (op.status === 'searching' || op.status === 'initializing') {
      setSearchProgress({ current: 'Initializing search...', completed: 0, total: op.totalRequests || 0 });
    } else if (op.status === 'review' && op.processedRequests < op.totalRequests) {
      // Search is still in progress but status already changed
      setSearchProgress({ current: `Processing requests...`, completed: op.processedRequests, total: op.totalRequests });
    } else if (op.status === 'review') {
      // Search completed very quickly - show completion briefly
      setSearchProgress({ current: 'Search complete!', completed: op.totalRequests, total: op.totalRequests });
      setTimeout(() => setSearchProgress(null), 1500);
    }
  }, []);

  /**
   * Clear all progress tracking state
   */
  const clearProgress = useCallback(() => {
    setSearchProgress(null);
    setTransferProgress(null);
    setRequestTransferStatus(new Map());
  }, []);

  /**
   * Clear search progress
   */
  const clearSearchProgress = useCallback(() => {
    setSearchProgress(null);
  }, []);

  /**
   * Clear transfer progress
   */
  const clearTransferProgress = useCallback(() => {
    setTransferProgress(null);
  }, []);

  // Subscribe to all SSE progress events
  useEffect(() => {
    if (!operation) return;

    const operationId = operation.id;
    console.log('[BulkProgress] Setting up SSE subscriptions for operation:', operationId);

    // Subscribe to bulk search progress
    const unsubscribeSearch = subscribe('bulk-search:progress', (data: { operationId: string; processed: number; total: number; percentage: number }) => {
      console.log('[BulkProgress] SSE progress event:', data);
      if (data.operationId === operationId) {
        console.log('[BulkProgress] Updating search progress:', data.processed, '/', data.total);
        setSearchProgress({ current: `Processing request ${data.processed} of ${data.total}`, completed: data.processed, total: data.total });
        // Refresh full operation to get updated results
        onOperationRefresh();
      } else {
        console.log('[BulkProgress] Ignoring progress event - operation ID mismatch');
      }
    });

    // Subscribe to bulk transfer progress
    const unsubscribeTransfer = subscribe('bulk-transfer:progress', (data: { operationId: string; completed: number; total: number; current: string }) => {
      if (data.operationId === operationId) {
        setTransferProgress({ completed: data.completed, total: data.total, current: data.current });
      }
    });

    // Subscribe to bulk search complete
    const unsubscribeSearchComplete = subscribe('bulk-search:complete', (data: { operationId: string; processed: number; total: number }) => {
      console.log('[BulkProgress] SSE complete event:', data);
      if (data.operationId === operationId) {
        console.log('[BulkProgress] Search complete! Setting final progress');
        // Show completion state briefly before hiding
        setSearchProgress({ current: 'Search complete!', completed: data.total, total: data.total });
        setTimeout(() => {
          console.log('[BulkProgress] Hiding search progress after timeout');
          setSearchProgress(null);
        }, 1500);
        // Refresh to get final results
        onOperationRefresh();
      } else {
        console.log('[BulkProgress] Ignoring complete event - operation ID mismatch');
      }
    });

    // Subscribe to bulk transfer complete
    const unsubscribeTransferComplete = subscribe('bulk-transfer:complete', (data: { operationId: string; successful: number; duplicates: number; errors: number }) => {
      if (data.operationId === operationId) {
        setTransferProgress(null);
        onSetExecuting(false);
        onTransferComplete(data);
        // Refresh to get final status
        onOperationRefresh();
      }
    });

    // Subscribe to bulk transfer error
    const unsubscribeError = subscribe('bulk-transfer:error', (data: { operationId: string; error: string }) => {
      if (data.operationId === operationId) {
        console.error('[BulkProgress] Transfer error:', data);
        setTransferProgress(null);
        onSetExecuting(false);
        onTransferError(data.error);
      }
    });

    // Subscribe to individual request:changed events for per-torrent transfer status
    const unsubscribeRequestChanged = subscribe('request:changed', (data: {
      requestId: number;
      newStatus: string;
      source?: string;
      transferInfo?: { id: number; status: string; progress: number };
    }) => {
      // Only track transfers initiated from bulk operations
      if (data.source === 'BulkTransfer' && data.newStatus === 'acquiring' && data.transferInfo) {
        console.log('[BulkProgress] Request transfer started:', data);
        setRequestTransferStatus(prev => {
          const updated = new Map(prev);
          updated.set(data.requestId, {
            status: 'transferring',
            progress: data.transferInfo!.progress,
            transferId: data.transferInfo!.id
          });
          return updated;
        });
      }
    });

    return () => {
      console.log('[BulkProgress] Cleaning up SSE subscriptions for operation:', operationId);
      unsubscribeSearch();
      unsubscribeSearchComplete();
      unsubscribeTransfer();
      unsubscribeTransferComplete();
      unsubscribeError();
      unsubscribeRequestChanged();
    };
  }, [operation?.id, subscribe, onOperationRefresh, onTransferComplete, onTransferError, onSetExecuting]);

  return {
    // State
    searchProgress,
    transferProgress,
    requestTransferStatus,

    // Actions
    initializeSearchProgress,
    clearProgress,
    clearSearchProgress,
    clearTransferProgress,
    setSearchProgress, // Exposed for manual updates
    setTransferProgress, // Exposed for manual updates
    setRequestTransferStatus, // Exposed for executeTransfers
  };
};
