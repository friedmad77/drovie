import React, { useState, useRef, useEffect, useCallback } from 'react';
import { hasInAppHistory, restoreScrollState } from '../../../shared/utils/navigationHistory';
import { useNavigate } from 'react-router-dom';
import { X, ArrowLeft } from '../../../shared/components/ui/icons';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { ZoomablePoster } from '../../../shared/components/ui/ZoomablePoster';
import { PlexAvailabilityBadge } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { getShowAvailabilityStatus, isShowCurrentlyAiring, getAiringStatusStyles } from '../../../shared/utils/seasonUtils';
import { TVShow } from '../../../shared/types';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';
import { DetailHero, HeroButton } from '../../../shared/components/detail-hero';

interface TVShowDetailsContainerProps {
  children: React.ReactNode;
  tvShow: TVShow | null;
  scrollY: number;
  backdropLoaded: boolean;
  backdropFadingOut: boolean;
  showStickyBanner: boolean;
  onBackdropLoad: () => void;
  onBackdropError: () => void;
  elementRef: React.RefObject<HTMLDivElement>;
  posterRef?: React.RefObject<HTMLDivElement>;
  // TODO: Add TV show request status display
  // userRequest?: TVShowRequest | null;
  // anyTVShowRequest?: TVShowRequest | null;
  // isRequestedByAnyone?: boolean;
  onNavigate?: (path: string, state?: unknown) => void;
  fromSeason?: boolean;
  // Props for backgroundSquare/clearLogo mobile UX
  onScrollableContainerRef?: (ref: React.RefObject<HTMLDivElement>) => void;
  // Note: backgroundSquareRef is passed to TVShowDetail directly from page
  /** When true, skips backdrop/sticky banner rendering (drawer provides these) */
  isInDrawer?: boolean;
  /** Origin path for close button navigation (where user entered the details chain) */
  origin?: string;
  /** Hold the hero trailer, e.g. while the trailer modal is open. */
  heroPaused?: boolean;
  /** Credit lines for the hero's right side (creators, starring). */
  heroAside?: React.ReactNode;
}

// Utility functions
const extractYear = (dateString?: string): string | undefined => {
  if (!dateString) return undefined;
  try {
    const yearMatch = dateString.match(/^(\d{4})-/);
    if (yearMatch) {
      return yearMatch[1];
    }
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return undefined;
    return date.getFullYear().toString();
  } catch {
    return undefined;
  }
};

const formatYear = (dateString: string) => {
  const year = extractYear(dateString);
  return year || 'TBA';
};


