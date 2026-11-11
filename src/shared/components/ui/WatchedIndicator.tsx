import React from 'react';
import { CheckCircleWatched } from './icons';

interface WatchedIndicatorProps {
  // TV Show or Season modes
  isFullyWatched?: boolean;
  hasWatchedEpisodes?: boolean;
  unwatchedEpisodeCount?: number;

  // Episode/Movie mode
  isEpisodeWatched?: boolean;

  // Progress data for movies (shows remaining time when not fully watched)
  viewOffset?: number; // Progress in milliseconds
  duration?: number; // Total duration in milliseconds

  className?: string;
  size?: 'small' | 'medium' | 'large';

  /**
   * When true, shows the indicator below the poster with text label
   * When false, shows as an overlay badge (original behavior)
   */
  showAsLabel?: boolean;

  /**
   * When true, hides the progress bar (useful when progress bar is already shown elsewhere)
   */
  hideProgressBar?: boolean;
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

export const WatchedIndicator: React.FC<WatchedIndicatorProps> = ({
  isFullyWatched,
  hasWatchedEpisodes,
  unwatchedEpisodeCount,
  isEpisodeWatched,
  viewOffset,
  duration,
  className = 'absolute top-2 right-2 z-[5]',
  size = 'medium',
  showAsLabel = false,
  hideProgressBar = false
}) => {
  // Size configurations for badge mode
  const sizeClasses = {
    small: 'w-6 h-6',
    medium: 'w-8 h-8',
    large: 'w-10 h-10'
  };

  const iconSizes = {
    small: 'w-3 h-3',
    medium: 'w-4 h-4',
    large: 'w-5 h-5'
  };

  const textSizes = {
    small: 'text-xs',
    medium: 'text-xs',
    large: 'text-sm'
  };

  // Calculate progress info for movies
  const hasProgress = viewOffset && duration && duration > 0;
  const progressPercent = hasProgress ? Math.min((viewOffset / duration) * 100, 100) : 0;
  const isInProgress = hasProgress && progressPercent >= 1 && progressPercent < 95;
  const remainingMs = hasProgress ? duration - viewOffset : 0;

  // Determine what to show
  let showContent = false;
  let content: React.ReactNode = null;
  let tooltipText = "Watched";
  let labelText = "";
  let showProgressBar = false;

  // Episode/Movie mode - simple watched check
  if (isEpisodeWatched !== undefined) {
    // Prioritize showing in-progress state over watched state when there's active progress
    // This handles the case where user is rewatching a previously watched movie
    if (showAsLabel && isInProgress) {
      // In progress - just show remaining time text, no icon
      showContent = true;
      tooltipText = formatRemainingTime(remainingMs);
      labelText = formatRemainingTime(remainingMs);
      showProgressBar = true;
      content = null; // No icon for in-progress label mode
    } else if (isEpisodeWatched) {
      // Fully watched - show check_circle (simple checkmark)
      showContent = true;
      tooltipText = "Watched";
      labelText = "Watched";

      if (showAsLabel) {
        // Simple checkmark (no circle) for "watched" state in label mode
        content = (
          <svg
            className="w-5 h-5 text-white"
            fill="currentColor"
            viewBox="0 0 20 20"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              fillRule="evenodd"
              d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
              clipRule="evenodd"
            />
          </svg>
        );
      } else {
        content = (
          <svg
            className={`${iconSizes[size]} text-white`}
            fill="currentColor"
            viewBox="0 0 20 20"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              fillRule="evenodd"
              d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
              clipRule="evenodd"
            />
          </svg>
        );
      }
    }
  }
  // TV Show/Season mode - complex logic
  else if (isFullyWatched !== undefined || hasWatchedEpisodes !== undefined) {
    if (isFullyWatched) {
      // Show checkmark if fully watched
      showContent = true;
      tooltipText = "Full season watched";
      labelText = "Watched";

      if (showAsLabel) {
        content = <CheckCircleWatched className="w-5 h-5 text-white" />;
      } else {
        content = (
          <svg
            className={`${iconSizes[size]} text-white`}
            fill="currentColor"
            viewBox="0 0 20 20"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              fillRule="evenodd"
              d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
              clipRule="evenodd"
            />
          </svg>
        );
      }
    } else if (unwatchedEpisodeCount !== undefined && unwatchedEpisodeCount > 0) {
      // Show number of unwatched episodes (whether or not any episodes have been watched)
      showContent = true;
      tooltipText = `${unwatchedEpisodeCount} episode${unwatchedEpisodeCount === 1 ? '' : 's'} unwatched`;
      labelText = `${unwatchedEpisodeCount} unwatched`;
      content = (
        <div className={`text-white ${textSizes[size]} font-bold`}>
          {unwatchedEpisodeCount}
        </div>
      );
    }
    // If no episodes are available or watched, no indicator is shown
  }

  if (!showContent) return null;

  // Label mode - shows below poster with icon and text
  if (showAsLabel) {
    return (
      <div className={className}>
        <div className="flex items-center gap-1.5">
          {content}
          <span className="text-white/70 text-sm">{labelText}</span>
        </div>
        {/* Progress bar for in-progress movies (can be hidden if already shown elsewhere) */}
        {showProgressBar && !hideProgressBar && (
          <div className="mt-1 w-full">
            <div className="w-full h-1 bg-white/30 rounded-full overflow-hidden">
              <div
                className="h-full bg-plex-orange transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // Badge mode - original overlay behavior
  return (
    <div className={className}>
      <div
        className={`flex items-center justify-center ${sizeClasses[size]} bg-black bg-opacity-80 shadow-lg cursor-default`}
        title={tooltipText}
      >
        {content}
      </div>
    </div>
  );
};
