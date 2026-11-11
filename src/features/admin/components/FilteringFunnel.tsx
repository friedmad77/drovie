import React from 'react';
import type { FilteringStats } from '../../../shared/utils/apiTypes';

interface FilteringFunnelProps {
  stats: FilteringStats;
  className?: string;
}

/**
 * Filtering Funnel Visualization
 *
 * Displays a visual funnel showing how torrents were filtered at each stage.
 * Each stage shows the count and percentage of torrents that passed/failed.
 */
export const FilteringFunnel: React.FC<FilteringFunnelProps> = ({ stats, className = '' }) => {
  const stages = [
    {
      name: 'Initial Results',
      count: stats.totalResults,
      color: 'bg-blue-500',
      textColor: 'text-blue-400',
      description: 'Torrents returned from Jackett'
    },
    {
      name: 'After Seeders Filter',
      count: stats.totalResults - stats.filteredBySeeders,
      filtered: stats.filteredBySeeders,
      color: 'bg-green-500',
      textColor: 'text-green-400',
      description: `${stats.filteredBySeeders} filtered (insufficient seeders)`
    },
    {
      name: 'After Content Match',
      count: stats.totalResults - stats.filteredBySeeders - stats.filteredByContentMatch,
      filtered: stats.filteredByContentMatch,
      color: 'bg-yellow-500',
      textColor: 'text-yellow-400',
      description: `${stats.filteredByContentMatch} filtered (wrong content)`
    },
    {
      name: 'After Excluded Terms',
      count: stats.finalResults,
      filtered: stats.filteredByExcludedTerms,
      color: 'bg-orange-500',
      textColor: 'text-orange-400',
      description: `${stats.filteredByExcludedTerms} filtered (excluded terms like cam, ts, etc.)`
    }
  ];

  const maxCount = stats.totalResults;

  return (
    <div className={className}>
      <h4 className="text-xs font-medium text-white mb-3">Filtering Pipeline</h4>

      {/* Horizontal pipeline */}
      <div className="flex items-center gap-2 mb-3">
        {stages.map((stage, index) => {
          const widthPercent = maxCount > 0 ? (stage.count / maxCount) * 100 : 0;
          const isLast = index === stages.length - 1;

          return (
            <React.Fragment key={stage.name}>
              {/* Stage box */}
              <div className="flex-1 min-w-0">
                <div
                  className={`h-16 ${stage.color} rounded transition-all duration-300 flex flex-col items-center justify-center px-2 py-1`}
                  style={{ opacity: Math.max(widthPercent / 100, 0.3) }}
                  title={stage.description}
                >
                  <span className="text-white font-medium text-xs text-center truncate w-full">
                    {stage.name.replace('After ', '').replace(' Filter', '')}
                  </span>
                  <span className="text-white/90 text-xs font-mono mt-0.5">
                    {stage.count}
                  </span>
                  <span className="text-white/70 text-[10px] font-mono">
                    {widthPercent.toFixed(0)}%
                  </span>
                </div>
              </div>

              {/* Arrow connector */}
              {!isLast && (
                <div className="flex flex-col items-center -mx-1">
                  <svg className="w-4 h-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                  {stage.filtered && stage.filtered > 0 && (
                    <span className="text-[10px] text-red-400 whitespace-nowrap mt-0.5">
                      -{stage.filtered}
                    </span>
                  )}
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Compact summary */}
      <div className="flex items-center gap-4 text-[11px] text-gray-400 border-t border-gray-700 pt-2">
        <div>
          <span>Filtered: </span>
          <span className="text-red-400 font-medium">
            {(stats.filteredBySeeders + stats.filteredByContentMatch + stats.filteredByExcludedTerms)}
          </span>
        </div>
        <div>
          <span>Final: </span>
          <span className="text-green-400 font-medium">{stats.finalResults}</span>
        </div>
        <div>
          <span>Pass: </span>
          <span className="text-white font-medium">
            {stats.totalResults > 0 ? ((stats.finalResults / stats.totalResults) * 100).toFixed(0) : 0}%
          </span>
        </div>
      </div>
    </div>
  );
};
