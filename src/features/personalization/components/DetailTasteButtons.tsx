import React from 'react';
import { ThumbUp, ThumbUpFilled, ThumbDown, ThumbDownFilled } from '../../../shared/components/ui/icons';
import { Tooltip } from '../../../shared/components/ui/Tooltip';
import type { ExplicitMark } from '../types';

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

interface ButtonConfig {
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
  if (!onToggleLike && !onToggleDislike) return null;

  const liked = likeMark === 'liked';
  const disliked = likeMark === 'disliked';

  const buttons: ButtonConfig[] = [];
  if (onToggleLike) {
    buttons.push({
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

  const showMobile = variant !== 'desktop';
  const showDesktop = variant !== 'mobile';
  const pendingClass = isMarkPending ? 'opacity-50 cursor-not-allowed' : '';

  return (
    <>
      {buttons.map((b, i) => {
        const Icon = b.active ? b.IconActive : b.IconInactive;
        const tooltip = b.active ? b.tooltipActive : b.tooltipInactive;
        const mobileChrome = b.active ? b.mobileActiveClasses : MOBILE_INACTIVE_CLASSES;
        const desktopChrome = b.active ? b.desktopActiveClasses : DESKTOP_INACTIVE_CLASSES;
        const mobileVisibility = variant === 'all' ? 'lg:hidden' : '';
        const desktopVisibility = variant === 'all' ? 'hidden lg:flex' : 'flex';

        return (
          <React.Fragment key={i}>
            {showMobile && (
              <div className={`flex flex-col items-center ${mobileVisibility}`}>
                <Tooltip content={tooltip} position="top">
                  <button
                    onClick={b.onClick}
                    disabled={isMarkPending}
                    className={`flex items-center justify-center w-10 h-10 backdrop-blur-xl rounded-full shadow-lg transition-all duration-200 border ${mobileChrome} ${pendingClass}`}
                  >
                    <Icon className="h-5 w-5" />
                  </button>
                </Tooltip>
                <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">
                  {b.active ? b.mobileLabelActive : b.mobileLabelInactive}
                </span>
              </div>
            )}
            {showDesktop && (
              <Tooltip content={tooltip} position="top">
                <button
                  onClick={b.onClick}
                  disabled={isMarkPending}
                  className={`${desktopVisibility} items-center p-2 rounded-md transition-all duration-200 ${desktopChrome} ${pendingClass}`}
                >
                  <Icon className="h-5 w-5" />
                </button>
              </Tooltip>
            )}
          </React.Fragment>
        );
      })}
    </>
  );
};
