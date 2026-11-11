import React from 'react';
import { useAuth } from '../../../features/authentication/AuthContext';
import { useFollows } from '../../contexts/FollowsContext';
import { PlusOne } from '../ui/icons';

interface FollowChipProps {
  contentType: 'movie' | 'show';
  tmdbId: number;
  isOwnRequest?: boolean;
}

const KEY = (t: 'movie' | 'show', id: number) => `${t}:${id}`;

export const FollowChip: React.FC<FollowChipProps> = ({ contentType, tmdbId, isOwnRequest }) => {
  const { isAuthenticated } = useAuth();
  const { followedMovieIds, followedShowIds, followerCounts, follow, unfollow } = useFollows();

  if (!isAuthenticated) return null;

  const isFollowed =
    contentType === 'movie' ? followedMovieIds.has(tmdbId) : followedShowIds.has(tmdbId);
  const count = followerCounts.get(KEY(contentType, tmdbId)) ?? 0;

  const onClick = async (e: React.MouseEvent) => {
    // Stop the click from bubbling up — the chip may sit inside click-to-navigate ancestors
    // (e.g. on a card) and we don't want a follow tap to also navigate to the detail page.
    e.stopPropagation();
    if (isOwnRequest) return;
    try {
      if (isFollowed) await unfollow(contentType, tmdbId);
      else await follow(contentType, tmdbId);
    } catch {
      // Context already reverted; the chip will re-render with prior state.
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isOwnRequest}
      aria-pressed={isFollowed}
      aria-label={`${isFollowed ? 'Untrack' : 'Follow'} this title`}
      className={[
        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium border transition-colors',
        isFollowed
          ? 'bg-plex-orange/20 border-plex-orange text-plex-orange'
          : 'bg-white/5 border-white/20 text-white/80 hover:bg-white/10',
        isOwnRequest ? 'opacity-50 cursor-not-allowed' : '',
      ].join(' ')}
    >
      <PlusOne className="w-4 h-4" />
      <span>{isFollowed ? 'Tracking' : 'Follow'}</span>
      <span className="opacity-80">· {count}</span>
    </button>
  );
};
FollowChip.displayName = 'FollowChip';
