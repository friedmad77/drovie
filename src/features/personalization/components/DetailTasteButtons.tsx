import React from 'react';
import { ThumbUp, ThumbUpFilled, ThumbDown, ThumbDownFilled } from '../../../shared/components/ui/icons';
import { Tooltip } from '../../../shared/components/ui/Tooltip';
import type { ExplicitMark } from '../types';
import { useWiggle } from '../hooks/useWiggle';

type Variant = 'all' | 'mobile' | 'desktop';

interface DetailTasteButtonsProps {
  likeMark?: ExplicitMark;
  isMarkPending?: boolean;
  onToggleLike?: () => void;
  onToggleDislike?: () => void;
  /**
   * Which responsive variant(s) to render. Default 'all' renders both
   * (the inner Tailwind classes hide whichever is wrong for the current
   * viewport). Use 'mobile' / 'desktop' to render only one variant when
   * the surrounding row is itself viewport-gated.
   */
  variant?: Variant;
}

type ThumbKind = 'like' | 'dislike';

interface ButtonConfig {
  kind: ThumbKind;
  active: boolean;
  IconActive: React.ComponentType<{ className?: string }>;
  IconInactive: React.ComponentType<{ className?: string }>;
  tooltipActive: string;
  tooltipInactive: string;
  mobileLabelActive: string;
  mobileLabelInactive: string;
  mobileActiveClasses: string;
  desktopActiveClasses: string;
  onClick: () => void;
}

const MOBILE_INACTIVE_CLASSES = 'bg-white/10 border-white/20 text-white hover:bg-white/20';
const DESKTOP_INACTIVE_CLASSES = 'text-white hover:text-gray-300 hover:bg-white/10';

export const DetailTasteButtons: React.FC<DetailTasteButtonsProps> = ({
  likeMark = 'none',
  isMarkPending = false,
  onToggleLike,
  onToggleDislike,
  variant = 'all'
}) => {
  const { active: wiggling, fire: fireWiggle } = useWiggle<ThumbKind>();

  if (!onToggleLike && !onToggleDislike) return null;

  const liked = likeMark === 'liked';
  const disliked = likeMark === 'disliked';

  const buttons: ButtonConfig[] = [];
  if (onToggleLike) {
    buttons.push({
      kind: 'like',
      active: liked,
      IconActive: ThumbUpFilled,
      IconInactive: ThumbUp,
      tooltipActive: 'Remove Like',
      tooltipInactive: 'Like',
      mobileLabelActive: 'Liked',
      mobileLabelInactive: 'Like',
      mobileActiveClasses: 'bg-plex-orange/30 border-plex-orange/50 text-plex-orange hover:bg-plex-orange/40',
      desktopActiveClasses: 'text-plex-orange hover:text-orange-300 hover:bg-plex-orange/10',
      onClick: onToggleLike
    });
  }
  if (onToggleDislike) {
    buttons.push({
      kind: 'dislike',
      active: disliked,
      IconActive: ThumbDownFilled,
      IconInactive: ThumbDown,
      tooltipActive: 'Remove Dislike',
      tooltipInactive: 'Not for Me',
      mobileLabelActive: 'Not For Me',
      mobileLabelInactive: 'Dislike',
      mobileActiveClasses: 'bg-white/20 border-white/40 text-white hover:bg-white/30',
      desktopActiveClasses: DESKTOP_INACTIVE_CLASSES,
      onClick: onToggleDislike
    });
  }

  // A press wiggles the thumb, like the cards do, then toggles the mark.
  const press = (b: ButtonConfig) => {
    fireWiggle(b.kind);
    b.onClick();
  };

  const showMobile = variant !== 'desktop';
  const showDesktop = variant !== 'mobile';
  const pendingClass = isMarkPending ? 'opacity-50 cursor-not-allowed' : '';
  const mobileVisibility = variant === 'all' ? 'lg:hidden' : '';

  return (
    <>
      {showMobile && buttons.map((b) => {
        const Icon = b.active ? b.IconActive : b.IconInactive;
        const tooltip = b.active ? b.tooltipActive : b.tooltipInactive;
        const mobileChrome = b.active ? b.mobileActiveClasses : MOBILE_INACTIVE_CLASSES;
        return (
          <div key={b.kind} className={`flex flex-col items-center ${mobileVisibility}`}>
            <Tooltip content={tooltip} position="top">
              <button
                onClick={() => press(b)}
                disabled={isMarkPending}
                aria-pressed={b.active}
                className={`flex items-center justify-center w-10 h-10 backdrop-blur-xl rounded-full shadow-lg transition-all duration-200 border ${mobileChrome} ${pendingClass}`}
              >
                <span className={`inline-flex ${wiggling === b.kind ? 'animate-thumb-wiggle' : ''}`}>
                  <Icon className="h-5 w-5" />
                </span>
              </button>
            </Tooltip>
            <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">
              {b.active ? b.mobileLabelActive : b.mobileLabelInactive}
            </span>
          </div>
        );
      })}
      {showDesktop && (
        <DesktopCluster
          buttons={buttons}
          hasSelection={liked || disliked}
          wiggling={wiggling}
          pendingClass={pendingClass}
          isMarkPending={isMarkPending}
          onPress={press}
          visibility={variant === 'all' ? 'hidden lg:block' : 'block'}
        />
      )}
    </>
  );
};

