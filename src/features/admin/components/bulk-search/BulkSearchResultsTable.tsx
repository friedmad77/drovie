import React, { useRef, useCallback } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type {
  BulkOperation,
  TorrentScore,
  DetailedSearchLogs
} from '../../../../shared/utils/apiTypes';
import type { RequestTransferStatus } from '../../hooks/useBulkProgress';
import type { IndividualResultSortField, SortDirection } from '../../hooks/useTableState';
import { Card } from '../../../../shared/components/ui/Card';
import { formatBytes } from './bulkSearchHelpers';
import { SortIcon } from './SortIcon';
import { FilteringFunnel } from '../FilteringFunnel';
import { ScoringBreakdown } from '../ScoringBreakdown';
import { useViewportDetection } from '../../../../shared/hooks/useViewportDetection';

/**
 * Individual Results Table Component
 *
 * Displays individual movie and episode results in a sortable table format.
 * Includes:
 * - Sortable columns (title, status, quality, size, seeders, score, torrents)
 * - Status indicators with icons
 * - Transfer progress tracking
 * - Expandable rows with filtering/scoring details
 * - Action buttons (logs, expand/collapse)
 * - Virtualized rendering for large result sets
 *
 * Extracted from BulkTorrentSearch component as part of PLX-176 refactoring.
 */

export interface BulkSearchResultsTableProps {
  operation: BulkOperation;
  scoringWeights: { quality: number; seeders: number; size: number; source: number; encode: number };

  // Sorting state
  sortField: IndividualResultSortField;
  sortDirection: SortDirection;
  onSort: (field: IndividualResultSortField) => void;

  // Selection state
  excludedRequests: Set<number>;
  toggleRequestExclusion: (id: number) => void;
  toggleAllRequests: () => void;

  // Table state
  expandedRows: Set<number>;
  onToggleRow: (id: number) => void;

  // Transfer status
  requestTransferStatus: Map<number, RequestTransferStatus>;

  // Modal handlers
  onOpenTorrentSelector: (requestId: number) => void;
  onOpenLogModal: (requestId: number, title: string, logs: DetailedSearchLogs) => void;
}

