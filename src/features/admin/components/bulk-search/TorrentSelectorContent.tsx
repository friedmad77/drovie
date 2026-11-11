import React, { useState, useMemo } from 'react';
import type { BulkSearchResult } from '../../../../shared/utils/apiTypes';
import { apiClient } from '../../../../shared/utils/apiClient';
import { useUI } from '../../../../shared/contexts/UIContext';

type SortField = 'score' | 'quality' | 'size' | 'seeders';

interface TorrentSelectorContentProps {
  operationId: string;
  requestId: number;
  result: BulkSearchResult;
  onSelectionChanged: () => void;
  onClose: () => void;
}

/**
 * TorrentSelectorContent - Mobile-optimized torrent selection list
 *
 * This component renders a card-based list of available torrents
 * that can be selected for a given request. Designed to be rendered
 * inside the BulkSearchDrawer on mobile devices.
 *
 * Features:
 * - Card layout for each torrent option
 * - Sort controls at the top
 * - Touch-friendly selection
 * - Score and quality badges
 */
export const TorrentSelectorContent: React.FC<TorrentSelectorContentProps> = ({
  operationId,
  requestId,
  result,
  onSelectionChanged,
  onClose
}) => {
  const { toast } = useUI();
  const [isChanging, setIsChanging] = useState(false);
  const [sortField, setSortField] = useState<SortField>('score');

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

  // Sort torrents
  const sortedTorrents = useMemo(() => {
    if (!result.all_scored_torrents) return [];

    const torrentsWithIndex = result.all_scored_torrents.map((torrent, index) => ({
      ...torrent,
      originalIndex: index
    }));

    const qualityOrder: Record<string, number> = { '2160p': 4, '1080p': 3, '720p': 2, '480p': 1 };

    return [...torrentsWithIndex].sort((a, b) => {
      let aVal: number = 0;
      let bVal: number = 0;

      switch (sortField) {
        case 'score':
          aVal = a.score?.total || 0;
          bVal = b.score?.total || 0;
          break;
        case 'quality':
          aVal = qualityOrder[a.quality || ''] || 0;
          bVal = qualityOrder[b.quality || ''] || 0;
          break;
        case 'size':
          aVal = a.size || 0;
          bVal = b.size || 0;
          break;
        case 'seeders':
          aVal = a.seeders || 0;
          bVal = b.seeders || 0;
          break;
      }

      return bVal - aVal; // Descending
    });
  }, [result.all_scored_torrents, sortField]);

  const handleTorrentChange = async (torrentIndex: number) => {
    if (isChanging) return;

    const newTorrent = result.all_scored_torrents?.[torrentIndex];

    try {
      setIsChanging(true);
      await apiClient.updateBulkSelection(operationId, {
        requestId,
        torrentIndex
      });

      const quality = newTorrent?.quality || 'Unknown';
      const score = newTorrent?.score?.total || 0;
      toast.showToast(
        `Torrent changed to ${quality} (Score: ${score})`,
        'success',
        3000
      );

      onSelectionChanged();
      onClose();
    } catch (error) {
      console.error('Failed to update torrent selection:', error);
      toast.showToast('Failed to update selection. Please try again.', 'error', 4000);
    } finally {
      setIsChanging(false);
    }
  };

  if (!result.all_scored_torrents || result.all_scored_torrents.length === 0) {
    return (
      <div className="p-6 text-center text-gray-400">
        No torrents available for selection.
      </div>
    );
  }

  const selectedIndex = result.selected_torrent?.index ?? 0;

  return (
    <div className="flex flex-col h-full">
      {/* Sort Controls */}
      <div className="sticky top-0 bg-plex-dark/95 backdrop-blur-sm z-10 p-4 border-b border-white/10">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-gray-400">Sort by:</span>
          {(['score', 'quality', 'size', 'seeders'] as const).map((field) => (
            <button
              key={field}
              onClick={() => setSortField(field)}
              className={`px-3 py-1 text-xs rounded-full transition-colors ${
                sortField === field
                  ? 'bg-plex-orange text-black font-medium'
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
            >
              {field.charAt(0).toUpperCase() + field.slice(1)}
            </button>
          ))}
        </div>
        <p className="text-xs text-gray-500 mt-2">
          {result.all_scored_torrents.length} options available
        </p>
      </div>

      {/* Torrent List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {sortedTorrents.map((torrent) => {
          const isSelected = torrent.originalIndex === selectedIndex;
          const score = torrent.score?.total || 0;

          return (
            <button
              key={torrent.originalIndex}
              onClick={() => handleTorrentChange(torrent.originalIndex)}
              disabled={isChanging}
              className={`w-full text-left p-4 rounded-lg border transition-all ${
                isSelected
                  ? 'bg-blue-900/30 border-blue-500'
                  : 'bg-gray-800/50 border-gray-700 hover:border-gray-600'
              } ${isChanging ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              {/* Title & Selected Badge */}
              <div className="flex items-start gap-2 mb-2">
                {isSelected && (
                  <span className="text-blue-400 text-sm flex-shrink-0">✓</span>
                )}
                <p className="text-sm text-white font-medium line-clamp-2 flex-1">
                  {torrent.title}
                </p>
              </div>

              {/* Info Row */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {/* Quality Badge */}
                {torrent.quality && (
                  <span className="px-2 py-0.5 bg-purple-500/20 text-purple-300 rounded">
                    {torrent.quality}
                  </span>
                )}

                {/* Source Badge */}
                {torrent.source && (
                  <span className="px-2 py-0.5 bg-gray-700 text-gray-300 rounded">
                    {torrent.source}
                  </span>
                )}

                {/* Size */}
                <span className="text-gray-400">
                  {formatBytes(torrent.size)}
                </span>

                {/* Seeders */}
                <span className="text-gray-400">
                  {torrent.seeders} seeders
                </span>

                {/* Score */}
                <span className={`font-medium ${getScoreColor(score)}`}>
                  Score: {score}
                </span>
              </div>

              {/* Warnings */}
              {torrent.score?.warnings && torrent.score.warnings.length > 0 && (
                <div className="mt-2 flex items-start gap-1 text-xs text-yellow-300">
                  <span>⚠️</span>
                  <span>{torrent.score.warnings.join(', ')}</span>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default TorrentSelectorContent;
