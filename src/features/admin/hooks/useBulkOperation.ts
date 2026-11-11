import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../../shared/utils/apiClient';
import type { BulkOperation, BulkOperationStartResponse, BulkExecuteResponse } from '../../../shared/utils/apiTypes';
import type { RequestTransferStatus } from './useBulkProgress';

/**
 * Custom hook for managing bulk operation lifecycle
 *
 * Handles:
 * - Starting new bulk search operations
 * - Executing bulk transfers to Put.io
 * - Refreshing operation status from API
 * - Polling for updates during search phase
 * - Operation state management (loading, error, etc.)
 */
export const useBulkOperation = () => {
  const [operation, setOperation] = useState<BulkOperation | null>(null);
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Start a new bulk search operation
   * Fetches initial status and sets up progress tracking
   */
  const startBulkSearch = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      // Start bulk search for all pending/wanted requests
      const response: BulkOperationStartResponse = await apiClient.startBulkSearch({});

      // Fetch initial status
      const op = await apiClient.getBulkOperation(response.operationId);
      console.log('[BulkOperation] Initial operation status:', op.status, 'totalRequests:', op.totalRequests, 'processedRequests:', op.processedRequests);
      setOperation(op);

      setLoading(false);
      return op;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to start bulk search';
      setError(errorMessage);
      setLoading(false);
      throw err;
    }
  }, []);

  /**
   * Refresh operation status from API
   * Used by polling and SSE handlers to get latest data
   */
  const refreshOperation = useCallback(async () => {
    if (!operation) return;
    try {
      const op = await apiClient.getBulkOperation(operation.id);
      setOperation(op);
      return op;
    } catch (err) {
      console.error('[BulkOperation] Failed to refresh operation:', err);
      throw err;
    }
  }, [operation]);

  /**
   * Clear error state
   */
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  /**
   * Reset operation (start fresh)
   */
  const resetOperation = useCallback(() => {
    setOperation(null);
    setError(null);
    setLoading(false);
    setExecuting(false);
  }, []);

  /**
   * Execute transfers for selected torrents to Put.io
   * Builds queue of transfers excluding user-deselected items
   */
  const executeTransfers = useCallback(async (
    excludedRequests: Set<number>,
    excludedGroupings: Set<string>,
    setRequestTransferStatus: (status: Map<number, RequestTransferStatus>) => void,
    onSuccess: (message: string, type: 'success' | 'warning') => void
  ) => {
    if (!operation) return;

    try {
      setExecuting(true);
      setError(null);

      console.log('[BulkOperation] Executing transfers for operation:', operation.id);
      console.log('[BulkOperation] Current operation status:', operation.status);

      // Mark all requests with selected torrents (that are not excluded) as "queued"
      const queuedRequests = new Map<number, RequestTransferStatus>();

      Object.entries(operation.results).forEach(([requestKey, result]) => {
        const r = result as { selected_torrent?: unknown };
        if (r.selected_torrent) {
          const requestId = parseInt(requestKey.replace('request_', ''));
          // Only queue if not excluded
          if (!excludedRequests.has(requestId)) {
            queuedRequests.set(requestId, {
              status: 'queued',
              progress: 0
            });
          }
        }
      });

      setRequestTransferStatus(queuedRequests);

      // Build complete excluded request IDs list including episodes in excluded season packs
      const allExcludedRequestIds = new Set(excludedRequests);

      // Add all episode IDs from excluded groupings
      excludedGroupings.forEach((groupingKey) => {
        const grouping = operation.tvGroupings?.[groupingKey];
        if (grouping) {
          grouping.episodes.forEach(ep => allExcludedRequestIds.add(ep.id));
        }
      });

      const response: BulkExecuteResponse = await apiClient.executeBulkOperation(
        operation.id,
        { excludeRequestIds: Array.from(allExcludedRequestIds) }
      );

      onSuccess(
        `Queued ${response.queued} torrent${response.queued !== 1 ? 's' : ''} (${response.totalSize})`,
        'success'
      );

      // Refresh operation status
      await refreshOperation();
    } catch (err) {
      console.error('[BulkOperation] Execute transfers error:', err);
      console.error('[BulkOperation] Error details:', {
        message: err instanceof Error ? err.message : 'Unknown error',
        error: err
      });
      setError(err instanceof Error ? err.message : 'Failed to execute transfers');
      throw err;
    } finally {
      setExecuting(false);
    }
  }, [operation, refreshOperation]);

  /**
   * Set executing state (exposed for SSE handlers)
   */
  const setExecutingState = useCallback((executing: boolean) => {
    setExecuting(executing);
  }, []);

  // Poll for updates when operation is in searching state
  useEffect(() => {
    if (!operation || operation.status !== 'searching') return;

    const pollInterval = setInterval(() => {
      refreshOperation();
    }, 2000); // Poll every 2 seconds

    return () => {
      clearInterval(pollInterval);
    };
  }, [operation?.status, operation?.id, refreshOperation]);

  return {
    // State
    operation,
    loading,
    executing,
    error,

    // Actions
    startBulkSearch,
    executeTransfers,
    refreshOperation,
    clearError,
    resetOperation,
    setOperation, // Exposed for direct updates from SSE events
    setExecutingState, // Exposed for SSE handlers
  };
};
