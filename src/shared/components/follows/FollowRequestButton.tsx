import React from 'react';
import { Button } from '../ui/Button';
import { PlusOne } from '../ui/icons';
import { useAuth } from '../../../features/authentication/AuthContext';
import { useFollows } from '../../contexts/FollowsContext';

interface FollowRequestButtonProps {
  contentType: 'movie' | 'show';
  tmdbId: number;
  /**
   * When provided, suppresses the follow toggle (e.g. the caller already
   * detected the user owns this request) and renders the disabled-Requested
   * fallback the legacy button used to show.
   */
  isOwnRequest?: boolean;
  className?: string;
}

const FOLLOWED_KEY = (contentType: 'movie' | 'show', tmdbId: number) =>
  `${contentType}:${tmdbId}`;

const RequestedCheckIcon = () => (
  <svg className="h-4 w-4 mr-2" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" />
  </svg>
);

export const FollowRequestButton: React.FC<FollowRequestButtonProps> = ({
  contentType,
  tmdbId,
  isOwnRequest = false,
  className = 'w-full',
}) => {
  const { isAuthenticated } = useAuth();
  const { followedMovieIds, followedShowIds, followerCounts, follow, unfollow } = useFollows();

  // Guests and the request's own owner see the legacy disabled "Requested" pill —
  // following is structurally not allowed in either case.
  if (!isAuthenticated || isOwnRequest) {
    return (
      <Button disabled className={`${className} opacity-70 cursor-default`}>
        <RequestedCheckIcon />
        Requested
      </Button>
    );
  }

  const isFollowed =
    contentType === 'movie'
      ? followedMovieIds.has(tmdbId)
      : followedShowIds.has(tmdbId);
  const count = followerCounts.get(FOLLOWED_KEY(contentType, tmdbId)) ?? 0;

  const onClick = async () => {
    try {
      if (isFollowed) await unfollow(contentType, tmdbId);
      else await follow(contentType, tmdbId);
    } catch {
      // FollowsContext already reverted the optimistic adjust.
    }
  };

  return (
    <Button
      type="button"
      onClick={onClick}
      aria-pressed={isFollowed}
      aria-label={`${isFollowed ? 'Untrack' : 'Follow'} this request`}
      className={className}
    >
      {isFollowed ? <RequestedCheckIcon /> : <PlusOne className="h-4 w-4 mr-2" />}
      {isFollowed ? 'Tracking' : 'Follow Request'}
      <span className="ml-1.5 opacity-80">· {count}</span>
    </Button>
  );
};
FollowRequestButton.displayName = 'FollowRequestButton';
