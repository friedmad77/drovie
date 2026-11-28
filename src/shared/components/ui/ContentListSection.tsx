import React, { useState, useRef, useCallback } from 'react';
import { TMDBIcon } from './icons';
import { RottenTomatoesIcon } from './RottenTomatoesIcon';
import { Card } from './Card';
import { MovieStatusBadge } from './MovieStatusBadge';
import { CircularProgress } from './CircularProgress';
import { deriveCardProgress } from '../../utils/transferCardProgress';
import { getTransferStageCaption } from '../../utils/transferStageCaptions';
import { DevelopmentBadge } from './DevelopmentBadge';
import { CardThumbs } from '../../../features/personalization/components/CardThumbs';
import { Movie, TVShow } from '../../types';
import { useCardTasteActions } from '../../../features/personalization/hooks/useCardTasteActions';
import { useRequests } from '../../contexts/RequestContext';
import { useDownloadingMovies } from '../../../features/movies/contexts/DownloadingMoviesContext';
import { useBatchedMovieWatchStatus } from '../../../features/movies/hooks/useBatchedMovieWatchStatus';
import { FadeInPoster } from './FadeInPoster';
import { useEagerCachedEnrichment } from '../../hooks/useEagerCachedEnrichment';
import { PlexAvailabilityBadge, EarmarkWanted } from './PlexAvailabilityBadge';
import { WatchProgressBar } from './WatchProgressBar';
import { useHorizontalScroll } from '../../hooks/useHorizontalScroll';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../utils/ratingUtils';
import { useCachedTVShowEnrichment } from '../../../features/tv-shows/hooks/useCachedTVShowEnrichment';
import { useDetailsNavigation } from '../../hooks/useDetailsNavigation';

// Union type for content items
type ContentItem = Movie | TVShow;

// Type guard functions
const isMovie = (item: ContentItem): item is Movie => {
  return 'title' in item && 'release_date' in item;
};

const isTVShow = (item: ContentItem): item is TVShow => {
  return 'name' in item && 'first_air_date' in item;
};

interface ContentListSectionProps {
  /** Section title displayed in header */
  title: string;
  
  /** Icon component to display in header */
  icon: React.ComponentType<{ className?: string }>;
  
  /** Array of movies and/or TV shows to display */
  content: ContentItem[];
  
  /** Loading state */
  loading: boolean;
  
  /** Error message if any */
  error: string | null;
  
  /** Optional section reference for scroll detection */
  sectionRef?: React.RefObject<HTMLDivElement>;
  
  /** Navigation context for content clicks */
  navigationContext: string;
  
  /** Optional custom content click handler */
  onContentClick?: (item: ContentItem) => void;
  
  /** Whether to show rank overlay */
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

  /** Optional custom header content to render next to the title */
  customHeaderContent?: React.ReactNode;

