import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { Button } from '../../../shared/components/ui/Button';
import { useOpenSearch } from '../../search/unified/DesktopSearchContext';
import { TVShowDetailsSkeleton } from '../../../shared/components/ui/TVShowDetailsSkeleton';
import { TrailerModal } from '../../../shared/components/modals/TrailerModal';
import { useBreadcrumbs } from '../../../shared/contexts/BreadcrumbContext';
import { TVShowDetailsContainer, TVShowDetail, SeasonCards, RelatedTVShows } from '../components';
import { FeaturedInLists } from '../../../shared/components/FeaturedInLists';
import { useTVShowDetails } from '../hooks/useTVShowDetails';
import { CastSection } from '../../../shared/components/layout/CastSection';
import { ExtrasSection } from '../../../shared/components/layout/ExtrasSection';
import { HeroCredits, DetailLinks } from '../../../shared/components/detail-hero';
import { ActorMovies } from '../../movies/components/ActorMovies';
import { TVShow, Season } from '../../../shared/types';
import { apiClient } from '../../../shared/utils/apiClient';
import { calculateSeasonAvailability } from '../../../shared/utils/seasonUtils';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useHeaderHeight } from '../../../shared/hooks/useHeaderHeight';
import { useDetailsDrawer } from '../../../shared/contexts/DetailsDrawerContext';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { useAuth } from '../../authentication/AuthContext';
import { useWatchlist } from '../../../shared/contexts/WatchlistContext';
import { useTVShowRequests } from '../../../shared/contexts/TVShowRequestContext';
import { FollowChip } from '../../../shared/components/follows/FollowChip';

interface LocationState {
  tvShow?: TVShow;
  from?: string;
  context?: 'search' | 'featured' | 'popular' | 'recent';
  fromSeason?: boolean;
  origin?: string;
}

