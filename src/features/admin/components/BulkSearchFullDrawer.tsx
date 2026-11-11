import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft } from '../../../shared/components/ui/icons';
import { useSafeAreaInsets } from '../../../shared/hooks/useSafeAreaInsets';
import { BulkSearchHeader } from './bulk-search/BulkSearchHeader';
import { BulkSearchResultsTable } from './bulk-search/BulkSearchResultsTable';
import { BulkSearchTVGroupings } from './bulk-search/BulkSearchTVGroupings';
import { BulkSearchStart } from './bulk-search/BulkSearchStart';
import { TorrentSelectorContent } from './bulk-search/TorrentSelectorContent';
import { DetailedLogContent } from './bulk-search/DetailedLogContent';
import SeasonPackSelectionModal from './SeasonPackSelectionModal';
import { useUI } from '../../../shared/contexts/UIContext';
import type { BulkSearchResult, DetailedSearchLogs } from '../../../shared/utils/apiTypes';
import {
  useBulkOperation,
  useBulkProgress,
  useBulkSelection,
  useTableState,
  useModalState,
  useScoringWeights,
  useSeasonPackHandlers
} from '../hooks';

interface BulkSearchFullDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

type NavigationView = 'main' | 'torrent-selector' | 'logs';

/**
 * BulkSearchFullDrawer - Full-screen drawer for Bulk Torrent Search on mobile
 *
 * This component provides a full-screen drawer that slides up from the bottom
 * containing the complete Bulk Torrent Search functionality.
 *
 * Features:
 * - Full-screen slide-up animation
 * - Pull-to-close gesture on the header
 * - Internal navigation stack with sliding content panels
 * - Back button appears when viewing sub-content
 * - Safe area padding for iOS PWA
 */
