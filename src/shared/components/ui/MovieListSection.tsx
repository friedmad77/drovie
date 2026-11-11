import React, { useState, useRef, useCallback } from 'react';
import { useDetailsNavigation } from '../../hooks/useDetailsNavigation';
import { TMDBIcon, Play } from './icons';
import { RottenTomatoesIcon } from './RottenTomatoesIcon';
import { Card } from './Card';
import { MovieStatusBadge } from './MovieStatusBadge';
import { CircularProgress } from './CircularProgress';
import { deriveCardProgress } from '../../utils/transferCardProgress';
import { getTransferStageCaption } from '../../utils/transferStageCaptions';
import { WatchedIndicator } from './WatchedIndicator';
import { CardThumbs } from '../../../features/personalization/components/CardThumbs';
import { Movie } from '../../../shared/types';
import { useCardTasteActions } from '../../../features/personalization/hooks/useCardTasteActions';
import { useRequests } from '../../contexts/RequestContext';
import { useDownloadingMovies } from '../../../features/movies/contexts/DownloadingMoviesContext';
import { useBatchedMovieWatchStatus } from '../../../features/movies/hooks/useBatchedMovieWatchStatus';
import { FadeInPoster } from './FadeInPoster';
import { useEagerCachedEnrichment } from '../../../shared/hooks/useEagerCachedEnrichment';
import { PlexAvailabilityBadge, EarmarkWanted } from './PlexAvailabilityBadge';
import { WatchProgressBar } from './WatchProgressBar';
import { useHorizontalScroll } from '../../../shared/hooks/useHorizontalScroll';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../utils/ratingUtils';
import { ShelfHeader } from './ShelfHeader';

interface MovieListSectionProps {
  /** Section title displayed in header */
  title: string;

  /** Optional subtitle displayed below the header (e.g. shelf reason) */
  subtitle?: string;
  /** Icon component to display in header */
  icon: React.ComponentType<{ className?: string }>;
  
  /** Array of movies to display */
  movies: Movie[];
  
  /** Loading state */
  loading: boolean;
  
  /** Error message if any */
  error: string | null;
  
  /** Optional section reference for scroll detection */
  sectionRef?: React.RefObject<HTMLDivElement>;
  
  /** Navigation context for movie clicks */
  navigationContext: string;
  
  /** Optional custom movie click handler */
  onMovieClick?: (movie: Movie) => void;
  
  /** Whether to show rank overlay (like trending movies) */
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

  onTitleClick?: () => void;

  /** Show play button on hover for items with plexRatingKey (desktop only) */
  showPlayButton?: boolean;

  /** Callback when play button is clicked */
  onPlayClick?: (movie: Movie) => void;

