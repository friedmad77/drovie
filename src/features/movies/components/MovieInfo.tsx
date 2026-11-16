import React from 'react';
import { Movie, Genre, WatchProvider } from '../../../shared/types';
import { MovieRequest } from '../../../shared/utils/apiTypes';
import { MovieDetails } from '../../../features/movies/hooks/useMovieDetails';
import { TMDBIcon, Shield, X, Building2, Loader2, PlaySolid } from '../../../shared/components/ui/icons';
import { Tooltip } from '../../../shared/components/ui/Tooltip';
import { Button } from '../../../shared/components/ui/Button';
import { FollowRequestButton } from '../../../shared/components/follows/FollowRequestButton';
import { RottenTomatoesIcon } from '../../../shared/components/ui/RottenTomatoesIcon';
import { ExternalLinksSplitButton } from '../../../shared/components/ui/ExternalLinksSplitButton';
import { MovieStatusDisplay } from './MovieStatusDisplay';
import { HeroQualityBadges } from '../../../shared/components/detail-hero/HeroQualityBadges';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { formatReleaseDateShort } from '../../../shared/utils/dateUtils';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { MovieActionButtons } from './MovieActionButtons';
import { User } from '../../authentication/AuthContext';

interface MovieInfoProps {
  movieDetails: MovieDetails | null;
  enrichedMovie: Movie;
  onPersonSearch: (personName: string) => void;
  onCompanySearch: (companyName: string) => void;
  /** Callback when a person (director) is clicked - navigates to person details */
  onPersonClick?: (personId: number, personName: string) => void;
  isAvailable?: boolean;
  userRequest?: MovieRequest | null;
  anyMovieRequest?: MovieRequest | null;
  isRequestedByAnyone?: boolean;
  backgroundSquareRef?: React.RefObject<HTMLDivElement>;
  // Effective backgroundSquare after deduplication check (null if same as backdrop)
  effectiveBackgroundSquare?: string | null;
  onGoBack?: () => void;
  onClose?: () => void;
  scrollContainerRef?: React.RefObject<HTMLDivElement>;
  // Fade transition props
  isFadingOut?: boolean;
  /** Desktop hero header is showing the title, year, runtime, rating, genres and overview, so hide them here at lg+. */
  heroActive?: boolean;
  // Props for MovieActionButtons
  user?: User | null;
  movieId?: number;
  isBlocked?: boolean;
  isTorrentSearchEnabled?: boolean;
  onPlayTrailer?: () => void;
  onPlayMovie?: () => void;
  onBlockMovie?: () => void;
  onUnblockMovie?: () => void;
  onRejectRequest?: () => void;
  onMarkUnavailable?: () => void;
  onDownloadStart?: (transferData: { id: number; status: string; progress: number }) => void;
  onRefreshPlexAvailability?: () => Promise<void>;
  isRefreshingPlex?: boolean;
  plexLoading?: boolean;
  // Deletion scoring actions
  plexRatingKey?: string;
  onFlagForDeletion?: () => void;
  onDeleteFromPlex?: () => void;
  isFlaggedForDeletion?: boolean;
  // Cancel request props for mobile
  onCancelRequest?: () => Promise<void>;
  isCancelingRequest?: boolean;
  // Submit request props for mobile
  onSubmitRequest?: (e: React.FormEvent) => Promise<void>;
  isSubmitting?: boolean;
  // Title banner opacity callback for parent
  onTitleBannerOpacityChange?: (opacity: number) => void;
  // When true, adjusts styling for drawer context (no rounded corners, full width)
  isInDrawer?: boolean;
  // Whether enrichment API has completed (used to show hero placeholder while loading)
  isEnriched?: boolean;
  // Watch progress - when true, show "Resume" instead of "Play"
  hasWatchProgress?: boolean;
  // Watch status toggle - for marking movies as watched/unwatched
  isWatched?: boolean;
  isTogglingWatched?: boolean;
  onToggleWatched?: () => void;
  // Watchlist toggle
  isOnWatchlist?: boolean;
  isTogglingWatchlist?: boolean;
  onToggleWatchlist?: () => void;
  // Explicit like / dislike taste signals
  likeMark?: import('../../personalization/types').ExplicitMark;
  isMarkPending?: boolean;
  onToggleLike?: () => void;
  onToggleDislike?: () => void;
  // Watch progress for "Resume * [time] left" display
  viewOffset?: number;
  duration?: number;
}

