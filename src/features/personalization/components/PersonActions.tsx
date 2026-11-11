import React from 'react';
import { ThumbUp, ThumbUpFilled, ThumbDown, ThumbDownFilled } from '../../../shared/components/ui/icons';
import { useExplicitMark } from '../hooks/useExplicitMark';
import { useWiggle } from '../hooks/useWiggle';

interface PersonActionsProps {
  personId: number | undefined;
  /** Compact (drawer) vs comfortable (desktop page) sizing. */
  size?: 'compact' | 'default';
  className?: string;
}

// Tap-driven Like / Not-for-me pills for the Person detail view. Unlike
// PersonThumbs (which lives on a hovered cast thumbnail), this variant is
// always visible and finger-sized.
export const PersonActions: React.FC<PersonActionsProps> = ({
  personId,
  size = 'default',
  className,
}) => {
  const { mark, isPending, toggleLike, toggleDislike } = useExplicitMark(personId, 'person');
  const { active: wiggling, fire: fireWiggle } = useWiggle<'like' | 'dislike'>();

  if (!personId) return null;

  const liked = mark === 'liked';
  const disliked = mark === 'disliked';

  const handleLike = () => { fireWiggle('like'); void toggleLike(); };
  const handleDislike = () => { fireWiggle('dislike'); void toggleDislike(); };

  const sizeCls = size === 'compact'
    ? 'px-3 py-1.5 text-xs gap-1.5'
    : 'px-4 py-2 text-sm gap-2';

  const pillBase = 'inline-flex items-center justify-center rounded-full font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
  const pillInactive = 'bg-white/10 text-white border border-white/25 hover:bg-white/20';
  const pillActive = 'bg-plex-orange text-black';

  const LikeIcon = liked ? ThumbUpFilled : ThumbUp;
  const DislikeIcon = disliked ? ThumbDownFilled : ThumbDown;

  return (
    <div className={`flex items-center gap-3 ${className ?? ''}`}>
      <button
        type="button"
        onClick={handleLike}
        disabled={isPending}
        className={`${pillBase} ${sizeCls} ${liked ? pillActive : pillInactive}`}
        aria-label={liked ? 'Remove like' : 'Like'}
        aria-pressed={liked}
      >
        <span className={`inline-flex ${wiggling === 'like' ? 'animate-thumb-wiggle' : ''}`}>
          <LikeIcon className="w-4 h-4" />
        </span>
        <span>{liked ? 'Liked' : 'Like'}</span>
      </button>
      <button
        type="button"
        onClick={handleDislike}
        disabled={isPending}
        className={`${pillBase} ${sizeCls} ${disliked ? pillActive : pillInactive}`}
        aria-label={disliked ? 'Remove dislike' : 'Not for me'}
        aria-pressed={disliked}
      >
        <span className={`inline-flex ${wiggling === 'dislike' ? 'animate-thumb-wiggle' : ''}`}>
          <DislikeIcon className="w-4 h-4" />
        </span>
        <span>Not for me</span>
      </button>
    </div>
  );
};
