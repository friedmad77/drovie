import React from 'react';
import type { BulkOperation, BulkSearchResult, TVShowGrouping } from '../../../../shared/utils/apiTypes';
import { Card } from '../../../../shared/components/ui/Card';
import { Button } from '../../../../shared/components/ui/Button';
import type { SearchProgress, TransferProgress } from '../../hooks';
import { formatBytes, StatusBadge } from './bulkSearchHelpers';
import { useViewportDetection } from '../../../../shared/hooks/useViewportDetection';

interface BulkSearchHeaderProps {
  operation: BulkOperation;
  searchProgress: SearchProgress | null;
  transferProgress: TransferProgress | null;
  executing: boolean;
  excludedRequests: Set<number>;
  excludedGroupings: Set<string>;
  onExecuteTransfers: () => void;
  onResetOperation: () => void;
}

/**
 * Header component for bulk search operation
 *
 * Displays:
 * - Operation ID and status badge
 * - Search progress bar (during search phase)
 * - Transfer progress bar (during transfer phase)
 * - Summary statistics table
 * - Storage warnings
 * - Action buttons (Execute Transfers, Start New Search)
 */
export const BulkSearchHeader: React.FC<BulkSearchHeaderProps> = ({
  operation,
  searchProgress,
  transferProgress,
  executing,
  excludedRequests,
  excludedGroupings,
  onExecuteTransfers,
  onResetOperation,
}) => {
  const { isMobile, isTablet } = useViewportDetection();
  const useCompactLayout = isMobile || isTablet;

  return (
    <Card className="p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-xl font-semibold text-white">
            Operation: {operation.id.substring(0, 8)}...
          </h2>
          <p className="text-gray-400 text-sm">
            Created: {new Date(operation.createdAt).toLocaleString()}
          </p>
        </div>
        <StatusBadge status={operation.status} />
      </div>

      {/* Search Progress Bar */}
      {searchProgress && (
        <div className="mb-4 p-4 bg-blue-900/20 border border-blue-500/30 rounded animate-pulse">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-blue-300 font-medium flex items-center gap-2">
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              {searchProgress.current}
            </span>
            <span className="text-sm text-blue-300 font-mono">{searchProgress.completed} / {searchProgress.total}</span>
          </div>
          <div className="w-full bg-gray-700 rounded-full h-2 mb-2 overflow-hidden">
            <div
              className="bg-blue-500 h-2 rounded-full transition-all duration-300 relative"
              style={{ width: `${Math.min((searchProgress.completed / searchProgress.total) * 100, 100)}%` }}
            >
              <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-shimmer"></div>
            </div>
          </div>
        </div>
      )}

      {/* Transfer Progress Bar */}
      {transferProgress && (operation.status === 'executing' || operation.status === 'transferring') && (
        <div className="mb-4 p-4 bg-green-900/20 border border-green-500/30 rounded">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-green-300 font-medium">📤 Sending to Put.io...</span>
            <span className="text-sm text-green-300">{transferProgress.completed} / {transferProgress.total}</span>
          </div>
          <div className="w-full bg-gray-700 rounded-full h-2 mb-2">
            <div
              className="bg-green-500 h-2 rounded-full transition-all duration-300"
              style={{ width: `${Math.min((transferProgress.completed / transferProgress.total) * 100, 100)}%` }}
            ></div>
          </div>
          <p className="text-xs text-gray-400">Currently: {transferProgress.current}</p>
        </div>
      )}

      {/* Summary Table / Mobile Summary Line */}
      <div className="mb-6">
        {(() => {
          // Calculate metrics for both mobile summary and desktop table
          // Helper to get effective execution mode
          const getEffectiveMode = (grouping: TVShowGrouping) =>
            grouping.selectedMode ?? grouping.searchMode;

          // Calculate metrics by type
          // Note: Results use request_info.type, not content_type
          const allResults = Object.values(operation.results);
          const movieResults = allResults.filter((r: BulkSearchResult) => r.request_info?.type === 'movie');
          const tvEpisodeResults = allResults.filter((r: BulkSearchResult) => r.request_info?.type === 'episode');

          // Count episodes that are part of season pack groupings (only when mode is season_pack)
          const tvEpisodeIdsInSeasonPacks = new Set<number>();
          if (operation.tvGroupings) {
            Object.values(operation.tvGroupings).forEach(g => {
              const effectiveMode = getEffectiveMode(g);
              if (g.allEpisodesAired && effectiveMode === 'season_pack' && g.seasonPackResult?.selected) {
                g.episodes.forEach(ep => tvEpisodeIdsInSeasonPacks.add(ep.id));
              }
            });
          }

          // Count TV season packs (groupings actively using season_pack mode)
          const tvSeasonPackGroupings = operation.tvGroupings
            ? Object.values(operation.tvGroupings).filter(g => {
                const effectiveMode = getEffectiveMode(g);
                return g.allEpisodesAired && effectiveMode === 'season_pack' && g.seasonPackResult?.selected;
              })
            : [];
          const tvSeasonPackCount = tvSeasonPackGroupings.length;

          const movieRequests = movieResults.length;
          const movieProcessed = movieResults.filter(r => r.torrents_found !== undefined).length;
          const movieFoundTorrents = movieResults.filter(r => r.selected_torrent).length;
          const movieSelectedTorrents = movieResults.filter(r => r.selected_torrent || r.all_scored_torrents?.[0]).length;
          const movieTotalSize = movieResults.reduce((sum, r) => sum + (r.selected_torrent?.size || 0), 0);

          // TV Requests: All episode results
          const tvRequests = tvEpisodeResults.length;
          const tvProcessed = tvEpisodeResults.filter((r: BulkSearchResult) => r.torrents_found !== undefined).length;

          // Build a map of request_id -> episode result for lookups
          const episodeResultsById = new Map<number, BulkSearchResult>();
          Object.entries(operation.results).forEach(([key, r]: [string, BulkSearchResult]) => {
            if (r.request_info?.type === 'episode') {
              const requestId = parseInt(key.replace('request_', ''));
              episodeResultsById.set(requestId, r);
            }
          });

          // For TV "Found Torrents", "Selected Torrents", and size: Count based on execution mode
          let tvFoundTorrents = 0;
          let tvSelectedTorrents = 0;
          let tvTotalSize = 0;

          if (operation.tvGroupings) {
            Object.values(operation.tvGroupings).forEach(g => {
              const effectiveMode = getEffectiveMode(g);

              if (effectiveMode === 'season_pack' && g.seasonPackResult?.torrents) {
                // Season pack mode: count the season pack torrents found
                tvFoundTorrents += g.seasonPackResult.torrents.length;
                // Count this as 1 selected season pack
                if (g.seasonPackResult.selected) {
                  tvSelectedTorrents += 1;
                }
                // Add season pack size
                tvTotalSize += g.seasonPackResult.selected?.size || 0;
              } else {
                // Individual mode: use individual episode results
                g.episodes.forEach(ep => {
                  const episodeResult = episodeResultsById.get(ep.id);
                  if (episodeResult) {
                    // Count torrents found for this episode
                    const torrentsFound = episodeResult.all_scored_torrents?.length || 0;
                    if (torrentsFound > 0) {
                      tvFoundTorrents += torrentsFound;
                    }
                    // Count selected torrent for this episode
                    const selectedTorrent = episodeResult.selected_torrent || episodeResult.all_scored_torrents?.[0];
                    if (selectedTorrent) {
                      tvSelectedTorrents += 1;
                    }
                    // Add selected torrent size
                    tvTotalSize += selectedTorrent?.size || 0;
                  }
                });
              }
            });
          }

          const grandTotalRequests = operation.totalRequests;
          const grandTotalProcessed = operation.processedRequests;
          const grandTotalFound = movieFoundTorrents + tvFoundTorrents;
          const grandTotalSelected = movieSelectedTorrents + tvSelectedTorrents;
          const grandTotalSize = movieTotalSize + tvTotalSize;

          // Mobile: Single summary line
          if (useCompactLayout) {
            return (
              <div className="bg-gray-800/50 border border-gray-700 rounded-lg p-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  <span className="text-gray-400">
                    <span className="text-white font-medium">{grandTotalProcessed}</span>/{grandTotalRequests} processed
                  </span>
                  <span className="text-gray-600">•</span>
                  <span className="text-gray-400">
                    <span className="text-green-400 font-medium">{grandTotalSelected}</span> selected
                  </span>
                  <span className="text-gray-600">•</span>
                  <span className="text-gray-400">
                    <span className="text-blue-400 font-medium">{formatBytes(grandTotalSize)}</span>
                  </span>
                  {movieRequests > 0 && tvRequests > 0 && (
                    <>
                      <span className="text-gray-600">•</span>
                      <span className="text-gray-500 text-xs">
                        🎬 {movieRequests} + 📺 {tvRequests}
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          }

          // Desktop: Full table
          return (
            <div className="overflow-x-auto">
              <table className="w-full border border-gray-700 rounded-lg">
                <thead className="bg-gray-800/50">
                  <tr>
                    <th className="px-4 py-3 text-left text-sm font-medium text-gray-400 border-b border-gray-700">Type</th>
                    <th className="px-4 py-3 text-center text-sm font-medium text-gray-400 border-b border-gray-700"># Requests</th>
                    <th className="px-4 py-3 text-center text-sm font-medium text-gray-400 border-b border-gray-700"># Processed</th>
                    <th className="px-4 py-3 text-center text-sm font-medium text-gray-400 border-b border-gray-700"># Found Torrents</th>
                    <th className="px-4 py-3 text-center text-sm font-medium text-gray-400 border-b border-gray-700"># Selected Torrents</th>
                    <th className="px-4 py-3 text-right text-sm font-medium text-gray-400 border-b border-gray-700">Total Size</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-gray-700">
                    <td className="px-4 py-3 text-sm text-white">🎬 Movies</td>
                    <td className="px-4 py-3 text-center text-sm text-white">{movieRequests}</td>
                    <td className="px-4 py-3 text-center text-sm text-white">{movieProcessed}</td>
                    <td className="px-4 py-3 text-center text-sm text-white">{movieFoundTorrents}</td>
                    <td className="px-4 py-3 text-center text-sm text-white">{movieSelectedTorrents}</td>
                    <td className="px-4 py-3 text-right text-sm text-white">{formatBytes(movieTotalSize)}</td>
                  </tr>
                  <tr className="border-b border-gray-700">
                    <td className="px-4 py-3 text-sm text-white">📺 TV Shows</td>
                    <td className="px-4 py-3 text-center text-sm text-white">{tvRequests}</td>
                    <td className="px-4 py-3 text-center text-sm text-white">{tvProcessed}</td>
                    <td className="px-4 py-3 text-center text-sm text-white">
                      {tvSeasonPackCount > 0 ? (
                        <span className="text-purple-400">
                          {tvFoundTorrents} {tvFoundTorrents === 1 ? 'pack' : 'packs'}
                        </span>
                      ) : (
                        tvFoundTorrents
                      )}
                    </td>
                    <td className="px-4 py-3 text-center text-sm text-white">
                      {tvSeasonPackCount > 0 ? (
                        <span className="text-purple-400">
                          {tvSeasonPackCount} {tvSeasonPackCount === 1 ? 'pack' : 'packs'}
                        </span>
                      ) : (
                        tvSelectedTorrents
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-sm text-white">{formatBytes(tvTotalSize)}</td>
                  </tr>
                  <tr className="bg-gray-800/70 font-semibold">
                    <td className="px-4 py-3 text-sm text-white">📊 Grand Total</td>
                    <td className="px-4 py-3 text-center text-sm text-white">{grandTotalRequests}</td>
                    <td className="px-4 py-3 text-center text-sm text-white">{grandTotalProcessed}</td>
                    <td className="px-4 py-3 text-center text-sm text-white">{grandTotalFound}</td>
                    <td className="px-4 py-3 text-center text-sm text-white">{grandTotalSelected}</td>
                    <td className="px-4 py-3 text-right text-sm text-white">{formatBytes(grandTotalSize)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })()}

        {/* Duplicates Warning */}
        {operation.stats?.duplicateCount !== undefined && operation.stats.duplicateCount > 0 && (
          <div className="mt-4 p-3 bg-yellow-900/30 border border-yellow-500/50 rounded-lg">
            <div className="flex items-center gap-2">
              <span className="text-yellow-400 text-lg">⚠️</span>
              <span className="text-yellow-300 text-sm font-medium">
                {operation.stats.duplicateCount} duplicate{operation.stats.duplicateCount !== 1 ? 's' : ''} detected (already downloaded)
              </span>
            </div>
          </div>
        )}

        {/* Excluded Requests Info */}
        {(excludedRequests.size > 0 || excludedGroupings.size > 0) && (
          <div className="mt-4 p-3 bg-blue-900/30 border border-blue-500/50 rounded-lg">
            <div className="flex items-center gap-2">
              <span className="text-blue-400 text-lg">ℹ️</span>
              <span className="text-blue-300 text-sm font-medium">
                {(() => {
                  const parts = [];
                  if (excludedRequests.size > 0) {
                    parts.push(`${excludedRequests.size} individual torrent${excludedRequests.size !== 1 ? 's' : ''}`);
                  }
                  if (excludedGroupings.size > 0) {
                    parts.push(`${excludedGroupings.size} season pack${excludedGroupings.size !== 1 ? 's' : ''}`);
                  }
                  return `${parts.join(' and ')} excluded from download (unchecked)`;
                })()}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Storage Usage Warning */}
      {operation.stats?.totalSizeBytes && operation.status === 'review' && (
        <>
          {operation.stats.totalSizeBytes > 500 * 1024 * 1024 * 1024 && ( // > 500GB
            <div className="mb-4 p-4 bg-red-900/30 border border-red-500/50 rounded-lg">
              <div className="flex items-start gap-3">
                <span className="text-2xl">⚠️</span>
                <div className="flex-1">
                  <p className="text-red-300 font-semibold mb-1">Extremely Large Download</p>
                  <p className="text-sm text-red-200">
                    Total size is <span className="font-bold">{formatBytes(operation.stats.totalSizeBytes)}</span>.
                    This is a very large amount of data. Please verify you have sufficient storage and bandwidth before proceeding.
                  </p>
                </div>
              </div>
            </div>
          )}
          {operation.stats.totalSizeBytes > 100 * 1024 * 1024 * 1024 && operation.stats.totalSizeBytes <= 500 * 1024 * 1024 * 1024 && ( // 100GB - 500GB
            <div className="mb-4 p-4 bg-yellow-900/30 border border-yellow-500/50 rounded-lg">
              <div className="flex items-start gap-3">
                <span className="text-2xl">⚠️</span>
                <div className="flex-1">
                  <p className="text-yellow-300 font-semibold mb-1">Large Download</p>
                  <p className="text-sm text-yellow-200">
                    Total size is <span className="font-bold">{formatBytes(operation.stats.totalSizeBytes)}</span>.
                    Ensure you have adequate storage space before starting the transfer.
                  </p>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {operation.status === 'review' && (() => {
        // Calculate transfer counts once for both disabled state and button text
        let individualTorrentsAvailable = 0;
        const episodeIdsInSeasonPacks = new Set<number>();

        // First, identify episodes covered by active season packs
        if (operation.tvGroupings) {
          Object.entries(operation.tvGroupings).forEach(([, grouping]) => {
            const effectiveMode = grouping.selectedMode ?? grouping.searchMode;
            if (effectiveMode === 'season_pack' && grouping.seasonPackResult?.selected) {
              grouping.episodes.forEach(ep => episodeIdsInSeasonPacks.add(ep.id));
            }
          });
        }

        // Count individual torrents (excluding those in season packs)
        Object.entries(operation.results).forEach(([requestKey, result]) => {
          if (!requestKey.startsWith('request_')) return;
          const r = result as { selected_torrent?: { downloadUrl?: string } };
          if (r.selected_torrent?.downloadUrl) {
            const requestId = parseInt(requestKey.replace('request_', ''));
            if (!episodeIdsInSeasonPacks.has(requestId)) {
              individualTorrentsAvailable++;
            }
          }
        });

        // Count active season packs
        let seasonPacksAvailable = 0;
        if (operation.tvGroupings) {
          Object.entries(operation.tvGroupings).forEach(([, grouping]) => {
            const effectiveMode = grouping.selectedMode ?? grouping.searchMode;
            if (effectiveMode === 'season_pack' && grouping.seasonPackResult?.selected) {
              seasonPacksAvailable++;
            }
          });
        }

        const totalAvailable = individualTorrentsAvailable + seasonPacksAvailable;
        const individualExcluded = excludedRequests.size;
        const seasonPacksExcluded = excludedGroupings.size;
        const totalExcluded = individualExcluded + seasonPacksExcluded;
        const willTransfer = totalAvailable - totalExcluded;

        const buttonText = totalAvailable === 0
          ? 'Execute Transfers'
          : `Execute Transfers (${willTransfer}/${totalAvailable})`;

        const isDisabled = executing || willTransfer === 0;
        const tooltipText = willTransfer === 0
          ? (totalAvailable === 0 ? 'No torrents available to transfer' : 'All torrents excluded - uncheck some items to enable transfer')
          : undefined;

        return (
          <div className="flex gap-3">
            <Button
              onClick={onExecuteTransfers}
              disabled={isDisabled}
              className="bg-green-600 hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed"
              title={tooltipText}
            >
              {executing ? 'Sending to Put.io...' : buttonText}
            </Button>
            <Button
              onClick={onResetOperation}
              variant="secondary"
            >
              Start New Search
            </Button>
          </div>
        );
      })()}
    </Card>
  );
};