interface DesktopClusterProps {
  buttons: ButtonConfig[];
  hasSelection: boolean;
  wiggling: ThumbKind | null;
  pendingClass: string;
  isMarkPending: boolean;
  onPress: (b: ButtonConfig) => void;
  visibility: string;
}

// Desktop: the same select-and-merge the poster cards do (CardThumbs). With no
// mark the two thumbs sit side by side. Picking one slides the other under it
// and fades it out, and the cluster narrows to one slot so the rest of the row
// closes up behind it. Hovering (or tabbing into) the cluster spreads it again
// so the mark can be swapped. Touch screens have no hover to re-spread with,
// so there the pair stays apart, as it does on cards.
//
// The step between the two slots is a 36px button plus the row's gap-3, so a
// spread cluster lines up with the buttons around it.
//
// Every modifier class is a full literal string for Tailwind's scanner (see
// the note in CardThumbs).
const FINE = {
  // Cluster width: two slots, or one when a mark is set. These sit on the
  // group element itself, so they take plain hover/focus-within: group-* only
  // matches descendants.
  spread: 'w-[84px]',
  collapsed:
    'w-[84px] [@media(hover:hover)_and_(pointer:fine)]:w-9 [@media(hover:hover)_and_(pointer:fine)]:hover:w-[84px] [@media(hover:hover)_and_(pointer:fine)]:focus-within:w-[84px]',
  // The second slot's button: rests in the first slot while a mark is set.
  secondSlot: 'translate-x-12',
  secondSlotCollapsed:
    'translate-x-12 [@media(hover:hover)_and_(pointer:fine)]:translate-x-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/thumbs:translate-x-12 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within/thumbs:translate-x-12',
  // The unselected thumb while a mark is set: hidden until the cluster spreads.
  swapTarget:
    '[@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:group-hover/thumbs:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover/thumbs:pointer-events-auto [@media(hover:hover)_and_(pointer:fine)]:group-focus-within/thumbs:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within/thumbs:pointer-events-auto'
};

const DesktopCluster: React.FC<DesktopClusterProps> = ({
  buttons,
  hasSelection,
  wiggling,
  pendingClass,
  isMarkPending,
  onPress,
  visibility
}) => (
  <div
    className={`${visibility} relative h-9 shrink-0 group/thumbs transition-[width] duration-300 ease-out motion-reduce:transition-none ${
      buttons.length > 1 ? (hasSelection ? FINE.collapsed : FINE.spread) : 'w-9'
    }`}
  >
    {buttons.map((b, i) => {
      const Icon = b.active ? b.IconActive : b.IconInactive;
      const tooltip = b.active ? b.tooltipActive : b.tooltipInactive;
      const chrome = b.active ? b.desktopActiveClasses : DESKTOP_INACTIVE_CLASSES;
      const position = i === 0 ? 'translate-x-0' : hasSelection ? FINE.secondSlotCollapsed : FINE.secondSlot;
      const visibilityClass = hasSelection && !b.active ? FINE.swapTarget : '';
      // The marked thumb sits on top, so the one merging under it slides behind.
      const layer = b.active ? 'z-10' : 'z-0';
      return (
        <Tooltip
          key={b.kind}
          content={tooltip}
          position="top"
          className={`!absolute left-0 top-0 transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none ${position} ${visibilityClass} ${layer}`}
        >
          <button
            onClick={() => onPress(b)}
            disabled={isMarkPending}
            aria-pressed={b.active}
            aria-label={tooltip}
            className={`flex items-center p-2 rounded-md transition-colors duration-200 ${chrome} ${pendingClass}`}
          >
            <span className={`inline-flex ${wiggling === b.kind ? 'animate-thumb-wiggle' : ''}`}>
              <Icon className="h-5 w-5" />
            </span>
          </button>
        </Tooltip>
      );
    })}
  </div>
);
