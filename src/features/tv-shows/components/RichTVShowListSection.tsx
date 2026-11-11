import React, { useState, useRef, useCallback } from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { TVShow } from '../../../shared/types';
import { TVShowCard } from './TVShowCard';
import { CompactTVShowCard } from './CompactTVShowCard';
import { useHorizontalScroll } from '../../../shared/hooks/useHorizontalScroll';
import { DevelopmentBadge } from '../../../shared/components/ui/DevelopmentBadge';
import { RefreshCw } from '../../../shared/components/ui/icons';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';

interface RichTVShowListSectionProps {
  /** Section title displayed in header */
  title: string;

  /** Icon component to display in header */
  icon: React.ComponentType<{ className?: string }>;

  /** Array of TV shows to display */
  tvShows: TVShow[];

  /** Loading state */
  loading: boolean;

  /** Error message if any */
  error: string | null;

  /** Optional section reference for scroll detection */
  sectionRef?: React.RefObject<HTMLDivElement>;

  /** Navigation context for TV show clicks */
  navigationContext: string;

  /** Optional custom TV show click handler */
  onTVShowClick?: (tvShow: TVShow) => void;

  /** Whether to show rank overlay (like trending TV shows) */
  showRank?: boolean;

  /** Custom empty state message */
  emptyStateMessage?: {
    primary: string;
    secondary: string;
  };

  /** Loading skeleton count */
  skeletonCount?: number;

  /** Section ID for development display */
  sectionId?: string;

  /** Optional refresh handler */
  onRefresh?: () => void;

  /** Whether refresh is in progress */
  isRefreshing?: boolean;

  /** Hide season/episode count on TV show cards */
  hideSeasonEpisodeCount?: boolean;

  /** Whether to show play button overlay on hover (desktop only) */
  showPlayButton?: boolean;

  /** Callback when play button is clicked */
  onPlayClick?: (tvShow: TVShow) => void;
}

interface InteractiveScrollbarProps {
  scrollPosition: number;
  scrollbarWidth: number;
  onScroll: (position: number) => void;
}