export const TVShowDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState;
  const { user } = useAuth();
  const { isOnWatchlist, addToWatchlist, removeFromWatchlist, getRatingKey } = useWatchlist();
  const [isTogglingWatchlist, setIsTogglingWatchlist] = useState(false);
  const { requests: tvShowRequests } = useTVShowRequests();

  const tvShowId = id ? parseInt(id) : state?.tvShow?.id;
  const existingShowRequest = useMemo(
    () =>
      user && tvShowId
        ? tvShowRequests.find(
            (r) => r.tvshow.id === tvShowId && r.requestedBy === user.username
          )
        : undefined,
    [tvShowRequests, tvShowId, user]
  );

  // Use GraphQL-based hook for TV show details
  const {
    tvShowDetails,
    cast,
    loading,
    error,
    fetchTVShowDetails,
  } = useTVShowDetails({
    tvShowId,
    initialTVShow: state?.tvShow
  });

  // Enriched seasons with episode data (for NextEpisodeButton)
  // GraphQL returns seasons without episodes, so we fetch per-season data
  // which includes fresh Plex availability and watch status
  const [enrichedSeasons, setEnrichedSeasons] = useState<Season[]>([]);

  useEffect(() => {
    if (!tvShowId || !tvShowDetails?.seasons?.length) return;

    // Only fetch seasons that have episodes (skip specials/season 0 unless it's the only one)
    const regularSeasons = tvShowDetails.seasons
      .filter(s => s.season_number > 0)
      .sort((a, b) => a.season_number - b.season_number);

    const seasonsToFetch = regularSeasons.length > 0 ? regularSeasons : tvShowDetails.seasons;

    // Fetch first 3 seasons in parallel (matches backend enrichment limit)
    const fetchSeasons = async () => {
      try {
        const seasonPromises = seasonsToFetch.slice(0, 3).map(s =>
          apiClient.getTVShowSeason(tvShowId, s.season_number).catch(() => null)
        );
        const results = await Promise.all(seasonPromises);
        const validSeasons = results.filter((s): s is Season => s !== null);
        if (validSeasons.length > 0) {
          setEnrichedSeasons(validSeasons);
        }
      } catch (err) {
        console.warn('Failed to fetch season data for play button:', err);
      }
    };

    fetchSeasons();
  }, [tvShowId, tvShowDetails?.seasons]);

  // UI state
  const [scrollY, setScrollY] = useState(0);
  // Start as loaded if coming from season page (same backdrop image)
  const [backdropLoaded, setBackdropLoaded] = useState(!!state?.fromSeason);
  const [backdropFadingOut, setBackdropFadingOut] = useState(false);
  const [showStickyBanner, setShowStickyBanner] = useState(false);
  const [showTrailerModal, setShowTrailerModal] = useState(false);
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const elementRef = useRef<HTMLDivElement>(null);
  const posterRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const backgroundSquareRef = useRef<HTMLDivElement>(null);
  const scrollableContainerRef = useRef<React.RefObject<HTMLDivElement> | null>(null);
  const [scrollableContainerAvailable, setScrollableContainerAvailable] = useState(false);
  const { addBreadcrumb } = useBreadcrumbs();

  // Viewport detection for mobile/tablet UX
  const { isMobile, isTablet, isDesktop } = useViewportDetection();
  const headerHeight = useHeaderHeight();
  const isSmallOrMedium = isMobile || isTablet;
  const { state: drawerState } = useDetailsDrawer();
  const { navigateToPerson } = useDetailsNavigation();

  // On mobile/tablet, if the drawer is open, it handles the display
  // so the page should not render (prevents duplicate content)
  const isDrawerHandlingDisplay = !isDesktop && drawerState.isOpen;

  // Add breadcrumb when TV show details are loaded
  useEffect(() => {
    if (tvShowDetails) {
      addBreadcrumb({
        id: `tv-${tvShowDetails.id}`,
        name: tvShowDetails.name,
        path: `/tv/${tvShowDetails.id}`,
        state: { tvShow: tvShowDetails, context: state?.context }
      });
    }
  }, [tvShowDetails, addBreadcrumb, state?.context]);

  // Handle scroll for sticky banner and parallax effects
  // Note: This effect is defined early but uses baseTVShow to check for backgroundSquare
  // since enrichedTVShow (with computed values) is defined via useMemo later
  useEffect(() => {
    let ticking = false;

    // Determine if we should use the internal scrollable container (mobile with backgroundSquare)
    const useInternalScroll = isSmallOrMedium && tvShowDetails?.backgroundSquare && scrollableContainerRef.current?.current;
    const scrollTarget = useInternalScroll ? scrollableContainerRef.current?.current : window;

    const handleScroll = () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          // Get scroll position from either the internal container or window
          const currentScrollY = useInternalScroll && scrollableContainerRef.current?.current
            ? scrollableContainerRef.current.current.scrollTop
            : window.scrollY;
          setScrollY(currentScrollY);

          // For mobile with backgroundSquare, use 75% of backgroundSquare image height for sticky banner
          if (isSmallOrMedium && tvShowDetails?.backgroundSquare && backgroundSquareRef.current) {
            const bgSquareRect = backgroundSquareRef.current.getBoundingClientRect();
            const bgSquareHeight = bgSquareRect.height;

            // Show sticky banner when 75% of backgroundSquare has scrolled past header
            const threshold = bgSquareHeight * 0.75;
            const scrolledAmount = headerHeight - bgSquareRect.top;
            setShowStickyBanner(scrolledAmount > threshold);
          }
          // For poster layout (desktop or no backgroundSquare), use 50% of poster height
          else if (posterRef.current) {
            const posterRect = posterRef.current.getBoundingClientRect();
            const posterHeight = posterRect.height;

            // Calculate the midpoint of the poster relative to the viewport
            const posterMidpoint = posterRef.current.getBoundingClientRect().top + (posterHeight / 2);
            const scrolledPastHalfPoster = posterMidpoint < headerHeight;
            setShowStickyBanner(scrolledPastHalfPoster);
          }

          ticking = false;
        });
        ticking = true;
      }
    };

    if (scrollTarget) {
      (scrollTarget as Window | HTMLElement).addEventListener('scroll', handleScroll, { passive: true });
    }
    // Initial calculation
    handleScroll();

    return () => {
      if (scrollTarget) {
        (scrollTarget as Window | HTMLElement).removeEventListener('scroll', handleScroll);
      }
    };
  }, [isSmallOrMedium, tvShowDetails?.backgroundSquare, scrollableContainerAvailable, headerHeight]);

  // Handle backdrop transition on route changes
  useEffect(() => {
    let timeoutId: number | undefined;
    
    if (backdropLoaded && !state?.fromSeason) {
      setBackdropFadingOut(false);
    }
    
    return () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, [backdropLoaded, location.pathname, state?.fromSeason]);

  // Reset scroll position when TV show changes
  useEffect(() => {
    // Reset both window scroll and internal container scroll
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (scrollableContainerRef.current?.current) {
      scrollableContainerRef.current.current.scrollTop = 0;
    }
  }, [tvShowId]);

  const handleBack = useCallback(() => {
    if (state?.from) {
      navigate(state.from, { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  }, [navigate, state?.from]);

  // Handle Escape key to trigger close button
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement) {
        handleBack();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleBack]);

  // Handle person click - navigate to person details page
  const handlePersonClick = useCallback((personId: number, personName: string) => {
    navigateToPerson({
      person: { id: personId, name: personName, profile_path: null },
      context: 'home',
    });
  }, [navigateToPerson]);

  // Handle person search - fallback when no ID available: open search on the
  // name, where the People row leads with them.
  const openSearch = useOpenSearch();
  const handlePersonSearch = useCallback((personName: string) => {
    openSearch({ query: personName });
  }, [openSearch]);

  const handleNavigateWithFadeOut = useCallback((path: string, navState?: unknown) => {
    // Helper to inject origin into navigation state
    const withOrigin = (s?: unknown) => {
      const base = typeof s === 'object' && s !== null ? s : {};
      return { ...base, origin: state?.origin };
    };

    // Always trigger fade-out when navigating to homepage
    if (path === '/') {
      setBackdropFadingOut(true);
      setTimeout(() => {
        navigate(path, { state: navState });
      }, 200);
      return;
    }

    // Check if we're navigating between TV show and season pages (same backdrop)
    const currentPath = location.pathname;
    const currentTvShowId = tvShowId;
    const isCurrentlyOnTvShow = currentPath.match(/^\/tv\/(\d+)$/);
    const isNavigatingToSeason = path.match(/^\/tv\/(\d+)\/season\/\d+$/);
    const targetTvShowId = path.match(/^\/tv\/(\d+)/)?.[1];

    // Skip fade if navigating between the same TV show and its seasons
    const isSameTvShowNavigation = currentTvShowId && targetTvShowId &&
      currentTvShowId === parseInt(targetTvShowId) && (isCurrentlyOnTvShow || isNavigatingToSeason);

    if (isSameTvShowNavigation) {
      // Add flag to indicate coming from TV show page
      const enhancedState = isNavigatingToSeason
        ? { ...(typeof navState === 'object' && navState !== null ? navState : {}), fromTVShow: true, origin: state?.origin }
        : withOrigin(navState);
      navigate(path, { state: enhancedState });
      return;
    }

    // Only trigger fade for non-related page navigation
    setBackdropFadingOut(true);
    setTimeout(() => {
      navigate(path, { state: withOrigin(navState) });
    }, 200);
  }, [navigate, location.pathname, tvShowId, state?.origin]);

  // Use tvShowDetails from GraphQL directly (already has all Plex data)
  // The hook returns complete data in one request, no need for enrichment merging
  const enhancedTVShow = useMemo(() => {
    if (!tvShowDetails) return null;

    // Check if any episodes across all seasons are available on Plex
    // This provides episode-level availability even if show-level isn't set
    const hasAnyPlexEpisodes = tvShowDetails.seasons?.some(season =>
      season.episodes?.some(episode => episode.isAvailableOnPlex === true)
    ) || false;

    return {
      ...tvShowDetails,
      // Use the computed episode-based availability if show-level isn't set
      isAvailableOnPlex: tvShowDetails.isAvailableOnPlex ?? hasAnyPlexEpisodes,
      // Ensure cast is available at the top level
      cast: cast || tvShowDetails.cast || []
    };
  }, [tvShowDetails, cast]);

  // Calculate season availability for season cards
  const seasonAvailability = useMemo(() => {
    return calculateSeasonAvailability(enhancedTVShow, loading);
  }, [enhancedTVShow, loading]);

  // Handle watchlist toggle
  const handleToggleWatchlist = useCallback(async () => {
    if (!tvShowId || !enhancedTVShow || isTogglingWatchlist) return;
    setIsTogglingWatchlist(true);
    try {
      if (isOnWatchlist(tvShowId)) {
        const ratingKey = getRatingKey(tvShowId);
        if (ratingKey) await removeFromWatchlist(tvShowId);
      } else {
        await addToWatchlist(tvShowId, enhancedTVShow.name, 'show');
      }
    } finally {
      setIsTogglingWatchlist(false);
    }
  }, [tvShowId, enhancedTVShow, isTogglingWatchlist, isOnWatchlist, getRatingKey, removeFromWatchlist, addToWatchlist]);

  // When drawer is open on mobile/tablet, it handles the display
  // Return null to prevent duplicate content rendering behind the drawer
  if (isDrawerHandlingDisplay) {
    return null;
  }

  if (!tvShowId || (!tvShowDetails && !loading)) {
    return (
      <div className="min-h-screen bg-plex-black flex items-center justify-center">
        <div className="text-center">
          <p className="text-white text-xl mb-4">TV Show not found</p>
          <Button onClick={handleBack}>Go Back</Button>
        </div>
      </div>
    );
  }

  if (loading && !tvShowDetails) {
    return <TVShowDetailsSkeleton />;
  }

  if (error) {
    return (
      <div className="min-h-screen bg-plex-black flex items-center justify-center">
        <div className="text-center">
          <p className="text-white text-xl mb-2">Error Loading TV Show</p>
          <p className="text-gray-400 mb-4">{error}</p>
          <div className="space-x-4">
            <Button onClick={() => window.location.reload()}>Try Again</Button>
            <Button variant="secondary" onClick={handleBack}>Go Back</Button>
          </div>
        </div>
      </div>
    );
  }

  if (!enhancedTVShow) {
    return null;
  }

  const showFollowChip = (
    <FollowChip
      contentType="show"
      tmdbId={enhancedTVShow.id}
      isOwnRequest={existingShowRequest?.requestedBy === user?.username}
    />
  );

  return (
    <div className="min-h-[448px] sm:min-h-[576px] md:min-h-[640px] lg:min-h-[704px] bg-gradient-to-b from-black/20 via-black/30 to-black/40 relative">
      <div ref={elementRef}>
        <TVShowDetailsContainer
          tvShow={enhancedTVShow}
          scrollY={scrollY}
          backdropLoaded={backdropLoaded}
          backdropFadingOut={backdropFadingOut}
          showStickyBanner={showStickyBanner}
          onBackdropLoad={() => setBackdropLoaded(true)}
          onBackdropError={() => setBackdropLoaded(true)}
          elementRef={elementRef}
          posterRef={posterRef}
          onNavigate={handleNavigateWithFadeOut}
          fromSeason={state?.fromSeason}
          onScrollableContainerRef={(ref) => {
            scrollableContainerRef.current = ref;
            setScrollableContainerAvailable(!!ref?.current);
          }}
          origin={state?.origin}
          heroPaused={showTrailerModal || isPlayerOpen}
          heroAside={
            <HeroCredits
              leadLabel="Creator"
              leads={(enhancedTVShow.created_by || []).map((c) => ({ id: c.id, name: c.name }))}
              cast={(enhancedTVShow.cast || []).slice(0, 4).map((c) => ({ id: c.id, name: c.name }))}
              onPersonClick={handlePersonClick}
              onPersonSearch={handlePersonSearch}
            />
          }
        >
          {/* TV Show Details with ref for sticky banner detection */}
          <div>
            <TVShowDetail
              tvShow={enhancedTVShow}
              titleRef={titleRef}
              onPlayTrailer={() => setShowTrailerModal(true)}
              backgroundSquareRef={backgroundSquareRef}
              user={user}
              onPersonClick={handlePersonClick}
              onPersonSearch={handlePersonSearch}
              seasons={enrichedSeasons.length > 0 ? enrichedSeasons : enhancedTVShow.seasons}
              onPlaybackComplete={fetchTVShowDetails}
              isOnWatchlist={tvShowId ? isOnWatchlist(tvShowId) : false}
              isTogglingWatchlist={isTogglingWatchlist}
              onToggleWatchlist={user?.hasPlexToken ? handleToggleWatchlist : undefined}
              heroActive={!isSmallOrMedium}
              heroLeadAction={showFollowChip}
              onPlayerOpenChange={setIsPlayerOpen}
            />
            {enhancedTVShow && isSmallOrMedium && (
              <div className="mt-3">{showFollowChip}</div>
            )}
            {/* Show loading status for debugging */}
            {loading && (
              <div className="text-center py-2">
                <span className="text-gray-400 text-sm">Loading additional details...</span>
              </div>
            )}
          </div>

          {/* Season Cards */}
          {enhancedTVShow?.seasons && enhancedTVShow.seasons.length > 0 && (
            <div className="relative z-20 pt-2 lg:pt-8 pb-8 mt-4 lg:mt-0 -mr-4 sm:-mr-6 lg:-mr-8">
              <SeasonCards
                seasons={enhancedTVShow.seasons}
                tvShowId={enhancedTVShow.id}
                tvShowName={enhancedTVShow.name}
                seasonAvailability={seasonAvailability}
                onNavigate={handleNavigateWithFadeOut}
              />
            </div>
          )}

          {/* Cast Section - First section if it exists */}
          {enhancedTVShow?.cast && enhancedTVShow.cast.length > 0 && (
            <div className={`relative z-10 pt-6 lg:pt-8 ${tvShowId ? 'pb-0' : 'pb-2'} flex flex-col -mr-4 sm:-mr-6 lg:-mr-8`}>
              <CastSection
                cast={enhancedTVShow.cast}
              />
            </div>
          )}

          {/* Extras Section - Videos (trailers, clips, featurettes, behind the scenes) */}
          {tvShowId && (
            <div className="relative z-10 pt-4 pb-4 -mr-4 sm:-mr-6 lg:-mr-8">
              <ExtrasSection
                contentId={tvShowId.toString()}
                contentTitle={enhancedTVShow?.name || ''}
                contentType="tv"
                clearLogo={enhancedTVShow?.clearLogo}
                // Desktop moves the links and networks out of the hero to here.
                footer={!isSmallOrMedium && enhancedTVShow ? (
                  <DetailLinks
                    mediaType="tv"
                    tmdbId={enhancedTVShow.id}
                    imdbId={enhancedTVShow.imdb_id}
                    title={enhancedTVShow.name}
                    networks={enhancedTVShow.networks}
                  />
                ) : undefined}
              />
            </div>
          )}

          {/* Related TV Shows Section */}
          {tvShowId && (
            <div className={`relative z-10 -mr-4 sm:-mr-6 lg:-mr-8 ${enhancedTVShow?.cast && enhancedTVShow.cast.length > 0 ? 'pt-4 pb-4 [&>div]:mb-0' : 'pt-4 pb-4'}`}>
              <RelatedTVShows tvShowId={tvShowId} />
            </div>
          )}

          {/* First Actor Movies Section */}
          {enhancedTVShow?.cast && enhancedTVShow.cast.length > 0 && (
            <div className={`relative z-10 pt-4 pb-4 -mr-4 sm:-mr-6 lg:-mr-8`}>
              <ActorMovies actor={enhancedTVShow.cast[0]} defaultFilter="tv" excludeContentId={tvShowId} />
            </div>
          )}

          {/* Second Actor Movies Section */}
          {enhancedTVShow?.cast && enhancedTVShow.cast.length > 1 && (
            <div className={`relative z-10 pt-4 pb-4 -mr-4 sm:-mr-6 lg:-mr-8`}>
              <ActorMovies actor={enhancedTVShow.cast[1]} defaultFilter="tv" excludeContentId={tvShowId} />
            </div>
          )}

          {/* Featured In Lists Section */}
          {tvShowId && (
            <div className="relative z-10 -mr-4 sm:-mr-6 lg:-mr-8 pt-4 pb-8">
              <FeaturedInLists tmdbId={tvShowId} mediaType="tv" />
            </div>
          )}
        </TVShowDetailsContainer>
      </div>

      {/* Trailer Modal */}
      <TrailerModal
        isOpen={showTrailerModal}
        onClose={() => setShowTrailerModal(false)}
        contentId={tvShowId?.toString() || ''}
        contentTitle={enhancedTVShow?.name || ''}
        contentType="tv"
        clearLogo={enhancedTVShow?.clearLogo}
      />
    </div>
  );
};