  /** Force horizontal scrolling layout even with few items */
  forceHorizontalScroll?: boolean;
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

interface MovieCardProps {
  movie: Movie;
  index?: number;
  onMovieClick: (movie: Movie) => void;
  getMovieRequestStatus: (movieId: number) => string | null;
  showRank?: boolean;
  isEager?: boolean;
}

const MovieCard: React.FC<MovieCardProps> = ({ 
  movie, 
  index, 
  onMovieClick, 
  getMovieRequestStatus,
  showRank = false,
  isEager = false
}) => {
  const { enrichedMovie, elementRef } = useEagerCachedEnrichment(movie, isEager);
  const { downloadingMovies } = useDownloadingMovies();
  const watchStatus = useBatchedMovieWatchStatus(enrichedMovie?.id);
  const requestStatus = getMovieRequestStatus(enrichedMovie.id);
  const { getMovieReadySources } = useRequests();
  const readySources = getMovieReadySources(enrichedMovie.id);
  const tasteActions = useCardTasteActions(enrichedMovie?.id, 'movie');

  const downloadingMovie = downloadingMovies.find(dm => dm.tmdbId === enrichedMovie.id);
  const isDownloading = !!downloadingMovie;
  // Ring value follows whichever system is actually moving bytes: put.io during
  // the put.io stages, the putio-plex-processor during the final mile. Reading
  // put.io's `progress` alone drew a green checkmark the moment put.io finished
  // — up to 30 minutes before the file existed on the server.
  const { displayProgress, indeterminate, isDownloaded: transferComplete, plexMissing } = deriveCardProgress({
    status: downloadingMovie?.putioTransfer.status,
    progress: downloadingMovie?.putioTransfer.progress,
    completionProgress: downloadingMovie?.putioTransfer.completionProgress,
    stage: downloadingMovie?.putioTransfer.stage,
    localProgress: downloadingMovie?.putioTransfer.localProgress,
    plexMissing: downloadingMovie?.putioTransfer.plexMissing,
  });
  // Explains a ring that restarts from 0 when the processor takes over. Null for
  // the put.io stages and for any transfer with no stage, which keeps the
  // pre-existing rendering byte-for-byte.
  const stageCaption = getTransferStageCaption(downloadingMovie?.putioTransfer.stage, {
    started: downloadingMovie?.putioTransfer.localProgress != null,
    plexMissing,
    plexMismatch: downloadingMovie?.putioTransfer.plexMismatch != null,
  });
  
  return (
    <div 
      ref={elementRef}
      className="group cursor-pointer flex-shrink-0 w-36 sm:w-44"
      onClick={() => onMovieClick(enrichedMovie)}
    >
      <div className="relative overflow-hidden rounded-lg border border-plex-gray shadow-lg bg-plex-dark lg:hover:outline lg:hover:outline-2 lg:hover:outline-plex-orange lg:hover:shadow-plex-orange/20 cursor-pointer transition-all duration-200">
        <FadeInPoster
          posterPath={enrichedMovie.poster_path}
          alt={enrichedMovie.title}
          className="w-full aspect-[2/3] object-contain"
          fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
          skeletonWhileMissing={true}
          missingPosterFallbackDelayMs={1500}
        />

        
        {showRank && typeof index === 'number' && (
          <div className="absolute bottom-2 left-2 z-10 opacity-30">
            <span className="text-4xl font-bold text-white leading-none text-shadow-outline">
              {index + 1}
            </span>
          </div>
        )}

        {isDownloading && (
          <div
            data-testid="card-progress-ring"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60"
          >
            <CircularProgress
              progress={displayProgress}
              indeterminate={indeterminate}
              complete={transferComplete}
              warning={plexMissing}
              status={downloadingMovie?.putioTransfer.status}
              isStalled={downloadingMovie?.putioTransfer.isStalled ?? false}
              size={70}
              strokeWidth={4}
              className="drop-shadow-lg"
            />
            {/* With no caption this column has a single centred child, so the
                ring lands exactly where `items-center justify-center` put it. */}
            {stageCaption && (
              <span
                data-testid="card-stage-caption"
                className="px-2 text-center text-[10px] leading-tight text-gray-200 drop-shadow-lg"
              >
                {stageCaption}
              </span>
            )}
          </div>
        )}
        
        <PlexAvailabilityBadge
          variant="earmark"
          isWatched={!!watchStatus.isWatched}
          isAvailableOnPlex={!!enrichedMovie.isAvailableOnPlex}
          isManualOverride={enrichedMovie.isManualOverride}
        />

        {/* Wanted earmark badge */}
        {requestStatus === 'wanted' && !enrichedMovie.isAvailableOnPlex && (
          <EarmarkWanted torrentCount={readySources?.count} healthScore={readySources?.healthScore} />
        )}

        <div className="absolute top-2 right-2 z-10 flex flex-row items-center gap-2">
          <MovieStatusBadge
            status={requestStatus === 'wanted' ? null : requestStatus}
            isAvailableOnPlex={!!enrichedMovie.isAvailableOnPlex}
          />
        </div>

        {/* Bottom right - thumbs cluster (CardThumbs owns reveal logic) */}
        <div className="absolute bottom-2 right-2 z-[5]">
          <CardThumbs {...tasteActions} />
        </div>

        {/* Watch Progress Bar - overlaid at bottom of poster */}
        <div className="absolute bottom-0 left-0 right-0">
          <WatchProgressBar
            viewOffset={watchStatus.viewOffset}
            duration={watchStatus.duration}
            showRemainingTime={false}
          />
        </div>
      </div>

      <div className="pt-2 space-y-1">
        <h3 className="text-white font-medium text-sm truncate" title={enrichedMovie.title}>
          {enrichedMovie.title}
        </h3>
        <div className="flex items-center space-x-2 text-xs text-gray-400">
          {enrichedMovie.release_date && (
            <span>{new Date(enrichedMovie.release_date).getFullYear()}</span>
          )}
          {enrichedMovie.release_date && enrichedMovie.content_rating && <span>•</span>}
          {enrichedMovie.content_rating && (
            <span>{enrichedMovie.content_rating}</span>
          )}
        </div>
        <div className="flex items-center space-x-2 text-xs">
          {isValidTmdbRating(enrichedMovie.vote_average) && (
            <div className="flex items-center space-x-1">
              <TMDBIcon className="h-6 w-6" />
              <span className="text-white">{formatTmdbRatingAsPercentage(enrichedMovie.vote_average)}</span>
            </div>
          )}
          {enrichedMovie.rotten_tomatoes?.critics_score !== undefined && (
            <div className="flex items-center space-x-1">
              <RottenTomatoesIcon score={enrichedMovie.rotten_tomatoes.critics_score} className="w-3 h-3" />
              <span className={enrichedMovie.rotten_tomatoes.critics_score >= 75 ? 'text-yellow-400' : enrichedMovie.rotten_tomatoes.critics_score >= 60 ? 'text-green-400' : 'text-red-400'}>
                {enrichedMovie.rotten_tomatoes.critics_score}%
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface TVShowCardProps {
  tvShow: TVShow;
  index?: number;
  onTVShowClick: (tvShow: TVShow) => void;
  showRank?: boolean;
}

const TVShowCard: React.FC<TVShowCardProps> = ({
  tvShow,
  index,
  onTVShowClick,
  showRank = false
}) => {
  const enrichmentResult = useCachedTVShowEnrichment(tvShow);
  const enrichedTVShow = enrichmentResult.enrichedTVShow;

  if (!enrichedTVShow || !enrichedTVShow.id) {
    return (
      <div className="flex-shrink-0 w-36 sm:w-44 bg-gray-800 rounded-lg animate-pulse">
        <div className="h-72 bg-gray-700 rounded-lg"></div>
      </div>
    );
  }

  return (
    <div
      ref={enrichmentResult.elementRef}
      className="group cursor-pointer flex-shrink-0 w-36 sm:w-44"
      onClick={() => onTVShowClick(enrichedTVShow)}
    >
      <div className="relative overflow-hidden rounded-lg border border-plex-gray shadow-lg bg-plex-dark lg:hover:outline lg:hover:outline-2 lg:hover:outline-plex-orange lg:hover:shadow-plex-orange/20 cursor-pointer transition-all duration-200">
        <FadeInPoster
          posterPath={enrichedTVShow.poster_path}
          alt={enrichedTVShow.name || enrichedTVShow.title || 'TV Show'}
          className="w-full aspect-[2/3] object-contain"
          fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
        />

        {showRank && typeof index === 'number' && (
          <div className="absolute bottom-2 left-2 z-10 opacity-30">
            <span className="text-4xl font-bold text-white leading-none text-shadow-outline">
              {index + 1}
            </span>
          </div>
        )}

        <PlexAvailabilityBadge
          variant="earmark"
          isAvailableOnPlex={!!enrichedTVShow.isAvailableOnPlex}
          isManualOverride={enrichedTVShow.isManualOverride}
        />
      </div>

      <div className="pt-2 space-y-1">
        <h3 className="text-white font-medium text-sm truncate" title={enrichedTVShow.name || enrichedTVShow.title}>
          {enrichedTVShow.name || enrichedTVShow.title}
        </h3>
        <div className="flex items-center space-x-2 text-xs text-gray-400">
          {enrichedTVShow.first_air_date ? (
            <span>{new Date(enrichedTVShow.first_air_date).getFullYear()}</span>
          ) : null}
          {enrichedTVShow.first_air_date && enrichedTVShow.content_rating && <span>•</span>}
          {enrichedTVShow.content_rating && (
            <span>{enrichedTVShow.content_rating}</span>
          )}
        </div>
        <div className="flex items-center space-x-2 text-xs">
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
 * Unified content list section component that handles both movies and TV shows
 * with visual distinction between content types.
 */
export const ContentListSection: React.FC<ContentListSectionProps> = ({
  title,
  icon: Icon,
  content,
  loading,
  error,
  sectionRef,
  navigationContext,
  onContentClick,
  showRank = false,
  emptyStateMessage = {
    primary: 'No content available.',
    secondary: 'Check back later for new content.'
  },
  skeletonCount = 12,
  sectionId,
  customHeaderContent,
  forceHorizontalScroll = false
}) => {
  const { getMovieRequestStatus } = useRequests();
  const { navigateToMovie, navigateToTVShow } = useDetailsNavigation();
  const { scrollPosition, scrollbarWidth, scrollContainerRef } = useHorizontalScroll(content.length, { restoreKey: sectionId ?? title });

  const handleContentClick = (item: ContentItem) => {
    if (onContentClick) {
      onContentClick(item);
    } else if (isMovie(item)) {
      navigateToMovie({
        movie: item,
        context: navigationContext as 'home' | 'search' | 'list' | 'discover' | 'featured' | 'popular' | 'recent' | 'approval' | 'request' | 'admin'
      });
    } else if (isTVShow(item)) {
      navigateToTVShow({
        tvShow: item,
        context: navigationContext as 'home' | 'search' | 'list' | 'discover' | 'featured' | 'popular' | 'recent' | 'approval' | 'request' | 'admin'
      });
    }
  };

  if (loading) {
    return (
      <div ref={sectionRef} className="mb-8">
        <div className="flex items-center space-x-3 mb-6">
          <div className="flex items-center space-x-2 min-w-0">
            <Icon className="h-6 w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-xl sm:text-2xl font-bold text-white truncate">{title}</h2>
            {customHeaderContent}
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>

        <div className="flex gap-4 overflow-x-auto scrollbar-hide pb-2">
          {Array.from({ length: skeletonCount }).map((_, i) => (
            <div key={i} className="animate-pulse flex-shrink-0 w-44">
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
        <div className="flex items-center space-x-3 mb-6">
          <div className="flex items-center space-x-2 min-w-0">
            <Icon className="h-6 w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-xl sm:text-2xl font-bold text-white truncate">{title}</h2>
            {customHeaderContent}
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

  if (!loading && content.length === 0) {
    return (
      <div ref={sectionRef} className="mb-8">
        <div className="flex items-center space-x-3 mb-6">
          <div className="flex items-center space-x-2 min-w-0">
            <Icon className="h-6 w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-xl sm:text-2xl font-bold text-white truncate">{title}</h2>
            {customHeaderContent}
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
      <div className="flex items-center space-x-3 mb-6">
        <div className="flex items-center space-x-2 min-w-0">
          <Icon className="h-6 w-6 text-plex-orange flex-shrink-0" />
          <h2 className="text-xl sm:text-2xl font-bold text-white truncate">{title}</h2>
          {customHeaderContent}
          {sectionId && <DevelopmentBadge sectionId={sectionId} />}
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
      </div>
    
      <div>
        <div 
          ref={scrollContainerRef}
          className={(forceHorizontalScroll || content.length > 5)
            ? "flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pb-2 pt-1 pl-1 pr-0" 
            : "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4 pl-1 pr-0 pt-1 pb-1"
          }
        >
          {content.map((item, index) => {
            if (isMovie(item)) {
              return (
                <MovieCard
                  key={`movie-${item.id}`}
                  movie={item}
                  index={index}
                  onMovieClick={handleContentClick}
                  getMovieRequestStatus={getMovieRequestStatus}
                  showRank={showRank}
                  isEager={index < 6}
                />
              );
            } else if (isTVShow(item)) {
              return (
                <TVShowCard
                  key={`tvshow-${item.id}`}
                  tvShow={item}
                  index={index}
                  onTVShowClick={handleContentClick}
                  showRank={showRank}
                />
              );
            }
            return null;
          })}
        </div>
        
        {content.length > 0 && scrollbarWidth < 100 && (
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

