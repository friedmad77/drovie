import React from 'react';

interface SeasonPackYearBadgeProps {
  /** `score.yearMatch` — undefined on older stored operations (renders nothing). */
  yearMatch?: boolean;
  /** Show's first-air year, when the search recorded it. */
  showYear?: number;
}

/** Small badge telling the admin whether a pack's title carries the show's year. */
export const SeasonPackYearBadge: React.FC<SeasonPackYearBadgeProps> = ({ yearMatch, showYear }) => {
  if (yearMatch === true) {
    return (
      <span
        title="Title includes the show's year"
        className="inline-block px-1.5 py-0.5 bg-green-900/40 border border-green-500/40 text-green-400 text-xs font-medium rounded whitespace-nowrap"
      >
        {showYear ?? 'year'} ✓
      </span>
    );
  }
  if (yearMatch === false && showYear !== undefined) {
    return (
      <span
        title="Title has no year — could be a different show with the same name"
        className="inline-block px-1.5 py-0.5 bg-gray-700/60 border border-gray-600 text-gray-400 text-xs font-medium rounded whitespace-nowrap"
      >
        no year
      </span>
    );
  }
  return null;
};
