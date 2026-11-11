import React, { useState } from 'react';
import { FilteringFunnel } from '../FilteringFunnel';
import { ScoringBreakdown } from '../ScoringBreakdown';
import type { DetailedSearchLogs } from '../../../../shared/utils/apiTypes';

interface DetailedLogContentProps {
  logs: DetailedSearchLogs;
  requestTitle: string;
}

type TabKey = 'overview' | 'filtering' | 'scoring';

/**
 * DetailedLogContent - Mobile-optimized log viewer content
 *
 * This component renders the detailed search logs content designed
 * to be used inside a drawer on mobile devices.
 *
 * Features:
 * - Tabbed interface (Overview, Filtering, Scoring)
 * - Compact layout for mobile screens
 * - Scrollable content areas
 */
export const DetailedLogContent: React.FC<DetailedLogContentProps> = ({
  logs,
  requestTitle
}) => {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    { key: 'overview', label: 'Overview' },
    {
      key: 'filtering',
      label: 'Filtering',
      count: logs.filtering?.filteringDecisions.length
    },
    {
      key: 'scoring',
      label: 'Scoring',
      count: logs.scoring?.scoredTorrents.length
    }
  ];

  return (
    <div className="flex flex-col h-full">
      {/* Title */}
      <div className="px-4 py-3 border-b border-white/10 bg-plex-dark/50">
        <p className="text-sm text-gray-400">{requestTitle}</p>
        {logs.filtering?.searchQuery && (
          <p className="text-xs text-gray-500 mt-1 truncate">
            Query: <span className="font-mono text-gray-400">{logs.filtering.searchQuery}</span>
          </p>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-3 border-b border-white/10 bg-gray-900/50 overflow-x-auto">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-3 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap flex-shrink-0 ${
              activeTab === tab.key
                ? 'bg-plex-orange text-white'
                : 'text-gray-400 hover:text-white hover:bg-gray-800'
            }`}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-xs ${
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
      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === 'overview' && logs.filtering && (
          <div className="space-y-4">
            {/* Summary Statistics - 2x2 grid on mobile */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-blue-900/20 border border-blue-600/30 rounded-lg p-3">
                <div className="text-xs text-blue-300 mb-1">Initial</div>
                <div className="text-xl font-bold text-white">
                  {logs.filtering.filteringStats.totalResults}
                </div>
              </div>

              <div className="bg-red-900/20 border border-red-600/30 rounded-lg p-3">
                <div className="text-xs text-red-300 mb-1">Filtered</div>
                <div className="text-xl font-bold text-white">
                  {logs.filtering.filteringStats.totalResults - logs.filtering.filteringStats.finalResults}
                </div>
              </div>

              <div className="bg-green-900/20 border border-green-600/30 rounded-lg p-3">
                <div className="text-xs text-green-300 mb-1">Final</div>
                <div className="text-xl font-bold text-white">
                  {logs.filtering.filteringStats.finalResults}
                </div>
              </div>

              <div className="bg-purple-900/20 border border-purple-600/30 rounded-lg p-3">
                <div className="text-xs text-purple-300 mb-1">Pass Rate</div>
                <div className="text-xl font-bold text-white">
                  {logs.filtering.filteringStats.totalResults > 0
                    ? ((logs.filtering.filteringStats.finalResults / logs.filtering.filteringStats.totalResults) * 100).toFixed(0)
                    : 0}%
                </div>
              </div>
            </div>

            {/* Filtering Funnel */}
            <FilteringFunnel stats={logs.filtering.filteringStats} />

            {/* Excluded Terms Summary */}
            {logs.filtering?.filteringDecisions && (() => {
              // Calculate which excluded terms matched and how many times
              const termCounts: Record<string, number> = {};
              logs.filtering!.filteringDecisions.forEach(d => {
                if (!d.filters?.excludedTerms?.passed && d.filters?.excludedTerms?.matchedTerm) {
                  const term = d.filters.excludedTerms.matchedTerm;
                  termCounts[term] = (termCounts[term] || 0) + 1;
                }
              });
              const sortedTerms = Object.entries(termCounts).sort((a, b) => b[1] - a[1]);

              if (sortedTerms.length === 0) return null;

              return (
                <div className="bg-orange-900/20 border border-orange-600/30 rounded-lg p-3">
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

            {/* Selected Torrent Info */}
            {logs.scoring && logs.scoring.selectedIndex !== null && logs.scoring.scoredTorrents?.[logs.scoring.selectedIndex]?.torrent && (
              <div className="bg-green-900/20 border border-green-600/30 rounded-lg p-3">
                <h4 className="text-xs font-medium text-green-300 mb-2 flex items-center">
                  ✓ Selected Torrent
                </h4>
                <div className="text-sm text-white font-medium mb-2 line-clamp-2">
                  {logs.scoring.scoredTorrents[logs.scoring.selectedIndex].torrent.title}
                </div>
                <div className="flex flex-wrap gap-3 text-xs">
                  <span>
                    <span className="text-gray-400">Score:</span>
                    <span className="ml-1 text-green-300 font-semibold">
                      {logs.scoring.scoredTorrents[logs.scoring.selectedIndex].score?.total?.toFixed(1) ?? 'N/A'}
                    </span>
                  </span>
                  <span>
                    <span className="text-gray-400">Seeders:</span>
                    <span className="ml-1 text-white">
                      {logs.scoring.scoredTorrents[logs.scoring.selectedIndex].torrent.seeders ?? 0}
                    </span>
                  </span>
                  <span>
                    <span className="text-gray-400">Size:</span>
                    <span className="ml-1 text-white">
                      {((logs.scoring.scoredTorrents[logs.scoring.selectedIndex].torrent.size ?? 0) / (1024 * 1024 * 1024)).toFixed(2)} GB
                    </span>
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'filtering' && logs.filtering && logs.filtering.filteringDecisions && (
          <div className="space-y-3">
            <p className="text-xs text-gray-400 mb-3">
              {logs.filtering.filteringDecisions.length} torrents evaluated
            </p>

            {logs.filtering.filteringDecisions.map((decision, idx) => (
              <div
                key={idx}
                className={`rounded-lg border p-3 ${
                  decision.passed
                    ? 'bg-green-900/10 border-green-600/30'
                    : 'bg-red-900/10 border-red-600/30'
                }`}
              >
                {/* Status & Title */}
                <div className="flex items-start gap-2 mb-2">
                  <span className={`text-xs font-medium flex-shrink-0 ${decision.passed ? 'text-green-300' : 'text-red-300'}`}>
                    {decision.passed ? '✓' : '✗'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h5 className="text-xs text-white font-medium line-clamp-2">
                      {decision.torrentTitle}
                    </h5>
                    <div className="flex items-center gap-3 mt-1 text-xs text-gray-400">
                      <span>{decision.tracker}</span>
                      <span>{decision.seeders} seeders</span>
                      <span>{(decision.size / (1024 * 1024 * 1024)).toFixed(2)} GB</span>
                    </div>
                  </div>
                </div>

                {/* Filter details - compact */}
                {!decision.passed && (
                  <div className="mt-2 pt-2 border-t border-gray-700/50 text-xs space-y-1">
                    {!decision.filters?.seeders?.passed && (
                      <div className="text-red-300">
                        ✗ Seeders: {decision.filters?.seeders?.actual ?? '?'} / {decision.filters?.seeders?.minimum ?? '?'} min
                      </div>
                    )}
                    {!decision.filters?.contentMatch?.passed && (
                      <div className="text-red-300">
                        ✗ Content: {decision.filters?.contentMatch?.matchResult?.rejectionReason || decision.filters?.contentMatch?.reason || 'No match'}
                      </div>
                    )}
                    {!decision.filters?.excludedTerms?.passed && decision.filters?.excludedTerms?.matchedTerm && (
                      <div className="text-red-300">
                        ✗ Excluded Term: <span className="font-mono bg-red-900/50 px-1 rounded">{decision.filters.excludedTerms.matchedTerm}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {activeTab === 'scoring' && logs.scoring && logs.scoring.scoredTorrents && (
          <div className="space-y-3">
            <p className="text-xs text-gray-400 mb-3">
              {logs.scoring.scoredTorrents.length} torrents scored
            </p>

            {logs.scoring.scoredTorrents.map((item, idx) => {
              // Skip items with missing torrent data
              if (!item?.torrent) return null;

              return (
                <div
                  key={idx}
                  className={`rounded-lg border p-3 ${
                    idx === logs.scoring!.selectedIndex
                      ? 'bg-green-900/20 border-green-600/50 ring-1 ring-green-500/50'
                      : 'bg-gray-800/50 border-gray-700'
                  }`}
                >
                  {idx === logs.scoring!.selectedIndex && (
                    <div className="mb-2 text-xs text-green-300 font-medium">
                      ✓ Selected
                    </div>
                  )}

                  <ScoringBreakdown
                    score={item.score}
                    torrentTitle={item.torrent.title}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default DetailedLogContent;
