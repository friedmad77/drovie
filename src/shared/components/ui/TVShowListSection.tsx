import React, { useState, useRef, useCallback } from 'react';
import { useDetailsNavigation } from '../../hooks/useDetailsNavigation';
import { TMDBIcon, CalendarClock, Play } from './icons';
import { Card } from './Card';
import { CardThumbs } from '../../../features/personalization/components/CardThumbs';
import { TVShow } from '../../../shared/types';
import { FadeInPoster } from './FadeInPoster';
import { useCachedTVShowEnrichment } from '../../../features/tv-shows/hooks/useCachedTVShowEnrichment';
import { useCardTasteActions } from '../../../features/personalization/hooks/useCardTasteActions';
import { PlexAvailabilityBadge } from './PlexAvailabilityBadge';
import { useHorizontalScroll } from '../../../shared/hooks/useHorizontalScroll';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../utils/ratingUtils';
import { ShelfHeader } from './ShelfHeader';
import { getEpisodeCountdownText, isEpisodeUpcoming } from '../../utils/dateUtils';

interface TVShowListSectionProps {
  /** Section title displayed in header */
  title: string;

  /** Optional subtitle displayed below the header (e.g. shelf reason) */
  subtitle?: string;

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

interface TVShowCardProps {
  tvShow: TVShow;
  index?: number;
  onTVShowClick: (tvShow: TVShow) => void;
  showRank?: boolean;
  showPlayButton?: boolean;
  onPlayClick?: (tvShow: TVShow) => void;
}

const TVShowCard: React.FC<TVShowCardProps> = ({
  tvShow,
  index,
  onTVShowClick,
  showRank = false,
  showPlayButton = false,
  onPlayClick
}) => {
  const [isPlayButtonHovered, setIsPlayButtonHovered] = useState(false);

  // Check if this is episode data (has episode-specific metadata)
  const episodeData = tvShow as unknown as { show_name?: string; episode_index?: number; season_index?: number; episode_air_date?: string };
  const hasEpisodeData = Boolean(episodeData.show_name && episodeData.episode_index);


  // Always call hooks in the same order - use enrichment conditionally in the return value
  const elementRef = useRef<HTMLDivElement>(null);
  const enrichmentResult = useCachedTVShowEnrichment(tvShow);
  const tasteActions = useCardTasteActions(enrichmentResult.enrichedTVShow?.id, 'tv');

  // Skip enrichment for episodes to preserve episode-specific metadata
  const enrichedTVShow = hasEpisodeData
    ? tvShow
    : enrichmentResult.enrichedTVShow;

  const finalElementRef = hasEpisodeData
    ? elementRef
    : enrichmentResult.elementRef;

  // Safety check: if enrichedTVShow is not properly loaded, return early with placeholder
  if (!enrichedTVShow || !enrichedTVShow.id) {
    return (
      <div className="flex-shrink-0 w-48 bg-gray-800 rounded-lg animate-pulse">
        <div className="h-72 bg-gray-700 rounded-lg"></div>
      </div>
    );
  }

  return (
    <div
      ref={finalElementRef}
      className="group cursor-pointer flex-shrink-0 w-36 sm:w-44"
      onClick={() => onTVShowClick(enrichedTVShow)}
    >
      {/* Poster image as main card container */}
      <div className="relative overflow-hidden rounded-lg border border-plex-gray shadow-lg bg-plex-dark lg:hover:outline lg:hover:outline-2 lg:hover:outline-plex-orange lg:hover:shadow-plex-orange/20 cursor-pointer transition-all duration-200">
          <FadeInPoster
            posterPath={enrichedTVShow.poster_path}
            alt={episodeData.show_name || enrichedTVShow.name || enrichedTVShow.title || 'TV Show'}
            className="w-full aspect-[2/3] object-contain"
            fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
          />

          {/* Play button overlay for Plex-available TV shows (desktop only, on hover) */}
          {showPlayButton && enrichedTVShow.isAvailableOnPlex && enrichedTVShow.plexRatingKey && (
            <div className="hidden lg:flex absolute inset-0 items-center justify-center z-[6] opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-black/40 pointer-events-none">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayClick?.(enrichedTVShow);
                }}
                onMouseEnter={() => setIsPlayButtonHovered(true)}
                onMouseLeave={() => setIsPlayButtonHovered(false)}
                className={`pointer-events-auto rounded-full p-3 transition-all duration-200 ${
                  isPlayButtonHovered
                    ? 'bg-plex-orange'
                    : 'bg-transparent ring-2 ring-inset ring-white'
                }`}
                aria-label={`Play ${episodeData.show_name || enrichedTVShow.name || enrichedTVShow.title}`}
              >
                <Play
                  className={`h-6 w-6 ml-0.5 transition-colors duration-200 ${
                    isPlayButtonHovered ? 'text-black' : 'text-white'
                  }`}
                  fill="currentColor"
                />
              </button>
            </div>
          )}

          {/* Rank overlay for trending TV shows - moved to bottom left */}
          {showRank && typeof index === 'number' && (
            <div className="absolute bottom-2 left-2 z-10 opacity-30">
              <span className="text-4xl font-bold text-white leading-none text-shadow-outline">
                {index + 1}
              </span>
            </div>
          )}