export const BulkSearchResultsTable: React.FC<BulkSearchResultsTableProps> = ({
  operation,
  scoringWeights,
  sortField,
  sortDirection,
  onSort,
  excludedRequests,
  toggleRequestExclusion,
  toggleAllRequests,
  expandedRows,
  onToggleRow,
  requestTransferStatus,
  onOpenTorrentSelector,
  onOpenLogModal
}) => {
  const { isMobile, isTablet } = useViewportDetection();
  const useCardLayout = isMobile || isTablet;

  const desktopScrollRef = useRef<HTMLDivElement>(null);
  const mobileScrollRef = useRef<HTMLDivElement>(null);

  // Process and sort results (shared between table and card views)
  const processedResults = React.useMemo(() => {
    return Object.entries(operation.results)
      .filter(([requestKey]) => requestKey.startsWith('request_'))
      .map(([requestKey, result]) => ({
        requestKey,
        result
      }))
      .sort((a, b) => {
        const aResult = a.result as {
          request_info?: { title: string; year?: number; type: string };
          selected_torrent?: { quality?: string; size?: number; seeders?: number; score?: { total: number } };
          all_scored_torrents?: unknown[];
          error?: string;
        };
        const bResult = b.result as {
          request_info?: { title: string; year?: number; type: string };
          selected_torrent?: { quality?: string; size?: number; seeders?: number; score?: { total: number } };
          all_scored_torrents?: unknown[];
          error?: string;
        };

        let aVal: string | number = '';
        let bVal: string | number = '';

        switch (sortField) {
          case 'title':
            aVal = aResult.request_info?.title?.toLowerCase() || '';
            bVal = bResult.request_info?.title?.toLowerCase() || '';
            break;
          case 'status': {
            const detailedLogsObj = (operation.results as Record<string, unknown>).detailedLogs as Record<number, DetailedSearchLogs> | undefined;

            const getStatusPriority = (result: typeof aResult, requestKey: string) => {
              if (result.error) return 4;
              if (result.selected_torrent || (result.all_scored_torrents && (result.all_scored_torrents as unknown[]).length > 0)) {
                return 1;
              }
              const requestId = parseInt(requestKey.replace('request_', ''));
              const detailedLogs = detailedLogsObj?.[requestId];
              if (detailedLogs?.filtering && detailedLogs.filtering.jackettResultsCount > 0 && detailedLogs.filtering.filteringStats.finalResults === 0) {
                return 2;
              }
              return 3;
            };

            aVal = getStatusPriority(aResult, a.requestKey);
            bVal = getStatusPriority(bResult, b.requestKey);
            break;
          }
          case 'quality':
            aVal = aResult.selected_torrent?.quality?.toLowerCase() || '';
            bVal = bResult.selected_torrent?.quality?.toLowerCase() || '';
            break;
          case 'size':
            aVal = aResult.selected_torrent?.size || 0;
            bVal = bResult.selected_torrent?.size || 0;
            break;
          case 'seeders':
            aVal = aResult.selected_torrent?.seeders || 0;
            bVal = bResult.selected_torrent?.seeders || 0;
            break;
          case 'score':
            aVal = aResult.selected_torrent?.score?.total || 0;
            bVal = bResult.selected_torrent?.score?.total || 0;
            break;
          case 'torrents':
            aVal = aResult.all_scored_torrents?.length || 0;
            bVal = bResult.all_scored_torrents?.length || 0;
            break;
        }

        if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
        if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;

        // Secondary sort by title
        const aTitle = aResult.request_info?.title?.toLowerCase() || '';
        const bTitle = bResult.request_info?.title?.toLowerCase() || '';
        if (aTitle < bTitle) return -1;
        if (aTitle > bTitle) return 1;
        return 0;
      });
  }, [operation.results, sortField, sortDirection]);

  // Desktop virtualizer
  const desktopVirtualizer = useVirtualizer({
    count: processedResults.length,
    getScrollElement: () => desktopScrollRef.current,
    estimateSize: useCallback((index: number) => {
      const { requestKey } = processedResults[index];
      const requestId = parseInt(requestKey.replace('request_', ''));
      // Expanded rows are much taller
      return expandedRows.has(requestId) ? 500 : 52;
    }, [processedResults, expandedRows]),
    overscan: 5,
  });

  // Mobile virtualizer
  const mobileVirtualizer = useVirtualizer({
    count: processedResults.length,
    getScrollElement: () => mobileScrollRef.current,
    estimateSize: () => 120,
    overscan: 5,
  });

  return (
    <Card className="p-6">
      <h3 className="text-lg font-semibold text-white mb-4">
        🎬 Individual Results
      </h3>
      <p className="text-sm text-gray-400 mb-4">
        Movies and individual episode results (TV shows grouped above)
      </p>

      {/* Scoring Legend - Desktop only */}
      {!useCardLayout && (
        <div className="mb-4 p-3 bg-gray-800/50 border border-gray-700 rounded">
          <p className="text-xs text-gray-400 mb-2 font-medium">Score Breakdown Legend:</p>
          <div className="flex items-center gap-4 flex-wrap text-xs">
            <div className="flex items-center gap-2">
              <div className="w-6 h-2 bg-purple-500 rounded-sm"></div>
              <span className="text-gray-300">Quality ({scoringWeights.quality}%)</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-6 h-2 bg-orange-500 rounded-sm"></div>
              <span className="text-gray-300">Encode ({scoringWeights.encode}%)</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-6 h-2 bg-green-500 rounded-sm"></div>
              <span className="text-gray-300">Seeders ({scoringWeights.seeders}%)</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-6 h-2 bg-blue-500 rounded-sm"></div>
              <span className="text-gray-300">Size ({scoringWeights.size}%)</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-6 h-2 bg-yellow-500 rounded-sm"></div>
              <span className="text-gray-300">Source ({scoringWeights.source}%)</span>
            </div>
          </div>
        </div>
      )}

      {/* Mobile: Virtualized Card Layout */}
      {useCardLayout && (
        <div
          ref={mobileScrollRef}
          className="max-h-[70vh] overflow-auto"
        >
          <div
            style={{ height: `${mobileVirtualizer.getTotalSize()}px`, position: 'relative' }}
          >
            {mobileVirtualizer.getVirtualItems().map((virtualItem) => {
              const { requestKey, result } = processedResults[virtualItem.index];
              const r = result as {
                request_info?: { title: string; year?: number; type: string };
                torrents_found?: unknown[];
                all_scored_torrents?: unknown[];
                selected_torrent?: {
                  title?: string;
                  quality?: string;
                  size?: number;
                  seeders?: number;
                  score?: { total: number };
                };
                error?: string;
                status?: string;
              };

              const requestId = parseInt(requestKey.replace('request_', ''));
              const detailedLogsObj = (operation.results as Record<string, unknown>).detailedLogs as Record<number, DetailedSearchLogs> | undefined;
              const detailedLogs = detailedLogsObj?.[requestId];

              // Determine status
              let status: string;
              if (r.status === 'pending') {
                status = 'pending';
              } else if (r.error) {
                status = 'error';
              } else if (r.selected_torrent) {
                status = 'found';
              } else if (r.torrents_found && (r.torrents_found as unknown[]).length > 0) {
                status = 'found';
              } else if (detailedLogs?.filtering && detailedLogs.filtering.jackettResultsCount > 0 && detailedLogs.filtering.filteringStats.finalResults === 0) {
                status = 'filtered';
              } else {
                status = 'no_results';
              }

              const hasMultipleTorrents = status === 'found' && r.all_scored_torrents && (r.all_scored_torrents as unknown[]).length > 1;

              // Check if covered by season pack
              const isCoveredBySeasonPack = r.request_info?.type === 'episode' && operation.tvGroupings &&
                Object.values(operation.tvGroupings).some(grouping => {
                  const selectedMode = grouping.selectedMode || grouping.searchMode;
                  return selectedMode === 'season_pack' && grouping.episodes.some(ep => ep.id === requestId);
                });

              const transferStatus = requestTransferStatus.get(requestId);

              return (
                <div
                  key={requestKey}
                  ref={mobileVirtualizer.measureElement}
                  data-index={virtualItem.index}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                  className="pb-3"
                >
                  <div
                    className={`bg-gray-800/50 border border-gray-700 rounded-lg p-4 ${isCoveredBySeasonPack ? 'opacity-50' : ''}`}
                  >
                    {/* Header Row: Checkbox + Title + Status */}
                    <div className="flex items-start gap-3 mb-3">
                      {/* Checkbox */}
                      {status === 'found' && !isCoveredBySeasonPack ? (
                        <input
                          type="checkbox"
                          checked={!excludedRequests.has(requestId)}
                          onChange={() => toggleRequestExclusion(requestId)}
                          className="w-5 h-5 mt-0.5 rounded border-gray-600 text-plex-orange focus:ring-plex-orange focus:ring-offset-gray-900 cursor-pointer flex-shrink-0"
                        />
                      ) : (
                        <div className="w-5 h-5 flex-shrink-0" />
                      )}

                      {/* Title & Year */}
                      <div className="flex-1 min-w-0">
                        <h4 className="text-white font-medium truncate">
                          {r.request_info?.title || 'Unknown'}
                        </h4>
                        {r.request_info?.year && (
                          <span className="text-gray-400 text-sm">{r.request_info.year}</span>
                        )}
                      </div>

                      {/* Status Badge */}
                      <div className="flex-shrink-0">
                        {transferStatus?.status === 'queued' && (
                          <span className="text-blue-400 text-xs">⏳ Queued</span>
                        )}
                        {transferStatus?.status === 'transferring' && (
                          <span className="text-orange-400 text-xs">📤 {transferStatus.progress}%</span>
                        )}
                        {transferStatus?.status === 'completed' && (
                          <span className="text-green-400 text-xs">✅ Done</span>
                        )}
                        {transferStatus?.status === 'error' && (
                          <span className="text-red-400 text-xs">❌ Failed</span>
                        )}
                        {!transferStatus && (
                          <>
                            {isCoveredBySeasonPack && <span className="text-purple-400 text-xs">📦 Season Pack</span>}
                            {!isCoveredBySeasonPack && status === 'pending' && <span className="text-gray-400 text-xs">⏳ Pending</span>}
                            {!isCoveredBySeasonPack && status === 'found' && <span className="text-green-400 text-xs">✓ Found</span>}
                            {!isCoveredBySeasonPack && status === 'filtered' && <span className="text-orange-400 text-xs">🔍 Filtered</span>}
                            {!isCoveredBySeasonPack && status === 'no_results' && <span className="text-yellow-400 text-xs">⚠ No results</span>}
                            {!isCoveredBySeasonPack && status === 'error' && <span className="text-red-400 text-xs">✗ Error</span>}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Info Row: Quality, Size, Seeders, Score */}
                    {r.selected_torrent && (
                      <div className="flex flex-wrap items-center gap-3 text-xs mb-3 ml-8">
                        {r.selected_torrent.quality && (
                          <span className="px-2 py-0.5 bg-purple-500/20 text-purple-300 rounded">
                            {r.selected_torrent.quality}
                          </span>
                        )}
                        {r.selected_torrent.size && (
                          <span className="text-gray-400">
                            {formatBytes(r.selected_torrent.size)}
                          </span>
                        )}
                        {r.selected_torrent.seeders !== undefined && (
                          <span className="text-gray-400">
                            {r.selected_torrent.seeders} seeders
                          </span>
                        )}
                        {r.selected_torrent.score?.total !== undefined && (
                          <span className={`font-medium ${
                            r.selected_torrent.score.total >= 80 ? 'text-green-400' :
                            r.selected_torrent.score.total >= 60 ? 'text-yellow-400' : 'text-orange-400'
                          }`}>
                            Score: {r.selected_torrent.score.total}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Actions Row */}
                    {!isCoveredBySeasonPack && (
                      <div className="flex items-center gap-2 ml-8">
                        {hasMultipleTorrents && (
                          <button
                            onClick={() => onOpenTorrentSelector(requestId)}
                            className="px-3 py-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
                          >
                            {(r.all_scored_torrents as unknown[]).length} options
                          </button>
                        )}
                        {detailedLogs && (
                          <button
                            onClick={() => onOpenLogModal(requestId, r.request_info?.title || 'Unknown', detailedLogs)}
                            className={`px-3 py-1.5 text-xs text-white rounded transition-colors ${
                              r.error || detailedLogs.filtering?.error
                                ? 'bg-red-600 hover:bg-red-700'
                                : 'bg-gray-600 hover:bg-gray-500'
                            }`}
                          >
                            {r.error || detailedLogs.filtering?.error ? 'Error' : 'Logs'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Desktop: Virtualized Table Layout */}
      {!useCardLayout && (
      <div
        ref={desktopScrollRef}
        className="max-h-[70vh] overflow-auto"
      >
        <table className="min-w-full divide-y divide-gray-700">
          <thead className="sticky top-0 z-10 bg-gray-900">
            <tr>
              <th className="px-4 py-3 text-center text-xs font-medium text-gray-400 uppercase w-12">
                <button
                  onClick={toggleAllRequests}
                  className="flex items-center justify-center hover:text-white transition-colors mx-auto"
                  title={excludedRequests.size === 0 ? "Click to exclude all" : "Click to include all"}
                >
                  Include
                </button>
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">
                <button
                  onClick={() => onSort('title')}
                  className="flex items-center hover:text-white transition-colors"
                >
                  Title <SortIcon field="title" sortField={sortField} sortDirection={sortDirection} />
                </button>
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">
                <button
                  onClick={() => onSort('status')}
                  className="flex items-center hover:text-white transition-colors"
                >
                  Status <SortIcon field="status" sortField={sortField} sortDirection={sortDirection} />
                </button>
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">
                <button
                  onClick={() => onSort('quality')}
                  className="flex items-center hover:text-white transition-colors"
                >
                  Quality <SortIcon field="quality" sortField={sortField} sortDirection={sortDirection} />
                </button>
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">
                <button
                  onClick={() => onSort('size')}
                  className="flex items-center hover:text-white transition-colors"
                >
                  Size <SortIcon field="size" sortField={sortField} sortDirection={sortDirection} />
                </button>
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">
                <button
                  onClick={() => onSort('seeders')}
                  className="flex items-center hover:text-white transition-colors"
                >
                  Seeders <SortIcon field="seeders" sortField={sortField} sortDirection={sortDirection} />
                </button>
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">
                <button
                  onClick={() => onSort('score')}
                  className="flex items-center hover:text-white transition-colors"
                >
                  Score <SortIcon field="score" sortField={sortField} sortDirection={sortDirection} />
                </button>
              </th>
              <th className="px-4 py-3 text-center text-xs font-medium text-gray-400 uppercase">
                <button
                  onClick={() => onSort('torrents')}
                  className="flex items-center justify-center hover:text-white transition-colors mx-auto"
                >
                  Torrents <SortIcon field="torrents" sortField={sortField} sortDirection={sortDirection} />
                </button>
              </th>
              <th className="px-4 py-3 text-center text-xs font-medium text-gray-400 uppercase">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800">
            {desktopVirtualizer.getVirtualItems().length > 0 && (
              <tr>
                <td
                  colSpan={9}
                  style={{ height: `${desktopVirtualizer.getVirtualItems()[0].start}px`, padding: 0, border: 'none' }}
                />
              </tr>
            )}
            {desktopVirtualizer.getVirtualItems().map((virtualItem) => {
              const { requestKey, result } = processedResults[virtualItem.index];
              const r = result as {
                request_info?: {
                  title: string;
                  year?: number;
                  type: string;
                };
                torrents_found?: unknown[];
                all_scored_torrents?: unknown[];
                selected_torrent?: {
                  title?: string;
                  download_url?: string;
                  quality?: string;
                  size?: number;
                  seeders?: number;
                  score?: { total: number };
                };
                error?: string;
                status?: string;
                message?: string;
              };

              // Get detailed logs first (needed for status determination)
              const requestId = parseInt(requestKey.replace('request_', ''));
              const detailedLogsObj = (operation.results as Record<string, unknown>).detailedLogs as Record<number, DetailedSearchLogs> | undefined;
              const detailedLogs = detailedLogsObj?.[requestId];

              // Determine status: use explicit status field if available (for pending state)
              // Otherwise derive from results
              let status: string;
              if (r.status === 'pending') {
                status = 'pending';
              } else if (r.error) {
                status = 'error';
              } else if (r.selected_torrent) {
                status = 'found';
              } else if (r.torrents_found && r.torrents_found.length > 0) {
                status = 'found';
              } else {
                // Check if we have detailed logs to differentiate between no results and filtered
                if (detailedLogs?.filtering && detailedLogs.filtering.jackettResultsCount > 0 && detailedLogs.filtering.filteringStats.finalResults === 0) {
                  status = 'filtered';
                } else {
                  status = 'no_results';
                }
              }

              // Debug logging for torrent selector
              if (status === 'found') {
                console.log('[BulkSearch] Request:', r.request_info?.title, {
                  all_scored_torrents: r.all_scored_torrents,
                  length: r.all_scored_torrents?.length,
                  shouldShow: r.all_scored_torrents && r.all_scored_torrents.length > 1
                });
              }

              const hasMultipleTorrents = status === 'found' && r.all_scored_torrents && r.all_scored_torrents.length > 1;
              const torrentTitle = r.selected_torrent?.title;

              // Check if this episode is covered by a season pack
              const isCoveredBySeasonPack = r.request_info?.type === 'episode' && operation.tvGroupings &&
                Object.values(operation.tvGroupings).some(grouping => {
                  const selectedMode = grouping.selectedMode || grouping.searchMode;
                  const isInGrouping = grouping.episodes.some(ep => ep.id === requestId);
                  const isSeasonPackMode = selectedMode === 'season_pack';

                  if (isInGrouping) {
                    console.log('[SeasonPackCheck]', {
                      title: r.request_info?.title,
                      requestId,
                      grouping: `${grouping.show_name} S${grouping.season}`,
                      searchMode: grouping.searchMode,
                      selectedMode: grouping.selectedMode,
                      effectiveMode: selectedMode,
                      isSeasonPackMode,
                      willShow: isSeasonPackMode && isInGrouping
                    });
                  }

                  return isSeasonPackMode && isInGrouping;
                });

              const transferStatus = requestTransferStatus.get(requestId);
              const isExpanded = expandedRows.has(requestId);

              return (
                <React.Fragment key={requestKey}>
                <tr
                  ref={!isExpanded ? desktopVirtualizer.measureElement : undefined}
                  data-index={virtualItem.index}
                  className={`${isCoveredBySeasonPack ? 'opacity-50' : 'hover:bg-gray-800/50'} ${hasMultipleTorrents && !isCoveredBySeasonPack ? 'cursor-pointer' : ''}`}
                  onClick={() => !isCoveredBySeasonPack && hasMultipleTorrents && onOpenTorrentSelector(requestId)}
                  title={isCoveredBySeasonPack ? 'This episode will be downloaded as part of a season pack' : (torrentTitle || undefined)}
                >
                  <td className="px-4 py-3 text-center">
                    {status === 'found' && !isCoveredBySeasonPack ? (
                      <input
                        type="checkbox"
                        checked={!excludedRequests.has(requestId)}
                        onChange={(e) => {
                          e.stopPropagation();
                          toggleRequestExclusion(requestId);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="w-4 h-4 rounded border-gray-600 text-plex-orange focus:ring-plex-orange focus:ring-offset-gray-900 cursor-pointer"
                        title={excludedRequests.has(requestId) ? "Click to include in download" : "Click to exclude from download"}
                      />
                    ) : (
                      <span className="text-gray-700">-</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-white">
                    {r.request_info?.title || 'Unknown'}
                    {r.request_info?.year && (
                      <span className="text-gray-400 ml-2">({r.request_info.year})</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm">
                    {(() => {
                      // Show transfer status if available
                      if (transferStatus) {
                        if (transferStatus.status === 'queued') {
                          return (
                            <div className="flex items-center gap-2">
                              <span className="text-blue-400">⏳ Queued</span>
                            </div>
                          );
                        } else if (transferStatus.status === 'transferring') {
                          return (
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="text-orange-400">📤 Transferring</span>
                                <span className="text-xs text-gray-400">{transferStatus.progress}%</span>
                              </div>
                              <div className="w-32 bg-gray-700 rounded-full h-1.5">
                                <div
                                  className="bg-orange-500 h-1.5 rounded-full transition-all duration-300"
                                  style={{ width: `${Math.min(transferStatus.progress, 100)}%` }}
                                ></div>
                              </div>
                            </div>
                          );
                        } else if (transferStatus.status === 'completed') {
                          return <span className="text-green-400">✅ Transferred</span>;
                        } else if (transferStatus.status === 'error') {
                          return <span className="text-red-400">❌ Transfer Failed</span>;
                        }
                      }

                      // Default search status display
                      if (isCoveredBySeasonPack) {
                        return (
                          <span className="text-purple-400 font-medium flex items-center gap-1.5">
                            <svg xmlns="http://www.w3.org/2000/svg" height="16px" viewBox="0 -960 960 960" width="16px" fill="currentColor" className="inline-block">
                              <path d="M440-183v-274L200-596v274l240 139Zm80 0 240-139v-274L520-457v274Zm-80 92L160-252q-19-11-29.5-29T120-321v-318q0-22 10.5-40t29.5-29l280-161q19-11 40-11t40 11l280 161q19 11 29.5 29t10.5 40v318q0 22-10.5 40T800-252L520-91q-19 11-40 11t-40-11Zm200-528 77-44-237-137-78 45 238 136Zm-160 93 78-45-237-137-78 45 237 137Z"/>
                            </svg>
                            Via Season Pack
                          </span>
                        );
                      } else if (status === 'pending') {
                        return <span className="text-gray-400">⏳ Pending...</span>;
                      } else if (status === 'found') {
                        return (
                          <span className="text-green-400 flex items-center gap-1.5">
                            <svg xmlns="http://www.w3.org/2000/svg" height="16px" viewBox="0 -960 960 960" width="16px" fill="currentColor" className="inline-block">
                              <path d="m438-426 198-198-57-57-141 141-56-56-57 57 113 113Zm42 240q122-112 181-203.5T720-552q0-109-69.5-178.5T480-800q-101 0-170.5 69.5T240-552q0 71 59 162.5T480-186Zm0 106Q319-217 239.5-334.5T160-552q0-150 96.5-239T480-880q127 0 223.5 89T800-552q0 100-79.5 217.5T480-80Zm0-480Z"/>
                            </svg>
                            Found
                          </span>
                        );
                      } else if (status === 'filtered') {
                        return (
                          <span className="text-orange-400 flex items-center gap-1.5">
                            <svg xmlns="http://www.w3.org/2000/svg" height="16px" viewBox="0 -960 960 960" width="16px" fill="currentColor" className="inline-block">
                              <path d="M440-160q-17 0-28.5-11.5T400-200v-240L168-736q-15-20-4.5-42t36.5-22h560q26 0 36.5 22t-4.5 42L560-440v240q0 17-11.5 28.5T520-160h-80Zm40-308 198-252H282l198 252Zm0 0Z"/>
                            </svg>
                            Filtered
                          </span>
                        );
                      } else if (status === 'no_results') {
                        return <span className="text-yellow-400">⚠ No results</span>;
                      } else if (status === 'error') {
                        return <span className="text-red-400">✗ Error</span>;
                      } else {
                        return <span className="text-blue-400">🔍 Searching...</span>;
                      }
                    })()}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-300">
                    {r.selected_torrent?.quality || 'N/A'}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-300">
                    {r.selected_torrent?.size
                      ? formatBytes(r.selected_torrent.size)
                      : 'N/A'}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-300">
                    {r.selected_torrent?.seeders || 'N/A'}
                  </td>
                  <td className="px-4 py-3 text-sm">
                    {r.selected_torrent?.score ? (
                      <div className="flex items-center gap-2">
                        {/* Total Score */}
                        <span
                          className={`font-semibold ${
                            r.selected_torrent.score.total >= 80
                              ? 'text-green-400'
                              : r.selected_torrent.score.total >= 60
                              ? 'text-yellow-400'
                              : 'text-orange-400'
                          }`}
                        >
                          {r.selected_torrent.score.total}
                        </span>

                        {/* Breakdown Bars */}
                        {(r.selected_torrent.score as TorrentScore).breakdown && (
                          <div className="flex items-center gap-1" title={`Quality: ${(r.selected_torrent.score as TorrentScore).breakdown.quality}, Encode: ${(r.selected_torrent.score as TorrentScore).breakdown.encode}, Seeders: ${(r.selected_torrent.score as TorrentScore).breakdown.seeders}, Size: ${(r.selected_torrent.score as TorrentScore).breakdown.size}, Source: ${(r.selected_torrent.score as TorrentScore).breakdown.source}`}>
                            <div className="w-5 h-2 bg-gray-700 rounded-sm overflow-hidden">
                              <div
                                className="h-full bg-purple-500"
                                style={{ width: `${(r.selected_torrent.score as TorrentScore).breakdown.quality}%` }}
                              ></div>
                            </div>
                            <div className="w-5 h-2 bg-gray-700 rounded-sm overflow-hidden">
                              <div
                                className="h-full bg-orange-500"
                                style={{ width: `${(r.selected_torrent.score as TorrentScore).breakdown.encode}%` }}
                              ></div>
                            </div>
                            <div className="w-5 h-2 bg-gray-700 rounded-sm overflow-hidden">
                              <div
                                className="h-full bg-green-500"
                                style={{ width: `${(r.selected_torrent.score as TorrentScore).breakdown.seeders}%` }}
                              ></div>
                            </div>
                            <div className="w-5 h-2 bg-gray-700 rounded-sm overflow-hidden">
                              <div
                                className="h-full bg-blue-500"
                                style={{ width: `${(r.selected_torrent.score as TorrentScore).breakdown.size}%` }}
                              ></div>
                            </div>
                            <div className="w-5 h-2 bg-gray-700 rounded-sm overflow-hidden">
                              <div
                                className="h-full bg-yellow-500"
                                style={{ width: `${(r.selected_torrent.score as TorrentScore).breakdown.source}%` }}
                              ></div>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      'N/A'
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-center">
                    {status === 'found' && r.all_scored_torrents ? (
                      <span className="text-gray-400">
                        {r.all_scored_torrents.length}
                      </span>
                    ) : (
                      <span className="text-gray-600">-</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-center">
                    <div className="flex items-center justify-center gap-2">
                      {detailedLogs && (
                        <>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleRow(requestId);
                            }}
                            className="px-2 py-1 text-gray-400 hover:text-white transition-colors"
                            title={isExpanded ? "Collapse details" : "Expand details"}
                          >
                            <svg
                              className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                            </svg>
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenLogModal(requestId, r.request_info?.title || 'Unknown', detailedLogs);
                            }}
                            className={`px-3 py-1 text-xs text-white rounded transition-colors ${
                              r.error || detailedLogs.filtering?.error
                                ? 'bg-red-600 hover:bg-red-700'
                                : 'bg-blue-600 hover:bg-blue-700'
                            }`}
                            title={r.error || detailedLogs.filtering?.error ? 'View error details' : 'View detailed logs in modal'}
                          >
                            {r.error || detailedLogs.filtering?.error ? 'Error' : 'Logs'}
                          </button>
                        </>
                      )}
                      {!detailedLogs && (
                        <span className="text-gray-600 text-xs">No logs</span>
                      )}
                    </div>
                  </td>
                </tr>
                {/* Expanded row details */}
                {isExpanded && detailedLogs && (
                  <tr
                    ref={desktopVirtualizer.measureElement}
                    data-index={virtualItem.index}
                    className="bg-gray-900/50"
                  >
                    <td colSpan={9} className="px-4 py-6">
                      <div className="space-y-6 max-w-6xl mx-auto">
                        {/* Filtering Details */}
                        {detailedLogs.filtering && detailedLogs.filtering.filteringStats ? (
                          <div className="space-y-4">
                            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                              <svg className="w-5 h-5 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
                              </svg>
                              Filtering Pipeline
                            </h4>

                            {/* Show error if present */}
                            {detailedLogs.filtering!.error && (
                              <div className="bg-red-900/20 border border-red-600/30 rounded-lg p-4">
                                <div className="flex items-start gap-2">
                                  <svg className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                  </svg>
                                  <div>
                                    <p className="text-sm font-medium text-red-300">Search Error</p>
                                    <p className="text-sm text-red-200 mt-1">{detailedLogs.filtering!.error}</p>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Filtering Funnel */}
                            <FilteringFunnel
                              stats={detailedLogs.filtering!.filteringStats}
                            />

                            {/* Excluded Terms Summary */}
                            {detailedLogs.filtering?.filteringDecisions && (() => {
                              // Calculate which excluded terms matched and how many times
                              const termCounts: Record<string, number> = {};
                              detailedLogs.filtering!.filteringDecisions.forEach(d => {
                                if (!d.filters?.excludedTerms?.passed && d.filters?.excludedTerms?.matchedTerm) {
                                  const term = d.filters.excludedTerms.matchedTerm;
                                  termCounts[term] = (termCounts[term] || 0) + 1;
                                }
                              });
                              const sortedTerms = Object.entries(termCounts).sort((a, b) => b[1] - a[1]);

                              if (sortedTerms.length === 0) return null;

                              return (
                                <div className="bg-orange-900/20 border border-orange-600/30 rounded-lg p-3 mt-3">
                                  <h5 className="text-xs font-medium text-orange-300 mb-2">Excluded Terms Matched</h5>
                                  <div className="flex flex-wrap gap-2">
                                    {sortedTerms.map(([term, count]) => (
                                      <span
                                        key={term}
                                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-red-900/50 border border-red-600/50 text-xs"
                                      >
                                        <span className="font-mono text-red-300">{term}</span>
                                        <span className="text-red-400/70">×{count}</span>
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              );
                            })()}

                            {/* Per-torrent filter decisions */}
                            {detailedLogs.filtering?.filteringDecisions &&
                             detailedLogs.filtering!.filteringDecisions.length > 0 && (
                              <div className="space-y-3 mt-4">
                                <h5 className="text-sm font-medium text-gray-300">Individual Torrent Decisions</h5>
                                <div className="space-y-2 max-h-96 overflow-y-auto">
                                  {detailedLogs.filtering!.filteringDecisions.slice(0, 10).map((decision, idx) => (
                                    <div
                                      key={idx}
                                      className={`rounded-lg border p-3 text-xs ${
                                        decision.passed
                                          ? 'bg-green-900/10 border-green-600/30'
                                          : 'bg-red-900/10 border-red-600/30'
                                      }`}
                                    >
                                      <div className="flex items-start justify-between mb-2">
                                        <div className="flex-1 min-w-0">
                                          <div className="flex items-center space-x-2 mb-1">
                                            <span className={`font-medium ${decision.passed ? 'text-green-300' : 'text-red-300'}`}>
                                              {decision.passed ? '✓ PASSED' : '✗ FILTERED'}
                                            </span>
                                            <span className="text-gray-500">•</span>
                                            <span className="text-gray-400">{decision.tracker}</span>
                                          </div>
                                          <p className="text-white font-medium truncate" title={decision.torrentTitle}>
                                            {decision.torrentTitle}
                                          </p>
                                        </div>
                                      </div>
                                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
                                        <div className={decision.filters?.seeders?.passed ? 'text-green-400' : 'text-red-400'}>
                                          {decision.filters?.seeders?.passed ? '✓' : '✗'} Seeders: {decision.filters?.seeders?.actual ?? '?'}/{decision.filters?.seeders?.minimum ?? '?'}
                                        </div>
                                        <div className={decision.filters?.contentMatch?.passed ? 'text-green-400' : 'text-red-400'}>
                                          {decision.filters?.contentMatch?.passed ? '✓' : '✗'} Content
                                          {!decision.filters?.contentMatch?.passed && (
                                            <span className="ml-1 text-red-300">
                                              ({decision.filters?.contentMatch?.matchResult?.rejectionReason || decision.filters?.contentMatch?.reason || 'No match'})
                                            </span>
                                          )}
                                        </div>
                                        <div className={decision.filters?.excludedTerms?.passed ? 'text-green-400' : 'text-red-400'}>
                                          {decision.filters?.excludedTerms?.passed ? '✓' : '✗'} Terms
                                          {decision.filters?.excludedTerms?.matchedTerm && (
                                            <span className="ml-1 font-mono bg-red-900/50 px-1 rounded text-red-300">
                                              {decision.filters.excludedTerms.matchedTerm}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                  {detailedLogs.filtering!.filteringDecisions.length > 10 && (
                                    <p className="text-xs text-gray-400 text-center py-2">
                                      Showing 10 of {detailedLogs.filtering!.filteringDecisions.length} torrents. View full logs for all details.
                                    </p>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-4">
                            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                              <svg className="w-5 h-5 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
                              </svg>
                              Filtering Pipeline
                            </h4>
                            <div className="bg-yellow-900/20 border border-yellow-600/30 rounded-lg p-4">
                              <p className="text-sm text-yellow-300">
                                No filtering data available for this request.
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Scoring Details */}
                        {detailedLogs.scoring && detailedLogs.scoring.scoredTorrents && detailedLogs.scoring.scoredTorrents.length > 0 ? (
                          <div className="space-y-4 border-t border-gray-700 pt-6">
                            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                              <svg className="w-5 h-5 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                              </svg>
                              Torrent Scoring
                            </h4>

                            {/* Show selected torrent scoring first */}
                            {detailedLogs.scoring!.selectedIndex !== null &&
                             detailedLogs.scoring!.scoredTorrents[detailedLogs.scoring!.selectedIndex!] &&
                             detailedLogs.scoring!.scoredTorrents[detailedLogs.scoring!.selectedIndex!].torrent && (
                              <div className="bg-green-900/20 border border-green-600/50 rounded-lg p-4">
                                <div className="mb-3 flex items-center text-sm text-green-300 font-medium">
                                  <svg className="w-4 h-4 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                  </svg>
                                  Selected Torrent
                                </div>
                                <ScoringBreakdown
                                  score={detailedLogs.scoring!.scoredTorrents[detailedLogs.scoring!.selectedIndex!].score}
                                  torrentTitle={detailedLogs.scoring!.scoredTorrents[detailedLogs.scoring!.selectedIndex!].torrent.title}
                                />
                              </div>
                            )}

                            {/* Show other scored torrents */}
                            {detailedLogs.scoring!.scoredTorrents.length > 1 && (
                              <div className="space-y-3 max-h-96 overflow-y-auto">
                                <h5 className="text-sm font-medium text-gray-300">Other Torrents</h5>
                                {detailedLogs.scoring!.scoredTorrents
                                  .map((item, idx) => ({ item, idx }))
                                  .filter(({ idx }) => idx !== detailedLogs.scoring!.selectedIndex)
                                  .filter(({ item }) => item && item.torrent && item.torrent.title)
                                  .slice(0, 5)
                                  .map(({ item, idx }) => (
                                    <div key={idx} className="bg-gray-800/50 border border-gray-700 rounded-lg p-4">
                                      <ScoringBreakdown
                                        score={item.score}
                                        torrentTitle={item.torrent.title}
                                      />
                                    </div>
                                  ))
                                }
                                {detailedLogs.scoring!.scoredTorrents.length > 6 && (
                                  <p className="text-xs text-gray-400 text-center py-2">
                                    Showing 6 of {detailedLogs.scoring!.scoredTorrents.length} torrents. View full logs for all details.
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-4 border-t border-gray-700 pt-6">
                            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                              <svg className="w-5 h-5 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                              </svg>
                              Torrent Scoring
                            </h4>
                            <div className="bg-yellow-900/20 border border-yellow-600/30 rounded-lg p-4">
                              <p className="text-sm text-yellow-300">
                                No torrents were found that passed the filtering stage, so no scoring was performed.
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                </React.Fragment>
              );
            })}
            {desktopVirtualizer.getVirtualItems().length > 0 && (
              <tr>
                <td
                  colSpan={9}
                  style={{
                    height: `${desktopVirtualizer.getTotalSize() - (desktopVirtualizer.getVirtualItems()[desktopVirtualizer.getVirtualItems().length - 1].end)}px`,
                    padding: 0,
                    border: 'none'
                  }}
                />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      )}
    </Card>
  );
};
