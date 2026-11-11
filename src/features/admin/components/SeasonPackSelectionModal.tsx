import React, { useState } from 'react';
import type { TVShowGrouping, TorrentScore } from '../../../shared/utils/apiTypes';
import { useUI } from '../../../shared/contexts/UIContext';
import { DetailedLogContent } from './bulk-search/DetailedLogContent';
import { SeasonPackYearBadge } from './SeasonPackYearBadge';

interface SeasonPackSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  grouping: TVShowGrouping;
  groupingKey: string;
  onSelectTorrent: (groupingKey: string, torrentIndex: number) => Promise<void>;
}

type SortField = 'title' | 'quality' | 'size' | 'seeders' | 'score';
type SortDirection = 'asc' | 'desc';

const SeasonPackSelectionModal: React.FC<SeasonPackSelectionModalProps> = ({
  isOpen,
  onClose,
  grouping,
  groupingKey,
  onSelectTorrent
}) => {
  const { toast } = useUI();
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [sortField, setSortField] = useState<SortField>('score');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [viewMode, setViewMode] = useState<'select' | 'details'>('select');

  if (!isOpen) return null;

  const torrents = grouping.seasonPackResult?.torrents || [];
  const currentSelected = grouping.seasonPackResult?.selected;
  const detailedLogs = grouping.seasonPackResult?.detailedLogs;
  const filtering = detailedLogs?.filtering;
  const showYear = filtering?.showYear;
  const searchQueries = filtering?.searchQuery
    ? filtering.searchQuery.split(' | ').map(q => q.trim()).filter(Boolean)
    : [];
  const summaryParts: string[] = [];
  if (searchQueries.length > 0) {
    summaryParts.push(`Searched: ${searchQueries.map(q => `"${q}"`).join(', ')}`);
  }
  if (typeof showYear === 'number') summaryParts.push(`Show year ${showYear} (±1)`);
  if (filtering?.filteringStats) summaryParts.push(`${filtering.filteringStats.totalResults} results`);
  if (typeof filtering?.yearRejectedCount === 'number' && filtering.yearRejectedCount > 0) {
    summaryParts.push(`${filtering.yearRejectedCount} rejected for wrong year`);
  }
  if (filtering?.filteringStats) summaryParts.push(`${filtering.filteringStats.finalResults} kept`);

  const handleSelect = async (index: number) => {
    setIsSelecting(true);
    setSelectedIndex(index);
    try {
      await onSelectTorrent(groupingKey, index);

      // Show success toast with torrent details
      const selectedTorrent = torrents[index];
      const quality = selectedTorrent?.quality || 'Unknown';
      const score = selectedTorrent?.score?.total || 0;
      const episodeCount = grouping.episodes.length;

      toast.showToast(
        `Season pack changed to ${quality} (Score: ${score}) • ${episodeCount} episodes`,
        'success',
        3000
      );

      onClose();
    } catch (error) {
      console.error('Failed to select season pack:', error);
      toast.showToast('Failed to update season pack selection. Please try again.', 'error', 4000);
    } finally {
      setIsSelecting(false);
      setSelectedIndex(null);
    }
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      // Default to descending for numeric fields, ascending for text
      setSortDirection(field === 'size' || field === 'seeders' || field === 'score' ? 'desc' : 'asc');
    }
  };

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

  const getScoreBreakdown = (score: TorrentScore) => {
    return [
      { label: 'Quality', value: score.breakdown.quality, color: 'bg-purple-500' },
      { label: 'Encode', value: score.breakdown.encode, color: 'bg-orange-500' },
      { label: 'Seeders', value: score.breakdown.seeders, color: 'bg-green-500' },
      { label: 'Size', value: score.breakdown.size, color: 'bg-blue-500' },
      { label: 'Source', value: score.breakdown.source, color: 'bg-yellow-500' }
    ];
  };

  const getYearBonus = (score: TorrentScore) => {
    const bonus = score.bonuses?.yearMatch;
    return typeof bonus === 'number' && bonus > 0 ? bonus : null;
  };

  // Sort torrents
  const sortedTorrents = [...torrents].map((torrent, index) => ({ torrent, index })).sort((a, b) => {
    let aVal: number | string = 0;
    let bVal: number | string = 0;

    switch (sortField) {
      case 'title':
        aVal = a.torrent.title.toLowerCase();
        bVal = b.torrent.title.toLowerCase();
        break;
      case 'quality':
        aVal = a.torrent.quality || '';
        bVal = b.torrent.quality || '';
        break;
      case 'size':
        aVal = a.torrent.size || 0;
        bVal = b.torrent.size || 0;
        break;
      case 'seeders':
        aVal = a.torrent.seeders || 0;
        bVal = b.torrent.seeders || 0;
        break;
      case 'score':
        aVal = a.torrent.score.total || 0;
        bVal = b.torrent.score.total || 0;
        break;
    }

    if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
    if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-gray-900 rounded-lg shadow-2xl max-w-7xl w-full max-h-[90vh] overflow-hidden border border-purple-500/30">
        {/* Header */}
        <div className="bg-gradient-to-r from-purple-900/50 to-blue-900/50 px-6 py-4 border-b border-purple-500/30">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-xl font-bold text-white mb-1">
                📦 Select Season Pack
              </h2>
              <p className="text-sm text-gray-300">
                {grouping.show_name} - Season {grouping.season}
              </p>
              <p className="text-xs text-gray-400 mt-1">
                {torrents.length} season pack{torrents.length !== 1 ? 's' : ''} available • Choose the best one for download
              </p>
              {summaryParts.length > 0 && (
                <p className="text-xs text-gray-400 mt-1 break-words" data-testid="search-summary">
                  {summaryParts.join(' · ')}
                </p>
              )}
            </div>
            <button
              onClick={onClose}
              disabled={isSelecting}
              className="text-gray-400 hover:text-white transition-colors disabled:opacity-50"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* View Toggle: Select Pack vs Search Details */}
        {detailedLogs && (
          <div className="px-6 pt-4 flex gap-2">
            <button
              onClick={() => setViewMode('select')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                viewMode === 'select'
                  ? 'bg-purple-600 text-white'
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
            >
              Select Pack
            </button>
            <button
              onClick={() => setViewMode('details')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                viewMode === 'details'
                  ? 'bg-purple-600 text-white'
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
            >
              Search Details
            </button>
          </div>
        )}

        {/* Search Details View: filtering pipeline + scoring breakdown */}
        {viewMode === 'details' && detailedLogs && (
          <div className="overflow-y-auto max-h-[calc(90vh-160px)]">
            <DetailedLogContent
              logs={detailedLogs}
              requestTitle={`${grouping.show_name} - Season ${grouping.season} (Season Pack)`}
            />
          </div>
        )}

        {/* Scoring Legend */}
        {viewMode === 'select' && (
        <>
        <div className="px-6 pt-4 pb-2">
          <div className="p-3 bg-gray-800/50 border border-gray-700 rounded">
            <p className="text-xs text-gray-400 mb-2 font-medium">Score Breakdown Legend:</p>
            <div className="flex items-center gap-4 flex-wrap text-xs">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-purple-500"></div>
                <span className="text-gray-300">Quality ({torrents[0]?.score.weights.quality ?? '?'})</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-green-500"></div>
                <span className="text-gray-300">Seeders ({torrents[0]?.score.weights.seeders ?? '?'})</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-blue-500"></div>
                <span className="text-gray-300">Size ({torrents[0]?.score.weights.size ?? '?'})</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-yellow-500"></div>
                <span className="text-gray-300">Source ({torrents[0]?.score.weights.source ?? '?'})</span>
              </div>
            </div>
          </div>
        </div>

        {/* Sort Controls - Mobile/Desktop */}
        <div className="px-6 pb-3 flex flex-wrap items-center gap-2">
          <span className="text-sm text-gray-400">Sort by:</span>
          {(['score', 'seeders', 'size', 'quality', 'title'] as SortField[]).map((field) => (
            <button
              key={field}
              onClick={() => handleSort(field)}
              className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                sortField === field
                  ? 'bg-purple-600 text-white'
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
            >
              {field.charAt(0).toUpperCase() + field.slice(1)}
              {sortField === field && (sortDirection === 'asc' ? ' ↑' : ' ↓')}
            </button>
          ))}
        </div>

        {/* Torrent List - Cards for Mobile, Table for Desktop */}
        <div className="px-6 pb-4 overflow-y-auto max-h-[calc(90vh-280px)]">
          {/* Desktop Table View - hidden on mobile */}
          <div className="hidden md:block overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-700">
              <thead className="sticky top-0 bg-gray-900 z-10">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Title</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Quality</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Total Size</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">~Per Episode</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Seeders</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800">
                {sortedTorrents.map(({ torrent, index }) => {
                  // Match by multiple unique properties to avoid false positives with identical titles
                  const isCurrentlySelected = currentSelected?.title === torrent.title &&
                    currentSelected?.size === torrent.size &&
                    currentSelected?.seeders === torrent.seeders &&
                    currentSelected?.download_url === torrent.download_url;
                  const isBeingSelected = selectedIndex === index;

                  return (
                    <tr
                      key={index}
                      onClick={() => !isCurrentlySelected && !isSelecting && handleSelect(index)}
                      className={`transition-all ${
                        isCurrentlySelected
                          ? 'bg-purple-900/30 border-l-4 border-purple-500'
                          : 'hover:bg-gray-800/50 cursor-pointer'
                      } ${isSelecting ? 'opacity-50 cursor-wait' : ''}`}
                    >
                      {/* Title */}
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-2">
                          {isCurrentlySelected && (
                            <span className="inline-block px-2 py-0.5 bg-purple-600 text-white text-xs font-medium rounded whitespace-nowrap">
                              ✓ Current
                            </span>
                          )}
                          <p className="text-sm text-white break-all">{torrent.title}</p>
                          <SeasonPackYearBadge yearMatch={torrent.score.yearMatch} showYear={showYear} />
                        </div>
                        {torrent.source && (
                          <span className="text-xs text-gray-400 mt-1 inline-block">
                            Source: {torrent.source}
                          </span>
                        )}
                      </td>

                      {/* Quality */}
                      <td className="px-4 py-3">
                        <span className="text-sm text-white font-medium">{torrent.quality || 'N/A'}</span>
                      </td>

                      {/* Total Size */}
                      <td className="px-4 py-3">
                        <span className="text-sm text-white font-medium">{formatBytes(torrent.size)}</span>
                      </td>

                      {/* Estimated Per Episode Size */}
                      <td className="px-4 py-3">
                        <span className="text-sm text-gray-400 font-medium">
                          {formatBytes(torrent.size / grouping.episodes.length)}
                        </span>
                      </td>

                      {/* Seeders */}
                      <td className="px-4 py-3">
                        <span className="text-sm text-green-400 font-medium">{torrent.seeders}</span>
                      </td>

                      {/* Score */}
                      <td className="px-4 py-3">
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <span className={`text-base font-bold ${getScoreColor(torrent.score.total)}`}>
                              {torrent.score.total}
                            </span>
                            <span className="text-xs text-gray-500">
                              ({torrent.score.confidence})
                            </span>
                            {isBeingSelected && (
                              <svg className="animate-spin h-4 w-4 text-purple-400 ml-2" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                              </svg>
                            )}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            {getScoreBreakdown(torrent.score).map((item) => (
                              <div key={item.label} className="flex items-center gap-1">
                                <div className={`w-2 h-2 rounded-full ${item.color}`}></div>
                                <span className="text-xs text-gray-400">
                                  {item.value}
                                </span>
                              </div>
                            ))}
                            {getYearBonus(torrent.score) !== null && (
                              <span className="text-xs text-green-400">Year match +{getYearBonus(torrent.score)}</span>
                            )}
                          </div>
                          {torrent.score.warnings && torrent.score.warnings.length > 0 && (
                            <div className="text-xs text-yellow-400">
                              ⚠️ {torrent.score.warnings.join(', ')}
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

          {/* Mobile Card View - hidden on desktop */}
          <div className="md:hidden space-y-3">
            {sortedTorrents.map(({ torrent, index }) => {
              const isCurrentlySelected = currentSelected?.title === torrent.title &&
                currentSelected?.size === torrent.size &&
                currentSelected?.seeders === torrent.seeders &&
                currentSelected?.download_url === torrent.download_url;
              const isBeingSelected = selectedIndex === index;

              return (
                <div
                  key={index}
                  onClick={() => !isCurrentlySelected && !isSelecting && handleSelect(index)}
                  className={`p-4 rounded-lg border transition-all ${
                    isCurrentlySelected
                      ? 'bg-purple-900/30 border-purple-500 border-2'
                      : 'bg-gray-800/50 border-gray-700 active:bg-gray-700/50'
                  } ${isSelecting ? 'opacity-50' : !isCurrentlySelected ? 'cursor-pointer' : ''}`}
                >
                  {/* Header with Badge and Score */}
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex-1">
                      {isCurrentlySelected && (
                        <span className="inline-block px-2 py-1 bg-purple-600 text-white text-xs font-medium rounded mb-2">
                          ✓ Current Selection
                        </span>
                      )}
                      <p className="text-sm text-white font-medium break-words">{torrent.title}</p>
                      <SeasonPackYearBadge yearMatch={torrent.score.yearMatch} showYear={showYear} />
                      {torrent.source && (
                        <p className="text-xs text-gray-400 mt-1">Source: {torrent.source}</p>
                      )}
                    </div>
                    <div className="ml-3 flex flex-col items-end">
                      <span className={`text-2xl font-bold ${getScoreColor(torrent.score.total)}`}>
                        {torrent.score.total}
                      </span>
                      <span className="text-xs text-gray-500">
                        {torrent.score.confidence}
                      </span>
                      {isBeingSelected && (
                        <svg className="animate-spin h-4 w-4 text-purple-400 mt-1" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                      )}
                    </div>
                  </div>

                  {/* Stats Grid */}
                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div>
                      <p className="text-xs text-gray-400">Quality</p>
                      <p className="text-sm text-white font-medium">{torrent.quality || 'N/A'}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400">Seeders</p>
                      <p className="text-sm text-green-400 font-medium">{torrent.seeders}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400">Total Size</p>
                      <p className="text-sm text-white font-medium">{formatBytes(torrent.size)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400">~Per Episode</p>
                      <p className="text-sm text-gray-400 font-medium">{formatBytes(torrent.size / grouping.episodes.length)}</p>
                    </div>
                  </div>

                  {/* Score Breakdown */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {getScoreBreakdown(torrent.score).map((item) => (
                      <div key={item.label} className="flex items-center gap-1">
                        <div className={`w-2 h-2 rounded-full ${item.color}`}></div>
                        <span className="text-xs text-gray-400">
                          {item.label}: {item.value}
                        </span>
                      </div>
                    ))}
                    {getYearBonus(torrent.score) !== null && (
                      <span className="text-xs text-green-400">Year match +{getYearBonus(torrent.score)}</span>
                    )}
                  </div>

                  {/* Warnings */}
                  {torrent.score.warnings && torrent.score.warnings.length > 0 && (
                    <div className="text-xs text-yellow-400 mt-2">
                      ⚠️ {torrent.score.warnings.join(', ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        </>
        )}
      </div>
    </div>
  );
};

export default SeasonPackSelectionModal;
