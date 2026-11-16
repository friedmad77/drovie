import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../../shared/components/ui/Button';
import { useOpenSearch } from '../../search/unified/DesktopSearchContext';
import { TVShowDetailsSkeleton } from '../../../shared/components/ui/TVShowDetailsSkeleton';
import { TrailerModal } from '../../../shared/components/modals/TrailerModal';
import { ConfirmationModal } from '../../../shared/components/modals/ConfirmationModal';
import { apiClient } from '../../../shared/utils/apiClient';
import { TVShowDetailsContainer } from './TVShowDetailsContainer';
import { TVShowDetail } from './TVShowDetail';
import { SeasonCards } from './SeasonCards';
import { RelatedTVShows } from './RelatedTVShows';
import { useCachedTVShowEnrichment } from '../hooks/useCachedTVShowEnrichment';
import { CastSection } from '../../../shared/components/layout/CastSection';
import { ExtrasSection } from '../../../shared/components/layout/ExtrasSection';
import { ActorMovies } from '../../movies/components/ActorMovies';
import { FeaturedInLists } from '../../../shared/components/FeaturedInLists';
import { TVShow, Movie, Season } from '../../../shared/types';
import { calculateSeasonAvailability } from '../../../shared/utils/seasonUtils';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useHeaderHeight } from '../../../shared/hooks/useHeaderHeight';
import { useAuth } from '../../authentication/AuthContext';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { useWatchlist } from '../../../shared/contexts/WatchlistContext';
import { useTVShowRequests } from '../../../shared/contexts/TVShowRequestContext';
import { FollowChip } from '../../../shared/components/follows/FollowChip';

export interface TVShowDetailsContentProps {
  /** TV Show ID to display */
  tvShowId: number;
  /** Initial TV show data (optional, for faster initial render) */
  initialTVShow?: TVShow;
  /** Whether this content is rendered inside a drawer */
  isInDrawer?: boolean;
  /** Scroll container ref for drawer mode (uses window scroll otherwise) */
  scrollContainerRef?: React.RefObject<HTMLDivElement>;
  /** Callback when back navigation is requested */
  onBack?: () => void;
  /** Callback for navigation within drawer (movies, tv shows, seasons) */
  onNavigate?: (type: 'movie' | 'tvshow' | 'season', id: number, data?: Movie | TVShow, seasonNumber?: number) => void;
}

/**
 * TVShowDetailsContent - Reusable TV show details component
 *
 * This component contains all the rendering logic for TV show details
 * and can be used both in the TVShowDetailsPage and in the drawer.
 *
 * When `isInDrawer` is true:
 * - Uses scrollContainerRef for scroll tracking (instead of window)
 * - Skips breadcrumb updates
 * - Uses onNavigate callback for internal navigation
 */