const formatRuntime = (minutes: number | undefined | null) => {
  if (!minutes || isNaN(minutes)) return 'Unknown';
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hours}h ${mins}m`;
};

/**
 * Formats milliseconds to a human-readable remaining time string
 * e.g., "1hr 36min left" or "45min left"
 */
const formatRemainingTime = (remainingMs: number): string => {
  const totalMinutes = Math.ceil(remainingMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;

  if (hours > 0) {
    return `${hours}hr ${mins}min left`;
  }
  return `${mins}min left`;
};


export const MovieInfo: React.FC<MovieInfoProps> = ({
  movieDetails,
  enrichedMovie,
  onPersonSearch,
  onCompanySearch,
  onPersonClick,
  isAvailable,
  userRequest,
  anyMovieRequest,
  isRequestedByAnyone,
  backgroundSquareRef: externalBackgroundSquareRef,
  effectiveBackgroundSquare,
  scrollContainerRef,
  isFadingOut = false,
  heroActive = false,
  user,
  movieId,
  isBlocked,
  isTorrentSearchEnabled,
  onPlayTrailer,
  onPlayMovie,
  onBlockMovie,
  onUnblockMovie,
  onRejectRequest,
  onMarkUnavailable,
  onDownloadStart,
  onRefreshPlexAvailability,
  isRefreshingPlex,
  plexLoading,
  plexRatingKey,
  onFlagForDeletion,
  onDeleteFromPlex,
  isFlaggedForDeletion = false,
  onCancelRequest,
  isCancelingRequest,
  onSubmitRequest,
  isSubmitting,
  onTitleBannerOpacityChange,
  isInDrawer = false,
  isEnriched = true,
  hasWatchProgress = false,
  isWatched = false,
  isTogglingWatched = false,
  onToggleWatched,
  isOnWatchlist = false,
  isTogglingWatchlist = false,
  onToggleWatchlist,
  likeMark = 'none',
  isMarkPending = false,
  onToggleLike,
  onToggleDislike,
  viewOffset,
  duration
}) => {
  const { isMobile, isTablet } = useViewportDetection();
  const isSmallOrMedium = isMobile || isTablet; // Extend design to medium screens (tablets)
  // Classes for facts the desktop hero already shows.
  const heroHidden = heroActive ? 'lg:hidden' : '';

  const [clearLogoLoadError, setClearLogoLoadError] = React.useState(false);
  const [backgroundSquareLoaded, setBackgroundSquareLoaded] = React.useState(false);
  const [clearLogoLoaded, setClearLogoLoaded] = React.useState(false);
  const [scrollY, setScrollY] = React.useState(0);
  const localBackgroundSquareRef = React.useRef<HTMLDivElement>(null);
  const backgroundSquareRef = externalBackgroundSquareRef || localBackgroundSquareRef;
  const clearLogoContainerRef = React.useRef<HTMLDivElement>(null);
  const backgroundSquareImgRef = React.useRef<HTMLImageElement>(null);
  const clearLogoImgRef = React.useRef<HTMLImageElement>(null);
  
  const details = movieDetails && enrichedMovie ? {
    ...enrichedMovie,
    ...movieDetails,
    // Preserve critical enriched data
    isAvailableOnPlex: enrichedMovie.isAvailableOnPlex,
    isManualOverride: enrichedMovie.isManualOverride,
    rotten_tomatoes: enrichedMovie.rotten_tomatoes,
    imdb_id: enrichedMovie.imdb_id,
    // Ensure all critical fields are preserved with proper fallbacks
    title: movieDetails.title || enrichedMovie.title || 'Unknown Movie',
    overview: movieDetails.overview || enrichedMovie.overview || '',
    release_date: movieDetails.release_date || enrichedMovie.release_date || '',
    vote_average: movieDetails.vote_average ?? enrichedMovie.vote_average ?? 0,
    genre_ids: movieDetails.genre_ids || enrichedMovie.genre_ids || [],
    content_rating: movieDetails.content_rating || enrichedMovie.content_rating,
    poster_path: enrichedMovie.poster_path || movieDetails.poster_path,
    backdrop_path: movieDetails.backdrop_path || enrichedMovie.backdrop_path,
    backgroundSquare: enrichedMovie.backgroundSquare || movieDetails.backgroundSquare,
    clearLogo: enrichedMovie.clearLogo || movieDetails.clearLogo,
    // Preserve director and cast (these come only from movieDetails API call)
    director: movieDetails.director || undefined,
    cast: movieDetails.cast || undefined,
    genres: movieDetails.genres || undefined,
    runtime: movieDetails.runtime || undefined,
    tagline: movieDetails.tagline || undefined,
    production_companies: movieDetails.production_companies || undefined
  } : movieDetails || enrichedMovie;

  // Use effectiveBackgroundSquare prop if provided (parent handles deduplication and backdrop fallback)
  // - undefined: prop not passed, use local fallbacks
  // - null: parent explicitly says "don't show" (e.g., duplicate of backdrop)
  // - string: use that URL
  const bgSquare = React.useMemo(() => {
    // If parent explicitly passed null, don't show any background image (e.g., duplicate detected)
    if (effectiveBackgroundSquare === null) {
      return null;
    }
    // If parent passed a URL, use it
    if (effectiveBackgroundSquare !== undefined) {
      return effectiveBackgroundSquare;
    }
    // Fallback for standalone usage (no parent prop passed)
    if (details?.backgroundSquare?.trim()) {
      return details.backgroundSquare.trim();
    }
    if (details?.backdrop_path) {
      return details.backdrop_path.startsWith('http')
        ? details.backdrop_path
        : `https://image.tmdb.org/t/p/w1280${details.backdrop_path}`;
    }
    return null;
  }, [effectiveBackgroundSquare, details?.backgroundSquare, details?.backdrop_path]);

  // Use hero layout on mobile when we have bgSquare OR while still waiting for enrichment.
  // This prevents the poster layout from flashing before the hero image loads.
  const useHeroLayout = !!bgSquare || (!isEnriched && isSmallOrMedium);

  // Reset image loaded states when movie changes (for fade-in transitions)
  // Also check if images are already cached/complete to handle race conditions
  React.useEffect(() => {
    setClearLogoLoadError(false);
    setBackgroundSquareLoaded(false);
    setClearLogoLoaded(false);

    // Use requestAnimationFrame to check after browser has had a chance to load cached images
    // This handles the race condition where cached images load before React state updates
    requestAnimationFrame(() => {
      // Check if background square image is already loaded (cached)
      if (backgroundSquareImgRef.current?.complete && backgroundSquareImgRef.current?.naturalHeight > 0) {
        setBackgroundSquareLoaded(true);
      }
      // Check if clear logo is already loaded (cached)
      if (clearLogoImgRef.current?.complete && clearLogoImgRef.current?.naturalHeight > 0) {
        setClearLogoLoaded(true);
      }
    });
  }, [bgSquare, details?.clearLogo]);

  // Parallax scroll effect for backgroundSquare image - uses scrollable container's scroll position
  // Also tracks title banner opacity based on clearLogo position
  React.useEffect(() => {
    if (!isSmallOrMedium || !bgSquare || !backgroundSquareRef.current) {
      return;
    }

    // Use the scrollable container ref directly
    const scrollContainer = scrollContainerRef?.current as HTMLElement | null;

    const handleScroll = () => {
      const currentScrollY = scrollContainer
        ? scrollContainer.scrollTop
        : window.scrollY;
      // Parallax speed: 0.5x (image moves at half the scroll speed, creating parallax effect)
      // Start parallax immediately when scrolling begins - no viewport check needed
      const parallaxOffset = currentScrollY * 0.5;
      setScrollY(parallaxOffset);

      // Calculate title banner opacity based on clearLogo position
      if (clearLogoContainerRef.current && scrollContainer) {
        const logoContainer = clearLogoContainerRef.current;
        const containerTop = scrollContainer.getBoundingClientRect().top;
        const logoRect = logoContainer.getBoundingClientRect();
        const logoTopRelativeToContainer = logoRect.top - containerTop;

        // Start fading in when logo is 50px from top, fully visible when logo is at -30px (above top)
        const fadeStartPoint = 50;
        const fadeEndPoint = -30;
        const fadeRange = fadeStartPoint - fadeEndPoint;

        if (logoTopRelativeToContainer <= fadeStartPoint) {
          const progress = (fadeStartPoint - logoTopRelativeToContainer) / fadeRange;
          const newOpacity = Math.min(1, Math.max(0, progress));
          onTitleBannerOpacityChange?.(newOpacity);
        } else {
          onTitleBannerOpacityChange?.(0);
        }
      }
    };

    if (scrollContainer) {
      scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    } else {
      window.addEventListener('scroll', handleScroll, { passive: true });
    }
    handleScroll(); // Initial calculation

    return () => {
      if (scrollContainer) {
        scrollContainer.removeEventListener('scroll', handleScroll);
      } else {
        window.removeEventListener('scroll', handleScroll);
      }
    };
  }, [isSmallOrMedium, bgSquare, backgroundSquareRef, scrollContainerRef, onTitleBannerOpacityChange]);

  if (!details) return null;

  return (
    <div className={`${heroActive ? 'space-y-5' : 'space-y-6'} relative`}>
      {/* Title and Tagline */}
      <div className="relative z-10">
        {/* Show backgroundSquare image full width with clearLogo overlaid at bottom on mobile/tablet (CSS handles visibility via lg:hidden) */}
        {/* Also show a placeholder while enrichment is loading to prevent poster layout flash */}
        {useHeroLayout ? (
          <div
            ref={backgroundSquareRef}
            className={`relative lg:hidden overflow-hidden ${isInDrawer ? '-mx-4 sm:-mx-6 mb-4' : 'rounded-t-3xl'}`}
            style={isInDrawer ? undefined : {
              // In page mode: break out of container to full viewport width
              width: '100vw',
              marginLeft: 'calc(-50vw + 50%)',
              marginRight: 'calc(-50vw + 50%)',
              marginBottom: '1rem'
            }}
          >
            {/* BackgroundSquare/backdrop image - cropped to square with center focus, with fade transitions */}
            {/* Note: No crossOrigin attribute - Fanart.tv doesn't support CORS */}
            {bgSquare ? (
              <img
                ref={backgroundSquareImgRef}
                src={bgSquare}
                alt={details.title}
                className={`w-full aspect-square object-cover object-center transition-opacity duration-300 ease-in-out ${
                  backgroundSquareLoaded && !isFadingOut ? 'opacity-100' : 'opacity-0'
                }`}
                style={{
                  transform: `translateY(${scrollY}px)`,
                  display: 'block',
                  willChange: 'transform, opacity'
                }}
                onError={() => {
                  // Image failed to load - error state is handled by component state
                }}
                onLoad={() => {
                  // Use a small timeout to ensure browser has rendered opacity-0 first
                  // This makes the fade-in transition visible even for cached images
                  setTimeout(() => setBackgroundSquareLoaded(true), 50);
                }}
              />
            ) : (
              /* Placeholder while loading - maintains aspect ratio to prevent layout shift */
              <div className="w-full aspect-square" />
            )}
            {/* Gradient overlay on image for smooth transition - adjusted for fixed container layout */}
            <div 
              className="absolute inset-0 pointer-events-none z-5"
              style={{
                background: 'linear-gradient(to bottom, transparent 0%, transparent 40%, rgba(17, 24, 39, 0.5) 60%, rgba(17, 24, 39, 0.8) 80%, rgb(17, 24, 39) 95%)',
              }}
            />
            {/* Bottom overlay container - ClearLogo/Title and metadata stacked vertically */}
            <div ref={clearLogoContainerRef} className="absolute bottom-0 left-0 right-0 flex flex-col items-center pb-3 px-4 z-10">
              {/* ClearLogo - with fade transitions */}
              {details.clearLogo && details.clearLogo.trim() !== '' && !clearLogoLoadError ? (
                <img
                  ref={clearLogoImgRef}
                  src={details.clearLogo.trim()}
                  alt={details.title}
                  className={`w-[75%] h-auto object-contain transition-opacity duration-300 ease-in-out ${
                    clearLogoLoaded && !isFadingOut ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{
                    display: 'block',
                    filter: 'drop-shadow(0 4px 6px rgba(0, 0, 0, 0.5))',
                  }}
                  onError={() => {
                    console.warn('ClearLogo image failed to load:', details.clearLogo);
                    setClearLogoLoadError(true);
                  }}
                  onLoad={() => {
                    // Use a small timeout to ensure browser has rendered opacity-0 first
                    // This makes the fade-in transition visible even for cached images
                    setTimeout(() => setClearLogoLoaded(true), 50);
                  }}
                />
              ) : (
                /* Fallback: Movie title as text when no clearLogo available */
                <h1
                  className={`text-2xl sm:text-3xl font-bold text-white text-center leading-tight transition-opacity duration-300 ease-in-out ${
                    backgroundSquareLoaded && !isFadingOut ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{
                    textShadow: '0 2px 8px rgba(0, 0, 0, 0.8), 0 4px 16px rgba(0, 0, 0, 0.6)',
                  }}
                >
                  {details.title}
                </h1>
              )}

              {/* Metadata line - year, runtime, genres, content rating */}
              <div className="flex items-center justify-center gap-2 text-sm text-gray-300 mt-2 flex-wrap">
                <span>{formatReleaseDateShort(details.release_date)}</span>
                {movieDetails?.runtime && (
                  <>
                    <span>•</span>
                    <span>{formatRuntime(movieDetails.runtime)}</span>
                  </>
                )}
                {movieDetails?.genres && movieDetails.genres.length > 0 && (
                  <>
                    <span>•</span>
                    <span>
                      {movieDetails.genres.map((genre: Genre, index: number) => (
                        <React.Fragment key={genre.id}>
                          {genre.name}
                          {index < movieDetails.genres!.length - 1 ? ', ' : ''}
                        </React.Fragment>
                      ))}
                    </span>
                  </>
                )}
                {details.content_rating && (
                  <>
                    <span>•</span>
                    <span className="bg-plex-black text-white px-2 py-0.5 rounded text-xs font-bold border border-plex-gray-light">
                      {details.content_rating}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* Title - hidden on mobile/tablet when backgroundSquare is shown (uses clearLogo instead), always visible on lg+ */}
        <h1 className={`text-2xl sm:text-3xl lg:text-4xl font-bold text-white mb-1 tracking-wide text-center lg:text-left ${useHeroLayout ? 'hidden lg:block' : ''} ${heroHidden}`}>
          {details.title}
        </h1>
        
        {/* Director - hidden on mobile/tablet */}
        {details?.director && !heroActive && (
          <p className="hidden lg:block text-gray-400 text-sm mb-2 text-center lg:text-left">
            Directed by{' '}
            <button
              onClick={() => {
                // Navigate to person details if we have director ID, otherwise fall back to search
                if (movieDetails?.directorInfo && onPersonClick) {
                  onPersonClick(movieDetails.directorInfo.id, movieDetails.directorInfo.name);
                } else {
                  onPersonSearch(details.director!);
                }
              }}
              className="text-plex-orange hover:text-plex-yellow transition-colors duration-200 underline cursor-pointer"
            >
              {details.director}
            </button>
            {details?.production_companies && details.production_companies.length > 0 && (
              <span>
                {' '}(
                <button
                  onClick={() => onCompanySearch(details.production_companies![0].name)}
                  className="text-plex-orange hover:text-plex-yellow transition-colors duration-200 underline cursor-pointer"
                >
                  {details.production_companies[0].name}
                </button>
                )
              </span>
            )}
          </p>
        )}
        
        {/* Year, Runtime, Content Rating, Ratings, and Status */}
        {/* On mobile with backgroundSquare: Only show ratings/status (metadata is in single line above) */}
        <div className="flex items-center justify-center lg:justify-start gap-3 text-sm text-gray-300 mb-3 flex-wrap">
          {/* Year - hidden on mobile when backgroundSquare shown */}
          {/* In the hero the year and runtime lead the ratings row (media type takes their place up top) */}
          <span className={useHeroLayout ? 'hidden lg:inline' : ''}>
            {heroActive ? details.release_date?.slice(0, 4) : formatReleaseDateShort(details.release_date)}
          </span>
          {movieDetails?.runtime && (
            <>
              {/* Separator - hidden on mobile when backgroundSquare shown */}
              <span className={useHeroLayout ? 'hidden lg:inline' : ''}>•</span>
              <span className={useHeroLayout ? 'hidden lg:inline' : ''}>
                {formatRuntime(movieDetails.runtime)}
              </span>
            </>
          )}
          {details.content_rating && (
            <>
              {/* Separator - hidden on mobile when backgroundSquare shown */}
              <span className={`${useHeroLayout ? 'hidden lg:inline' : ''} ${heroHidden}`}>•</span>
              <span className={`bg-plex-black text-white px-2 py-0.5 rounded text-xs font-bold border border-plex-gray-light ${useHeroLayout ? 'hidden lg:inline' : ''} ${heroHidden}`}>
                {details.content_rating}
              </span>
            </>
          )}

          {/* TMDB Rating */}
          {isValidTmdbRating(details.vote_average) && (
            <>
              {/* Separator hidden on mobile when backgroundSquare shown (no preceding items) */}
              <span className={useHeroLayout ? 'hidden lg:inline' : ''}>•</span>
              <Tooltip content={`TMDB Rating ${formatTmdbRatingAsPercentage(details.vote_average)}`} position="top">
                <div className="flex items-center space-x-1">
                  <TMDBIcon className="h-5 w-5" />
                  <span className="font-semibold text-white text-xs">{formatTmdbRatingAsPercentage(details.vote_average)}</span>
                </div>
              </Tooltip>
            </>
          )}

          {/* Rotten Tomatoes Rating */}
          {details?.rotten_tomatoes?.critics_score !== undefined && (
            <>
              <span>•</span>
              <Tooltip content={`Rotten Tomatoes Critic Rating ${details.rotten_tomatoes.critics_score}%`} position="top">
                <div className="flex items-center space-x-1">
                  <RottenTomatoesIcon
                    score={details.rotten_tomatoes.critics_score}
                    className="w-4 h-4"
                  />
                  <span className="font-semibold text-white text-xs">
                    {details.rotten_tomatoes.critics_score}%
                  </span>
                </div>
              </Tooltip>
            </>
          )}

          {/* Request Status Badge */}
          {heroActive && isAvailable && <HeroQualityBadges ratingKey={plexRatingKey} className="hidden lg:inline-flex" />}
          {!heroActive && (isValidTmdbRating(details.vote_average) || details?.rotten_tomatoes?.critics_score !== undefined) && (
            <span>•</span>
          )}
          {!heroActive && (
            <MovieStatusDisplay
              isAvailable={isAvailable || false}
              userRequest={userRequest || undefined}
              anyMovieRequest={anyMovieRequest || undefined}
              isRequestedByAnyone={isRequestedByAnyone || false}
            />
          )}
        </div>

        {/* Genres - hidden on mobile when backgroundSquare shown (moved to single line above) */}
        {movieDetails?.genres && movieDetails.genres.length > 0 && (
          <div className={`text-sm text-gray-300 mb-3 text-center lg:text-left ${useHeroLayout ? 'hidden lg:block' : ''} ${heroHidden}`}>
            {movieDetails.genres.map((genre: Genre, index: number) => (
              <span key={genre.id}>
                {genre.name}
                {index < movieDetails.genres!.length - 1 ? ', ' : ''}
              </span>
            ))}
          </div>
        )}
        
        {/* Manual Override Badge - Mobile only */}
        {details.isManualOverride && (
          <div className="lg:hidden flex items-center space-x-1 mb-3">
            <Shield className="h-3.5 w-3.5 text-plex-orange" />
            <span className="bg-plex-orange/20 text-plex-orange px-2 py-1 rounded text-xs font-bold border border-plex-orange/30">
              Manual Override
            </span>
          </div>
        )}
      </div>

      {/* Play/Resume Button - Mobile only, above action buttons (when movie is available on Plex) */}
      {isAvailable && onPlayMovie && (
        <div className="lg:hidden flex justify-center mb-4">
          <Button
            onClick={onPlayMovie}
            disabled={plexLoading}
            className="w-full bg-plex-orange hover:bg-plex-orange/90"
          >
            {plexLoading ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : hasWatchProgress && viewOffset && duration ? (
              /* Circular progress indicator with play icon */
              <div className="relative w-5 h-5 mr-2">
                <svg className="w-5 h-5 -rotate-90" viewBox="0 0 20 20">
                  {/* Background circle */}
                  <circle
                    cx="10"
                    cy="10"
                    r="8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="opacity-30"
                  />
                  {/* Progress circle */}
                  <circle
                    cx="10"
                    cy="10"
                    r="8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 8}
                    strokeDashoffset={2 * Math.PI * 8 * (1 - viewOffset / duration)}
                  />
                </svg>
                {/* Play icon in center */}
                <PlaySolid className="absolute inset-0 m-auto h-2.5 w-2.5" />
              </div>
            ) : (
              <PlaySolid className="h-4 w-4 mr-2" />
            )}
            {plexLoading
              ? 'Loading...'
              : hasWatchProgress && viewOffset && duration
                ? `Resume · ${formatRemainingTime(duration - viewOffset)}`
                : 'Play'}
          </Button>
        </div>
      )}

      {/* Show Submit Request when movie is not available and not requested */}
      {!isAvailable && !isRequestedByAnyone && onSubmitRequest && (
        <div className="lg:hidden flex justify-center mb-4">
          <Button
            onClick={onSubmitRequest}
            disabled={isSubmitting}
            className="w-full"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : null}
            {isSubmitting ? 'Submitting...' : 'Submit Request'}
          </Button>
        </div>
      )}

      {/* Follow Request button when movie is requested by someone else — mobile */}
      {!isAvailable && isRequestedByAnyone && !userRequest && enrichedMovie?.id && (
        <div className="lg:hidden flex justify-center mb-4">
          <FollowRequestButton contentType="movie" tmdbId={enrichedMovie.id} />
        </div>
      )}

      {/* Show Cancel Request when user has an active request */}
      {userRequest &&
       userRequest.status !== 'available' &&
       userRequest.status !== 'downloaded' &&
       onCancelRequest && (
        <div className="lg:hidden flex justify-center mb-4">
          <Button
            variant="danger"
            onClick={onCancelRequest}
            disabled={isCancelingRequest}
            className="w-full"
          >
            {isCancelingRequest ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <X className="h-4 w-4 mr-2" />
            )}
            {isCancelingRequest ? 'Canceling...' : 'Cancel Request'}
          </Button>
        </div>
      )}

      {/* Action Buttons - Above Overview */}
      {(user || onPlayTrailer || onPlayMovie) && (
        <div className="flex flex-col lg:flex-row justify-center lg:justify-start lg:items-center lg:gap-3">
          {/* Desktop Play/Resume Button - inline with action buttons */}
          {isAvailable && onPlayMovie && (
            <button
              onClick={onPlayMovie}
              disabled={plexLoading}
              className="hidden lg:flex items-center space-x-2 px-3 py-2 text-black bg-plex-orange border border-plex-orange/50 backdrop-blur-xl rounded-md hover:bg-plex-orange/90 hover:border-plex-orange/70 transition-all duration-200 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {plexLoading ? (
                <>
                  <div className="animate-spin w-4 h-4 border-2 border-black border-t-transparent rounded-full" />
                  <span className="text-sm font-medium">Loading...</span>
                </>
              ) : (
                <>
                  <PlaySolid className="h-5 w-5" />
                  <span className="text-sm font-medium">
                    {hasWatchProgress && viewOffset && duration ? 'Resume' : 'Play'}
                  </span>
                </>
              )}
            </button>
          )}
          {/* Hero layout: the request CTA leads the action row instead of sitting below it */}
          {heroActive && !isAvailable && !isRequestedByAnyone && onSubmitRequest && (
            <Button onClick={onSubmitRequest} disabled={isSubmitting} className="hidden lg:inline-flex px-5">
              {isSubmitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              {isSubmitting ? 'Submitting...' : 'Submit Request'}
            </Button>
          )}
          {heroActive && !isAvailable && isRequestedByAnyone && !userRequest && enrichedMovie?.id && (
            <div className="hidden lg:block">
              <FollowRequestButton contentType="movie" tmdbId={enrichedMovie.id} />
            </div>
          )}
          {heroActive && userRequest &&
           userRequest.status !== 'available' &&
           userRequest.status !== 'downloaded' &&
           onCancelRequest && (
            <Button variant="danger" onClick={onCancelRequest} disabled={isCancelingRequest} className="hidden lg:inline-flex px-5">
              {isCancelingRequest ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <X className="h-4 w-4 mr-2" />}
              {isCancelingRequest ? 'Canceling...' : 'Cancel Request'}
            </Button>
          )}
          <MovieActionButtons
            user={user || null}
            movieId={String(movieId || '')}
            movieTitle={details.title}
            movieYear={
              // Extract year directly from string to avoid timezone issues
              // (new Date('2026-01-01') returns 2025 in US timezones due to UTC parsing)
              details.release_date
                ? parseInt(details.release_date.substring(0, 4), 10)
                : enrichedMovie?.release_date
                  ? parseInt(enrichedMovie.release_date.substring(0, 4), 10)
                  : undefined
            }
            imdbId={enrichedMovie?.imdb_id}
            isBlocked={isBlocked || false}
            userRequest={userRequest || undefined}
            anyMovieRequest={anyMovieRequest || undefined}
            isAvailable={isAvailable || false}
            isTorrentSearchEnabled={isTorrentSearchEnabled}
            onPlayTrailer={onPlayTrailer || (() => {})}
            onBlockMovie={onBlockMovie || (() => {})}
            onUnblockMovie={onUnblockMovie || (() => {})}
            onRejectRequest={onRejectRequest || (() => {})}
            onMarkUnavailable={onMarkUnavailable || (() => {})}
            onDownloadStart={onDownloadStart}
            onRefreshPlexAvailability={onRefreshPlexAvailability}
            isRefreshingPlex={isRefreshingPlex}
            plexRatingKey={plexRatingKey}
            onFlagForDeletion={onFlagForDeletion}
            onDeleteFromPlex={onDeleteFromPlex}
            isFlaggedForDeletion={isFlaggedForDeletion}
            isWatched={isWatched}
            isTogglingWatched={isTogglingWatched}
            onToggleWatched={onToggleWatched}
            isOnWatchlist={isOnWatchlist}
            isTogglingWatchlist={isTogglingWatchlist}
            onToggleWatchlist={onToggleWatchlist}
            likeMark={likeMark}
            isMarkPending={isMarkPending}
            onToggleLike={onToggleLike}
            onToggleDislike={onToggleDislike}
          />
        </div>
      )}

      {/* Overview */}
      <div className={`text-left ${heroHidden}`}>
        <h3 className="text-lg font-semibold text-white mb-2 hidden lg:block">Overview</h3>
        <p className="text-gray-300 leading-relaxed">{details.overview}</p>
      </div>

      {/* External Links - M3 Split Button (in the hero layout these move under the Extras shelf) */}
      {!heroActive && (
      <div className="text-left">
        <ExternalLinksSplitButton
          mediaType="movie"
          tmdbId={details.id}
          imdbId={details.imdb_id}
          title={details.title}
        />
      </div>
      )}

      {/* Networks (Watch Providers) - lg+ only, next to poster under overview */}
      {!heroActive && enrichedMovie?.watch_providers && enrichedMovie.watch_providers.length > 0 && (
        <div className="hidden lg:block text-left">
          <h3 className={`text-lg font-semibold text-white mb-3 flex items-center space-x-2 ${heroActive ? 'sr-only' : ''}`}>
            <Building2 className="w-5 h-5" />
            <span>Networks</span>
          </h3>
          <div className="flex flex-wrap gap-3">
            {enrichedMovie.watch_providers.map((provider: WatchProvider) => (
              <div
                key={provider.id}
                className="flex items-center space-x-2 bg-white/10 rounded-lg px-3 py-2 border border-white/20"
              >
                {provider.logo_path && (
                  <img
                    src={`https://image.tmdb.org/t/p/w92${provider.logo_path}`}
                    alt={provider.name}
                    className="h-4 w-auto object-contain"
                  />
                )}
                <span className="text-white text-sm">{provider.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Show Submit Request when movie is not available and not requested */}
      {!heroActive && !isAvailable && !isRequestedByAnyone && onSubmitRequest && (
        <div className={`hidden lg:block ${heroActive ? 'mt-1' : 'mt-4'}`}>
          <Button
            onClick={onSubmitRequest}
            disabled={isSubmitting}
            className={heroActive ? 'w-full lg:w-auto lg:px-8' : 'w-full'}
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : null}
            {isSubmitting ? 'Submitting...' : 'Submit Request'}
          </Button>
        </div>
      )}

      {/* Follow Request button when movie is requested by someone else — desktop */}
      {!heroActive && !isAvailable && isRequestedByAnyone && !userRequest && enrichedMovie?.id && (
        <div className={`hidden lg:block ${heroActive ? 'mt-1' : 'mt-4'}`}>
          <FollowRequestButton contentType="movie" tmdbId={enrichedMovie.id} />
        </div>
      )}

      {/* Show Cancel Request when user has an active request - Desktop only */}
      {!heroActive && userRequest &&
       userRequest.status !== 'available' &&
       userRequest.status !== 'downloaded' &&
       onCancelRequest && (
        <div className={`hidden lg:block ${heroActive ? 'mt-1' : 'mt-4'}`}>
          <Button
            variant="danger"
            onClick={onCancelRequest}
            disabled={isCancelingRequest}
            className={heroActive ? 'w-full lg:w-auto lg:px-8' : 'w-full'}
          >
            {isCancelingRequest ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <X className="h-4 w-4 mr-2" />
            )}
            {isCancelingRequest ? 'Canceling...' : 'Cancel Request'}
          </Button>
        </div>
      )}
    </div>
  );
};

// displayName is required for production builds where function names get minified
MovieInfo.displayName = 'MovieInfo';