          {/* On Plex earmark badge */}
          <PlexAvailabilityBadge
            variant="earmark"
            isAvailableOnPlex={!!enrichedTVShow.isAvailableOnPlex}
            isManualOverride={enrichedTVShow.isManualOverride}
          />

          {/* Bottom right - thumbs cluster (CardThumbs owns reveal logic; episodes route to the parent show via tasteActions). */}
          <div className="absolute bottom-2 right-2 z-[5]">
            <CardThumbs {...tasteActions} />
          </div>

          {/* Episode badge for recently added episodes */}
          {hasEpisodeData && episodeData.season_index && episodeData.episode_index && (
            <div className="absolute bottom-2 left-2 z-20 bg-black/80 text-white px-1.5 py-0.5 rounded text-xs font-bold">
              S{episodeData.season_index}E{(episodeData.episode_index).toString().padStart(2, '0')}
            </div>
          )}

      </div>

      {/* TV show/episode details outside the card */}
      <div className="pt-2 space-y-1">
        {/* Show name (primary) or episode title if no show name */}
        <h3 className="text-white font-medium text-sm truncate" title={episodeData.show_name || enrichedTVShow.name || enrichedTVShow.title}>
          {episodeData.show_name || enrichedTVShow.name || enrichedTVShow.title}
        </h3>

        {/* Episode info if available */}
        {episodeData.show_name && (
          <div className="text-xs text-gray-300 truncate" title={enrichedTVShow.name || enrichedTVShow.title}>
            {enrichedTVShow.name || enrichedTVShow.title}
          </div>
        )}

        <div className="flex items-center space-x-2 text-xs text-gray-400">
          {/* Show episode air date if available, otherwise show year */}
          {episodeData.episode_air_date ? (() => {
            const countdownText = isEpisodeUpcoming(episodeData.episode_air_date) 
              ? getEpisodeCountdownText(episodeData.episode_air_date)
              : null;
            const displayText = countdownText || new Date(episodeData.episode_air_date).toLocaleDateString();
            const showIcon = countdownText && countdownText.startsWith('Airs in');
            
            return (
              <span className="flex items-center gap-1">
                {showIcon && (
                  <CalendarClock className="h-[1em] w-[1em] text-gray-400" />
                )}
                {displayText}
              </span>
            );
          })() : enrichedTVShow.first_air_date ? (
            <span>{new Date(enrichedTVShow.first_air_date).getFullYear()}</span>
          ) : null}
          {(episodeData.episode_air_date || enrichedTVShow.first_air_date) && enrichedTVShow.content_rating && <span>•</span>}
          {enrichedTVShow.content_rating && (
            <span>{enrichedTVShow.content_rating}</span>
          )}
          {/* TMDB rating moved to same line as air date */}
          {((episodeData.episode_air_date || enrichedTVShow.first_air_date) || enrichedTVShow.content_rating) && isValidTmdbRating(enrichedTVShow.vote_average) && <span>•</span>}
          {isValidTmdbRating(enrichedTVShow.vote_average) && (
            <div className="flex items-center space-x-1">
              <TMDBIcon className="h-6 w-6" />
              <span className="text-white">{formatTmdbRatingAsPercentage(enrichedTVShow.vote_average)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * Reusable TV show list section component that provides a unified interface for displaying TV shows.
 * Similar to MovieListSection but adapted for TV show data structures and navigation patterns.
 */
export const TVShowListSection: React.FC<TVShowListSectionProps> = ({
  title,
  subtitle,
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
  showPlayButton = false,
  onPlayClick
}) => {
  const { navigateToTVShow } = useDetailsNavigation();
  const { scrollPosition, scrollbarWidth, scrollContainerRef } = useHorizontalScroll(tvShows.length);

  const headerBlock = (
    <ShelfHeader
      title={title}
      subtitle={subtitle}
      icon={Icon}
      sectionId={sectionId}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
    />
  );

  const handleTVShowClick = (tvShow: TVShow) => {
    if (onTVShowClick) {
      onTVShowClick(tvShow);
    } else {
      // Use viewport-aware navigation (drawer on mobile/tablet, full page on desktop)
      navigateToTVShow({
        tvShow,
        context: navigationContext as 'home' | 'search' | 'list' | 'discover' | 'featured' | 'popular' | 'recent' | 'approval' | 'request' | 'admin',
      });
    }
  };

  if (loading) {
    return (
      <div ref={sectionRef} className="mb-8">
          {headerBlock}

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
          {headerBlock}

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
          {headerBlock}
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
        {headerBlock}

      <div>
        <div
          ref={scrollContainerRef}
          className={tvShows.length > 5
            ? "flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pb-2 pt-1 pl-1 pr-0"
            : "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4 pl-1 pt-1 pb-1 pr-0"
          }
        >
          {tvShows.map((tvShow, index) => (
            <TVShowCard
              key={`${tvShow.id}-${index}`}
              tvShow={tvShow}
              index={index}
              onTVShowClick={handleTVShowClick}
              showRank={showRank}
              showPlayButton={showPlayButton}
              onPlayClick={onPlayClick}
            />
          ))}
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