const InteractiveScrollbar: React.FC<InteractiveScrollbarProps> = ({
  scrollPosition,
  scrollbarWidth,
  onScroll
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);

    if (trackRef.current) {
      const rect = trackRef.current.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const trackWidth = rect.width;
      const position = Math.max(0, Math.min(100, (clickX / trackWidth) * 100));
      onScroll(position);
    }
  }, [onScroll]);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isDragging || !trackRef.current) return;

    const rect = trackRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const trackWidth = rect.width;
    const position = Math.max(0, Math.min(100, (clickX / trackWidth) * 100));
    onScroll(position);
  }, [isDragging, onScroll]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Global mouse events for dragging
  React.useEffect(() => {
    if (isDragging) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      return () => {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [isDragging, handleMouseMove, handleMouseUp]);

  return (
    <div className="mt-2 mx-4">
      <div
        ref={trackRef}
        className="h-1 bg-gray-900/30 rounded-full relative overflow-hidden cursor-pointer hover:bg-gray-800/40 transition-colors opacity-60 hover:opacity-80"
        onMouseDown={handleMouseDown}
      >
        <div
          className={`h-full bg-gray-500/40 rounded-full absolute transition-all ease-out ${
            isDragging ? 'duration-0' : 'duration-150'
          } hover:bg-gray-400/60`}
          style={{
            width: `${scrollbarWidth}%`,
            left: `${scrollPosition * (100 - scrollbarWidth) / 100}%`
          }}
        />
      </div>
    </div>
  );
};

/**
 * Rich TV show list section component that uses the full-featured TVShowCard component
 * with all metadata, badges, and status indicators for displaying complete TV show information.
 * Used specifically for sections showing full TV shows (not episodes).
 */
export const RichTVShowListSection: React.FC<RichTVShowListSectionProps> = ({
  title,
  icon: Icon,
  tvShows,
  loading,
  error,
  sectionRef,
  navigationContext,
  onTVShowClick,
  showRank = false,
  emptyStateMessage = {
    primary: 'No TV shows available.',
    secondary: 'Check back later for new content.'
  },
  skeletonCount = 12,
  sectionId,
  onRefresh,
  isRefreshing = false,
  hideSeasonEpisodeCount = false,
  showPlayButton = false,
  onPlayClick
}) => {
  const { navigateToTVShow } = useDetailsNavigation();
  const { scrollPosition, scrollbarWidth, scrollContainerRef } = useHorizontalScroll(tvShows.length);

  const handleTVShowClick = (tvShow: TVShow) => {
    if (onTVShowClick) {
      onTVShowClick(tvShow);
    } else {
      navigateToTVShow({
        tvShow,
        context: navigationContext as 'home' | 'search' | 'list' | 'discover' | 'featured' | 'popular' | 'recent' | 'approval' | 'request' | 'admin'
      });
    }
  };

  if (loading) {
    return (
      <div ref={sectionRef} className="mb-8">
          <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
            <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
              <Icon className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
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
            </div>
            <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
          </div>

          <div className="flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pb-2">
            {Array.from({ length: skeletonCount }).map((_, i) => (
              <div key={i} className="animate-pulse flex-shrink-0 w-36 sm:w-44">
                <div className="bg-plex-gray rounded-lg aspect-[2/3] mb-2"></div>
                <div className="h-4 bg-plex-gray rounded mb-1"></div>
                <div className="h-3 bg-plex-gray rounded w-3/4"></div>
              </div>
            ))}
          </div>
        </div>
    );
  }

  if (error) {
    return (
      <div ref={sectionRef} className="mb-8">
          <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
            <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
              <Icon className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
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
            </div>
            <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
          </div>

          <Card className="p-6 bg-red-900/20 border-red-600/30">
            <div className="flex items-center space-x-2 text-red-400">
              <Icon className="h-5 w-5" />
              <span className="text-sm">{error}</span>
            </div>
          </Card>
        </div>
    );
  }

  // Show empty state if no TV shows
  if (!loading && tvShows.length === 0) {
    return (
      <div ref={sectionRef} className="mb-8">
          <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
            <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
              <Icon className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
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
            </div>
            <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
          </div>
          <div className="text-center py-8 text-gray-400">
            <Icon className="h-12 w-12 mx-auto mb-4 text-gray-600" />
            <p>{emptyStateMessage.primary}</p>
            <p className="text-sm mt-2">{emptyStateMessage.secondary}</p>
          </div>
        </div>
    );
  }

  return (
    <div ref={sectionRef} className="mb-8">
        <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <Icon className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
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
        </div>

      <div>
        <div
          ref={scrollContainerRef}
          className={tvShows.length > 5
            ? "flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pb-2 pt-1 px-1"
            : "responsive-media-grid p-1"
          }
          style={{ '--card-mode': tvShows.length > 5 ? 'horizontal' : 'grid' } as React.CSSProperties}
        >
          {tvShows.map((tvShow, index) => {
            const isHorizontalLayout = tvShows.length > 5;

            // Use compact card for horizontal scrolling, full card for grid layout
            if (isHorizontalLayout) {
              return (
                <CompactTVShowCard
                  key={`${tvShow.id}-${index}`}
                  tvShow={tvShow}
                  onClick={() => handleTVShowClick(tvShow)}
                  listPosition={showRank ? index + 1 : undefined}
                  hideSeasonEpisodeCount={hideSeasonEpisodeCount}
                  showPlayButton={showPlayButton}
                  onPlayClick={onPlayClick}
                />
              );
            } else {
              return (
                <TVShowCard
                  key={`${tvShow.id}-${index}`}
                  tvShow={tvShow}
                  onClick={() => handleTVShowClick(tvShow)}
                  listPosition={showRank ? index + 1 : undefined}
                  hideSeasonEpisodeCount={hideSeasonEpisodeCount}
                  showPlayButton={showPlayButton}
                  onPlayClick={onPlayClick}
                />
              );
            }
          })}
        </div>

        {/* Interactive horizontal scrollbar */}
        {tvShows.length > 0 && scrollbarWidth < 100 && (
          <InteractiveScrollbar
            scrollPosition={scrollPosition}
            scrollbarWidth={scrollbarWidth}
            onScroll={(position) => {
              if (scrollContainerRef.current) {
                const { scrollWidth, clientWidth } = scrollContainerRef.current;
                const maxScrollLeft = scrollWidth - clientWidth;
                const targetScrollLeft = (position / 100) * maxScrollLeft;
                scrollContainerRef.current.scrollLeft = targetScrollLeft;
              }
            }}
          />
        )}
      </div>

    </div>
  );
};