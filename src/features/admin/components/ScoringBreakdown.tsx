import React from 'react';
import type { TorrentScore } from '../../../shared/utils/apiTypes';

interface ScoringBreakdownProps {
  score: TorrentScore;
  torrentTitle: string;
  className?: string;
}

/**
 * Scoring Breakdown Component
 *
 * Displays detailed scoring information for a torrent with visual bars
 * showing each factor's contribution and human-readable reasoning.
 */
export const ScoringBreakdown: React.FC<ScoringBreakdownProps> = ({
  score,
  torrentTitle,
  className = ''
}) => {
  const factors = [
    {
      name: 'Quality',
      key: 'quality' as const,
      icon: '🎬',
      detail: score.details?.quality
    },
    {
      name: 'Encode',
      key: 'encode' as const,
      icon: '🔧',
      detail: score.details?.encode
    },
    {
      name: 'Seeders',
      key: 'seeders' as const,
      icon: '👥',
      detail: score.details?.seeders
    },
    {
      name: 'Size',
      key: 'size' as const,
      icon: '💾',
      detail: score.details?.size
    },
    {
      name: 'Source',
      key: 'source' as const,
      icon: '📀',
      detail: score.details?.source
    }
  ];

  // Helper to get color based on score value
  const getScoreColor = (value: number, maxValue: number = 100): string => {
    const percentage = (value / maxValue) * 100;
    if (percentage >= 75) return 'bg-green-500';
    if (percentage >= 50) return 'bg-yellow-500';
    if (percentage >= 25) return 'bg-orange-500';
    return 'bg-red-500';
  };

  const getScoreTextColor = (value: number, maxValue: number = 100): string => {
    const percentage = (value / maxValue) * 100;
    if (percentage >= 75) return 'text-green-400';
    if (percentage >= 50) return 'text-yellow-400';
    if (percentage >= 25) return 'text-orange-400';
    return 'text-red-400';
  };

  const getConfidenceBadgeColor = (confidence: string): string => {
    switch (confidence) {
      case 'high':
        return 'bg-green-900/50 text-green-300 border-green-600/30';
      case 'medium':
        return 'bg-yellow-900/50 text-yellow-300 border-yellow-600/30';
      case 'low':
        return 'bg-red-900/50 text-red-300 border-red-600/30';
      default:
        return 'bg-gray-900/50 text-gray-300 border-gray-600/30';
    }
  };

  const totalMaxScore = Object.values(score.weights).reduce((sum, weight) => sum + weight, 0);

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Header with total score */}
      <div className="flex items-center justify-between pb-3 border-b border-gray-700">
        <div>
          <h4 className="text-sm font-medium text-white mb-1">Scoring Breakdown</h4>
          <p className="text-xs text-gray-400 truncate max-w-md" title={torrentTitle}>
            {torrentTitle}
          </p>
        </div>
        <div className="text-right">
          <div className="flex items-baseline space-x-2">
            <span className={`text-2xl font-bold ${getScoreTextColor(score.total, totalMaxScore)}`}>
              {score.total.toFixed(1)}
            </span>
            <span className="text-sm text-gray-400">/ {totalMaxScore}</span>
          </div>
          <div className={`mt-1 px-2 py-1 rounded text-xs font-medium border inline-block ${getConfidenceBadgeColor(score.confidence)}`}>
            {score.confidence.toUpperCase()} Confidence
          </div>
        </div>
      </div>

      {/* Scoring factors */}
      <div className="space-y-4">
        {factors.map((factor) => {
          const breakdown = score.breakdown[factor.key];
          const weight = score.weights[factor.key];
          const detail = factor.detail;

          if (!detail) {
            return null;
          }

          const percentage = weight > 0 ? (breakdown / weight) * 100 : 0;

          return (
            <div key={factor.key} className="space-y-2">
              {/* Factor header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <span className="text-lg">{factor.icon}</span>
                  <span className="text-sm font-medium text-white">{factor.name}</span>
                  <span className="text-xs text-gray-400">
                    (weight: {weight}%)
                  </span>
                </div>
                <div className="flex items-baseline space-x-2">
                  <span className={`text-sm font-semibold ${getScoreTextColor(breakdown, weight)}`}>
                    {breakdown.toFixed(1)}
                  </span>
                  <span className="text-xs text-gray-400">/ {weight}</span>
                </div>
              </div>

              {/* Progress bar */}
              <div className="relative h-2 bg-gray-700 rounded-full overflow-hidden">
                <div
                  className={`h-full ${getScoreColor(breakdown, weight)} transition-all duration-300`}
                  style={{ width: `${Math.min(percentage, 100)}%` }}
                />
              </div>

              {/* Detected value */}
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">
                  Detected: <span className="text-white font-medium">
                    {factor.key === 'seeders'
                      ? `${'count' in detail ? detail.count : 0} seeders`
                      : 'detected' in detail ? detail.detected : 'N/A'
                    }
                  </span>
                </span>
                <span className={getScoreTextColor(breakdown, weight)}>
                  {percentage.toFixed(0)}%
                </span>
              </div>

              {/* Reasoning */}
              <div className="bg-gray-800/50 rounded-lg p-2 border border-gray-700/50">
                <p className="text-xs text-gray-300 leading-relaxed">
                  {detail.reasoning}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Size details (if available) */}
      {score.details?.size && (
        <div className="pt-3 border-t border-gray-700">
          <h5 className="text-xs font-medium text-gray-400 mb-2">Size Analysis</h5>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-gray-400">Actual:</span>
              <span className="ml-2 text-white">{score.details.size.sizeGb.toFixed(2)} GB</span>
            </div>
            <div>
              <span className="text-gray-400">Optimal:</span>
              <span className="ml-2 text-white">{score.details.size.optimalGb.toFixed(2)} GB</span>
            </div>
            <div>
              <span className="text-gray-400">Min:</span>
              <span className="ml-2 text-white">{score.details.size.minGb.toFixed(2)} GB</span>
            </div>
            <div>
              <span className="text-gray-400">Max:</span>
              <span className="ml-2 text-white">{score.details.size.maxGb.toFixed(2)} GB</span>
            </div>
          </div>
        </div>
      )}

      {/* Warnings and penalties */}
      {(score.warnings && score.warnings.length > 0) || score.penalties ? (
        <div className="pt-3 border-t border-gray-700 space-y-2">
          {score.warnings && score.warnings.length > 0 && (
            <div>
              <h5 className="text-xs font-medium text-yellow-400 mb-1 flex items-center">
                <svg className="w-4 h-4 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                Warnings
              </h5>
              <ul className="space-y-1">
                {score.warnings.map((warning, idx) => (
                  <li key={idx} className="text-xs text-yellow-300 ml-5">• {warning}</li>
                ))}
              </ul>
            </div>
          )}

          {score.penalties && (
            <div>
              <h5 className="text-xs font-medium text-red-400 mb-1">Penalties Applied</h5>
              <ul className="space-y-1 text-xs text-red-300">
                {score.penalties.sizePenalty && (
                  <li className="ml-5">• Size penalty: -{score.penalties.sizePenalty.toFixed(1)} points</li>
                )}
                {score.penalties.noSeeders && (
                  <li className="ml-5">• No seeders detected</li>
                )}
              </ul>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
