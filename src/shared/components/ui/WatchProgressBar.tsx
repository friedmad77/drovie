/**
 * WatchProgressBar component
 * Displays watched progress with a progress bar and remaining time
 */

import React from 'react';

interface WatchProgressBarProps {
  viewOffset?: number; // Progress in milliseconds
  duration?: number; // Total duration in milliseconds
  className?: string;
  showRemainingTime?: boolean;
}

/**
 * Formats milliseconds to a human-readable duration string
 * e.g., "1hr 36min left" or "45min left"
 */
function formatRemainingTime(remainingMs: number): string {
  const totalMinutes = Math.ceil(remainingMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0) {
    if (minutes > 0) {
      return `${hours}hr ${minutes}min left`;
    }
    return `${hours}hr left`;
  }
  return `${minutes}min left`;
}

export const WatchProgressBar: React.FC<WatchProgressBarProps> = ({
  viewOffset,
  duration,
  className = '',
  showRemainingTime = true
}) => {
  // Don't render if no progress or duration data
  if (!viewOffset || !duration || duration <= 0) {
    return null;
  }

  // Calculate progress percentage
  const progressPercent = Math.min((viewOffset / duration) * 100, 100);

  // Don't show progress bar if fully watched (>= 95%) or barely started (< 1%)
  if (progressPercent >= 95 || progressPercent < 1) {
    return null;
  }

  const remainingMs = duration - viewOffset;

  return (
    <div className={`w-full ${className}`}>
      {/* Progress bar */}
      <div className="w-full h-1 bg-white/30 overflow-hidden">
        <div
          className="h-full bg-plex-orange transition-all duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* Remaining time text */}
      {showRemainingTime && (
        <div className="text-white/70 text-xs mt-1.5">
          {formatRemainingTime(remainingMs)}
        </div>
      )}
    </div>
  );
};

WatchProgressBar.displayName = 'WatchProgressBar';
