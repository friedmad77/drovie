import React, { useState, useRef, useEffect } from 'react';
import { hasInAppHistory, restoreScrollState } from '../../../shared/utils/navigationHistory';
import { useNavigate } from 'react-router-dom';
import { X, ArrowLeft } from '../../../shared/components/ui/icons';
import { MovieStatusDisplay } from './MovieStatusDisplay';
import { CircularProgress } from '../../../shared/components/ui/CircularProgress';
import { deriveCardProgress } from '../../../shared/utils/transferCardProgress';
import { getTransferStageCaption } from '../../../shared/utils/transferStageCaptions';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { ZoomablePoster } from '../../../shared/components/ui/ZoomablePoster';
import { WatchProgressBar } from '../../../shared/components/ui/WatchProgressBar';
import { WatchedIndicator } from '../../../shared/components/ui/WatchedIndicator';
import { useDownloadingMovies } from '../../../features/movies/contexts/DownloadingMoviesContext';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';
import { useBatchedMovieWatchStatus } from '../hooks/useBatchedMovieWatchStatus';
import { usePosterColors } from '../hooks/usePosterColors';
import { Movie } from '../../../shared/types';
import { MovieRequest } from '../../../shared/utils/apiTypes';
import { MovieDetails } from '../../../features/movies/hooks/useMovieDetails';
import { DetailHero, HeroButton } from '../../../shared/components/detail-hero';


interface MovieDetailsContainerProps {
  children: React.ReactNode;
  movie: Movie | null;
  movieDetails: MovieDetails | null;
  enrichedMovie: Movie;
  scrollY: number;
  backdropLoaded: boolean;
  backdropFadingOut: boolean;
  showStickyBanner: boolean;
  onBackdropLoad: () => void;
  onBackdropError: () => void;
  elementRef: React.RefObject<HTMLDivElement>;
  posterRef?: React.RefObject<HTMLDivElement>;
  userRequest?: MovieRequest | null;
  anyMovieRequest?: MovieRequest | null;
  isRequestedByAnyone?: boolean;
  onNavigate?: (path: string, state?: unknown) => void;
  onScrollableContainerRef?: (ref: React.RefObject<HTMLDivElement>) => void;
  /** When true, skips backdrop/sticky banner rendering (drawer provides these) */
  isInDrawer?: boolean;
  /** Origin path for close button navigation (where user entered the details chain) */
  origin?: string;
  /** Whether enrichment API call has completed (used to defer backdrop fallback) */
  isEnriched?: boolean;
  /** Hold the hero trailer, e.g. while the trailer modal or player is open. */
  heroPaused?: boolean;
  /** Credit lines for the hero's right side (director, starring). */
  heroAside?: React.ReactNode;
}