export const TVShowDetailsContainer: React.FC<TVShowDetailsContainerProps> = ({
  children,
  tvShow,
  scrollY,
  backdropLoaded,
  backdropFadingOut,
  showStickyBanner,
  onBackdropLoad,
  onBackdropError,
  elementRef,
  posterRef,
  onNavigate,
  fromSeason,
  onScrollableContainerRef,
  isInDrawer = false,
  heroPaused = false,
  heroAside,
  origin
  // Note: backgroundSquareRef is passed to TVShowDetail directly from page, not through container
}) => {
  const navigate = useNavigate();

  // Origin-based navigation: detect if we're at the root of a details chain
  const isAtDetailsRoot = !origin;

  // Viewport detection for mobile/tablet UX
  const { isMobile, isTablet } = useViewportDetection();
  const { fixedWithRightStyle, isDesktop } = useSidebarLayout();
  const isSmallOrMedium = isMobile || isTablet;
  // Desktop pages get the full-width hero header; phones keep the square-image hero
  // and the drawer is too narrow for one.
  const heroEnabled = !isInDrawer && !isSmallOrMedium;

  // Ref for scrollable content container (mobile/tablet with backgroundSquare)
  const scrollableContentRef = useRef<HTMLDivElement>(null);
  // Note: backgroundSquareRef is passed from parent (TVShowDetailsPage) for sticky banner calculation

  // Notify parent when scrollable container ref is available
  useEffect(() => {
    if (onScrollableContainerRef && scrollableContentRef.current) {
      onScrollableContainerRef(scrollableContentRef);
    }
  }, [onScrollableContainerRef, tvShow?.id]);

  // Drag-to-dismiss state
  const [isDragging, setIsDragging] = useState(false);
  const [dragStartY, setDragStartY] = useState<number | null>(null);
  const [dragCurrentY, setDragCurrentY] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragCurrentYRef = useRef<number | null>(null);

  // Mobile title banner opacity (passed up from TVShowDetail)
  const [mobileTitleBannerOpacity, setMobileTitleBannerOpacity] = useState(0);

  // Setup touch event listeners with passive: false to allow preventDefault
  // Skip when in drawer mode - the drawer handles its own drag-to-close gesture
  useEffect(() => {
    // In drawer mode, skip drag-to-dismiss (drawer has its own gesture)
    if (isInDrawer) return;

    const container = containerRef.current;
    if (!container) return;

    const handleTouchStart = (e: TouchEvent) => {
      // Only enable drag on mobile/touch devices
      // Check either window scroll or scrollable container scroll (for backgroundSquare mode)
      const scrollContainer = scrollableContentRef.current;
      const currentScroll = scrollContainer ? scrollContainer.scrollTop : window.scrollY;
      if (currentScroll > 50) return; // Don't enable when user has scrolled down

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
  }, [onNavigate, navigate, tvShow?.id, isInDrawer]); // Re-run when TV show loads and container ref is available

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

  // handleGoBack must be defined before early return (React hooks rules)
  const handleGoBack = useCallback(() => {
    navigate(-1);
  }, [navigate]);

  // Compute backdropUrl before early return so useMemo can use it
  const backdropUrl = tvShow?.backdrop_path ? `https://image.tmdb.org/t/p/w1280${tvShow.backdrop_path}` : null;

  // Calculate effective background square with backdrop_path fallback
  // Compare by extracting the filename/path portion from both URLs to avoid duplicates
  // Must be before early return to follow rules of hooks
  const effectiveBackgroundSquare = React.useMemo(() => {
    // Primary: Use backgroundSquare if available
    let bgSquare = tvShow?.backgroundSquare?.trim() || null;

    // Fallback: Use backdrop_path formatted as TMDB URL
    if (!bgSquare && tvShow?.backdrop_path) {
      bgSquare = tvShow.backdrop_path.startsWith('http')
        ? tvShow.backdrop_path
        : `https://image.tmdb.org/t/p/w1280${tvShow.backdrop_path}`;
    }

    if (!bgSquare) return null;

    // Extract filename from URLs for comparison to avoid duplicate images
    const getImageIdentifier = (url: string) => {
      try {
        // Remove query params and get the last path segment
        const cleanUrl = url.split('?')[0];
        const segments = cleanUrl.split('/');
        return segments[segments.length - 1]?.toLowerCase() || '';
      } catch {
        return url.toLowerCase();
      }
    };

    // Check if bgSquare is the same as backdrop to avoid duplicate desktop backgrounds
    if (backdropUrl) {
      const backdropId = getImageIdentifier(backdropUrl);
      const bgSquareId = getImageIdentifier(bgSquare);

      // If the filenames match, they're likely the same image
      // Return the bgSquare anyway since we want to show the mobile background
      // The backdrop duplication is handled separately
      if (backdropId && bgSquareId && backdropId === bgSquareId) {
        return bgSquare; // Still show mobile background even if same as desktop backdrop
      }

      // Also check if one URL contains the other (same source, different size)
      if (backdropUrl.includes(bgSquare) || bgSquare.includes(backdropUrl)) {
        return bgSquare; // Still show mobile background
      }
    }

    return bgSquare;
  }, [tvShow?.backgroundSquare, tvShow?.backdrop_path, backdropUrl]);

  if (!tvShow) {
    return null;
  }

  const details = tvShow;

  // The hero is full-bleed, so it asks TMDB for the original rather than w1280.
  const heroBackdropUrl = details.backdrop_path
    ? (details.backdrop_path.startsWith('http')
        ? details.backdrop_path
        : `https://image.tmdb.org/t/p/original${details.backdrop_path}`)
    : null;

  // Hero layout (desktop): the TVShowDetail block moves into the hero and the poster goes away.
  const isShowDetail = (node: React.ReactNode): boolean => {
    if (!React.isValidElement(node)) return false;
    const type = node.type as { displayName?: string; name?: string };
    return type?.displayName === 'TVShowDetail' || type?.name === 'TVShowDetail';
  };
  const holdsShowDetail = (node: React.ReactNode): boolean =>
    isShowDetail(node) ||
    (React.isValidElement(node) &&
      node.type === 'div' &&
      React.Children.toArray((node.props as { children?: React.ReactNode }).children).some(isShowDetail));
  const heroDetails = heroEnabled ? React.Children.toArray(children).find(holdsShowDetail) ?? null : null;

  const heroBadges = (
    <>
      <PlexAvailabilityBadge
        availability={getShowAvailabilityStatus(details)}
        isAvailableOnPlex={!!details.isAvailableOnPlex}
        isManualOverride={!!details.isManualOverride}
      />
      {isShowCurrentlyAiring(details) && (
        <span className={`rounded ${getAiringStatusStyles()}`}>Airing</span>
      )}
      {details.status && (
        <span className={`rounded ${
          details.status === 'Ended'
            ? 'bg-red-900 text-red-200'
            : details.status === 'Returning Series'
            ? 'bg-cyan-900 text-cyan-200'
            : 'bg-gray-700 text-gray-200'
        }`}>
          {details.status === 'Returning Series' ? 'Returning' : details.status}
        </span>
      )}
    </>
  );

  const heroMetadata: React.ReactNode[] = [];
  {
    heroMetadata.push(<span key="type">TV Show</span>);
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

  const handleCloseButton = () => {
    // Clear all search-related state so homepage shows clean
    sessionStorage.removeItem('movie-search-state');
    sessionStorage.removeItem('movie-search-type');
    sessionStorage.setItem('clear-search-drawer', 'true');

    // Navigate to origin page (where user entered the details chain) or homepage
    const destination = origin || '/';

    if (onNavigate) {
      onNavigate(destination);
    } else {
      navigate(destination, { state: restoreScrollState });
    }
  };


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

  return (
    <>
      {/* Fixed Backdrop Background - Outside main container - Skip in drawer mode and where the hero replaces it */}
      {!isInDrawer && !heroEnabled && (
      <div
        className="fixed top-[var(--app-header-offset)] h-96 sm:h-[32rem] md:h-[36rem] lg:h-[40rem] z-0 overflow-hidden pointer-events-none"
        style={isDesktop ? fixedWithRightStyle : { left: 0, right: 0 }}
      >
        {backdropUrl ? (
          <img
            src={backdropUrl}
            alt={details.name}
            className={`w-full h-full object-cover object-top transition-opacity ease-in-out ${
              backdropFadingOut
                ? 'opacity-0 duration-200'
                : fromSeason || backdropLoaded
                  ? 'opacity-100 duration-500'
                  : 'opacity-0 duration-500'
            }`}
            style={{
              // Parallax disabled on mobile/tablet - only apply on desktop (lg+)
              transform: isSmallOrMedium
                ? `translateY(-100px) scale(${getBackdropScale()})`
                : `translateY(${-scrollY * 0.3 - 100}px) scale(${getBackdropScale()})`,
              opacity: isDragging ? getBackdropOpacity() : undefined,
              transformOrigin: 'center top',
              filter: 'blur(3px)'
            }}
            onLoad={onBackdropLoad}
            onError={onBackdropError}
          />
        ) : (
          <div
            className="w-full h-full bg-gradient-to-br from-plex-gray to-plex-black"
            style={{
              // Parallax disabled on mobile/tablet
              transform: isSmallOrMedium ? undefined : `translateY(${-scrollY * 0.3}px)`
            }}
          />
        )}
        <div
          className="absolute top-0 left-0 right-0 bottom-0 bg-gradient-to-t from-plex-black via-plex-black/80 via-plex-black/50 to-plex-black/15"
          style={{
            // Parallax disabled on mobile/tablet
            transform: isSmallOrMedium ? undefined : `translateY(${-scrollY * 0.3}px)`,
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

      {/* Breadcrumb Navigation - Separate fixed container with parallax */}

      {/* Sticky Banner - Outside stacking context - Hidden on mobile/tablet - Skip in drawer mode.
          The desktop hero brings its own sticky header. */}
      {!isInDrawer && !heroEnabled && details && (
        <div
          className={`fixed top-[var(--app-header-offset)] z-[100] bg-white/5 backdrop-blur-xl border-b border-white/10 shadow-lg transition-all duration-300 hidden lg:block ${
            showStickyBanner ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
          style={fixedWithRightStyle}
        >
          <div className="w-full px-4 sm:px-6 lg:px-8 py-3">
            <div className="flex items-center justify-between min-w-0">
              <div className="flex items-center space-x-4 min-w-0 flex-1">
                {/* Clear Logo (preferred) or Mini Poster (fallback) */}
                <div className="flex-shrink-0">
                  {details.clearLogo ? (
                    <img
                      src={details.clearLogo}
                      alt={details.name}
                      className="h-10 sm:h-12 max-w-[120px] sm:max-w-[160px] object-contain"
                    />
                  ) : (
                    <FadeInPoster
                      posterPath={details.poster_path || null}
                      alt={details.name}
                      className="w-12 h-16 object-cover rounded border border-gray-600"
                    />
                  )}
                </div>

                {/* TV Show Info */}
                <div className="flex-1 min-w-0 overflow-hidden">
                  {!details.clearLogo && (
                    <h1 className="text-lg font-bold text-white truncate mb-1">{details.name}</h1>
                  )}
                  <div className="flex items-center gap-3 text-sm text-gray-400 flex-wrap">
                    <span className="whitespace-nowrap">
                      {formatYear(details.first_air_date || '')}
                      {details.last_air_date && details.last_air_date !== details.first_air_date && (
                        <span> - {formatYear(details.last_air_date)}</span>
                      )}
                    </span>
                    {details.number_of_seasons && (
                      <span className="whitespace-nowrap hidden sm:inline">
                        {details.number_of_seasons} season{details.number_of_seasons !== 1 ? 's' : ''}
                      </span>
                    )}
                    {(details.number_of_episodes || (details.seasons && details.seasons.length > 0)) && (
                      <span className="whitespace-nowrap hidden md:inline">
                        {details.number_of_episodes || details.seasons?.filter(s => s.season_number !== 0).reduce((total, s) => total + s.episode_count, 0)} episodes
                      </span>
                    )}
                    {details.content_rating && (
                      <span className="bg-gray-700 text-white px-2 py-1 rounded text-xs font-bold border border-gray-600 whitespace-nowrap">
                        {details.content_rating}
                      </span>
                    )}
                    {isShowCurrentlyAiring(details) && (
                      <span className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap hidden lg:inline ${getAiringStatusStyles()}`}>
                        Airing
                      </span>
                    )}
                    {details.status && !isShowCurrentlyAiring(details) && (
                      <span className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap hidden lg:inline ${
                        details.status === 'Ended' 
                          ? 'bg-red-900 text-red-200' 
                          : details.status === 'Returning Series'
                          ? 'bg-cyan-900 text-cyan-200'
                          : 'bg-gray-700 text-gray-200'
                      }`}>
                        {details.status === 'Returning Series' ? 'Returning' : details.status}
                      </span>
                    )}
                    {getShowAvailabilityStatus(details).status !== 'unavailable' && (
                      <PlexAvailabilityBadge 
                        availability={getShowAvailabilityStatus(details)}
                        isAvailableOnPlex={!!details.isAvailableOnPlex}
                        className="!py-1 !font-medium whitespace-nowrap"
                      />
                    )}
                  </div>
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
          <div className={`relative h-32 sm:h-40 z-20 ${effectiveBackgroundSquare ? 'hidden lg:block' : ''}`}></div>
        )}

        {/* Desktop hero header: backdrop → muted trailer, with the logo and facts over it */}
        {heroEnabled && (
          <DetailHero
            title={details.name}
            backdropUrl={heroBackdropUrl}
            clearLogo={details.clearLogo}
            metadata={heroMetadata}
            badges={heroBadges}
            overview={details.overview}
            trailer={details.id ? { contentType: 'tv', tmdbId: details.id } : null}
            paused={heroPaused}
            detailsRef={posterRef}
            topActions={heroNavButtons}
            aside={heroAside}
          >
            {heroDetails}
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
              {details.name}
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

        {/* Content - Fixed container on mobile/tablet when backgroundSquare is shown */}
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
          <div className={`absolute top-4 right-4 flex items-center space-x-2 z-30 ${effectiveBackgroundSquare ? 'hidden lg:flex' : ''} ${heroEnabled ? '!hidden' : ''}`}>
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

          {/* Content wrapper - mobile/tablet when backgroundSquare is shown AND not in drawer */}
          {/* In drawer mode, the drawer provides the scroll container, so we use simpler layout */}
          {/* On lg+ screens, always use the flex container layout with poster */}
          {heroEnabled ? (
            // Seasons, cast, related…; the show's details are in the hero.
            <div>
              {React.Children.map(children, (child) => (holdsShowDetail(child) ? null : child))}
            </div>
          ) : isSmallOrMedium && effectiveBackgroundSquare && !isInDrawer ? (
            <div ref={scrollableContentRef} className="h-full overflow-y-auto overscroll-y-contain rounded-t-3xl">
              <div className="flex flex-col px-4 sm:px-6 pb-32">
                {/* Render all children with TVShowDetail getting special props */}
                {React.Children.map(children, (child) => {
                  if (!React.isValidElement(child)) return child;

                  // If child is a div, check if it contains TVShowDetail
                  if (child.type === 'div' && child.props.children) {
                    const clonedChildren = React.Children.map(child.props.children, (grandChild) => {
                      if (React.isValidElement(grandChild)) {
                        const componentType = grandChild.type as React.ComponentType<unknown>;
                        const displayName = (componentType as { displayName?: string })?.displayName;
                        const name = (componentType as { name?: string })?.name;

                        if (displayName === 'TVShowDetail' || name === 'TVShowDetail') {
                          return React.cloneElement(grandChild as React.ReactElement<{ onGoBack?: () => void; onClose?: () => void; scrollContainerRef?: React.RefObject<HTMLDivElement>; isFadingOut?: boolean; onTitleBannerOpacityChange?: (opacity: number) => void; effectiveBackgroundSquare?: string | null }>, {
                            onGoBack: handleGoBack,
                            onClose: handleCloseButton,
                            scrollContainerRef: scrollableContentRef,
                            isFadingOut: backdropFadingOut,
                            onTitleBannerOpacityChange: setMobileTitleBannerOpacity,
                            effectiveBackgroundSquare
                          });
                        }
                      }
                      return grandChild;
                    });
                    return React.cloneElement(child as React.ReactElement<{ children?: React.ReactNode }>, {}, clonedChildren);
                  }

                  // Direct TVShowDetail child
                  const componentType = child.type as React.ComponentType<unknown>;
                  const displayName = (componentType as { displayName?: string })?.displayName;
                  const name = (componentType as { name?: string })?.name;

                  if (displayName === 'TVShowDetail' || name === 'TVShowDetail') {
                    return React.cloneElement(child as React.ReactElement<{ onGoBack?: () => void; onClose?: () => void; scrollContainerRef?: React.RefObject<HTMLDivElement>; isFadingOut?: boolean; onTitleBannerOpacityChange?: (opacity: number) => void; effectiveBackgroundSquare?: string | null }>, {
                      onGoBack: handleGoBack,
                      onClose: handleCloseButton,
                      scrollContainerRef: scrollableContentRef,
                      isFadingOut: backdropFadingOut,
                      onTitleBannerOpacityChange: setMobileTitleBannerOpacity,
                      effectiveBackgroundSquare
                    });
                  }

                  return child;
                })}
              </div>
            </div>
          ) : (
            <>
              <div className={`flex flex-col lg:flex-row gap-8 ${isInDrawer ? 'px-4 sm:px-6' : ''}`}>
                {/* Poster - Centered and larger to match Season Details */}
                {/* Hidden on mobile/tablet when backgroundSquare is available */}
                <div
                  ref={posterRef}
                  className={`flex-shrink-0 relative w-60 sm:w-72 mx-auto lg:mx-0 ${
                    effectiveBackgroundSquare
                      ? 'hidden lg:block'
                      : ''
                  }`}
                >
                  <div className="aspect-[2/3] relative overflow-hidden rounded-lg shadow-xl border border-plex-gray-light bg-plex-dark">
                    <ZoomablePoster
                      posterPath={details.poster_path || null}
                      alt={details.name}
                      className="w-full h-full object-contain"
                      isFadingOut={backdropFadingOut}
                    />
                  </div>
                </div>

                {/* TV Show Info - Only render TVShowDetail here */}
                <div className="flex-1 space-y-6">
                  {React.Children.map(children, (child) => {
                    if (!React.isValidElement(child)) return null;

                    // Check if this is the TVShowDetail wrapper div
                    if (child.type === 'div' && child.props.children) {
                      const hasDetailChild = React.Children.toArray(child.props.children).some((grandChild) => {
                        if (React.isValidElement(grandChild)) {
                          const componentType = grandChild.type as React.ComponentType<unknown>;
                          const displayName = (componentType as { displayName?: string })?.displayName;
                          const name = (componentType as { name?: string })?.name;
                          return displayName === 'TVShowDetail' || name === 'TVShowDetail';
                        }
                        return false;
                      });
                      if (hasDetailChild) return child;
                    }

                    // Direct TVShowDetail child
                    const componentType = child.type as React.ComponentType<unknown>;
                    const displayName = (componentType as { displayName?: string })?.displayName;
                    const name = (componentType as { name?: string })?.name;
                    if (displayName === 'TVShowDetail' || name === 'TVShowDetail') {
                      return child;
                    }

                    return null;
                  })}
                </div>
              </div>

              {/* Sections below the poster row - Seasons, Cast, Related, ActorMovies */}
              {/* Wrap in padded container for drawer mode to match the flex container padding */}
              <div className={isInDrawer ? 'px-4 sm:px-6' : ''}>
                {React.Children.map(children, (child) => {
                  if (!React.isValidElement(child)) return null;

                  // Skip TVShowDetail wrapper div
                  if (child.type === 'div' && child.props.children) {
                    const hasDetailChild = React.Children.toArray(child.props.children).some((grandChild) => {
                      if (React.isValidElement(grandChild)) {
                        const componentType = grandChild.type as React.ComponentType<unknown>;
                        const displayName = (componentType as { displayName?: string })?.displayName;
                        const name = (componentType as { name?: string })?.name;
                        return displayName === 'TVShowDetail' || name === 'TVShowDetail';
                      }
                      return false;
                    });
                    if (hasDetailChild) return null;
                  }

                  // Skip direct TVShowDetail child
                  const componentType = child.type as React.ComponentType<unknown>;
                  const displayName = (componentType as { displayName?: string })?.displayName;
                  const name = (componentType as { name?: string })?.name;
                  if (displayName === 'TVShowDetail' || name === 'TVShowDetail') {
                    return null;
                  }

                  // Render other sections (Seasons, Cast, etc.)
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