  /** Force a single horizontal row even for short lists */
  forceHorizontalRow?: boolean;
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

interface MovieCardProps {
  movie: Movie;
  index?: number;
  onMovieClick: (movie: Movie) => void;
  getMovieRequestStatus: (movieId: number) => string | null;
  showRank?: boolean;
  isEager?: boolean; // Whether to enrich immediately without intersection observer
  showPlayButton?: boolean; // Show play button on hover (desktop only)
  onPlayClick?: (movie: Movie) => void; // Callback when play button is clicked
  fullWidth?: boolean; // Fill container width instead of fixed w-36 sm:w-44 (for grid layouts)
}

export const MovieListCard: React.FC<MovieCardProps> = ({
  movie,
  index,
  onMovieClick,
  getMovieRequestStatus,
  showRank = false,
  isEager = false,
  showPlayButton = false,
  onPlayClick,
  fullWidth = false
}) => {
  const { enrichedMovie, elementRef } = useEagerCachedEnrichment(movie, isEager);
  const { downloadingMovies } = useDownloadingMovies();
  const apiWatchStatus = useBatchedMovieWatchStatus(enrichedMovie?.id);
  const requestStatus = getMovieRequestStatus(enrichedMovie.id);
  // Episode cards route taste signals to the parent show so liking an episode
  // marks the whole series.
  const isEpisode = enrichedMovie?.contentType === 'episode';
  const tasteActions = useCardTasteActions(
    isEpisode ? enrichedMovie?.episodeInfo?.showId : enrichedMovie?.id,
    isEpisode ? 'tv' : 'movie'
  );
  const [isPlayButtonHovered, setIsPlayButtonHovered] = useState(false);

  // Use movie's built-in watch progress if available (from Continue Watching section),
  // otherwise fall back to API-fetched watch status
  const watchStatus = {
    ...apiWatchStatus,
    viewOffset: enrichedMovie.viewOffset ?? apiWatchStatus.viewOffset,
    duration: enrichedMovie.watchDuration ?? apiWatchStatus.duration
  };
  
  // Check if this movie is currently being downloaded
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
  });
  
  return (
    <div
      ref={elementRef}
      className={`group cursor-pointer ${fullWidth ? 'w-full' : 'flex-shrink-0 w-36 sm:w-44'}`}
      onClick={() => onMovieClick(enrichedMovie)}
    >
      {/* Poster image as main card container */}
      <div className="relative overflow-hidden rounded-lg border border-plex-gray shadow-lg bg-plex-dark lg:hover:outline lg:hover:outline-2 lg:hover:outline-plex-orange lg:hover:shadow-plex-orange/20 cursor-pointer transition-all duration-200">
          <FadeInPoster
            posterPath={enrichedMovie.poster_path}
            alt={enrichedMovie.title}
            className="w-full aspect-[2/3] object-contain"
            fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
            skeletonWhileMissing={true}
            missingPosterFallbackDelayMs={1500}
          />

          {/* Watch status indicator - always positioned in top left */}
          <WatchedIndicator
            isEpisodeWatched={watchStatus.isWatched}
            className="absolute top-2 left-2 z-[5]"
          />
          
          {/* Rank overlay for trending movies - moved to bottom left */}
          {showRank && typeof index === 'number' && (
            <div className="absolute bottom-2 left-2 z-10 opacity-30">
              <span className="text-4xl font-bold text-white leading-none text-shadow-outline">
                {index + 1}
              </span>
            </div>
          )}

          {/* Episode badge for continue watching episodes */}
          {enrichedMovie.contentType === 'episode' && enrichedMovie.episodeInfo && (
            <div className="absolute bottom-2 left-2 z-20 bg-black/80 text-white px-1.5 py-0.5 rounded text-xs font-bold">
              S{enrichedMovie.episodeInfo.seasonNumber}E{String(enrichedMovie.episodeInfo.episodeNumber).padStart(2, '0')}
            </div>
          )}


          {/* Download progress indicator */}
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
          
          {/* On Plex earmark badge */}
          <PlexAvailabilityBadge
            variant="earmark"
            isAvailableOnPlex={!!enrichedMovie.isAvailableOnPlex}
            isManualOverride={enrichedMovie.isManualOverride}
          />

          {/* Wanted earmark badge */}
          {requestStatus === 'wanted' && !enrichedMovie.isAvailableOnPlex && (
            <EarmarkWanted />
          )}

          {/* Status badges (wanted is shown as earmark, skip the pill) */}
          <div className="absolute top-2 right-2 z-10 flex flex-row items-center gap-2">
            <MovieStatusBadge
              status={requestStatus === 'wanted' ? null : requestStatus}
              isAvailableOnPlex={!!enrichedMovie.isAvailableOnPlex}
            />
          </div>

          {/* Bottom right - thumbs cluster (CardThumbs owns reveal logic; episodes route to the parent show). */}
          <div className="absolute bottom-2 right-2 z-[5]">
            <CardThumbs {...tasteActions} />
          </div>

          {/* Play button overlay for continue watching (desktop only) */}
          {showPlayButton && enrichedMovie.plexRatingKey && (
            <div className="hidden lg:flex absolute inset-0 items-center justify-center z-[6] opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-black/40 pointer-events-none">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayClick?.(enrichedMovie);
                }}
                onMouseEnter={() => setIsPlayButtonHovered(true)}
                onMouseLeave={() => setIsPlayButtonHovered(false)}
                className={`pointer-events-auto rounded-full p-3 transition-all duration-200 ${
                  isPlayButtonHovered
                    ? 'bg-plex-orange'
                    : 'bg-transparent ring-2 ring-inset ring-white'
                }`}
                aria-label={`Play ${enrichedMovie.title}`}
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

          {/* Watch Progress Bar - overlaid at bottom of poster */}
          <div className="absolute bottom-0 left-0 right-0">
            <WatchProgressBar
              viewOffset={watchStatus.viewOffset}
              duration={watchStatus.duration}
              showRemainingTime={false}
            />
          </div>

      </div>
      
      {/* Movie details outside the card */}
      <div className="pt-2 space-y-1">
        <h3 className="text-white font-medium text-sm truncate" title={enrichedMovie.title}>
          {enrichedMovie.title}
        </h3>
        {/* Episode title for TV episodes (episode badge is on poster) */}
        {enrichedMovie.contentType === 'episode' && (
          <div className="text-xs text-gray-300 truncate" title={enrichedMovie.episodeInfo?.episodeTitle || ''}>
            {enrichedMovie.episodeInfo?.episodeTitle || '\u00A0'}
          </div>
        )}
        {/* Metadata line - air date and rating for episodes */}
        {enrichedMovie.contentType === 'episode' ? (
          <div className="flex items-center space-x-2 text-xs text-gray-400">
            {enrichedMovie.release_date && (
              <span>{new Date(enrichedMovie.release_date).toLocaleDateString()}</span>
            )}
            {enrichedMovie.release_date && isValidTmdbRating(enrichedMovie.vote_average) && <span>•</span>}
            {isValidTmdbRating(enrichedMovie.vote_average) && (
              <div className="flex items-center space-x-1">
                <TMDBIcon className="h-6 w-6" />
                <span className="text-white">{formatTmdbRatingAsPercentage(enrichedMovie.vote_average)}</span>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center space-x-2 text-xs text-gray-400">
              {enrichedMovie.release_date && (
                <span>{new Date(enrichedMovie.release_date).getFullYear()}</span>
              )}
              {enrichedMovie.release_date && enrichedMovie.content_rating && <span>•</span>}
              {enrichedMovie.content_rating && (
                <span>{enrichedMovie.content_rating}</span>
              )}
            </div>
            {/* Ratings on separate line for movies */}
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
          </>
        )}
      </div>
    </div>
  );
};

/**
 * Reusable movie list section component that consolidates the common structure
 * used across FeaturedMovies, StreamingMovies, InTheatersMovies, RelatedMovies, etc.
 * 
 * This component eliminates ~200+ lines of duplicated code per component
 * by providing a unified interface for:
 * - Section headers with icons and titles
 * - Loading states with skeletons
 * - Error states with consistent styling
 * - Empty states with custom messaging
 * - Horizontal scroll indicators via useHorizontalScroll hook
 * - Movie cards with status badges via MovieStatusBadge component
 * - Responsive grid/flex layouts
 * - Navigation handling
 */
export const MovieListSection: React.FC<MovieListSectionProps> = ({
  title,
  subtitle,
  icon: Icon,
  movies,
  loading,
  error,
  sectionRef,
  navigationContext,
  onMovieClick,
  showRank = false,
  emptyStateMessage = {
    primary: 'No movies available.',
    secondary: 'Check back later for new content.'
  },
  skeletonCount = 12,
  sectionId,
  onRefresh,
  isRefreshing = false,
  onTitleClick,
  showPlayButton = false,
  onPlayClick,
  forceHorizontalRow = false
}) => {
  const { getMovieRequestStatus } = useRequests();
  const { navigateToMovie, navigateToEpisode } = useDetailsNavigation();
  const { scrollPosition, scrollbarWidth, scrollContainerRef } = useHorizontalScroll(movies.length);

  const headerBlock = (
    <ShelfHeader
      title={title}
      subtitle={subtitle}
      icon={Icon}
      sectionId={sectionId}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
      onTitleClick={onTitleClick}
    />
  );

  const handleMovieClick = (movie: Movie) => {
    if (onMovieClick) {
      onMovieClick(movie);
    } else if (movie.contentType === 'episode' && movie.episodeInfo?.showId && movie.episodeInfo?.seasonNumber && movie.episodeInfo?.episodeNumber) {
      // Navigate to episode details page
      navigateToEpisode({
        tvShowId: movie.episodeInfo.showId,
        seasonNumber: movie.episodeInfo.seasonNumber,
        episodeNumber: movie.episodeInfo.episodeNumber,
        episodeTitle: movie.episodeInfo.episodeTitle,
      });
    } else {
      // Use viewport-aware navigation (drawer on mobile/tablet, full page on desktop)
      navigateToMovie({
        movie,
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

  // Show empty state if no movies
  if (!loading && movies.length === 0) {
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
          className={forceHorizontalRow || movies.length > 5
            ? "flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pb-2 pt-1 px-1"
            : "flex flex-wrap gap-3 sm:gap-4 pb-2 pt-1 px-1"
          }
        >
          {movies.map((movie, index) => (
            <MovieListCard
              key={movie.id}
              movie={movie}
              index={index}
              onMovieClick={handleMovieClick}
              getMovieRequestStatus={getMovieRequestStatus}
              showRank={showRank}
              isEager={index < 6} // Eagerly load first 6 movies for better performance
              showPlayButton={showPlayButton}
              onPlayClick={onPlayClick}
            />
          ))}
        </div>
        
        {/* Interactive horizontal scrollbar */}
        {movies.length > 0 && scrollbarWidth < 100 && (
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