export const MovieDetailsContainer: React.FC<MovieDetailsContainerProps> = ({
  children,
  movie,
  movieDetails,
  enrichedMovie,
  scrollY,
  backdropLoaded,
  backdropFadingOut,
  showStickyBanner,
  onBackdropLoad,
  onBackdropError,
  elementRef,
  posterRef,
  userRequest,
  anyMovieRequest,
  isRequestedByAnyone,
  onNavigate,
  onScrollableContainerRef,
  isInDrawer = false,
  origin,
  isEnriched = true,
  heroPaused = false,
  heroAside
}) => {
  const { downloadingMovies } = useDownloadingMovies();
  const navigate = useNavigate();

  // Origin-based navigation: detect if we're at the root of a details chain
  const isAtDetailsRoot = !origin;
  const { isMobile, isTablet } = useViewportDetection();
  const { fixedWithRightStyle, isDesktop } = useSidebarLayout();
  const isSmallOrMedium = isMobile || isTablet;
  // Desktop pages get the full-width hero header; phones keep the square-image hero
  // and the drawer is too narrow for one.
  const heroEnabled = !isInDrawer && !isSmallOrMedium;

  // Get watch progress for movies available on Plex
  const watchStatus = useBatchedMovieWatchStatus(movie?.id);

  // posterColors hook is below effectiveBackgroundSquare (needs its value for mobile color source)

  // Note: CSS handles responsive layout within each branch via lg: breakpoint classes
  // But we need JS viewport detection to choose the correct layout branch:
  // - Mobile/tablet with backgroundSquare: Fixed scrollable container (no poster)
  // - Desktop (lg+): Flex container with poster always visible

  // Drag-to-dismiss state
  const [isDragging, setIsDragging] = useState(false);
  const [dragStartY, setDragStartY] = useState<number | null>(null);
  const [dragCurrentY, setDragCurrentY] = useState<number | null>(null);

  // Mobile title banner opacity (passed up from MovieInfo)
  const [mobileTitleBannerOpacity, setMobileTitleBannerOpacity] = useState(0);

  // Ref for scrollable container on small/medium screens
  const scrollableContentRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragCurrentYRef = useRef<number | null>(null);
  const flexContainerRef = useRef<HTMLDivElement>(null);
  
  // Simple callback ref - CSS handles the responsive layout now
  const flexContainerCallbackRef = React.useCallback((node: HTMLDivElement | null) => {
    (flexContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
  }, []);

  // Expose scrollable container ref to parent
  useEffect(() => {
    if (onScrollableContainerRef) {
      onScrollableContainerRef(scrollableContentRef);
    }
  }, [onScrollableContainerRef]);

  // X button - go to origin page (where user entered the details chain) or homepage
  const handleCloseButton = () => {
    // Clear all search-related state so homepage shows clean
    sessionStorage.removeItem('movie-search-state');
    sessionStorage.removeItem('movie-search-type');
    sessionStorage.setItem('clear-search-drawer', 'true');

    // Navigate to origin page if available, otherwise homepage
    const destination = origin || '/';

    if (onNavigate) {
      onNavigate(destination);
    } else {
      navigate(destination, { state: restoreScrollState });
    }
  };

  // Back arrow button - go back one level in browser history
  const handleGoBack = () => {
    navigate(-1);
  };


  // Setup touch event listeners with passive: false to allow preventDefault
  // Skip when in drawer mode - the drawer handles its own drag-to-close gesture
  useEffect(() => {
    // In drawer mode, skip drag-to-dismiss (drawer has its own gesture)
    if (isInDrawer) return;

    const container = containerRef.current;
    if (!container) return;

    const handleTouchStart = (e: TouchEvent) => {
      // Check scroll position - use internal container scroll on mobile, window scroll otherwise
      const scrollPosition = scrollableContentRef.current?.scrollTop ?? window.scrollY;

      // Only enable drag-to-dismiss when at the top of the page
      if (scrollPosition > 50) return;

      const touch = e.touches[0];
      dragStartYRef.current = touch.clientY;
      setDragStartY(touch.clientY);
      setIsDragging(true);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (dragStartYRef.current === null) return;

      const touch = e.touches[0];
      const currentY = touch.clientY;
      const diff = currentY - dragStartYRef.current;

      // Only allow dragging down, not up
      if (diff > 0) {
        dragCurrentYRef.current = currentY;
        setDragCurrentY(currentY);
        // Prevent default scrolling when dragging
        e.preventDefault();
      }
    };

    const handleTouchEnd = () => {
      if (dragStartYRef.current === null || dragCurrentYRef.current === null) {
        setIsDragging(false);
        setDragStartY(null);
        setDragCurrentY(null);
        dragStartYRef.current = null;
        dragCurrentYRef.current = null;
        return;
      }

      const dragDistance = dragCurrentYRef.current - dragStartYRef.current;
      const threshold = window.innerHeight * 0.25; // 25% of viewport height

      // If dragged past threshold, navigate immediately without resetting state
      if (dragDistance > threshold) {
        if (onNavigate) {
          onNavigate('/');
        } else {
          navigate('/');
        }
        // Don't reset state - let navigation unmount the component
        return;
      }

      // Only reset drag state if not navigating (spring back)
      setIsDragging(false);
      setDragStartY(null);
      setDragCurrentY(null);
      dragStartYRef.current = null;
      dragCurrentYRef.current = null;
    };

    // Add event listeners with passive: false to allow preventDefault
    container.addEventListener('touchstart', handleTouchStart, { passive: false });
    container.addEventListener('touchmove', handleTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd);

    return () => {
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
    };
  }, [onNavigate, navigate, enrichedMovie?.id, movie?.id, isInDrawer]); // Re-run when movie loads and container ref is available

  // Calculate drag offset
  const getDragTransform = () => {
    if (!isDragging || dragStartY === null || dragCurrentY === null) {
      return { transform: 'translateY(0px)', transition: 'all 0.3s ease-out' };
    }

    const diff = dragCurrentY - dragStartY;
    if (diff <= 0) return { transform: 'translateY(0px)', transition: 'none' };

    // Apply a slight damping effect for smoother feel
    const dampedDiff = diff * 0.8;

    return {
      transform: `translateY(${dampedDiff}px)`,
      transition: 'none'
    };
  };

  // Calculate backdrop opacity based on drag distance
  const getBackdropOpacity = () => {
    if (!isDragging || dragStartY === null || dragCurrentY === null) {
      return 1; // Full opacity when not dragging
    }

    const diff = dragCurrentY - dragStartY;
    if (diff <= 0) return 1; // Full opacity when dragging up

    // Fade out as user drags down
    // Slower fade - reaches full black at 50% of viewport height
    const threshold = window.innerHeight * 0.5;
    const opacity = Math.max(0, 1 - (diff / threshold));

    return opacity;
  };

  // Calculate backdrop scale (zoom) based on drag distance
  const getBackdropScale = () => {
    if (!isDragging || dragStartY === null || dragCurrentY === null) {
      return 1; // No zoom when not dragging
    }

    const diff = dragCurrentY - dragStartY;
    if (diff <= 0) return 1; // No zoom when dragging up

    // Slowly zoom in as user drags down
    // Max scale of 1.15 (15% zoom) at 50% of viewport height
    const threshold = window.innerHeight * 0.5;
    const scale = 1 + Math.min(0.15, (diff / threshold) * 0.15);

    return scale;
  };

  // Merge movieDetails and enrichedMovie to preserve all data
  const details = movieDetails && enrichedMovie ? {
    ...enrichedMovie,
    ...movieDetails,
    // Preserve critical enriched data
    isAvailableOnPlex: enrichedMovie.isAvailableOnPlex,
    isManualOverride: enrichedMovie.isManualOverride,
    rotten_tomatoes: enrichedMovie.rotten_tomatoes,
    imdb_id: enrichedMovie.imdb_id,
    title: movieDetails.title || enrichedMovie.title || movie?.title || 'Unknown Movie',
    overview: movieDetails.overview || enrichedMovie.overview || movie?.overview || '',
    release_date: movieDetails.release_date || enrichedMovie.release_date || movie?.release_date || '',
    vote_average: movieDetails.vote_average ?? enrichedMovie.vote_average ?? movie?.vote_average ?? 0,
    genre_ids: movieDetails.genre_ids || enrichedMovie.genre_ids || movie?.genre_ids || [],
    content_rating: movieDetails.content_rating || enrichedMovie.content_rating || movie?.content_rating,
    poster_path: enrichedMovie.poster_path || movieDetails.poster_path || movie?.poster_path,
    backdrop_path: movieDetails.backdrop_path || enrichedMovie.backdrop_path,
    backgroundSquare: enrichedMovie.backgroundSquare || movieDetails.backgroundSquare || movie?.backgroundSquare,
    clearLogo: enrichedMovie.clearLogo || movieDetails.clearLogo || movie?.clearLogo,
    ultrablurColors: enrichedMovie.ultrablurColors || movie?.ultrablurColors,
    director: movieDetails.director || undefined,
    cast: movieDetails.cast || undefined,
    genres: movieDetails.genres || undefined,
    runtime: movieDetails.runtime || undefined,
    tagline: movieDetails.tagline || undefined,
    production_companies: movieDetails.production_companies || undefined
  } : movieDetails || enrichedMovie || movie;

  // Determine which image to use for the poster
  // Note: On mobile, when backgroundSquare exists, the poster is hidden and backgroundSquare is shown in MovieInfo instead
  const posterImagePath = React.useMemo(() => {
    if (!details) return null;

    // Always use poster_path for the poster component
    // backgroundSquare is displayed separately in MovieInfo on mobile
    return details.poster_path || null;
  }, [details]);

  // Compute backdropUrl before early return so useMemo can use it
  const backdropUrl = details?.backdrop_path
    ? (details.backdrop_path.startsWith('http')
        ? details.backdrop_path
        : `https://image.tmdb.org/t/p/w1280${details.backdrop_path}`)
    : null;

  // The hero is full-bleed, so it asks TMDB for the original rather than w1280.
  const heroBackdropUrl = details?.backdrop_path
    ? (details.backdrop_path.startsWith('http')
        ? details.backdrop_path
        : `https://image.tmdb.org/t/p/original${details.backdrop_path}`)
    : null;

  const heroMetadata: React.ReactNode[] = [];
  if (details) {
    heroMetadata.push(<span key="type">Movie</span>);
    const genreNames = (details.genres || []).slice(0, 3).map((g: { name: string }) => g.name);
    if (genreNames.length) heroMetadata.push(<span key="genres">{genreNames.join(', ')}</span>);
    if (details.content_rating) {
      heroMetadata.push(
        <span key="rating" className="rounded border border-white/40 px-1.5 py-px text-[11px] font-bold leading-tight text-white/90">
          {details.content_rating}
        </span>
      );
    }
  }

  // For layout decisions, require both enrichment AND GraphQL to have completed.
  // isEnriched can be true prematurely (via cached/already-enriched shortcuts) without
  // backgroundSquare, while GraphQL may still return one from Plex. Waiting for both
  // prevents the poster layout from flashing before we know if a hero image exists.
  const layoutResolved = isEnriched && !!movieDetails;

  // Get the best available square background image for mobile/tablet layout
  // Priority: backgroundSquare (even if duplicate of backdrop) → backdrop as fallback (only after both data sources loaded)
  // Must be before early return to follow rules of hooks
  const effectiveBackgroundSquare = React.useMemo(() => {
    const bgSquare = details?.backgroundSquare?.trim();

    // Use backgroundSquare if available (even if same as backdrop - looks good cropped to square)
    if (bgSquare) {
      return bgSquare;
    }

    // Only fall back to backdrop after both enrichment and GraphQL have completed.
    // This prevents showing the poster/backdrop briefly then swapping to backgroundSquare.
    if (!layoutResolved) {
      return null;
    }

    return backdropUrl;
  }, [details?.backgroundSquare, backdropUrl, layoutResolved]);

  // Use hero layout when we have a background image OR while data is still loading.
  // Prevents poster layout from flashing before the hero image is determined.
  const useHeroLayout = !!effectiveBackgroundSquare || (!layoutResolved && isSmallOrMedium);

  // Extract colors from the displayed hero image for gradient background
  // Mobile/tablet/drawer: use backgroundSquare (the displayed hero image) when available
  // Desktop: use poster (the displayed image)
  const colorSourceImage = (isSmallOrMedium || isInDrawer) && effectiveBackgroundSquare
    ? effectiveBackgroundSquare
    : (enrichedMovie?.poster_path || movie?.poster_path);
  const posterColors = usePosterColors(colorSourceImage);

  if (!details) return null;
  // Poster path is handled by FadeInPoster component

  // Check if this movie is currently being downloaded
  const downloadingMovie = downloadingMovies.find(dm => dm.tmdbId === details?.id);
  const isDownloading = !!downloadingMovie;
  const transferStatus = downloadingMovie?.putioTransfer.status;
  // Ring value and completion flag both follow whichever system is actually
  // moving bytes: put.io during the put.io stages, the putio-plex-processor
  // during the final mile. Reading them off put.io alone marked the request
  // 'downloaded' the moment put.io finished — up to 30 minutes before the file
  // existed on the server. See shared/utils/transferCardProgress.ts.
  const { displayProgress, indeterminate, isDownloaded: transferComplete, plexMissing } = deriveCardProgress({
    status: transferStatus,
    progress: downloadingMovie?.putioTransfer.progress,
    completionProgress: downloadingMovie?.putioTransfer.completionProgress,
    stage: downloadingMovie?.putioTransfer.stage,
    localProgress: downloadingMovie?.putioTransfer.localProgress,
    plexMissing: downloadingMovie?.putioTransfer.plexMissing,
  });
  const isDownloadComplete = isDownloading && transferComplete;
  // Explains a ring that restarts from 0 when the processor takes over. Null for
  // the put.io stages and for any transfer with no stage, which keeps the
  // pre-existing rendering byte-for-byte.
  const downloadStageCaption = getTransferStageCaption(downloadingMovie?.putioTransfer.stage, {
    started: downloadingMovie?.putioTransfer.localProgress != null,
    plexMissing,
    plexMismatch: downloadingMovie?.putioTransfer.plexMismatch != null,
  });


  // Create adjusted request objects that reflect download completion
  const adjustedUserRequest = userRequest && isDownloadComplete ? {
    ...userRequest,
    status: 'downloaded' as const
  } : userRequest;
  
  const adjustedAnyMovieRequest = anyMovieRequest && isDownloadComplete && !userRequest ? {
    ...anyMovieRequest,
    status: 'downloaded' as const
  } : anyMovieRequest;


  // Desktop hero: one round back button in its top left. It goes back through
  // history (so Home and Discover come back where they were scrolled), or to
  // where the details chain started when this page was opened directly.
  const handleHeroBack = () => {
    if (hasInAppHistory()) handleGoBack();
    else handleCloseButton();
  };
  const heroNavButtons = (
    <HeroButton label="Go back" onClick={handleHeroBack}>
      <ArrowLeft className="h-5 w-5" />
    </HeroButton>
  );

  // --- Hero layout (desktop): MovieInfo moves into the hero and the poster goes away ---
  const isMovieInfo = (node: React.ReactNode): node is React.ReactElement => {
    if (!React.isValidElement(node)) return false;
    const type = node.type as { displayName?: string; name?: string };
    return type?.displayName === 'MovieInfo' || type?.name === 'MovieInfo';
  };
  const containsMovieInfo = (node: React.ReactNode): boolean =>
    React.isValidElement(node) &&
    node.type === 'div' &&
    React.Children.toArray((node.props as { children?: React.ReactNode }).children).some(isMovieInfo);

  let heroMovieInfo: React.ReactNode = null;
  if (heroEnabled) {
    React.Children.forEach(children, (child) => {
      if (heroMovieInfo) return;
      const found = isMovieInfo(child)
        ? child
        : containsMovieInfo(child)
          ? React.Children.toArray((child as unknown as React.ReactElement<{ children?: React.ReactNode }>).props.children).find(isMovieInfo)
          : undefined;
      if (found && React.isValidElement(found)) {
        heroMovieInfo = React.cloneElement(found as React.ReactElement<{ onGoBack?: () => void; onClose?: () => void; isFadingOut?: boolean; effectiveBackgroundSquare?: string | null; isEnriched?: boolean; heroActive?: boolean }>, {
          onGoBack: handleGoBack,
          onClose: handleCloseButton,
          isFadingOut: backdropFadingOut,
          effectiveBackgroundSquare,
          isEnriched: layoutResolved,
          heroActive: true,
        });
      }
    });
  }

  // With no poster, the download ring and watch progress sit above the actions.
  const hasWatchProgress = !!enrichedMovie?.isAvailableOnPlex &&
    (watchStatus.isWatched || !!(watchStatus.viewOffset && watchStatus.duration));
  const heroStatus = heroEnabled && (isDownloading || hasWatchProgress) ? (
    <div className="mb-4 flex flex-wrap items-center gap-4">
      {isDownloading && (
        <div data-testid="hero-progress-ring" className="flex items-center gap-2">
          <CircularProgress
            progress={displayProgress}
            indeterminate={indeterminate}
            complete={transferComplete}
            warning={plexMissing}
            status={transferStatus}
            isStalled={downloadingMovie?.putioTransfer.isStalled ?? false}
            size={40}
            strokeWidth={3}
          />
          {downloadStageCaption && (
            <span data-testid="card-stage-caption" className="text-xs text-white/80">{downloadStageCaption}</span>
          )}
        </div>
      )}
      {hasWatchProgress && (
        <div className="flex items-center gap-3">
          {!!(watchStatus.viewOffset && watchStatus.duration) && !watchStatus.isWatched && (
            <div className="relative w-32 overflow-hidden rounded-full bg-white/20">
              <WatchProgressBar viewOffset={watchStatus.viewOffset} duration={watchStatus.duration} showRemainingTime={false} />
            </div>
          )}
          <WatchedIndicator
            isEpisodeWatched={watchStatus.isWatched}
            viewOffset={watchStatus.viewOffset}
            duration={watchStatus.duration}
            showAsLabel={true}
            hideProgressBar={true}
            className=""
          />
        </div>
      )}
    </div>
  ) : null;

  return (
    <>
      {/* Poster gradient background - fills full viewport, renders in all modes (including drawer) */}
      {posterColors && (
        <div
          className="fixed top-[var(--app-header-offset)] bottom-0 z-0 overflow-hidden pointer-events-none"
          style={isDesktop && !isInDrawer ? fixedWithRightStyle : { left: 0, right: 0 }}
        >
          <div
            className="w-full h-full"
            style={{
              background: `radial-gradient(ellipse at top left, ${posterColors.topLeft} 0%, transparent 70%), radial-gradient(ellipse at top right, ${posterColors.topRight} 0%, transparent 70%), radial-gradient(ellipse at bottom left, ${posterColors.bottomLeft} 0%, transparent 70%), radial-gradient(ellipse at bottom right, ${posterColors.bottomRight} 0%, transparent 70%), #000`,
              opacity: isDragging ? getBackdropOpacity() : undefined
            }}
          />
          <div className="absolute inset-0 bg-black/15" />
        </div>
      )}

      {/* Fixed Backdrop Image - On top of gradient - Skip in drawer mode and where the hero replaces it */}
      {!isInDrawer && !heroEnabled && (
      <div
        className="fixed top-[var(--app-header-offset)] h-96 sm:h-[32rem] md:h-[36rem] lg:h-[40rem] z-0 overflow-hidden pointer-events-none"
        style={isDesktop ? fixedWithRightStyle : { left: 0, right: 0 }}
      >
        {backdropUrl ? (
          <img
            src={backdropUrl}
            alt={details.title}
            className={`w-full h-full object-cover object-top transition-opacity ease-in-out ${
              backdropFadingOut
                ? 'opacity-0 duration-200'
                : backdropLoaded
                  ? 'opacity-100 duration-500'
                  : 'opacity-0 duration-500'
            }`}
            style={{
              transform: `translateY(${-scrollY * 0.3 - 100}px) scale(${getBackdropScale()})`,
              opacity: isDragging ? getBackdropOpacity() : undefined,
              transformOrigin: 'center top',
              filter: 'blur(3px)'
            }}
            onLoad={onBackdropLoad}
            onError={onBackdropError}
          />
        ) : !posterColors ? (
          <div
            className="w-full h-full bg-gradient-to-br from-plex-gray to-plex-black"
            style={{
              transform: `translateY(${-scrollY * 0.3}px)`
            }}
          />
        ) : null}
        {/* Dark gradient overlay - fades backdrop image to background */}
        <div
          className="absolute top-0 left-0 right-0 bottom-0 bg-gradient-to-t from-plex-black via-plex-black/80 via-plex-black/50 to-plex-black/15"
          style={{
            transform: `translateY(${-scrollY * 0.3}px)`,
            height: '100%'
          }}
        />

        {/* Black overlay that appears when dragging */}
        {isDragging && (
          <div
            className="absolute top-0 left-0 right-0 bottom-0 bg-black transition-none"
            style={{
              opacity: 1 - getBackdropOpacity()
            }}
          />
        )}
      </div>
      )}


      {/* Sticky Banner - Outside stacking context - Hidden on mobile/tablet - Skip in drawer mode.
          The desktop hero brings its own sticky header. */}
      {!isInDrawer && !heroEnabled && details && (
      <div
        className={`fixed top-[var(--app-header-offset)] z-[100] bg-white/5 backdrop-blur-xl border-b border-white/10 shadow-lg transition-all duration-300 hidden lg:block ${
          showStickyBanner ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        style={fixedWithRightStyle}
      >
        <div className="w-full px-3 sm:px-4 lg:px-8 py-2 sm:py-3">
          <div className="flex items-center justify-between min-w-0 gap-2">
            <div className="flex items-center space-x-2 sm:space-x-4 min-w-0 flex-1">
              {/* Clear Logo (preferred) or Mini Poster (fallback) */}
              <div className="flex-shrink-0">
                {details.clearLogo ? (
                  <img
                    src={details.clearLogo}
                    alt={details.title}
                    className="h-10 sm:h-12 max-w-[120px] sm:max-w-[160px] object-contain"
                  />
                ) : (
                  <FadeInPoster
                    posterPath={details.poster_path || null}
                    alt={details.title}
                    className="w-10 h-14 sm:w-12 sm:h-16 object-cover rounded border border-gray-600"
                    skeletonWhileMissing={true}
                    missingPosterFallbackDelayMs={1500}
                  />
                )}
              </div>

              {/* Movie Info */}
              <div className="flex-1 min-w-0 overflow-hidden">
                {/* Hide title when clear logo is displayed */}
                {!details.clearLogo && (
                  <h1 className="text-sm sm:text-lg font-bold text-white truncate mb-0.5 sm:mb-1">{details.title}</h1>
                )}
              </div>

              {/* Status Badge - Right aligned */}
              <div className="flex-shrink-0">
                <MovieStatusDisplay
                  isAvailable={details.isAvailableOnPlex || false}
                  userRequest={adjustedUserRequest || undefined}
                  anyMovieRequest={adjustedAnyMovieRequest || undefined}
                  isRequestedByAnyone={isRequestedByAnyone || false}
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center space-x-1 sm:space-x-2 flex-shrink-0 ml-2 sm:ml-4">
              {/* Back Arrow Button - Only show at deeper levels */}
              {!isAtDetailsRoot && (
                <button
                  onClick={handleGoBack}
                  className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
                  title="Go back"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}

              {/* Close Button */}
              <button
                onClick={handleCloseButton}
                className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
      )}

      <div ref={elementRef} className="relative z-10">

      {/* Header spacer - maintains the original layout - hidden on mobile/tablet when backgroundSquare is shown - Skip in drawer mode */}
      {!isInDrawer && !heroEnabled && (
        <div className={`relative h-32 sm:h-40 z-20 ${useHeroLayout ? 'hidden lg:block' : ''}`}></div>
      )}

      {/* Desktop hero header: backdrop → muted trailer, with the logo and facts over it */}
      {heroEnabled && (
        <DetailHero
          title={details.title}
          backdropUrl={heroBackdropUrl}
          clearLogo={details.clearLogo}
          metadata={heroMetadata}
          badges={
            <MovieStatusDisplay
              isAvailable={details?.isAvailableOnPlex || false}
              userRequest={adjustedUserRequest || undefined}
              anyMovieRequest={adjustedAnyMovieRequest || undefined}
              isRequestedByAnyone={isRequestedByAnyone || false}
            />
          }
          overview={details.overview}
          trailer={details.id ? { contentType: 'movie', tmdbId: details.id } : null}
          paused={heroPaused}
          detailsRef={posterRef}
          topActions={heroNavButtons}
          aside={heroAside}
        >
          {heroStatus}
          {heroMovieInfo}
        </DetailHero>
      )}

      {/* Mobile Title Banner - OUTSIDE transformed container for backdrop-filter to work - Skip in drawer mode */}
      {!isInDrawer && isSmallOrMedium && effectiveBackgroundSquare && mobileTitleBannerOpacity > 0 && (
        <div
          className="fixed top-[calc(var(--app-header-offset)+2rem)] left-0 right-0 z-[200] bg-black/40 border-b border-white/10 shadow-lg px-4 py-3 rounded-t-3xl overflow-hidden"
          style={{
            opacity: mobileTitleBannerOpacity,
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)',
            ...getDragTransform()
          }}
        >
          <h1
            className="text-base font-semibold text-white text-center truncate transition-transform duration-150 ease-out"
            style={{ transform: `translateY(${8 * (1 - mobileTitleBannerOpacity)}px)` }}
          >
            {details.title}
          </h1>
        </div>
      )}

      {/* Mobile Navigation Buttons - OUTSIDE transformed container, above banner - Skip in drawer mode */}
      {!isInDrawer && isSmallOrMedium && effectiveBackgroundSquare && (
        <div
          className="fixed top-[calc(var(--app-header-offset)+2.25rem)] left-4 right-4 z-[201] flex items-center justify-between pointer-events-none"
          style={getDragTransform()}
        >
          {/* Left Button: Back arrow (deeper level) or Close X (root level) */}
          {!isAtDetailsRoot ? (
            <button
              onClick={handleGoBack}
              className="flex items-center justify-center w-10 h-10 rounded-full shadow-lg text-white hover:text-plex-orange transition-all duration-200 pointer-events-auto"
              style={{
                backgroundColor: `rgba(255, 255, 255, ${0.05 * (1 - mobileTitleBannerOpacity)})`,
                backdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`,
                WebkitBackdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`
              }}
              title="Go back"
            >
              <ArrowLeft className="w-5 h-5 icon-shadow" />
            </button>
          ) : (
            <button
              onClick={handleCloseButton}
              className="flex items-center justify-center w-10 h-10 rounded-full shadow-lg text-white hover:text-plex-orange transition-all duration-200 pointer-events-auto"
              style={{
                backgroundColor: `rgba(255, 255, 255, ${0.05 * (1 - mobileTitleBannerOpacity)})`,
                backdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`,
                WebkitBackdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`
              }}
              title="Close"
            >
              <X className="w-5 h-5 icon-shadow" />
            </button>
          )}

          {/* Right Button: Close X (deeper level) or empty spacer (root level) */}
          {!isAtDetailsRoot ? (
            <button
              onClick={handleCloseButton}
              className="flex items-center justify-center w-10 h-10 rounded-full shadow-lg text-white hover:text-plex-orange transition-all duration-200 pointer-events-auto"
              style={{
                backgroundColor: `rgba(255, 255, 255, ${0.05 * (1 - mobileTitleBannerOpacity)})`,
                backdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`,
                WebkitBackdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`
              }}
              title="Close"
            >
              <X className="w-5 h-5 icon-shadow" />
            </button>
          ) : (
            <div />
          )}
        </div>
      )}

      {/* Drawer gradient background - rendered inside the drawer content so it's visible above the drawer's opaque bg */}
      {isInDrawer && posterColors && (
        <div
          className="sticky top-0 left-0 right-0 h-screen -mb-[100vh] z-0 pointer-events-none"
          style={{
            background: `radial-gradient(ellipse at top left, ${posterColors.topLeft} 0%, transparent 70%), radial-gradient(ellipse at top right, ${posterColors.topRight} 0%, transparent 70%), radial-gradient(ellipse at bottom left, ${posterColors.bottomLeft} 0%, transparent 70%), radial-gradient(ellipse at bottom right, ${posterColors.bottomRight} 0%, transparent 70%), #000`
          }}
        >
          <div className="absolute inset-0 bg-black/15" />
        </div>
      )}

      {/* Content - Fixed container on mobile/tablet when backgroundSquare is shown (CSS lg: overrides handle desktop) */}
      {/* In drawer mode: No fixed positioning, no backdrop blur (drawer provides separation) */}
      <div
        ref={containerRef}
        className={`${isInDrawer ? '' : heroEnabled ? 'mx-auto w-[calc(100%-3rem)] max-w-[1680px] xl:w-[calc(100%-4rem)]' : 'max-w-7xl mx-auto'} relative z-20 ${
          isInDrawer
            ? 'pt-0 pb-8'  // Drawer mode: minimal styling, drawer provides container
            : effectiveBackgroundSquare
              ? `bg-white/[0.05] backdrop-blur-2xl rounded-t-3xl border-t border-white/10 shadow-2xl fixed inset-0 top-24 h-screen overflow-hidden lg:relative lg:inset-auto lg:h-auto lg:overflow-visible lg:px-4 lg:px-6 xl:px-8 lg:pb-8 ${heroEnabled ? 'lg:-mt-12 lg:pt-2' : 'lg:mt-8 lg:pt-8'}`
              : `bg-white/[0.05] backdrop-blur-2xl rounded-t-3xl border-t border-white/10 shadow-2xl px-4 sm:px-6 lg:px-8 pb-8 ${heroEnabled ? '-mt-12 pt-2' : 'mt-8 pt-8'}`
        } ${!isInDrawer && isDragging ? 'select-none' : ''}`}
        style={isInDrawer ? undefined : getDragTransform()}
      >
        {/* Navigation Buttons - Hidden on mobile/tablet when backgroundSquare is shown - Skip in drawer mode */}
        {!isInDrawer && (
        <div className={`absolute top-4 right-4 flex items-center space-x-2 z-30 ${useHeroLayout ? 'hidden lg:flex' : ''} ${heroEnabled ? '!hidden' : ''}`}>
            {/* Back Arrow Button - Only show at deeper levels */}
            {!isAtDetailsRoot && (
              <button
                onClick={handleGoBack}
                className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
                title="Go back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}

            {/* Close Button */}
            <button
              onClick={handleCloseButton}
              className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
        </div>
        )}


        {/* Scrollable content wrapper - ONLY on mobile/tablet when backgroundSquare is shown AND not in drawer */}
        {/* In drawer mode, the drawer provides the scroll container, so we use simpler layout */}
        {/* On lg+ screens, always use the flex container layout with poster */}
        {heroEnabled ? (
          // Everything after MovieInfo (cast, collections, similar…); MovieInfo itself is in the hero.
          <div>
            {React.Children.map(children, (child) =>
              isMovieInfo(child) || containsMovieInfo(child) ? null : child
            )}
          </div>
        ) : isSmallOrMedium && effectiveBackgroundSquare && !isInDrawer ? (
          <div ref={scrollableContentRef} className="h-full overflow-y-auto overscroll-y-contain rounded-t-3xl">
            <div className="flex flex-col px-4 sm:px-6 pb-32">
              {/* Render all children with MovieInfo getting special props */}
              {React.Children.map(children, (child) => {
                if (!React.isValidElement(child)) return child;
                
                // If child is a div, check if it contains MovieInfo
                if (child.type === 'div' && child.props.children) {
                  const clonedChildren = React.Children.map(child.props.children, (grandChild) => {
                    if (React.isValidElement(grandChild)) {
                      const componentType = grandChild.type as React.ComponentType<unknown>;
                      const displayName = (componentType as { displayName?: string })?.displayName;
                      const name = (componentType as { name?: string })?.name;
                      
                      if (displayName === 'MovieInfo' || name === 'MovieInfo') {
                        return React.cloneElement(grandChild as React.ReactElement<{ onGoBack?: () => void; onClose?: () => void; scrollContainerRef?: React.RefObject<HTMLDivElement>; isFadingOut?: boolean; onTitleBannerOpacityChange?: (opacity: number) => void; effectiveBackgroundSquare?: string | null; isEnriched?: boolean }>, {
                          onGoBack: handleGoBack,
                          onClose: handleCloseButton,
                          scrollContainerRef: scrollableContentRef,
                          isFadingOut: backdropFadingOut,
                          onTitleBannerOpacityChange: setMobileTitleBannerOpacity,
                          effectiveBackgroundSquare,
                          isEnriched: layoutResolved
                        });
                      }
                    }
                    return grandChild;
                  });
                  return React.cloneElement(child as React.ReactElement<{ children?: React.ReactNode }>, {}, clonedChildren);
                }
                
                // Direct MovieInfo child
                const componentType = child.type as React.ComponentType<unknown>;
                const displayName = (componentType as { displayName?: string })?.displayName;
                const name = (componentType as { name?: string })?.name;

                if (displayName === 'MovieInfo' || name === 'MovieInfo') {
                  return React.cloneElement(child as React.ReactElement<{ onGoBack?: () => void; onClose?: () => void; scrollContainerRef?: React.RefObject<HTMLDivElement>; isFadingOut?: boolean; onTitleBannerOpacityChange?: (opacity: number) => void; effectiveBackgroundSquare?: string | null; isEnriched?: boolean }>, {
                    onGoBack: handleGoBack,
                    onClose: handleCloseButton,
                    scrollContainerRef: scrollableContentRef,
                    isFadingOut: backdropFadingOut,
                    onTitleBannerOpacityChange: setMobileTitleBannerOpacity,
                    effectiveBackgroundSquare,
                    isEnriched: layoutResolved
                  });
                }

                return child;
              })}
            </div>
          </div>
        ) : (
          <>
            <div
              ref={flexContainerCallbackRef}
              className={`movie-details-flex-container lg:items-start gap-8 ${isInDrawer ? 'px-4 sm:px-6' : ''}`}
            >
              {/* Poster - hidden on mobile/tablet when backgroundSquare is available (CSS handles visibility via lg:block) */}
              <div
                ref={posterRef}
                className={`flex-shrink-0 relative w-60 sm:w-72 mx-auto lg:mx-0 ${
                  useHeroLayout
                    ? 'hidden lg:block'
                    : ''
                }`}
              >
                <div className="aspect-[2/3] relative overflow-hidden rounded-lg shadow-xl border border-plex-gray-light bg-plex-dark">
                  <ZoomablePoster
                    posterPath={posterImagePath}
                    alt={details.title}
                    className="w-full h-full object-contain"
                    isFadingOut={backdropFadingOut}
                    skeletonWhileMissing={true}
                    missingPosterFallbackDelayMs={1500}
                  />

                  {/* Download progress indicator */}
                  {isDownloading && (
                    <div
                      data-testid="card-progress-ring"
                      className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 rounded-lg"
                    >
                      <CircularProgress
                        progress={displayProgress}
                        indeterminate={indeterminate}
                        complete={transferComplete}
                        warning={plexMissing}
                        status={transferStatus}
                        isStalled={downloadingMovie?.putioTransfer.isStalled ?? false}
                        size={80}
                        strokeWidth={5}
                        className="drop-shadow-lg"
                      />
                      {/* With no caption this column has a single centred child,
                          so the ring lands exactly where `items-center
                          justify-center` put it. */}
                      {downloadStageCaption && (
                        <span
                          data-testid="card-stage-caption"
                          className="px-2 text-center text-[10px] leading-tight text-gray-200 drop-shadow-lg"
                        >
                          {downloadStageCaption}
                        </span>
                      )}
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

                {/* Watch status indicator - below poster image (watched label or remaining time) */}
                {enrichedMovie?.isAvailableOnPlex && (watchStatus.isWatched || (watchStatus.viewOffset && watchStatus.duration)) && (
                  <div className="flex justify-center mt-2">
                    <WatchedIndicator
                      isEpisodeWatched={watchStatus.isWatched}
                      viewOffset={watchStatus.viewOffset}
                      duration={watchStatus.duration}
                      showAsLabel={true}
                      hideProgressBar={true}
                      className=""
                    />
                  </div>
                )}
              </div>

              {/* Movie Info */}
              <div className="flex-1 space-y-6 text-center lg:text-left lg:self-start">
                {React.Children.map(children, (child) => {
                  if (!React.isValidElement(child)) return null;
                  
                  // Check if this is MovieInfo (directly or wrapped in a div)
                  const componentType = child.type as React.ComponentType<unknown>;
                  const displayName = (componentType as { displayName?: string })?.displayName;
                  const name = (componentType as { name?: string })?.name;
                  
                  // If child is a div, check if it contains MovieInfo
                  if (child.type === 'div' && child.props.children) {
                    // Extract MovieInfo from the div wrapper
                    const movieInfoChild = React.Children.toArray(child.props.children).find((grandChild) => {
                      if (React.isValidElement(grandChild)) {
                        const grandComponentType = grandChild.type as React.ComponentType<unknown>;
                        const grandDisplayName = (grandComponentType as { displayName?: string })?.displayName;
                        const grandName = (grandComponentType as { name?: string })?.name;
                        return grandDisplayName === 'MovieInfo' || grandName === 'MovieInfo';
                      }
                      return false;
                    });
                    
                    if (movieInfoChild && React.isValidElement(movieInfoChild)) {
                      // Return just the MovieInfo, not the wrapper div
                      return React.cloneElement(movieInfoChild as React.ReactElement<{ onGoBack?: () => void; onClose?: () => void; isFadingOut?: boolean; effectiveBackgroundSquare?: string | null; isEnriched?: boolean; heroActive?: boolean }>, {
                        onGoBack: handleGoBack,
                        onClose: handleCloseButton,
                        isFadingOut: backdropFadingOut,
                        effectiveBackgroundSquare,
                        isEnriched: layoutResolved,
                        heroActive: heroEnabled
                      });
                    }
                    return null;
                  }

                  // Direct MovieInfo child
                  if (displayName === 'MovieInfo' || name === 'MovieInfo') {
                    return React.cloneElement(child as React.ReactElement<{ onGoBack?: () => void; onClose?: () => void; isFadingOut?: boolean; effectiveBackgroundSquare?: string | null; isEnriched?: boolean; heroActive?: boolean }>, {
                      onGoBack: handleGoBack,
                      onClose: handleCloseButton,
                      isFadingOut: backdropFadingOut,
                      effectiveBackgroundSquare,
                      isEnriched: layoutResolved,
                      heroActive: heroEnabled
                    });
                  }

                  return null;
                })}
              </div>
            </div>
            
            {/* Render all other children (MovieActions, sections) after the flex container */}
            {/* Wrap in padded container for drawer mode to match the flex container padding */}
            <div className={isInDrawer ? 'px-4 sm:px-6' : ''}>
              {React.Children.map(children, (child) => {
                if (!React.isValidElement(child)) return child;

                // Skip MovieInfo - it's already rendered above
                const componentType = child.type as React.ComponentType<unknown>;
                const displayName = (componentType as { displayName?: string })?.displayName;
                const name = (componentType as { name?: string })?.name;

                if (displayName === 'MovieInfo' || name === 'MovieInfo') {
                  return null;
                }

                // If child is a div containing MovieInfo, skip it
                if (child.type === 'div' && child.props.children) {
                  const hasMovieInfo = React.Children.toArray(child.props.children).some((grandChild) => {
                    if (React.isValidElement(grandChild)) {
                      const grandComponentType = grandChild.type as React.ComponentType<unknown>;
                      const grandDisplayName = (grandComponentType as { displayName?: string })?.displayName;
                      const grandName = (grandComponentType as { name?: string })?.name;
                      return grandDisplayName === 'MovieInfo' || grandName === 'MovieInfo';
                    }
                    return false;
                  });
                  if (hasMovieInfo) {
                    return null;
                  }
                }

                return child;
              })}
            </div>
          </>
        )}
      </div>
      </div>
    </>
  );
};