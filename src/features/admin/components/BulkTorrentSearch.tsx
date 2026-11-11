import React, { useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useUI } from '../../../shared/contexts/UIContext';
import {
  useBulkOperation,
  useBulkProgress,
  useBulkSelection,
  useTableState,
  useModalState,
  useScoringWeights,
  useSeasonPackHandlers
} from '../hooks';
import { BulkSearchHeader } from './bulk-search/BulkSearchHeader';
import { BulkSearchResultsTable } from './bulk-search/BulkSearchResultsTable';
import { BulkSearchTVGroupings } from './bulk-search/BulkSearchTVGroupings';
import { BulkSearchStart } from './bulk-search/BulkSearchStart';
import { BulkSearchModals } from './bulk-search/BulkSearchModals';

/**
 * Bulk Torrent Search Management Page
 *
 * Highly refactored component using extracted custom hooks and components:
 *
 * Custom Hooks (Phase 2):
 * - useBulkOperation: Operation lifecycle and API calls
 * - useBulkProgress: SSE progress tracking
 * - useBulkSelection: Checkbox selection state
 * - useTableState: Sorting and row expansion
 * - useModalState: Modal management
 *
 * Additional Hooks (Phase 3):
 * - useScoringWeights: Fetch and manage torrent scoring weights
 * - useSeasonPackHandlers: Season pack selection and mode toggling
 *
 * Extracted Components (Phase 2):
 * - BulkSearchHeader: Operation header with progress and stats
 * - BulkSearchResultsTable: Sortable results table with filtering
 * - BulkSearchTVGroupings: TV show season grouping cards
 * - BulkSearchStart: Initial start search card
 * - BulkSearchModals: Modal container for all modals (Phase 3)
 *
 * Refactoring Progress:
 * - Original: 1,605 lines
 * - Phase 2 Complete: 293 lines (-81.7%)
 * - Phase 3 Complete: 223 lines (-86.1%)
 */
export const BulkTorrentSearch: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useUI();

  // Custom hooks for state management
  // Fetch scoring weights from settings
  const { scoringWeights } = useScoringWeights();
  const {
    operation,
    loading,
    executing,
    error,
    startBulkSearch: startBulkSearchHook,
    executeTransfers: executeTransfersHook,
    refreshOperation,
    resetOperation,
    setExecutingState
  } = useBulkOperation();

  const {
    excludedRequests,
    excludedGroupings,
    toggleRequestExclusion,
    toggleGroupingExclusion,
    toggleAllRequests
  } = useBulkSelection(operation);

  const {
    sortField,
    sortDirection,
    expandedRows,
    handleSort,
    handleToggleRow
  } = useTableState();

  const {
    openSelectorRequestId,
    seasonPackModalOpen,
    selectedGroupingKey,
    logModalOpen,
    selectedRequestLogs,
    openTorrentSelector,
    closeTorrentSelector,
    openSeasonPackModal,
    closeSeasonPackModal,
    openLogModal,
    closeLogModal
  } = useModalState();

  // Season pack handlers
  const { handleSelectSeasonPack, handleToggleMode } = useSeasonPackHandlers(
    operation,
    refreshOperation,
    (message, type, duration) => toast.showToast(message, type, duration)
  );

  // Progress tracking with SSE
  const {
    searchProgress,
    transferProgress,
    requestTransferStatus,
    initializeSearchProgress,
    setRequestTransferStatus
  } = useBulkProgress(
    operation,
    useCallback(async () => { await refreshOperation(); }, [refreshOperation]),
    useCallback((data: { successful: number; duplicates: number; errors: number }) => {
      // Show completion summary with toast
      const parts = [`${data.successful} successful`];
      if (data.duplicates > 0) {
        parts.push(`${data.duplicates} duplicates`);
      }
      if (data.errors > 0) {
        parts.push(`${data.errors} errors`);
      }

      const hasErrors = data.errors > 0;
      toast.showToast(
        `Transfer complete! ${parts.join(', ')}`,
        hasErrors ? 'warning' : 'success',
        5000
      );
    }, [toast]),
    useCallback((error: string) => {
      toast.showToast(`Transfer failed: ${error}`, 'error', 5000);
    }, [toast]),
    setExecutingState
  );


  // Wrapper for startBulkSearch that initializes progress
  const startBulkSearch = useCallback(async () => {
    const op = await startBulkSearchHook();
    if (op) {
      initializeSearchProgress(op);
    }
  }, [startBulkSearchHook, initializeSearchProgress]);

  // Wrapper for executeTransfers that passes dependencies
  const executeTransfers = useCallback(async () => {
    await executeTransfersHook(
      excludedRequests,
      excludedGroupings,
      setRequestTransferStatus,
      (message, type) => toast.showToast(message, type, 4000)
    );
  }, [executeTransfersHook, excludedRequests, excludedGroupings, setRequestTransferStatus, toast]);

  // Auto-start bulk search if autostart parameter is present
  useEffect(() => {
    const shouldAutostart = searchParams.get('autostart') === 'true';
    if (shouldAutostart && !operation && !loading) {
      // Remove the autostart parameter from URL
      setSearchParams({}, { replace: true });
      // Start the bulk search
      startBulkSearch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, operation, loading]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pt-24">
      {error && (
        <div className="mb-4 bg-red-900/50 border border-red-500 text-red-200 px-4 py-3 rounded">
          {error}
        </div>
      )}

      {!operation && (
        <BulkSearchStart loading={loading} onStartSearch={startBulkSearch} />
      )}

      {operation && (
        <div className="space-y-6">
          {/* Operation Header */}
          <BulkSearchHeader
            operation={operation}
            searchProgress={searchProgress}
            transferProgress={transferProgress}
            executing={executing}
            excludedRequests={excludedRequests}
            excludedGroupings={excludedGroupings}
            onExecuteTransfers={executeTransfers}
            onResetOperation={resetOperation}
          />

          {/* TV Show Groupings */}
          <BulkSearchTVGroupings
            operation={operation}
            excludedGroupings={excludedGroupings}
            onToggleGroupingExclusion={toggleGroupingExclusion}
            onOpenSeasonPackModal={openSeasonPackModal}
            onToggleMode={handleToggleMode}
          />

          {/* Results Table */}
          <BulkSearchResultsTable
            operation={operation}
            scoringWeights={scoringWeights}
            sortField={sortField}
            sortDirection={sortDirection}
            onSort={handleSort}
            excludedRequests={excludedRequests}
            toggleRequestExclusion={toggleRequestExclusion}
            toggleAllRequests={toggleAllRequests}
            expandedRows={expandedRows}
            onToggleRow={handleToggleRow}
            requestTransferStatus={requestTransferStatus}
            onOpenTorrentSelector={openTorrentSelector}
            onOpenLogModal={openLogModal}
          />
        </div>
      )}

      {/* Modals */}
      <BulkSearchModals
        operation={operation}
        openSelectorRequestId={openSelectorRequestId}
        closeTorrentSelector={closeTorrentSelector}
        refreshOperation={refreshOperation}
        seasonPackModalOpen={seasonPackModalOpen}
        selectedGroupingKey={selectedGroupingKey}
        closeSeasonPackModal={closeSeasonPackModal}
        handleSelectSeasonPack={handleSelectSeasonPack}
        logModalOpen={logModalOpen}
        selectedRequestLogs={selectedRequestLogs}
        closeLogModal={closeLogModal}
      />
    </div>
  );
};

export default BulkTorrentSearch;
