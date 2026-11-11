import React, { useState } from 'react';
import type { TVShowGrouping } from '../../../shared/utils/apiTypes';
import { SeasonPackYearBadge } from './SeasonPackYearBadge';
import { ChevronDown, ChevronRight } from '../../../shared/components/ui/icons';

interface TVShowGroupingCardProps {
  grouping: TVShowGrouping;
  groupingKey: string;
  onSelectSeasonPack?: (groupingKey: string) => void;
  onToggleMode?: (groupingKey: string, currentMode: 'season_pack' | 'individual') => void;
  isExcluded?: boolean;
  onToggleExclusion?: (groupingKey: string) => void;
}

export const TVShowGroupingCard: React.FC<TVShowGroupingCardProps> = ({
  grouping,
  groupingKey,
  onSelectSeasonPack,
  onToggleMode,
  isExcluded = false,
  onToggleExclusion
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const getReasonBadge = (reason: string) => {
    const badges = {
      'complete_season': { color: 'bg-green-500/20 text-green-300 border-green-500/30', label: '✓ Complete Season', icon: '📦' },
      'still_airing': { color: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30', label: '⏳ Still Airing', icon: '📺' },
      'too_few_episodes': { color: 'bg-blue-500/20 text-blue-300 border-blue-500/30', label: 'Few Episodes', icon: '🔢' },
      'user_preference': { color: 'bg-purple-500/20 text-purple-300 border-purple-500/30', label: 'User Choice', icon: '👤' }
    };
    const badge = badges[reason as keyof typeof badges] || badges.user_preference;
    return (
      <span className={`px-2 py-1 rounded text-xs font-medium border ${badge.color}`}>
        {badge.icon} {badge.label}
      </span>
    );
  };

  const getSearchModeBadge = (mode: string) => {
    if (mode === 'season_pack') {
      return (
        <span className="px-2 py-1 rounded text-xs font-medium bg-purple-500/20 text-purple-300 border border-purple-500/30">
          📦 Season Pack
        </span>
      );
    }
    return (
      <span className="px-2 py-1 rounded text-xs font-medium bg-blue-500/20 text-blue-300 border border-blue-500/30">
        📺 Individual Episodes
      </span>
    );
  };

  const formatBytes = (bytes: number): string => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
  };

  const selectedTorrent = grouping.seasonPackResult?.selected;
  const hasSeasonPack = grouping.searchMode === 'season_pack' && selectedTorrent;
  const selectedMode = grouping.selectedMode || grouping.searchMode;
  const isUsingSeasonPack = selectedMode === 'season_pack';
  const hasModeChoice = grouping.searchMode === 'season_pack' && grouping.seasonPackResult?.torrents && grouping.seasonPackResult.torrents.length > 0;

  return (
    <div className={`border border-purple-500/30 bg-gradient-to-r from-purple-900/20 to-blue-900/20 rounded-lg p-4 mb-4 ${isExcluded ? 'opacity-60' : ''}`}>
      {/* Header */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-2">
            {/* Include Checkbox */}
            {isUsingSeasonPack && hasSeasonPack && onToggleExclusion && (
              <input
                type="checkbox"
                checked={!isExcluded}
                onChange={() => onToggleExclusion(groupingKey)}
                className="w-5 h-5 rounded border-gray-600 text-plex-orange focus:ring-plex-orange focus:ring-offset-gray-900 cursor-pointer"
                title={isExcluded ? "Click to include in download" : "Click to exclude from download"}
              />
            )}
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="flex items-center gap-2 hover:opacity-70 transition-opacity"
            >
              {isExpanded ? (
                <ChevronDown className="w-5 h-5 text-purple-400" />
              ) : (
                <ChevronRight className="w-5 h-5 text-purple-400" />
              )}
              <h3 className="text-lg font-semibold text-white">
                {grouping.show_name} - Season {grouping.season}
              </h3>
            </button>
          </div>
          <div className="flex items-center gap-2 flex-wrap ml-7">
            {/* Show toggle for complete seasons, badge for incomplete */}
            {hasModeChoice ? (
              <div className="inline-flex rounded-lg border border-gray-600 bg-gray-800 p-0.5">
                <button
                  onClick={() => isUsingSeasonPack ? null : onToggleMode?.(groupingKey, selectedMode)}
                  disabled={!onToggleMode}
                  className={`px-3 py-0.5 text-xs font-medium rounded-md transition-all ${
                    isUsingSeasonPack
                      ? 'bg-purple-600 text-white shadow-sm'
                      : 'text-gray-300 hover:text-white'
                  } ${!onToggleMode ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  📦 Season Pack
                </button>
                <button
                  onClick={() => !isUsingSeasonPack ? null : onToggleMode?.(groupingKey, selectedMode)}
                  disabled={!onToggleMode}
                  className={`px-3 py-0.5 text-xs font-medium rounded-md transition-all ${
                    !isUsingSeasonPack
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-gray-300 hover:text-white'
                  } ${!onToggleMode ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  📺 Individual
                </button>
              </div>
            ) : (
              getSearchModeBadge(grouping.searchMode)
            )}
            {getReasonBadge(grouping.reason)}
            <span className="px-2 py-1 rounded text-xs text-gray-400 bg-gray-800/50">
              {grouping.episodes.length} episode{grouping.episodes.length !== 1 ? 's' : ''}
            </span>
            {!grouping.allEpisodesAired && (
              <span className="px-2 py-1 rounded text-xs text-orange-300 bg-orange-500/20 border border-orange-500/30">
                ⚠️ Some episodes not yet aired
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Season Pack Controls */}
      {hasModeChoice && (
        <div className="ml-7 mt-3">
          {/* Selected Season Pack Info (when in season pack mode) */}
          {isUsingSeasonPack && hasSeasonPack && (
            <div className="p-3 bg-purple-900/30 border border-purple-500/20 rounded">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <p className="text-sm font-medium text-purple-200 mb-1">Selected Season Pack</p>
                  <p className="text-xs text-gray-300 mb-2 break-all">
                    {selectedTorrent.title}{' '}
                    <SeasonPackYearBadge
                      yearMatch={selectedTorrent.score.yearMatch}
                      showYear={grouping.seasonPackResult?.detailedLogs?.filtering?.showYear}
                    />
                  </p>
                  <div className="flex items-center gap-4 text-xs flex-wrap">
                    <span className="text-gray-400">
                      Quality: <span className="text-white font-medium">{selectedTorrent.quality || 'N/A'}</span>
                    </span>
                    <span className="text-gray-400">
                      Size: <span className="text-white font-medium">{formatBytes(selectedTorrent.size)}</span>
                    </span>
                    <span className="text-gray-400">
                      Seeders: <span className="text-white font-medium">{selectedTorrent.seeders}</span>
                    </span>
                    <span className="text-gray-400">
                      Score: <span className={`font-bold ${
                        selectedTorrent.score.total >= 80 ? 'text-green-400' :
                        selectedTorrent.score.total >= 60 ? 'text-yellow-400' :
                        'text-orange-400'
                      }`}>{selectedTorrent.score.total}</span>
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => onSelectSeasonPack?.(groupingKey)}
                  disabled={!onSelectSeasonPack}
                  className="ml-4 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  Change Selection
                </button>
              </div>
              {grouping.seasonPackResult && grouping.seasonPackResult.torrents.length > 1 && (
                <p className="text-xs text-gray-400 mt-2">
                  💡 {grouping.seasonPackResult.torrents.length} season pack{grouping.seasonPackResult.torrents.length !== 1 ? 's' : ''} available - click "Change Selection" to view all options
                </p>
              )}
            </div>
          )}

          {/* Individual Mode Notice */}
          {!isUsingSeasonPack && (
            <div className="p-3 bg-blue-900/30 border border-blue-500/20 rounded">
              <p className="text-sm text-blue-200">
                📺 Will download <span className="font-semibold">{grouping.episodes.length} individual episode{grouping.episodes.length !== 1 ? 's' : ''}</span> instead of season pack
              </p>
              <p className="text-xs text-gray-400 mt-1">
                Use the toggle above to switch to Season Pack mode
              </p>
            </div>
          )}
        </div>
      )}

      {/* Episode List (Expandable) */}
      {isExpanded && (
        <div className="ml-7 mt-3 space-y-2">
          <p className="text-sm font-medium text-gray-300 mb-2">Episodes in this group:</p>
          <div className="space-y-1">
            {[...grouping.episodes]
              .sort((a, b) => a.episode_number - b.episode_number)
              .map((episode) => {
                // Calculate estimated size per episode when using season pack
                const estimatedSize = isUsingSeasonPack && selectedTorrent
                  ? selectedTorrent.size / grouping.episodes.length
                  : null;

                return (
                  <div
                    key={episode.id}
                    className="flex items-center justify-between p-2 bg-gray-800/50 rounded text-sm"
                  >
                    <div className="flex items-center gap-3 flex-1">
                      <span className="text-purple-400 font-medium min-w-[3rem]">E{episode.episode_number}</span>
                      <span className="text-gray-300 flex-1">{episode.title}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      {estimatedSize && (
                        <span className="text-xs text-gray-400">
                          ~{formatBytes(estimatedSize)}
                        </span>
                      )}
                      {!isUsingSeasonPack && (
                        <span className="text-xs text-blue-400">Individual</span>
                      )}
                      <span className="text-xs text-gray-500 min-w-[5rem] text-right">Request #{episode.id}</span>
                    </div>
                  </div>
                );
              })}
          </div>
          {isUsingSeasonPack && selectedTorrent && (
            <p className="text-xs text-gray-400 italic mt-2">
              💡 Estimated size per episode (total {formatBytes(selectedTorrent.size)} ÷ {grouping.episodes.length} episodes)
            </p>
          )}
          {grouping.searchMode === 'individual' && !isUsingSeasonPack && (
            <p className="text-xs text-gray-400 italic mt-2">
              💡 Each episode will have its own torrent with individual sizes
            </p>
          )}
        </div>
      )}

      {/* Explanation */}
      {!isExpanded && (
        <p className="text-xs text-gray-400 italic ml-7 mt-2">
          Click to expand and see all episodes
        </p>
      )}
    </div>
  );
};
