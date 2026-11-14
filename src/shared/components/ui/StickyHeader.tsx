import React from 'react';
import { ChevronRight, LucideIcon, RefreshCw } from './icons';
import { useHeaderHeight } from '../../../shared/hooks/useHeaderHeight';
import { useSidebarLayout } from '../../hooks/useSidebarLayout';
import { DevelopmentBadge } from './DevelopmentBadge';
import { Link } from 'react-router-dom';

interface StickyHeaderProps {
  icon: LucideIcon;
  title: string;
  count?: number;
  countText?: string;
  isSticky: boolean;
  shouldShow: boolean;
  headerRef: React.RefObject<HTMLDivElement>;
  colorTheme?: 'orange' | 'green';
  onRefresh?: () => void;
  isRefreshing?: boolean;
  sectionId?: string; // Optional section ID for development display
  to?: string; // Optional route for clickable section titles
  onClick?: () => void; // Optional click handler (takes priority over `to` when provided)
}

export const StickyHeader: React.FC<StickyHeaderProps> = ({
  icon: Icon,
  title,
  count,
  countText,
  isSticky,
  shouldShow,
  headerRef,
  colorTheme = 'orange',
  onRefresh,
  isRefreshing = false,
  sectionId,
  to,
  onClick
}) => {
  const headerHeight = useHeaderHeight();
  const { fixedWithRightStyle } = useSidebarLayout();

  // Define color classes based on theme
  const colors = {
    orange: {
      icon: 'text-plex-orange',
      badge: 'bg-plex-orange/20 text-plex-orange',
      gradient: 'from-plex-orange/50'
    },
    green: {
      icon: 'text-green-400',
      badge: 'bg-green-400/20 text-green-400',
      gradient: 'from-green-400/50'
    }
  };

  const currentColors = colors[colorTheme];

  return (
    <div
      ref={headerRef}
      style={{ 
        top: `${headerHeight}px`, 
        position: 'fixed', 
        // Fixed, so it takes no space; never let a parent's space-y-* push it down.
        margin: 0,
        ...fixedWithRightStyle,
        zIndex: 20 
      }}
      className={`bg-plex-black/70 backdrop-blur-sm transition-all duration-300 ${
        isSticky && shouldShow ? 'translate-y-0 opacity-100' : 'translate-y-[-100%] opacity-0'
      }`}
    >
      <div className="w-full px-4 sm:px-6 lg:px-8 py-2 sm:py-3">
        <div className="flex items-center space-x-2 sm:space-x-3">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <Icon className={`h-5 w-5 sm:h-6 sm:w-6 flex-shrink-0 ${currentColors.icon}`} />
            {onClick ? (
              <button
                onClick={onClick}
                className="group min-w-0 inline-flex items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-plex-orange/60 rounded"
              >
                <h3 className="text-base sm:text-2xl font-bold text-white truncate group-hover:underline decoration-2 underline-offset-4 transition-all">
                  {title}
                </h3>
                <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-white/70 ml-1 flex-shrink-0 transition-all duration-200 group-hover:text-white group-hover:translate-x-0.5" />
              </button>
            ) : to ? (
              <Link
                to={to}
                className="group min-w-0 inline-flex items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-plex-orange/60 rounded"
              >
                <h3 className="text-base sm:text-2xl font-bold text-white truncate group-hover:underline decoration-2 underline-offset-4 transition-all">
                  {title}
                </h3>
                <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-white/70 ml-1 flex-shrink-0 transition-all duration-200 group-hover:text-white group-hover:translate-x-0.5" />
              </Link>
            ) : (
              <h3 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h3>
            )}
            {(count !== undefined || countText) && (
              <span className={`${currentColors.badge} px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-xs sm:text-sm font-medium flex-shrink-0`}>
                {countText || count}
              </span>
            )}
            {/* Development-only section ID badge */}
            {sectionId && <DevelopmentBadge sectionId={sectionId} />}
            {onRefresh && (
              <button
                onClick={onRefresh}
                disabled={isRefreshing}
                className="ml-1 sm:ml-2 p-1 sm:p-1.5 rounded-lg bg-plex-gray/50 hover:bg-plex-gray/70 transition-colors disabled:opacity-50 flex-shrink-0"
                title="Refresh"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 sm:h-4 sm:w-4 ${currentColors.icon} ${isRefreshing ? 'animate-spin' : ''}`}
                />
              </button>
            )}
          </div>
          <div className={`flex-1 h-px bg-gradient-to-r ${currentColors.gradient} to-transparent`}></div>
        </div>
      </div>
    </div>
  );
};