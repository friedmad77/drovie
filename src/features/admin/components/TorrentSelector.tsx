import React, { useState, useMemo } from 'react';
import type { BulkSearchResult } from '../../../shared/utils/apiTypes';
import { apiClient } from '../../../shared/utils/apiClient';
import { useUI } from '../../../shared/contexts/UIContext';

type SortField = 'title' | 'quality' | 'source' | 'size' | 'seeders' | 'score';
type SortDirection = 'asc' | 'desc';

interface TorrentSelectorProps {
  operationId: string;
  requestId: number;
  result: BulkSearchResult;
  onSelectionChanged: () => void;
  isOpen: boolean;
  onClose: () => void;
}

export const TorrentSelector: React.FC<TorrentSelectorProps> = ({
  operationId,
  requestId,
  result,
  onSelectionChanged,
  isOpen,
  onClose
}) => {
  const { toast } = useUI();
  const [isChanging, setIsChanging] = useState(false);
  const [sortField, setSortField] = useState<SortField>('score');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const formatBytes = (bytes: number): string => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
  };

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-green-400';
    if (score >= 60) return 'text-yellow-400';
    return 'text-orange-400';
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      // Toggle direction if clicking the same field
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      // New field - default to descending for score/size/seeders, ascending for text
      setSortField(field);
      setSortDirection(field === 'score' || field === 'size' || field === 'seeders' ? 'desc' : 'asc');
    }
  };

  // Sort torrents based on current sort field and direction
  // MUST be before early return to satisfy React Hooks rules
  const sortedTorrents = useMemo(() => {
    if (!result.all_scored_torrents) return [];

    const torrentsWithIndex = result.all_scored_torrents.map((torrent, index) => ({
      ...torrent,
      originalIndex: index
    }));

    return [...torrentsWithIndex].sort((a, b) => {
      let aVal: number | string = 0;
      let bVal: number | string = 0;

      switch (sortField) {
        case 'title':
          aVal = a.title?.toLowerCase() || '';
          bVal = b.title?.toLowerCase() || '';
          break;
        case 'quality':
          aVal = a.quality?.toLowerCase() || '';
          bVal = b.quality?.toLowerCase() || '';
          break;
        case 'source':
          aVal = a.source?.toLowerCase() || '';
          bVal = b.source?.toLowerCase() || '';
          break;
        case 'size':
          aVal = a.size || 0;
          bVal = b.size || 0;
          break;
        case 'seeders':
          aVal = a.seeders || 0;
          bVal = b.seeders || 0;
          break;
        case 'score':
          aVal = a.score?.total || 0;
          bVal = b.score?.total || 0;
          break;
      }

      if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [result.all_scored_torrents, sortField, sortDirection]);

  const handleTorrentChange = async (torrentIndex: number) => {
    if (isChanging) return;

    // Get the torrent that will be selected
    const newTorrent = result.all_scored_torrents?.[torrentIndex];

    try {
      setIsChanging(true);
      await apiClient.updateBulkSelection(operationId, {
        requestId,
        torrentIndex
      });

      // Show success toast
      const quality = newTorrent?.quality || 'Unknown';
      const score = newTorrent?.score?.total || 0;
      toast.showToast(
        `Torrent changed to ${quality} (Score: ${score})`,
        'success',
        3000
      );

      // Notify parent to refresh data
      onSelectionChanged();
      onClose();
    } catch (error) {
      console.error('Failed to update torrent selection:', error);
      toast.showToast('Failed to update selection. Please try again.', 'error', 4000);
    } finally {
      setIsChanging(false);
    }
  };

  // Don't show selector if no torrents or only 1 torrent
  if (!result.all_scored_torrents || result.all_scored_torrents.length <= 1 || !isOpen) {
    return null;
  }

  const selectedIndex = result.selected_torrent?.index ?? 0;

  const SortIcon: React.FC<{ field: SortField }> = ({ field }) => {
    if (sortField !== field) {
      return <span className="text-gray-600">⇅</span>;
    }
    return sortDirection === 'asc' ?
      <span className="text-blue-400">↑</span> :
      <span className="text-blue-400">↓</span>;
  };

  return (
    <div>
      {isOpen && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-10 bg-black/50"
            onClick={onClose}
          />

          {/* Modal - centered on screen */}
          <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[95vw] max-w-[1400px] max-h-[85vh] bg-gray-900 border border-gray-700 rounded-lg shadow-xl z-20 flex flex-col">
            {/* Header */}
            <div className="p-3 bg-gray-800 border-b border-gray-700 flex-shrink-0 flex items-start justify-between">
              <div>
                <h4 className="text-sm font-medium text-white">Select Torrent</h4>
                <p className="text-xs text-gray-400 mt-1">
                  {result.all_scored_torrents.length} options found - click column headers to sort
                </p>
              </div>
              <button
                onClick={onClose}
                className="ml-4 text-gray-400 hover:text-white transition-colors"
                aria-label="Close modal"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Table Container */}
            <div className="overflow-auto flex-1">
              <table className="w-full text-xs">
                <thead className="bg-gray-800 sticky top-0 z-10">
                  <tr className="border-b border-gray-700">
                    <th className="text-left p-2 font-medium text-gray-300">
                      <button
                        onClick={() => handleSort('title')}
                        className="flex items-center gap-1 hover:text-white transition-colors"
                      >
                        Title <SortIcon field="title" />
                      </button>
                    </th>
                    <th className="text-left p-2 font-medium text-gray-300">
                      <button
                        onClick={() => handleSort('quality')}
                        className="flex items-center gap-1 hover:text-white transition-colors"
                      >
                        Quality <SortIcon field="quality" />
                      </button>
                    </th>
                    <th className="text-left p-2 font-medium text-gray-300">
                      <button
                        onClick={() => handleSort('source')}
                        className="flex items-center gap-1 hover:text-white transition-colors"
                      >
                        Source <SortIcon field="source" />
                      </button>
                    </th>
                    <th className="text-right p-2 font-medium text-gray-300">
                      <button
                        onClick={() => handleSort('size')}
                        className="flex items-center gap-1 ml-auto hover:text-white transition-colors"
                      >
                        Size <SortIcon field="size" />
                      </button>
                    </th>
                    <th className="text-right p-2 font-medium text-gray-300">
                      <button
                        onClick={() => handleSort('seeders')}
                        className="flex items-center gap-1 ml-auto hover:text-white transition-colors"
                      >
                        Seeders <SortIcon field="seeders" />
                      </button>
                    </th>
                    <th className="text-right p-2 font-medium text-gray-300">
                      <button
                        onClick={() => handleSort('score')}
                        className="flex items-center gap-1 ml-auto hover:text-white transition-colors"
                      >
                        Score <SortIcon field="score" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTorrents.map((torrent) => {
                    const isSelected = torrent.originalIndex === selectedIndex;
                    const score = torrent.score?.total || 0;

                    return (
                      <tr
                        key={torrent.originalIndex}
                        onClick={() => handleTorrentChange(torrent.originalIndex)}
                        className={`border-b border-gray-800 cursor-pointer hover:bg-gray-800/50 transition-colors ${
                          isSelected ? 'bg-blue-900/30 border-l-4 border-blue-500' : ''
                        } ${isChanging ? 'cursor-not-allowed opacity-50' : ''}`}
                      >
                        <td className="p-2 text-white font-mono max-w-md">
                          <div className="flex items-center gap-2">
                            {isSelected && <span className="text-blue-400 text-xs">✓</span>}
                            <span className="truncate">{torrent.title}</span>
                          </div>
                          {/* Warnings */}
                          {torrent.score?.warnings && torrent.score.warnings.length > 0 && (
                            <div className="mt-1 flex items-start gap-1">
                              <span className="text-yellow-400">⚠️</span>
                              <span className="text-yellow-300">{torrent.score.warnings.join(', ')}</span>
                            </div>
                          )}
                        </td>
                        <td className="p-2">
                          {torrent.quality && (
                            <span className="px-2 py-0.5 bg-purple-500/20 text-purple-300 rounded inline-block">
                              {torrent.quality}
                            </span>
                          )}
                        </td>
                        <td className="p-2">
                          {torrent.source && (
                            <span className="px-2 py-0.5 bg-gray-700 text-gray-300 rounded inline-block">
                              {torrent.source}
                            </span>
                          )}
                        </td>
                        <td className="p-2 text-right text-gray-400">
                          {formatBytes(torrent.size)}
                        </td>
                        <td className="p-2 text-right text-gray-400">
                          {torrent.seeders}
                        </td>
                        <td className="p-2 text-right">
                          <div className="flex flex-col items-end gap-1">
                            <span className={`font-bold ${getScoreColor(score)}`}>
                              {score}
                            </span>
                            {/* Score Breakdown */}
                            {torrent.score?.breakdown && (
                              <div className="text-[10px] text-gray-500">
                                Q:{torrent.score.breakdown.quality} E:{torrent.score.breakdown.encode} S:{torrent.score.breakdown.seeders} Sz:{torrent.score.breakdown.size} Src:{torrent.score.breakdown.source}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