export const TVShowDetailsContent: React.FC<TVShowDetailsContentProps> = ({
  tvShowId,
  initialTVShow,
  isInDrawer = false,
  scrollContainerRef: externalScrollRef,
  onBack,
  onNavigate,
}) => {
  const navigate = useNavigate();

  // Core state
  const [baseTVShow, setBaseTVShow] = useState<TVShow | null>(initialTVShow || null);
  const [loading, setLoading] = useState(!initialTVShow);
  const [error, setError] = useState<string | null>(null);

  // UI state
  const [scrollY, setScrollY] = useState(0);
  const [backdropLoaded, setBackdropLoaded] = useState(false);
  const [backdropFadingOut, setBackdropFadingOut] = useState(false);
  const [showStickyBanner, setShowStickyBanner] = useState(false);
  const [showTrailerModal, setShowTrailerModal] = useState(false);
  const elementRef = useRef<HTMLDivElement>(null);
  const posterRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const backgroundSquareRef = useRef<HTMLDivElement>(null);
  const internalScrollRef = useRef<React.RefObject<HTMLDivElement> | null>(null);
  const [scrollableContainerAvailable, setScrollableContainerAvailable] = useState(false);

  // Viewport detection for mobile/tablet UX
  const { isMobile, isTablet } = useViewportDetection();
  const headerHeight = useHeaderHeight();
  const isSmallOrMedium = isMobile || isTablet;

  // Auth context for admin checks
  const { user } = useAuth();
  const { navigateToPerson } = useDetailsNavigation();
  const { isOnWatchlist, addToWatchlist, removeFromWatchlist, getRatingKey } = useWatchlist();
  const [isTogglingWatchlist, setIsTogglingWatchlist] = useState(false);

  // Find current user's existing show-level request (drives FollowChip's isOwnRequest)
  const { requests: tvShowRequests } = useTVShowRequests();
  const existingShowRequest = useMemo(
    () =>
      user && tvShowId
        ? tvShowRequests.find(
            (r) => r.tvshow.id === tvShowId && r.requestedBy === user.username
          )
        : undefined,
    [tvShowRequests, tvShowId, user]
  );

  // Deletion scoring state
  const [plexRatingKey, setPlexRatingKey] = useState<string | undefined>(undefined);
  const [isFlaggedForDeletion, setIsFlaggedForDeletion] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Use enrichment hook - only enrich if we have complete TV show data
  const {
    enrichedTVShow,
    isEnriching,
    elementRef: enrichmentRef
  } = useCachedTVShowEnrichment(baseTVShow || null);

  // Load TV show details
  useEffect(() => {
    const loadTVShowDetails = async () => {
      if (!tvShowId) return;

      // Always fetch full details even if we have basic data from navigation state
      // The navigation state only has basic search result data, not full details with seasons

      try {
        setLoading(true);
        setError(null);

        const tvShowDetails = await apiClient.enrichTVShow(tvShowId);
        setBaseTVShow(tvShowDetails);

        // Note: Breadcrumb updates skipped in drawer mode

      } catch (err) {
        console.error('Error loading TV show details:', err);
        setError('Failed to load TV show details');
      } finally {
        setLoading(false);
      }
    };

    loadTVShowDetails();
  }, [tvShowId]);

  // Fetch per-season data with fresh Plex availability for NextEpisodeButton
  // The enrichment cache may have stale episode availability data
  const [enrichedSeasons, setEnrichedSeasons] = useState<Season[]>([]);

  useEffect(() => {
    const seasons = enrichedTVShow?.seasons || baseTVShow?.seasons;
    if (!tvShowId || !seasons?.length) return;

    const regularSeasons = seasons
      .filter(s => s.season_number > 0)
      .sort((a, b) => a.season_number - b.season_number);

    const seasonsToFetch = regularSeasons.length > 0 ? regularSeasons : seasons;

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
  }, [tvShowId, enrichedTVShow?.seasons, baseTVShow?.seasons]);

  // Fetch deletion flag status for admin users on available TV shows
  useEffect(() => {
    const fetchDeletionInfo = async () => {
      const isAvailable = enrichedTVShow?.isAvailableOnPlex || baseTVShow?.isAvailableOnPlex;

      if (!user?.isAdmin || !tvShowId || !isAvailable) {
        setPlexRatingKey(undefined);
        setIsFlaggedForDeletion(false);
        return;
      }

      try {
        // Try to get the score info to check if already flagged
        const scoreInfo = await apiClient.getScoreByTmdbId(tvShowId, 'tv');
        setPlexRatingKey(scoreInfo.plexRatingKey);
        setIsFlaggedForDeletion(scoreInfo.markedForDeletion);
      } catch {
        // Score record may not exist yet - that's OK, just not flagged
        // The plexRatingKey will be looked up by the backend when flagging
        setPlexRatingKey(undefined);
        setIsFlaggedForDeletion(false);
      }
    };

    fetchDeletionInfo();
  }, [user?.isAdmin, tvShowId, enrichedTVShow?.isAvailableOnPlex, baseTVShow?.isAvailableOnPlex]);

  // Handle scroll for parallax effect
  useEffect(() => {
    const handleScroll = () => {
      if (isInDrawer && externalScrollRef?.current) {
        setScrollY(externalScrollRef.current.scrollTop);
      } else if (!isInDrawer) {
        setScrollY(window.scrollY);
      }
    };

    if (isInDrawer && externalScrollRef?.current) {
      externalScrollRef.current.addEventListener('scroll', handleScroll, { passive: true });
      return () => externalScrollRef.current?.removeEventListener('scroll', handleScroll);
    } else if (!isInDrawer) {
      window.addEventListener('scroll', handleScroll, { passive: true });
      return () => window.removeEventListener('scroll', handleScroll);
    }
  }, [isInDrawer, externalScrollRef]);

  // Handle scroll for sticky banner and parallax effects
  useEffect(() => {
    let ticking = false;

    // Determine if we should use the internal scrollable container (mobile with backgroundSquare)
    const useInternalScroll = !isInDrawer && isSmallOrMedium && baseTVShow?.backgroundSquare && internalScrollRef.current?.current;
    const scrollTarget = isInDrawer && externalScrollRef?.current
      ? externalScrollRef.current
      : useInternalScroll
        ? internalScrollRef.current?.current
        : window;

    const handleScroll = () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          // Get scroll position from the appropriate container
          const currentScrollY = isInDrawer && externalScrollRef?.current
            ? externalScrollRef.current.scrollTop
            : useInternalScroll && internalScrollRef.current?.current
              ? internalScrollRef.current.current.scrollTop
              : window.scrollY;
          setScrollY(currentScrollY);

          // For mobile with backgroundSquare, use 75% of backgroundSquare image height for sticky banner
          if (isSmallOrMedium && baseTVShow?.backgroundSquare && backgroundSquareRef.current) {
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
  }, [isSmallOrMedium, baseTVShow?.backgroundSquare, scrollableContainerAvailable, headerHeight, isInDrawer, externalScrollRef]);

  // Reset state when TV show changes
  useEffect(() => {
    setBackdropLoaded(false);
    setBackdropFadingOut(false);

    if (!isInDrawer) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (internalScrollRef.current?.current) {
      internalScrollRef.current.current.scrollTop = 0;
    }
    if (externalScrollRef?.current) {
      externalScrollRef.current.scrollTop = 0;
    }
  }, [tvShowId, isInDrawer, externalScrollRef]);

  const handleBack = useCallback(() => {
    if (onBack) {
      onBack();
    } else {
      setBackdropFadingOut(true);
      setTimeout(() => {
        navigate('/');
      }, 200);
    }
  }, [navigate, onBack]);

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

  // Handle Escape key to trigger close button
  useEffect(() => {
    if (isInDrawer) return; // Drawer handles its own escape key

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement) {
        handleBack();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleBack, isInDrawer]);

  const handleNavigateWithFadeOut = useCallback((path: string, navState?: unknown) => {
    if (isInDrawer && onNavigate) {
      // Parse the path to determine navigation type
      const movieMatch = path.match(/\/movie\/(\d+)/);
      const tvMatch = path.match(/\/tv\/(\d+)$/);
      const seasonMatch = path.match(/\/tv\/(\d+)\/season\/(\d+)/);

      if (seasonMatch) {
        onNavigate('season', parseInt(seasonMatch[1]), enrichedTVShow || baseTVShow || (navState as { tvShow?: TVShow })?.tvShow, parseInt(seasonMatch[2]));
      } else if (movieMatch) {
        onNavigate('movie', parseInt(movieMatch[1]), (navState as { movie?: Movie })?.movie);
      } else if (tvMatch) {
        onNavigate('tvshow', parseInt(tvMatch[1]), (navState as { tvShow?: TVShow })?.tvShow);
      }
    } else {
      // For full page navigation, use fade-out animation
      // Check if we're navigating between TV show and season pages (same backdrop)
      const isNavigatingToSeason = path.match(/^\/tv\/(\d+)\/season\/\d+$/);
      const targetTvShowId = path.match(/^\/tv\/(\d+)/)?.[1];

      // Skip fade if navigating between the same TV show and its seasons
      const isSameTvShowNavigation = tvShowId && targetTvShowId &&
        tvShowId === parseInt(targetTvShowId) && isNavigatingToSeason;

      if (isSameTvShowNavigation) {
        const enhancedState = {
          ...(typeof navState === 'object' && navState !== null ? navState : {}),
          fromTVShow: true
        };
        navigate(path, { state: enhancedState });
        return;
      }

      setBackdropFadingOut(true);
      setTimeout(() => {
        navigate(path, { state: navState });
      }, 200);
    }
  }, [isInDrawer, onNavigate, navigate, tvShowId]);

  // Handle flag for deletion toggle
  const handleFlagForDeletion = useCallback(async () => {
    const showName = enrichedTVShow?.name || baseTVShow?.name;
    if (!tvShowId || !showName) {
      console.warn('Missing TV show ID or name');
      return;
    }

    try {
      const action = isFlaggedForDeletion ? 'unmark' : 'mark';
      const result = await apiClient.flagByTmdbId({
        tmdbId: tvShowId,
        mediaType: 'tv',
        title: showName,
        action
      });
      setIsFlaggedForDeletion(result.markedForDeletion);
      // Update plexRatingKey if we didn't have it before
      if (!plexRatingKey && result.plexRatingKey) {
        setPlexRatingKey(result.plexRatingKey);
      }
    } catch (error) {
      console.error('Error toggling deletion flag:', error);
      setError('Failed to update deletion flag');
    }
  }, [tvShowId, enrichedTVShow?.name, baseTVShow?.name, isFlaggedForDeletion, plexRatingKey]);

  // Handle delete from Plex
  const handleDeleteFromPlex = useCallback(async () => {
    const showName = enrichedTVShow?.name || baseTVShow?.name;
    if (!plexRatingKey || !showName) return;

    setIsDeleting(true);
    try {
      const result = await apiClient.deleteMedia([{
        plexRatingKey,
        mediaType: 'tv',
        title: showName
      }]);

      if (result.summary.success > 0) {
        // Refresh the page to update availability status
        window.location.reload();
      } else {
        const failedItem = result.results.find(r => !r.success);
        setError(failedItem?.error || 'Failed to delete from Plex');
      }
    } catch (error) {
      console.error('Error deleting from Plex:', error);
      setError('Failed to delete from Plex');
    } finally {
      setIsDeleting(false);
      setShowDeleteConfirm(false);
    }
  }, [plexRatingKey, enrichedTVShow?.name, baseTVShow?.name]);

  // Handle watchlist toggle
  const handleToggleWatchlist = useCallback(async () => {
    if (!tvShowId || isTogglingWatchlist) return;
    const showName = enrichedTVShow?.name || baseTVShow?.name;
    if (!showName) return;
    setIsTogglingWatchlist(true);
    try {
      if (isOnWatchlist(tvShowId)) {
        const ratingKey = getRatingKey(tvShowId);
        if (ratingKey) await removeFromWatchlist(tvShowId);
      } else {
        await addToWatchlist(tvShowId, showName, 'show');
      }
    } finally {
      setIsTogglingWatchlist(false);
    }
  }, [tvShowId, isTogglingWatchlist, enrichedTVShow?.name, baseTVShow?.name, isOnWatchlist, getRatingKey, removeFromWatchlist, addToWatchlist]);

  // Prefer enriched TV show data when available, but merge seasons from base if needed
  const finalTVShow = useMemo(() => {
    if (!baseTVShow) return enrichedTVShow;
    if (!enrichedTVShow) return baseTVShow;

    // If enriched show has Plex availability data, use it as base and merge seasons from base if needed
    if (enrichedTVShow.isAvailableOnPlex !== undefined) {
      return {
        ...enrichedTVShow,
        // Use seasons from enriched data if available, otherwise use base data
        seasons: (enrichedTVShow.seasons?.length ? enrichedTVShow.seasons : baseTVShow.seasons) || []
      };
    }

    // Otherwise use base data
    return baseTVShow;
  }, [baseTVShow, enrichedTVShow]);

  // Create enhanced TV show object with computed Plex availability
  const enhancedTVShow = useMemo(() => {
    if (!finalTVShow) return null;

    // Check if any episodes across all seasons are available on Plex
    const hasAnyPlexEpisodes = finalTVShow.seasons?.some(season =>
      season.episodes?.some(episode => episode.isAvailableOnPlex === true)
    ) || false;

    return {
      ...finalTVShow,
      // Use the computed episode-based availability if show-level isn't set
      isAvailableOnPlex: finalTVShow.isAvailableOnPlex ?? hasAnyPlexEpisodes
    };
  }, [finalTVShow]);

  // Calculate season availability for season cards
  const seasonAvailability = useMemo(() => {
    return calculateSeasonAvailability(enhancedTVShow, isEnriching);
  }, [enhancedTVShow, isEnriching]);

  // Loading state
  if (loading && !baseTVShow) {
    return (
      <div className={isInDrawer ? "bg-plex-black" : ""}>
        <TVShowDetailsSkeleton isInDrawer={isInDrawer} />
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div className={`${isInDrawer ? "min-h-[50vh]" : "min-h-screen"} bg-plex-black flex items-center justify-center`}>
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

  // Not found state
  if (!tvShowId || (!baseTVShow && !loading)) {
    return (
      <div className={`${isInDrawer ? "min-h-[50vh]" : "min-h-screen"} bg-plex-black flex items-center justify-center`}>
        <div className="text-center">
          <p className="text-white text-xl mb-4">TV Show not found</p>
          <Button onClick={handleBack}>Go Back</Button>
        </div>
      </div>
    );
  }

  if (!enhancedTVShow) {
    return null;
  }

  return (
    <div className={`${isInDrawer ? "" : "min-h-[448px] sm:min-h-[576px] md:min-h-[640px] lg:min-h-[704px]"} bg-gradient-to-b from-black/20 via-black/30 to-black/40 relative`}>
      <div ref={enrichmentRef}>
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
          onScrollableContainerRef={(ref) => {
            internalScrollRef.current = ref;
            setScrollableContainerAvailable(!!ref?.current);
          }}
          isInDrawer={isInDrawer}
        >
          {/* TV Show Details with ref for sticky banner detection */}
          <div ref={titleRef}>
            <TVShowDetail
              tvShow={enhancedTVShow}
              titleRef={titleRef}
              onPlayTrailer={() => setShowTrailerModal(true)}
              backgroundSquareRef={backgroundSquareRef}
              scrollContainerRef={isInDrawer ? externalScrollRef : undefined}
              isInDrawer={isInDrawer}
              user={user}
              plexRatingKey={plexRatingKey}
              onFlagForDeletion={handleFlagForDeletion}
              onDeleteFromPlex={() => setShowDeleteConfirm(true)}
              isFlaggedForDeletion={isFlaggedForDeletion}
              onPersonClick={handlePersonClick}
              onPersonSearch={handlePersonSearch}
              seasons={enrichedSeasons.length > 0 ? enrichedSeasons : enhancedTVShow.seasons}
              isOnWatchlist={isOnWatchlist(tvShowId)}
              isTogglingWatchlist={isTogglingWatchlist}
              onToggleWatchlist={user?.hasPlexToken ? handleToggleWatchlist : undefined}
            />
            {enhancedTVShow && (
              <div className="mt-3">
                <FollowChip
                  contentType="show"
                  tmdbId={enhancedTVShow.id}
                  isOwnRequest={existingShowRequest?.requestedBy === user?.username}
                />
              </div>
            )}
            {/* Show enrichment status for debugging */}
            {isEnriching && (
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

      {/* Trailer Modal - rendered via portal to escape drawer stacking context */}
      {createPortal(
        <TrailerModal
          isOpen={showTrailerModal}
          onClose={() => setShowTrailerModal(false)}
          contentId={tvShowId?.toString() || ''}
          contentTitle={enhancedTVShow?.name || ''}
          contentType="tv"
        />,
        document.body
      )}

      {/* Delete from Plex Confirmation Modal */}
      <ConfirmationModal
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={handleDeleteFromPlex}
        title="Delete from Plex"
        message={`Are you sure you want to permanently delete "${enhancedTVShow?.name}" from your Plex server? This will remove the entire TV show and all episodes. This action cannot be undone.`}
        confirmText={isDeleting ? 'Deleting...' : 'Delete'}
        cancelText="Cancel"
        type="danger"
        isLoading={isDeleting}
      />
    </div>
  );
};

TVShowDetailsContent.displayName = 'TVShowDetailsContent';
