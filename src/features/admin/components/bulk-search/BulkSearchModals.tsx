import React from 'react';
import type { BulkOperation, BulkSearchResult, DetailedSearchLogs } from '../../../../shared/utils/apiTypes';
import { TorrentSelector } from '../TorrentSelector';
import SeasonPackSelectionModal from '../SeasonPackSelectionModal';
import { DetailedLogModal } from '../DetailedLogModal';
import { BulkSearchDrawer } from './BulkSearchDrawer';
import { TorrentSelectorContent } from './TorrentSelectorContent';
import { DetailedLogContent } from './DetailedLogContent';
import { useViewportDetection } from '../../../../shared/hooks/useViewportDetection';

/**
 * Bulk Search Modals Container Component
 *
 * Consolidates all modal rendering logic for the bulk torrent search page:
 * - Torrent Selector Modal: Choose different torrent for a request
 * - Season Pack Selection Modal: Select specific season pack torrent
 * - Detailed Log Modal: View detailed search logs for a request
 *
 * This component handles the conditional rendering and prop passing for all modals,
 * keeping the main BulkTorrentSearch component cleaner.
 *
 * Extracted from BulkTorrentSearch component as part of PLX-176 Phase 3 refactoring.
 */

export interface BulkSearchModalsProps {
  // Operation data
  operation: BulkOperation | null;

  // Torrent Selector Modal state
  openSelectorRequestId: number | null;
  closeTorrentSelector: () => void;
  refreshOperation: () => Promise<void | BulkOperation | undefined>;

  // Season Pack Modal state
  seasonPackModalOpen: boolean;
  selectedGroupingKey: string | null;
  closeSeasonPackModal: () => void;
  handleSelectSeasonPack: (groupingKey: string, torrentIndex: number) => Promise<void>;

  // Log Modal state
  logModalOpen: boolean;
  selectedRequestLogs: { requestId: number; title: string; logs: DetailedSearchLogs | null } | null;
  closeLogModal: () => void;
}

export const BulkSearchModals: React.FC<BulkSearchModalsProps> = ({
  operation,
  openSelectorRequestId,
  closeTorrentSelector,
  refreshOperation,
  seasonPackModalOpen,
  selectedGroupingKey,
  closeSeasonPackModal,
  handleSelectSeasonPack,
  logModalOpen,
  selectedRequestLogs,
  closeLogModal
}) => {
  const { isMobile, isTablet } = useViewportDetection();
  const useMobileDrawer = isMobile || isTablet;

  // Get the result for torrent selector
  const torrentSelectorResult = openSelectorRequestId !== null && operation?.results
    ? operation.results[`request_${openSelectorRequestId}`] as BulkSearchResult
    : null;

  // Get the title for drawer header
  const torrentSelectorTitle = torrentSelectorResult?.request_info?.title || 'Select Torrent';

  // Mobile: Use drawer for all modals
  if (useMobileDrawer) {
    return (
      <>
        {/* Torrent Selector Drawer */}
        <BulkSearchDrawer
          isOpen={openSelectorRequestId !== null && torrentSelectorResult !== null}
          onClose={closeTorrentSelector}
          title={torrentSelectorTitle}
        >
          {torrentSelectorResult && operation && (
            <TorrentSelectorContent
              operationId={operation.id}
              requestId={openSelectorRequestId!}
              result={torrentSelectorResult}
              onSelectionChanged={refreshOperation}
              onClose={closeTorrentSelector}
            />
          )}
        </BulkSearchDrawer>

        {/* Season Pack Modal - Already has mobile-optimized cards built-in */}
        {seasonPackModalOpen && selectedGroupingKey && operation?.tvGroupings?.[selectedGroupingKey] && (
          <SeasonPackSelectionModal
            isOpen={seasonPackModalOpen}
            onClose={closeSeasonPackModal}
            grouping={operation.tvGroupings[selectedGroupingKey]}
            groupingKey={selectedGroupingKey}
            onSelectTorrent={handleSelectSeasonPack}
          />
        )}

        {/* Log Drawer - Mobile-optimized tabbed interface */}
        <BulkSearchDrawer
          isOpen={logModalOpen && selectedRequestLogs !== null}
          onClose={closeLogModal}
          title="Search Details"
        >
          {selectedRequestLogs?.logs && (
            <DetailedLogContent
              logs={selectedRequestLogs.logs}
              requestTitle={selectedRequestLogs.title}
            />
          )}
        </BulkSearchDrawer>
      </>
    );
  }

  // Desktop: Use traditional modals
  return (
    <>
      {/* Torrent Selector Modal */}
      {openSelectorRequestId !== null && operation?.results && (
        <TorrentSelector
          operationId={operation.id}
          requestId={openSelectorRequestId}
          result={operation.results[`request_${openSelectorRequestId}`] as BulkSearchResult}
          onSelectionChanged={refreshOperation}
          isOpen={true}
          onClose={closeTorrentSelector}
        />
      )}

      {/* Season Pack Selection Modal */}
      {seasonPackModalOpen && selectedGroupingKey && operation?.tvGroupings?.[selectedGroupingKey] && (
        <SeasonPackSelectionModal
          isOpen={seasonPackModalOpen}
          onClose={closeSeasonPackModal}
          grouping={operation.tvGroupings[selectedGroupingKey]}
          groupingKey={selectedGroupingKey}
          onSelectTorrent={handleSelectSeasonPack}
        />
      )}

      {/* Detailed Log Viewer Modal */}
      {selectedRequestLogs && (
        <DetailedLogModal
          isOpen={logModalOpen}
          onClose={closeLogModal}
          logs={selectedRequestLogs.logs}
          requestTitle={selectedRequestLogs.title}
        />
      )}
    </>
  );
};
