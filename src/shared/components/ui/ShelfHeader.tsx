import React from 'react';
import { ChevronRight, RefreshCw } from './icons';
import { DevelopmentBadge } from './DevelopmentBadge';

interface ShelfHeaderProps {
  title: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  sectionId?: string;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  onTitleClick?: () => void;
  /** Pin the title row under the app header while its shelf scrolls (Home/Discover). Must render as a direct child of a `.shelf-section`. */
  sticky?: boolean;
  /** Rendered after the orange rule, at the row's far end (e.g. a progress count). */
  trailing?: React.ReactNode;
}

export const ShelfHeader: React.FC<ShelfHeaderProps> = ({
  title,
  subtitle,
  icon: Icon,
  sectionId,
  onRefresh,
  isRefreshing = false,
  onTitleClick,
  sticky = false,
  trailing,
}) => {
  const titleElement = onTitleClick ? (
    <button
      onClick={onTitleClick}
      className="group min-w-0 inline-flex items-center"
      type="button"
    >
      <h2 className="text-base sm:text-2xl font-bold text-white truncate group-hover:underline decoration-2 underline-offset-4 transition-all">{title}</h2>
      <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-white/70 ml-1 flex-shrink-0 transition-all duration-200 group-hover:text-white group-hover:translate-x-0.5" />
    </button>
  ) : (
    <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
  );

  const row = (
      <div className={`flex items-center space-x-2 sm:space-x-3${sticky ? ' shelf-sticky-header' : ''}`}>
        <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
          <Icon className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
          {titleElement}
          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={isRefreshing}
              className="ml-1 sm:ml-2 p-1 sm:p-1.5 rounded-lg bg-plex-gray/50 hover:bg-plex-gray/70 transition-colors disabled:opacity-50 flex-shrink-0"
              title="Refresh"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 sm:h-4 sm:w-4 text-plex-orange ${isRefreshing ? 'animate-spin' : ''}`}
              />
            </button>
          )}
          {sectionId && <DevelopmentBadge sectionId={sectionId} />}
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        {trailing}
      </div>
  );

  if (sticky) {
    // A fragment, so the sticky row's containing block is the whole shelf
    // (that's what lets the next shelf push it out). The subtitle scrolls away.
    return (
      <>
        {row}
        {subtitle && (
          <p className="shelf-subtitle mb-4 sm:mb-6 text-xs leading-5 text-gray-400">{subtitle}</p>
        )}
      </>
    );
  }

  return (
    <div className="mb-4 sm:mb-6">
      {row}
      {subtitle && (
        <p className="mt-2 text-xs leading-5 text-gray-400">{subtitle}</p>
      )}
    </div>
  );
};