export const BulkSearchFullDrawer: React.FC<BulkSearchFullDrawerProps> = ({
  isOpen,
  onClose
}) => {
  const [isAnimating, setIsAnimating] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef(0);
  const lastMoveYRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  const drawerHeightRef = useRef<number>(0);
  const drawerRef = useRef<HTMLDivElement>(null);

  // Navigation state for internal views
  const [currentView, setCurrentView] = useState<NavigationView>('main');

  const { bottomHeightStyle } = useSafeAreaInsets();
  const { toast } = useUI();

  // Bulk search hooks - only fetch scoring weights when drawer is open
  const { scoringWeights } = useScoringWeights(isOpen);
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
    selectedRequestLogs,
    openTorrentSelector,
    closeTorrentSelector,
    openSeasonPackModal,
    closeSeasonPackModal,
    openLogModal,
    closeLogModal
  } = useModalState();

  const { handleSelectSeasonPack, handleToggleMode } = useSeasonPackHandlers(
    operation,
    refreshOperation,
    (message, type, duration) => toast.showToast(message, type, duration)
  );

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
      const parts = [`${data.successful} successful`];
      if (data.duplicates > 0) parts.push(`${data.duplicates} duplicates`);
      if (data.errors > 0) parts.push(`${data.errors} errors`);
      toast.showToast(
        `Transfer complete! ${parts.join(', ')}`,
        data.errors > 0 ? 'warning' : 'success',
        5000
      );
    }, [toast]),
    useCallback((error: string) => {
      toast.showToast(`Transfer failed: ${error}`, 'error', 5000);
    }, [toast]),
    setExecutingState
  );

  const startBulkSearch = useCallback(async () => {
    const op = await startBulkSearchHook();
    if (op) initializeSearchProgress(op);
  }, [startBulkSearchHook, initializeSearchProgress]);

  const executeTransfers = useCallback(async () => {
    await executeTransfersHook(
      excludedRequests,
      excludedGroupings,
      setRequestTransferStatus,
      (message, type) => toast.showToast(message, type, 4000)
    );
  }, [executeTransfersHook, excludedRequests, excludedGroupings, setRequestTransferStatus, toast]);

  // Track if we've auto-started this session
  const hasAutoStartedRef = useRef(false);

  // Auto-start search when drawer opens
  useEffect(() => {
    if (isOpen && !operation && !loading && !hasAutoStartedRef.current) {
      hasAutoStartedRef.current = true;
      startBulkSearch();
    }
    // Reset auto-start flag and navigation when drawer closes
    if (!isOpen) {
      hasAutoStartedRef.current = false;
      setCurrentView('main');
    }
  }, [isOpen, operation, loading, startBulkSearch]);

  // Handle navigation to sub-views
  const navigateToTorrentSelector = useCallback((requestId: number) => {
    openTorrentSelector(requestId);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setCurrentView('torrent-selector');
      });
    });
  }, [openTorrentSelector]);

  const navigateToLogs = useCallback((requestId: number, title: string, logs: DetailedSearchLogs) => {
    openLogModal(requestId, title, logs);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setCurrentView('logs');
      });
    });
  }, [openLogModal]);

  const navigateBack = useCallback(() => {
    setCurrentView('main');
    // Close the modal states after animation
    setTimeout(() => {
      closeTorrentSelector();
      closeLogModal();
    }, 300);
  }, [closeTorrentSelector, closeLogModal]);

  // Handle open animation
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      drawerHeightRef.current = window.innerHeight;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsAnimating(true);
        });
      });
    } else {
      setIsAnimating(false);
      document.body.style.overflow = '';
    }

    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  const handleClose = useCallback(() => {
    setIsAnimating(false);
    setTimeout(() => {
      onClose();
    }, 300);
  }, [onClose]);

  // Gesture handling for pull-to-close (only on main view)
  const shouldStartDrag = useCallback((target: EventTarget | null) => {
    if (currentView !== 'main') return false;
    const el = target as HTMLElement | null;
    return Boolean(el?.closest?.('[data-bulk-full-drawer-handle="true"]'));
  }, [currentView]);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (!isAnimating) return;
    if (e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;

    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffsetY(0);
    dragStartYRef.current = e.clientY;
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isAnimating, shouldStartDrag]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;
    e.preventDefault();

    const delta = e.clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : 0);
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isDragging]);

  const endDrag = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;

    const h = drawerHeightRef.current || window.innerHeight;
    const totalDelta = Math.max(0, dragOffsetY);

    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTimeRef.current);
    const dy = e.clientY - lastMoveYRef.current;
    const velocity = Math.max(0, dy / dt);

    const shouldClose = totalDelta > h * 0.2 || velocity > 0.8;
    setIsDragging(false);
    setDragOffsetY(0);

    if (shouldClose) {
      handleClose();
    }
  }, [dragOffsetY, handleClose, isDragging]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        if (currentView !== 'main') {
          navigateBack();
        } else {
          handleClose();
        }
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, currentView, handleClose, navigateBack]);

  const getDrawerTransform = () => {
    if (!isAnimating) return 'translateY(100%)';
    if (isDragging) return `translateY(${dragOffsetY}px)`;
    return 'translateY(0)';
  };

  const getBackdropOpacity = () => {
    if (!isAnimating) return 0;
    if (!isDragging) return 1;
    const h = drawerHeightRef.current || window.innerHeight;
    const progress = Math.min(dragOffsetY / (h * 0.3), 1);
    return 1 - progress;
  };

  // Get the title based on current view
  const getTitle = () => {
    switch (currentView) {
      case 'torrent-selector':
        if (openSelectorRequestId !== null && operation?.results) {
          const result = operation.results[`request_${openSelectorRequestId}`] as BulkSearchResult;
          return result?.request_info?.title || 'Select Torrent';
        }
        return 'Select Torrent';
      case 'logs':
        return 'Search Details';
      default:
        return 'Bulk Torrent Search';
    }
  };

  // Get the torrent selector result
  const torrentSelectorResult = openSelectorRequestId !== null && operation?.results
    ? operation.results[`request_${openSelectorRequestId}`] as BulkSearchResult
    : null;

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999]">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/80 transition-opacity duration-300"
        style={{ opacity: getBackdropOpacity() }}
        onClick={currentView === 'main' ? handleClose : undefined}
      />

      {/* Drawer */}
      <div
        ref={drawerRef}
        className={`fixed inset-x-0 bottom-0 top-0 bg-plex-dark flex flex-col transform transition-transform ease-out ${
          isDragging ? 'duration-0' : 'duration-300'
        }`}
        style={{
          transform: getDrawerTransform(),
          touchAction: isDragging ? 'none' : 'pan-y',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {/* Safe area top padding */}
        <div className="bg-plex-dark flex-shrink-0" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }} />

        {/* Header - stays fixed, shows back button when on sub-view */}
        <div
          data-bulk-full-drawer-handle="true"
          className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-plex-dark flex-shrink-0"
          style={{ touchAction: 'none' }}
        >
          {currentView === 'main' ? (
            // Main view: empty left slot, close button on right
            <>
              <div className="w-10" /> {/* Spacer for balance */}
              <h2 className="text-lg font-semibold text-white flex-1 text-center truncate">
                {getTitle()}
              </h2>
              <button
                onClick={handleClose}
                className="p-2 -mr-2 text-gray-400 hover:text-white transition-colors rounded-full"
              >
                <X className="w-6 h-6" />
              </button>
            </>
          ) : (
            // Sub-view: back button on left, close button on right
            <>
              <button
                onClick={navigateBack}
                className="p-2 -ml-2 text-gray-400 hover:text-white transition-colors rounded-full"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <h2 className="text-lg font-semibold text-white flex-1 text-center truncate px-2">
                {getTitle()}
              </h2>
              <button
                onClick={handleClose}
                className="p-2 -mr-2 text-gray-400 hover:text-white transition-colors rounded-full"
              >
                <X className="w-6 h-6" />
              </button>
            </>
          )}
        </div>

        {/* Content area with sliding panels */}
        <div className="flex-1 overflow-hidden relative">
          {/* Main content panel */}
          <div
            className={`absolute inset-0 overflow-y-auto overscroll-contain transition-transform duration-300 ease-out ${
              currentView === 'main' ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            <div className="px-4 py-6 space-y-6">
              {error && (
                <div className="bg-red-900/50 border border-red-500 text-red-200 px-4 py-3 rounded">
                  {error}
                </div>
              )}

              {!operation && (
                <BulkSearchStart loading={loading} onStartSearch={startBulkSearch} />
              )}

              {operation && (
                <>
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

                  <BulkSearchTVGroupings
                    operation={operation}
                    excludedGroupings={excludedGroupings}
                    onToggleGroupingExclusion={toggleGroupingExclusion}
                    onOpenSeasonPackModal={openSeasonPackModal}
                    onToggleMode={handleToggleMode}
                  />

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
                    onOpenTorrentSelector={navigateToTorrentSelector}
                    onOpenLogModal={navigateToLogs}
                  />
                </>
              )}
            </div>

            {/* Safe area bottom padding */}
            <div style={bottomHeightStyle} />
          </div>

          {/* Torrent Selector panel - slides in from right */}
          <div
            className={`absolute inset-0 overflow-y-auto overscroll-contain bg-plex-dark transition-transform duration-300 ease-out ${
              currentView === 'torrent-selector' ? 'translate-x-0' : 'translate-x-full'
            }`}
          >
            {torrentSelectorResult && operation && (
              <TorrentSelectorContent
                operationId={operation.id}
                requestId={openSelectorRequestId!}
                result={torrentSelectorResult}
                onSelectionChanged={refreshOperation}
                onClose={navigateBack}
              />
            )}
            <div style={bottomHeightStyle} />
          </div>

          {/* Logs panel - slides in from right */}
          <div
            className={`absolute inset-0 overflow-y-auto overscroll-contain bg-plex-dark transition-transform duration-300 ease-out ${
              currentView === 'logs' ? 'translate-x-0' : 'translate-x-full'
            }`}
          >
            {selectedRequestLogs?.logs && (
              <DetailedLogContent
                logs={selectedRequestLogs.logs}
                requestTitle={selectedRequestLogs.title}
              />
            )}
            <div style={bottomHeightStyle} />
          </div>
        </div>
      </div>

      {/* Season Pack Modal - this one still needs to be a modal overlay */}
      {seasonPackModalOpen && selectedGroupingKey && operation?.tvGroupings?.[selectedGroupingKey] && (
        <SeasonPackSelectionModal
          isOpen={seasonPackModalOpen}
          onClose={closeSeasonPackModal}
          grouping={operation.tvGroupings[selectedGroupingKey]}
          groupingKey={selectedGroupingKey}
          onSelectTorrent={handleSelectSeasonPack}
        />
      )}
    </div>,
    document.body
  );
};

export default BulkSearchFullDrawer;
