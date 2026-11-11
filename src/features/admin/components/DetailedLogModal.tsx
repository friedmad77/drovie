import React, { useState, useEffect } from 'react';
import { X } from '../../../shared/components/ui/icons';
import { FilteringFunnel } from './FilteringFunnel';
import { ScoringBreakdown } from './ScoringBreakdown';
import type { DetailedSearchLogs } from '../../../shared/utils/apiTypes';

interface DetailedLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  logs: DetailedSearchLogs | null;
  requestTitle: string;
}

type TabKey = 'overview' | 'filtering' | 'scoring';

/**
 * Detailed Log Viewer Modal
 *
 * Comprehensive modal showing filtering and scoring details for a torrent search.
 * Features tabbed interface with:
 * - Overview: Summary statistics and funnel visualization
 * - Filtering: Detailed per-torrent filter decisions
 * - Scoring: Detailed scoring breakdown for all torrents
 */
export const DetailedLogModal: React.FC<DetailedLogModalProps> = ({
  isOpen,
  onClose,
  logs,
  requestTitle
}) => {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  // Prevent body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }

    // Cleanup on unmount
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen || !logs) {
    return null;
  }

  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    { key: 'overview', label: 'Overview' },
    {
      key: 'filtering',
      label: 'Filtering Details',
      count: logs.filtering?.filteringDecisions.length
    },
    {
      key: 'scoring',
      label: 'Scoring Details',
      count: logs.scoring?.scoredTorrents.length
    }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="bg-plex-gray rounded-lg shadow-xl max-w-6xl w-full max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-700">
          <div>
            <h2 className="text-xl font-bold text-white">Search Details</h2>
            <p className="text-sm text-gray-400 mt-1">{requestTitle}</p>
            {logs.filtering?.searchQuery && (
              <p className="text-xs text-gray-500 mt-1">
                Query: <span className="font-mono text-gray-400">{logs.filtering.searchQuery}</span>
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white transition-colors"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex space-x-1 p-4 border-b border-gray-700 bg-gray-900/50">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === tab.key
                  ? 'bg-plex-orange text-white'
                  : 'text-gray-400 hover:text-white hover:bg-gray-800'
              }`}
            >
              {tab.label}
              {tab.count !== undefined && (
                <span className={`ml-2 px-2 py-0.5 rounded-full text-xs ${
                  activeTab === tab.key
                    ? 'bg-white/20'
                    : 'bg-gray-700'
                }`}>
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="overflow-y-auto p-6" style={{ minHeight: '500px', maxHeight: 'calc(90vh - 250px)' }}>
          {activeTab === 'overview' && logs.filtering && (
            <div className="space-y-6">
              {/* Summary Statistics */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-blue-900/20 border border-blue-600/30 rounded-lg p-4">
                  <div className="text-sm text-blue-300 mb-1">Initial Results</div>
                  <div className="text-2xl font-bold text-white">
                    {logs.filtering.filteringStats.totalResults}
                  </div>
                  <div className="text-xs text-gray-400 mt-1">From Jackett</div>
                </div>

                <div className="bg-red-900/20 border border-red-600/30 rounded-lg p-4">
                  <div className="text-sm text-red-300 mb-1">Filtered Out</div>
                  <div className="text-2xl font-bold text-white">
                    {logs.filtering.filteringStats.totalResults - logs.filtering.filteringStats.finalResults}
                  </div>
                  <div className="text-xs text-gray-400 mt-1">Didn't pass filters</div>
                </div>

                <div className="bg-green-900/20 border border-green-600/30 rounded-lg p-4">
                  <div className="text-sm text-green-300 mb-1">Final Results</div>
                  <div className="text-2xl font-bold text-white">
                    {logs.filtering.filteringStats.finalResults}
                  </div>
                  <div className="text-xs text-gray-400 mt-1">Passed all filters</div>
                </div>

                <div className="bg-purple-900/20 border border-purple-600/30 rounded-lg p-4">
                  <div className="text-sm text-purple-300 mb-1">Pass Rate</div>
                  <div className="text-2xl font-bold text-white">
                    {logs.filtering.filteringStats.totalResults > 0
                      ? ((logs.filtering.filteringStats.finalResults / logs.filtering.filteringStats.totalResults) * 100).toFixed(1)
                      : 0}%
                  </div>
                  <div className="text-xs text-gray-400 mt-1">Success ratio</div>
                </div>
              </div>

              {/* Filtering Funnel */}
              <FilteringFunnel stats={logs.filtering.filteringStats} />

              {/* Selected Torrent Info */}
              {logs.scoring && logs.scoring.selectedIndex !== null && logs.scoring.selectedIndex >= 0 && logs.scoring.scoredTorrents?.[logs.scoring.selectedIndex]?.torrent && (
                <div className="bg-green-900/20 border border-green-600/30 rounded-lg p-4">
                  <h4 className="text-sm font-medium text-green-300 mb-2 flex items-center">
                    <svg className="w-5 h-5 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    Selected Torrent
                  </h4>
                  <div className="text-sm text-white font-medium mb-1">
                    {logs.scoring.scoredTorrents[logs.scoring.selectedIndex]?.torrent?.title ?? 'Unknown'}
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs mt-2">
                    <div>
                      <span className="text-gray-400">Score:</span>
                      <span className="ml-2 text-green-300 font-semibold">
                        {logs.scoring.scoredTorrents[logs.scoring.selectedIndex]?.score?.total?.toFixed(1) ?? '?'}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400">Seeders:</span>
                      <span className="ml-2 text-white">
                        {logs.scoring.scoredTorrents[logs.scoring.selectedIndex]?.torrent?.seeders ?? '?'}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400">Size:</span>
                      <span className="ml-2 text-white">
                        {((logs.scoring.scoredTorrents[logs.scoring.selectedIndex]?.torrent?.size ?? 0) / (1024 * 1024 * 1024)).toFixed(2)} GB
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400">Tracker:</span>
                      <span className="ml-2 text-white">
                        {logs.scoring.scoredTorrents[logs.scoring.selectedIndex]?.torrent?.tracker ?? 'Unknown'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'filtering' && logs.filtering && (
            <div className="space-y-4">
              <p className="text-sm text-gray-400 mb-4">
                Showing detailed filter decisions for {logs.filtering.filteringDecisions.length} torrents
              </p>

              {logs.filtering.filteringDecisions.map((decision, idx) => (
                <div
                  key={idx}
                  className={`rounded-lg border p-4 ${
                    decision.passed
                      ? 'bg-green-900/10 border-green-600/30'
                      : 'bg-red-900/10 border-red-600/30'
                  }`}
                >
                  {/* Torrent header */}
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center space-x-2 mb-1">
                        <span className={`text-sm font-medium ${decision.passed ? 'text-green-300' : 'text-red-300'}`}>
                          {decision.passed ? '✓ PASSED' : '✗ FILTERED'}
                        </span>
                        <span className="text-xs text-gray-400">•</span>
                        <span className="text-xs text-gray-400">{decision.tracker}</span>
                      </div>
                      <h5 className="text-sm text-white font-medium truncate" title={decision.torrentTitle}>
                        {decision.torrentTitle}
                      </h5>
                      <div className="flex items-center space-x-4 mt-2 text-xs text-gray-400">
                        <span>Seeders: <span className="text-white">{decision.seeders}</span></span>
                        <span>Size: <span className="text-white">{(decision.size / (1024 * 1024 * 1024)).toFixed(2)} GB</span></span>
                      </div>
                    </div>
                  </div>

                  {/* Filter details */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3 pt-3 border-t border-gray-700/50">
                    {/* Seeders filter */}
                    <div className="text-xs">
                      <div className={`font-medium mb-1 ${decision.filters.seeders.passed ? 'text-green-400' : 'text-red-400'}`}>
                        {decision.filters.seeders.passed ? '✓' : '✗'} Seeders Filter
                      </div>
                      <div className="text-gray-400">
                        {decision.filters.seeders.actual} / {decision.filters.seeders.minimum} minimum
                      </div>
                    </div>

                    {/* Content match filter */}
                    <div className="text-xs">
                      <div className={`font-medium mb-1 ${decision.filters.contentMatch.passed ? 'text-green-400' : 'text-red-400'}`}>
                        {decision.filters.contentMatch.passed ? '✓' : '✗'} Content Match
                      </div>
                      {decision.filters.contentMatch.reason && (
                        <div className="text-gray-400">{decision.filters.contentMatch.reason}</div>
                      )}
                      {decision.filters.contentMatch.matchResult?.rejectionReason && (
                        <div className="text-red-300 mt-1">{decision.filters.contentMatch.matchResult.rejectionReason}</div>
                      )}
                    </div>

                    {/* Excluded terms filter */}
                    <div className="text-xs">
                      <div className={`font-medium mb-1 ${decision.filters.excludedTerms.passed ? 'text-green-400' : 'text-red-400'}`}>
                        {decision.filters.excludedTerms.passed ? '✓' : '✗'} Excluded Terms Filter
                      </div>
                      {decision.filters.excludedTerms.matchedTerm && (
                        <div className="text-red-300">
                          Matched: <span className="font-mono bg-red-900/50 px-1 rounded">{decision.filters.excludedTerms.matchedTerm}</span>
                        </div>
                      )}
                      {decision.filters.excludedTerms.passed && (
                        <div className="text-gray-400">No excluded terms matched</div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'scoring' && logs.scoring && (
            <div className="space-y-4">
              <p className="text-sm text-gray-400 mb-4">
                Showing scoring details for {logs.scoring.scoredTorrents.length} torrents
              </p>

              {logs.scoring.scoredTorrents.map((item, idx) => {
                // Skip items with missing torrent data
                if (!item?.torrent) return null;

                return (
                  <div
                    key={idx}
                    className={`rounded-lg border p-4 ${
                      idx === logs.scoring!.selectedIndex
                        ? 'bg-green-900/20 border-green-600/50 ring-2 ring-green-500/50'
                        : 'bg-gray-800/50 border-gray-700'
                    }`}
                  >
                    {idx === logs.scoring!.selectedIndex && (
                      <div className="mb-3 flex items-center text-sm text-green-300 font-medium">
                        <svg className="w-4 h-4 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        Selected for download
                      </div>
                    )}

                    <ScoringBreakdown
                      score={item.score}
                      torrentTitle={item.torrent?.title ?? 'Unknown'}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
