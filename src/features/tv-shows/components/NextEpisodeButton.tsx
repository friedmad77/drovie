import React, { useMemo } from 'react';
import { Season } from '../../../shared/types';
import { calculateNextUnwatchedEpisode } from '../../../shared/utils/seasonUtils';
import { Button } from '../../../shared/components/ui/Button';
import { Play, Loader2 } from '../../../shared/components/ui/icons';

/** Circular progress indicator for resume state */
const CircleProgress: React.FC<{ percent: number; size?: number }> = ({ percent, size = 20 }) => {
  const strokeWidth = 2.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percent / 100) * circumference;

  return (
    <svg width={size} height={size} className="mr-2 -ml-0.5" viewBox={`0 0 ${size} ${size}`}>
      {/* Background circle */}
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        opacity={0.3}
      />
      {/* Progress arc */}
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
};

interface NextEpisodeButtonProps {
  seasons: Season[];
  seasonNumber?: number;  // For season-level, undefined for show-level
  showId: number;  // TV show ID for URL construction
  onPlay: (ratingKey: string, resumeOffset?: number, episodeTitle?: string) => void;  // Callback to start playback
  context?: 'show' | 'season';  // Controls label format: show includes season number, season omits it
  className?: string;
  isLoading?: boolean;  // External loading state (page still fetching seasons)
}

export const NextEpisodeButton: React.FC<NextEpisodeButtonProps> = ({
  seasons,
  seasonNumber,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  showId: _showId,
  onPlay,
  context = 'show',
  className = '',
  isLoading = false
}) => {
  // Calculate next episode to play
  const result = useMemo(() => {
    return calculateNextUnwatchedEpisode(seasons, { seasonNumber, skipUnavailable: true });
  }, [seasons, seasonNumber]);

  // API failure fallback: Find first available episode when enrichment fails
  const firstAvailableEpisode = useMemo(() => {
    const targetSeasons = seasonNumber
      ? seasons.filter(s => s.season_number === seasonNumber)
      : seasons.filter(s => s.season_number > 0).sort((a, b) => a.season_number - b.season_number);

    for (const season of targetSeasons) {
      const episode = season.episodes?.find(ep => ep.isAvailableOnPlex === true);
      if (episode) {
        return { episode, seasonNumber: season.season_number };
      }
    }
    return null;
  }, [seasons, seasonNumber]);

  // Format compact episode reference for resume: "S2 E3"
  const formatCompactRef = (s: number, e: number): string => {
    if (context === 'season') {
      return `E${e}`;
    }
    return `S${s} E${e}`;
  };

  // Format full episode reference for play/rewatch
  const formatEpisodeRef = (s: number, e: number): string => {
    if (context === 'season') {
      return `Episode ${e}`;
    }
    return `Season ${s} Episode ${e}`;
  };

  // Format remaining time as human-readable string
  const formatRemainingTime = (ms: number): string => {
    const totalMinutes = Math.round(ms / 60000);
    if (totalMinutes < 1) return '<1m left';
    if (totalMinutes < 60) return `${totalMinutes}m left`;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return minutes > 0 ? `${hours}h ${minutes}m left` : `${hours}h left`;
  };

  // Determine if this is a resume state
  const isResume = result && result.remainingTime && result.remainingTime > 0;

  // Calculate progress percentage for resume
  const progressPercent = useMemo(() => {
    if (!isResume || !result) return 0;
    const duration = result.episode.watchStatus?.duration || 0;
    const viewOffset = result.episode.watchStatus?.viewOffset || 0;
    return duration > 0 ? (viewOffset / duration) * 100 : 0;
  }, [isResume, result]);

  // Generate button label based on state
  const getButtonLabel = (): React.ReactNode => {
    if (!result) {
      // Fallback case: enrichment failed but episodes exist
      if (firstAvailableEpisode) {
        return `Play ${formatEpisodeRef(firstAvailableEpisode.seasonNumber, firstAvailableEpisode.episode.episode_number)}`;
      }
      return 'Request Episodes';
    }

    const { seasonNumber: s, episodeNumber: e, isRewatch, remainingTime } = result;

    if (isRewatch) {
      return `Rewatch ${formatEpisodeRef(s, e)}`;
    }

    if (remainingTime && remainingTime > 0) {
      return (
        <>
          Resume {formatCompactRef(s, e)}
          <span className="opacity-60 mx-1">·</span>
          <span className="opacity-80">{formatRemainingTime(remainingTime)}</span>
        </>
      );
    }

    return `Play ${formatEpisodeRef(s, e)}`;
  };

  // Handle button click
  const handleClick = () => {
    let ratingKey: string | undefined;
    let resumeOffset: number | undefined;
    let episodeTitle: string | undefined;

    if (result) {
      ratingKey = result.episode.watchStatus?.plexRatingKey;
      resumeOffset = result.remainingTime ? result.episode.watchStatus?.viewOffset : undefined;
      episodeTitle = result.episode.name;
    } else if (firstAvailableEpisode) {
      // Fallback: use first available episode
      ratingKey = firstAvailableEpisode.episode.watchStatus?.plexRatingKey;
      episodeTitle = firstAvailableEpisode.episode.name;
    }

    if (ratingKey) {
      onPlay(ratingKey, resumeOffset, episodeTitle);
    }
  };

  // Use default width classes only when no width class is provided
  const widthClass = className.includes('w-') ? '' : 'w-full sm:w-auto';

  // Loading state
  if (isLoading) {
    return (
      <Button
        variant="primary"
        size="md"
        disabled
        className={`${widthClass} ${className}`}
      >
        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        Loading...
      </Button>
    );
  }

  // No available episodes - don't render button
  if (!result && !firstAvailableEpisode) {
    return null;
  }

  // Get rating key to determine if button should be disabled
  const hasRatingKey = result?.episode.watchStatus?.plexRatingKey || firstAvailableEpisode?.episode.watchStatus?.plexRatingKey;

  return (
    <Button
      variant="primary"
      size="md"
      className={`${widthClass} ${className}`}
      onClick={handleClick}
      disabled={!hasRatingKey}
    >
      {isResume ? (
        <CircleProgress percent={progressPercent} />
      ) : (
        <Play className="h-4 w-4 mr-2 fill-current" />
      )}
      {getButtonLabel()}
    </Button>
  );
};

// Add displayName for production build compatibility
NextEpisodeButton.displayName = 'NextEpisodeButton';
