import React from 'react';
import { ThumbUp, ThumbUpFilled, ThumbDown, ThumbDownFilled } from '../../../shared/components/ui/icons';
import type { ExplicitMark } from '../types';
import { useWiggle } from '../hooks/useWiggle';

interface CardThumbsProps {
  likeMark?: ExplicitMark;
  onToggleLike?: () => void | Promise<void>;
  onToggleDislike?: () => void | Promise<void>;
  className?: string;
  /**
   * Where the selected-only button sits when collapsed.
   * - `right` (default): aligned with the card's `⋮` menu — for movie/tv/episode cards.
   * - `center`: centered in the slot — used by actor/person cards.
   */
  collapseAlign?: 'right' | 'center';
}

// Bottom-right poster overlay for movie/tv cards. On desktop a selected
// thumb persists at 90% opacity after the card is unhovered — so the
// user can glance across a shelf and see what they've already rated.
// Hovering the card or button restores full opacity and chrome; hovering
// the thumbs cluster re-spreads so the user can swap. Touch devices see
// the full cluster always (no persistent-ghost phase).
//
// IMPORTANT: every modifier class below is written as a full literal
// string. Tailwind's content scanner only finds classes it can see in
// the source as complete strings — composing modifier prefixes via
// template literals (`${prefix}:opacity-0`) silently drops the rule
// because the scanner can't reconstruct the full class name. If you
// add a new modifier class here, write the full string verbatim.
export const CardThumbs: React.FC<CardThumbsProps> = ({
  likeMark = 'none',
  onToggleLike,
  onToggleDislike,
  className,
  collapseAlign = 'right'
}) => {
  const { active: wiggling, fire: fireWiggle } = useWiggle<'like' | 'dislike'>();

  if (!onToggleLike || !onToggleDislike) return null;

  const liked = likeMark === 'liked';
  const disliked = likeMark === 'disliked';
  const hasSelection = liked || disliked;

  const stop = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };

  const handleLike = (e: React.MouseEvent) => {
    stop(e);
    fireWiggle('like');
    void onToggleLike();
  };

  const handleDislike = (e: React.MouseEvent) => {
    stop(e);
    fireWiggle('dislike');
    void onToggleDislike();
  };

  const baseBtn =
    'absolute top-0 flex items-center justify-center w-7 h-7 rounded-full transition-all duration-300';

  // Positions: when a selection exists, the selected button collapses to the
  // right edge (card context, aligned with `⋮`) or the center (person context);
  // hovering the thumbs group re-spreads so the user can switch.
  let likeX: string;
  let dislikeX: string;
  if (!hasSelection) {
    likeX = '-translate-x-[18px]';
    dislikeX = 'translate-x-[18px]';
  } else if (collapseAlign === 'right') {
    // Both buttons rest at the right edge; on thumbs-hover, like moves left
    // while dislike stays put — net effect is a spread.
    likeX = 'translate-x-[18px] [@media(hover:hover)_and_(pointer:fine)]:group-hover/thumbs:-translate-x-[18px]';
    dislikeX = 'translate-x-[18px]';
  } else {
    // Both rest centered; thumbs-hover spreads them symmetrically.
    likeX = 'translate-x-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/thumbs:-translate-x-[18px]';
    dislikeX = 'translate-x-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/thumbs:translate-x-[18px]';
  }

  // Per-button visibility — full literal classes for Tailwind's scanner.
  // - selected: persistent at 90% opacity; card-hover or direct button-hover restores 100%.
  // - swap-target: hidden unless thumbs cluster is hovered (desktop only).
  // - no-selection: hidden on desktop-unhovered, revealed on card-hover, always visible on touch.
  const selectedVisibility =
    'opacity-90 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 hover:opacity-100';
  const swapTargetVisibility =
    'opacity-0 pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:group-hover/thumbs:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover/thumbs:pointer-events-auto';
  const noSelectionVisibility =
    'opacity-100 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover:pointer-events-auto';

  const likeVisibility = liked
    ? selectedVisibility
    : disliked
      ? swapTargetVisibility
      : noSelectionVisibility;
  const dislikeVisibility = disliked
    ? selectedVisibility
    : liked
      ? swapTargetVisibility
      : noSelectionVisibility;

  // Chrome: the button surface (bg, border, backdrop-blur, drop-shadow).
  // Selected state renders as a bare thumb icon (transparent bg + 1px-outline-via-stacked-drop-shadows
  // + soft shadow). Card-hover or button-hover restores the full pill.
  const selectedChrome =
    'bg-transparent backdrop-blur-none border border-transparent ' +
    '[filter:drop-shadow(1px_0_0_black)_drop-shadow(-1px_0_0_black)_drop-shadow(0_1px_0_black)_drop-shadow(0_-1px_0_black)_drop-shadow(0_2px_6px_rgba(0,0,0,0.95))] ' +
    '[@media(hover:hover)_and_(pointer:fine)]:group-hover:bg-black/80 [@media(hover:hover)_and_(pointer:fine)]:group-hover:backdrop-blur-sm [@media(hover:hover)_and_(pointer:fine)]:group-hover:border-plex-orange/60 [@media(hover:hover)_and_(pointer:fine)]:group-hover:[filter:none] ' +
    'hover:bg-black/80 hover:backdrop-blur-sm hover:border-plex-orange/60 hover:[filter:none]';
  const defaultChrome = 'bg-black/70 backdrop-blur-sm border border-white/20';

  const likeChrome = liked ? selectedChrome : defaultChrome;
  const dislikeChrome = disliked ? selectedChrome : defaultChrome;

  const likeColor = liked
    ? 'text-plex-orange'
    : 'text-white/90 hover:text-white hover:bg-black/85';
  const dislikeColor = disliked
    ? 'text-plex-orange'
    : 'text-white/90 hover:text-white hover:bg-black/85';

  const LikeIcon = liked ? ThumbUpFilled : ThumbUp;
  const DislikeIcon = disliked ? ThumbDownFilled : ThumbDown;

  return (
    <div
      className={`relative w-16 h-7 group/thumbs ${className ?? ''}`}
      onClick={stop}
    >
      <div className="absolute inset-0 flex items-center justify-center">
        <button
          type="button"
          onClick={handleLike}
          className={`${baseBtn} ${likeX} ${likeVisibility} ${likeChrome} ${likeColor}`}
          aria-label={liked ? 'Remove like' : 'Like'}
          aria-pressed={liked}
        >
          <span className={`inline-flex ${wiggling === 'like' ? 'animate-thumb-wiggle' : ''}`}>
            <LikeIcon className="w-3.5 h-3.5" />
          </span>
        </button>
        <button
          type="button"
          onClick={handleDislike}
          className={`${baseBtn} ${dislikeX} ${dislikeVisibility} ${dislikeChrome} ${dislikeColor}`}
          aria-label={disliked ? 'Remove dislike' : 'Not for me'}
          aria-pressed={disliked}
        >
          <span className={`inline-flex ${wiggling === 'dislike' ? 'animate-thumb-wiggle' : ''}`}>
            <DislikeIcon className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>
    </div>
  );
};
