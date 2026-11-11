import React from 'react';

interface ScoreBreakdownProps {
  breakdown: {
    rating_score: number;
    watch_score: number;
    quality_score: number;
    list_score: number;
    request_score: number;
    factors: {
      rotten_tomatoes?: number | null;
      tmdb_rating?: number | null;
      view_count: number;
      last_watched?: number | null;
      video_quality?: string | null;
      list_count: number;
      requested_at?: string | null;
    };
  };
  finalScore?: number; // Optional: use stored final score instead of recalculating
}

export const ScoreBreakdown: React.FC<ScoreBreakdownProps> = ({ breakdown, finalScore: providedFinalScore }) => {
  const formatDate = (dateString: string | null | undefined): string => {
    if (!dateString) return 'Never';
    try {
      return new Date(dateString).toLocaleDateString();
    } catch {
      return 'Invalid date';
    }
  };

  const formatLastWatched = (timestamp: number | null | undefined): string => {
    if (!timestamp) return 'Never';
    try {
      const date = new Date(timestamp);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      
      if (diffDays < 1) return 'Today';
      if (diffDays === 1) return 'Yesterday';
      if (diffDays < 30) return `${diffDays} days ago`;
      if (diffDays < 365) return `${Math.floor(diffDays / 30)} months ago`;
      return `${Math.floor(diffDays / 365)} years ago`;
    } catch {
      return 'Unknown';
    }
  };

  // Use provided final score if available (from database), otherwise calculate
  // Note: The calculated score here is just for display - it doesn't apply weights
  // The actual final score should come from the database
  const totalBaseScore = breakdown.rating_score + breakdown.watch_score + 
                         breakdown.quality_score + breakdown.list_score;
  const calculatedFinalScore = totalBaseScore + breakdown.request_score;
  const finalScore = providedFinalScore !== undefined ? providedFinalScore : calculatedFinalScore;

  return (
    <div className="space-y-4">
      <h4 className="text-white font-semibold mb-3">Score Breakdown</h4>
      
      {/* Score Components */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-plex-dark p-3 rounded-lg">
          <div className="text-sm text-gray-400 mb-1">Rating Score</div>
          <div className="text-lg font-semibold text-white">{breakdown.rating_score.toFixed(2)}</div>
          <div className="text-xs text-gray-500 mt-1">
            {breakdown.factors.rotten_tomatoes !== null ? (
              <>RT: {breakdown.factors.rotten_tomatoes}%</>
            ) : breakdown.factors.tmdb_rating ? (
              <>TMDB: {breakdown.factors.tmdb_rating.toFixed(1)}</>
            ) : (
              <>No rating data</>
            )}
          </div>
        </div>

        <div className="bg-plex-dark p-3 rounded-lg">
          <div className="text-sm text-gray-400 mb-1">Watch Score</div>
          <div className="text-lg font-semibold text-white">{breakdown.watch_score.toFixed(2)}</div>
          <div className="text-xs text-gray-500 mt-1">
            Views: {breakdown.factors.view_count || 0}
            {breakdown.factors.last_watched && (
              <> • Last: {formatLastWatched(breakdown.factors.last_watched)}</>
            )}
          </div>
        </div>

        <div className="bg-plex-dark p-3 rounded-lg">
          <div className="text-sm text-gray-400 mb-1">Quality Score</div>
          <div className="text-lg font-semibold text-white">{breakdown.quality_score.toFixed(2)}</div>
          <div className="text-xs text-gray-500 mt-1">
            Quality: {breakdown.factors.video_quality || 'Unknown'}
          </div>
        </div>

        <div className="bg-plex-dark p-3 rounded-lg">
          <div className="text-sm text-gray-400 mb-1">List Score</div>
          <div className="text-lg font-semibold text-white">{breakdown.list_score.toFixed(2)}</div>
          <div className="text-xs text-gray-500 mt-1">
            On {breakdown.factors.list_count || 0} curated list{breakdown.factors.list_count !== 1 ? 's' : ''}
          </div>
        </div>
      </div>

      {/* Request Protection */}
      {breakdown.request_score > 0 && (
        <div className="bg-green-900/20 border border-green-600/50 p-3 rounded-lg">
          <div className="text-sm text-green-400 mb-1">Request Protection Bonus</div>
          <div className="text-lg font-semibold text-green-400">+{breakdown.request_score.toFixed(2)}</div>
          <div className="text-xs text-green-300/70 mt-1">
            Requested: {formatDate(breakdown.factors.requested_at)}
          </div>
        </div>
      )}

      {/* Final Score Summary */}
      <div className="bg-plex-dark p-4 rounded-lg border border-gray-700">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm text-gray-400 mb-1">Final Score</div>
            <div className="text-2xl font-bold text-white">{finalScore.toFixed(1)} / 10</div>
          </div>
          <div className="text-right text-sm text-gray-400">
            <div>Base: {totalBaseScore.toFixed(2)}</div>
            {breakdown.request_score > 0 && (
              <div className="text-green-400">+ Protection: {breakdown.request_score.toFixed(2)}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
