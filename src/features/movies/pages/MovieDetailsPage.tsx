import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useOpenSearch } from '../../search/unified/DesktopSearchContext';
import { Button } from '../../../shared/components/ui/Button';
import { SkeletonLoader } from '../../../shared/components/ui/SkeletonLoader';
import { TransferProgress } from '../../../shared/components/TransferProgress';
import { shouldTrackTransferForRequest } from '../../../shared/utils/transferLifecycle';
import { RelatedMovies } from '../components/RelatedMovies';
import { UniverseShelf } from '../components/UniverseShelf';
import { FeaturedInLists } from '../../../shared/components/FeaturedInLists';
import { CastSection } from '../../../shared/components/layout/CastSection';
import { ExtrasSection } from '../../../shared/components/layout/ExtrasSection';
import { HeroCredits, DetailLinks } from '../../../shared/components/detail-hero';
import { ActorMovies } from '../components/ActorMovies';
import { TrailerModal } from '../../../shared/components/modals/TrailerModal';
import { PlexPlayerModal, useStreamingEnabled } from '../../streaming';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useAuth } from '../../authentication/AuthContext';
import { useDownloadingMovies } from '../contexts/DownloadingMoviesContext';
import { plexWarningFlags } from '../../../shared/utils/transferStageCaptions';
import { useExplicitMark } from '../../personalization/hooks/useExplicitMark';
import { useBreadcrumbs } from '../../../shared/contexts/BreadcrumbContext';
import { useSettings } from '../../../shared/contexts/SettingsContext';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useDetailsDrawer } from '../../../shared/contexts/DetailsDrawerContext';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { api } from '../../../shared/utils/api';
import apiClient from '../../../shared/utils/apiClient';
import { useWatchlist } from '../../../shared/contexts/WatchlistContext';

// Import new refactored components and hooks
import { useMovieDetails } from '../hooks/useMovieDetails';
import { useMovieActions } from '../hooks/useMovieActions';
import { useBatchedMovieWatchStatus, invalidateWatchStatus } from '../hooks/useBatchedMovieWatchStatus';
import { broadcastDownloadingMoviesRefresh } from '../contexts/DownloadingMoviesContext';
import {
  MovieDetailsContainer,
  MovieInfo,
  MovieActions
} from '../components';

import { Movie } from '../../../shared/types';

interface LocationState {
  movie?: Movie;
  from?: string;
  context?: 'approval' | 'request' | 'search' | 'featured' | 'popular' | 'recent' | 'list';
  listName?: string;
  listId?: string;
  origin?: string;
}

export const MovieDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState;

  // UI state
  const [scrollY, setScrollY] = useState(0);
  const [backdropLoaded, setBackdropLoaded] = useState(false);
  const [backdropFadingOut, setBackdropFadingOut] = useState(false);
  const [showStickyBanner, setShowStickyBanner] = useState(false);
  const [plexLoading, setPlexLoading] = useState(false);
  const [activeTransfer, setActiveTransfer] = useState<{
    id: number;
    requestId: number;
    name: string;
    status: string;
    progress: number;
    speed: number;
    eta: number | null;
  } | null>(null);

  // Deletion scoring state
  const [isFlaggedForDeletion, setIsFlaggedForDeletion] = useState(false);
  const [plexRatingKey, setPlexRatingKey] = useState<string | undefined>(undefined);

  // Streaming state
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const { isEnabled: isStreamingEnabled } = useStreamingEnabled();


  const titleRef = useRef<HTMLHeadingElement>(null);
  const posterRef = useRef<HTMLDivElement>(null);
  const backgroundSquareRef = useRef<HTMLDivElement>(null);
  const scrollableContainerRef = useRef<React.RefObject<HTMLDivElement> | null>(null);
  const [scrollableContainerAvailable, setScrollableContainerAvailable] = useState(false);
  const { isMobile, isTablet, isDesktop } = useViewportDetection();
  const isSmallOrMedium = isMobile || isTablet; // Extend design to medium screens (tablets)
  const { state: drawerState } = useDetailsDrawer();

  // On mobile/tablet, if the drawer is open, it's handling the display
  // so the page should not render (prevents duplicate content)
  const isDrawerHandlingDisplay = !isDesktop && drawerState.isOpen;

  const { updateRequestStatus, fetchRequests } = useRequests();
  const { user } = useAuth();
  const { downloadingMovies } = useDownloadingMovies();
  const activeTransferPlex = plexWarningFlags(
    downloadingMovies.find(m => m.id === activeTransfer?.requestId)?.putioTransfer
  );
  const { addBreadcrumb } = useBreadcrumbs();
  const { isRelatedMoviesEnabled, isTorrentSearchEnabled } = useSettings();
  const { navigateToPerson } = useDetailsNavigation();
  const { isOnWatchlist, addToWatchlist, removeFromWatchlist } = useWatchlist();
  const [isTogglingWatchlist, setIsTogglingWatchlist] = useState(false);

  const movieId = id ? parseInt(id) : state?.movie?.id;
  const explicitMark = useExplicitMark(movieId, 'movie');
  
  // Use refactored hooks
  const {
    movieDetails,
    cast,
    loading,
    movie,
    enrichedMovie,
    isEnriched,
    elementRef,
    fetchMovieDetails
  } = useMovieDetails({
    movieId,
    initialMovie: state?.movie
  });

  const {
    // States
    isSubmitting,
    error: actionError,
    showSuccess,
    isCancelingRequest,
    isBlocked,
    isBlockingMovie,
    blockReason,
    showBlockDialog,
    showTrailerModal,

    // Setters
    setError: setActionError,
    setShowBlockDialog,
    setBlockReason,
    setShowTrailerModal,
    
    // Actions
    handleSubmitRequest,
    handleCancelRequest,
    handleBlockMovie,
    handleUnblockMovie,
    checkBlockedStatus,
    
    // Request data
    isRequestedByAnyone,
    userRequest,
    anyMovieRequest,
    
    // Plex refresh
    isRefreshingPlex,
    handleRefreshPlexAvailability
  } = useMovieActions({ movie, movieId, onPlexAvailabilityChanged: fetchMovieDetails });

  // Fetch watch status for showing "Resume" button when movie has watch progress
  const watchStatus = useBatchedMovieWatchStatus(movieId);
  const hasWatchProgress = Boolean(
    watchStatus.viewOffset &&
    watchStatus.duration &&
    watchStatus.viewOffset > 0 &&
    (watchStatus.viewOffset / watchStatus.duration) < 0.95 // Not completed (95%+)
  );

  // For the watched/unwatched button, treat in-progress movies as "unwatched"
  // This handles the case where user is rewatching a previously watched movie
  const effectiveIsWatched = watchStatus.isWatched && !hasWatchProgress;

  // State for toggling watched status
  const [isTogglingWatched, setIsTogglingWatched] = useState(false);

  // Handle toggling watched/unwatched status
  // Use effectiveIsWatched so that in-progress movies can be marked as watched
  const handleToggleWatched = useCallback(async () => {
    if (!movieId || isTogglingWatched) return;

    setIsTogglingWatched(true);
    try {
      const newWatchedState = !effectiveIsWatched;
      await apiClient.setMovieWatchStatus(movieId, newWatchedState);
      // Invalidate the watch status cache to trigger a refetch
      invalidateWatchStatus();
    } catch (error) {
      console.error('Error toggling watched status:', error);
    } finally {
      setIsTogglingWatched(false);
    }
  }, [movieId, effectiveIsWatched, isTogglingWatched]);

  const handleToggleWatchlist = useCallback(async () => {
    if (!movieId || !movie || isTogglingWatchlist) return;
    setIsTogglingWatchlist(true);
    try {
      if (isOnWatchlist(movieId)) {
        await removeFromWatchlist(movieId);
      } else {
        await addToWatchlist(movieId, movie.title, 'movie');
      }
    } catch (error) {
      console.error('Error toggling watchlist:', error);
    } finally {
      setIsTogglingWatchlist(false);
    }
  }, [movieId, movie, isTogglingWatchlist, isOnWatchlist, addToWatchlist, removeFromWatchlist]);

  // Fetch plex rating key for all users (needed for in-app streaming) and deletion flag for admins
  useEffect(() => {
    const fetchPlexInfo = async () => {
      // Reset state if movie not available on Plex
      if (!movieId || !enrichedMovie?.isAvailableOnPlex) {
        setPlexRatingKey(undefined);
        setIsFlaggedForDeletion(false);
        return;
      }

      try {
        // Get the plex rating key from watch status - needed for streaming and admin features
        const watchStatus = await apiClient.getMovieWatchStatus(movieId);
        if (watchStatus.plexRatingKey) {
          setPlexRatingKey(watchStatus.plexRatingKey);

          // Only fetch deletion info for admin users
          if (user?.isAdmin) {
            try {
              const scoreInfo = await apiClient.getScoreBreakdown(watchStatus.plexRatingKey, 'movie');
              setIsFlaggedForDeletion(scoreInfo.markedForDeletion);
            } catch {
              // Score record may not exist yet - that's OK, not flagged
              setIsFlaggedForDeletion(false);
            }
          }
        }
      } catch (error) {
        console.error('Error fetching plex info:', error);
      }
    };

    fetchPlexInfo();
  }, [user?.isAdmin, movieId, enrichedMovie?.isAvailableOnPlex]);

  // Handle scroll for sticky banner and parallax effect
  useEffect(() => {
    const handleScroll = () => {
      setScrollY(window.scrollY);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Handle sticky banner visibility based on scroll depth of poster image or backgroundSquare
  useEffect(() => {
    const handleStickyBannerScroll = () => {
      // On small/medium screens, use backgroundSquare if available; otherwise use poster
      const targetRef = (isSmallOrMedium && enrichedMovie?.backgroundSquare) 
        ? backgroundSquareRef 
        : posterRef;
      
      if (!targetRef.current) return;
      
      // On small/medium screens with fixed container, calculate based on scrollable container scroll
      if (isSmallOrMedium && enrichedMovie?.backgroundSquare && scrollableContainerRef.current?.current) {
        const scrollContainer = scrollableContainerRef.current.current;
        const scrollTop = scrollContainer.scrollTop;
        const elementHeight = targetRef.current.offsetHeight;
        
        // Calculate percentage of element that's scrolled past
        const offScreenPercentage = scrollTop / elementHeight;
        // Show when 75% of the element is off-screen
        setShowStickyBanner(offScreenPercentage >= 0.75);
        return;
      }
      
      // For window scroll (desktop or when scrollable container not available)
      const elementRect = targetRef.current.getBoundingClientRect();
      const elementHeight = targetRef.current.offsetHeight;
      const elementTop = elementRect.top;
      
      // For small/medium screens with backgroundSquare: show when 75% off screen
      // For desktop/poster: show when 20% scrolled
      if (isSmallOrMedium && enrichedMovie?.backgroundSquare) {
        // Calculate percentage of element that's above viewport
        const offScreenHeight = Math.max(0, -elementTop);
        const offScreenPercentage = offScreenHeight / elementHeight;
        // Show when 75% of the element is off-screen
        setShowStickyBanner(offScreenPercentage >= 0.75);
      } else {
        // Original logic for poster: show when scroll depth reaches 20% of poster height
        const scrollDepth = Math.max(0, -elementTop);
        const twentyPercentOfElement = elementHeight * 0.20;
        setShowStickyBanner(scrollDepth >= twentyPercentOfElement);
      }
    };

    // Add throttled scroll listener
    let ticking = false;
    const throttledStickyBannerScroll = () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          handleStickyBannerScroll();
          ticking = false;
        });
        ticking = true;
      }
    };

    // Determine scroll target - check ref inside effect to get current value
    // Capture the scroll target during setup to use in cleanup, preventing memory leaks
    // when viewport state changes (e.g., window resize)
    const getScrollTarget = () => {
      return (isSmallOrMedium && enrichedMovie?.backgroundSquare && scrollableContainerRef.current?.current)
        ? scrollableContainerRef.current.current
        : window;
    };

    const scrollTarget = getScrollTarget();
    scrollTarget.addEventListener('scroll', throttledStickyBannerScroll, { passive: true });
    handleStickyBannerScroll(); // Check initial position
    
    return () => {
      // Use the captured scrollTarget from setup, not getScrollTarget() which would
      // use the new state and potentially remove from the wrong element
      scrollTarget.removeEventListener('scroll', throttledStickyBannerScroll);
    };
  }, [movieDetails, enrichedMovie, isSmallOrMedium, scrollableContainerAvailable]);

  // Add movie to breadcrumb trail when movie data is loaded
  // Only add breadcrumb if we came from somewhere (list, search, etc)
  useEffect(() => {
    if (enrichedMovie?.title && (state?.from || state?.context)) {
      const shortTitle = enrichedMovie.title.length > 20 ?
        enrichedMovie.title.substring(0, 20) + '...' :
        enrichedMovie.title;

      addBreadcrumb({
        id: `movie-${enrichedMovie.id}`,
        name: shortTitle,
        path: `/movie/${enrichedMovie.id}`,
        state: { movieId: enrichedMovie.id, movieTitle: enrichedMovie.title }
      });
    }
  }, [enrichedMovie?.title, enrichedMovie?.id, state?.from, state?.context, addBreadcrumb]);

  // Check blocked status when component mounts
  useEffect(() => {
    if (user?.isAdmin && movieId) {
      checkBlockedStatus();
    }
  }, [user?.isAdmin, movieId, checkBlockedStatus]);



  // Handle backdrop fade transitions and scroll position when movie changes
  useEffect(() => {
    if (movieId) {
      // Reset backdrop state when movie changes
      setBackdropLoaded(false);
      setBackdropFadingOut(false);
      // Clear any existing transfer state when navigating to a different movie
      setActiveTransfer(null);

      // Scroll to top when navigating to a different movie
      // On desktop: scroll window to top
      window.scrollTo(0, 0);
      // On mobile/tablet with backgroundSquare: also scroll the internal container to top
      if (scrollableContainerRef.current?.current) {
        scrollableContainerRef.current.current.scrollTop = 0;
      }
    }
  }, [movieId]);

  const handleBack = useCallback(() => {
    setBackdropFadingOut(true);
    setTimeout(() => {
      // Navigate back based on context
      if (state?.from) {
        navigate(state.from);
      } else {
        navigate('/');
      }
    }, 200);
  }, [navigate, state]);

  // Handle escape key to go back like the X button
  useEffect(() => {
    const handleEscapeKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement) {
        handleBack();
      }
    };

    document.addEventListener('keydown', handleEscapeKey);
    return () => {
      document.removeEventListener('keydown', handleEscapeKey);
    };
  }, [handleBack]);

  const handleNavigateWithFadeOut = (path: string, navState?: unknown) => {
    // Forward origin when navigating to other details pages
    const stateWithOrigin = typeof navState === 'object' && navState !== null
      ? { ...navState, origin: state?.origin }
      : { origin: state?.origin };

    setBackdropFadingOut(true);
    setTimeout(() => {
      navigate(path, { state: stateWithOrigin });
    }, 200);
  };

  // Director link: open search on the name; the People row leads with them.
  const openSearch = useOpenSearch();
  const handlePersonSearch = (personName: string) => openSearch({ query: personName });

  // Studio link: open search scoped to that studio's movies.
  const handleCompanySearch = (companyName: string) => openSearch({ studio: companyName });

  const handlePersonClick = useCallback((personId: number, personName: string) => {
    navigateToPerson({
      person: { id: personId, name: personName, profile_path: null },
      context: 'home',
    });
  }, [navigateToPerson]);

  // NOTE: this path is deliberately NOT admin-gated any more — a requester
  // should be able to watch their own download (product-owner approved). The
  // block is read-only; nothing admin-only was nested inside the old early
  // return but the clearing of `activeTransfer`.
  //
  // The backend's whole `/api/putio` router is `requireAdmin`, though, so only
  // admins can seed from `getPutioTransfer`. Non-admins seed from the request
  // row instead and let the `transfer:progress` SSE broadcast (which every
  // authenticated client receives) supply the live numbers — see
  // TransferProgress's `restAccess` prop.
  const checkExistingTransfer = useCallback(async () => {
    if (!anyMovieRequest) {
      if (activeTransfer) {
        setActiveTransfer(null);
      }
      return;
    }

    try {
      const request = anyMovieRequest;

      if (request.putioTransferId) {
        const seedTransfer = (
          status: string,
          name: string,
          progress: number,
          speed: number,
          eta: number | null
        ) => {
          // Only set if transfer belongs to current movie and isn't already set
          if (!activeTransfer ||
              activeTransfer.id !== request.putioTransferId ||
              activeTransfer.requestId !== parseInt(request.id)) {
            setActiveTransfer({
              id: request.putioTransferId!,
              requestId: parseInt(request.id),
              name,
              status,
              progress,
              speed,
              eta
            });
          }
        };

        if (!user?.isAdmin) {
          // No put.io read for this viewer. Track purely off the request's own
          // lifecycle; TransferProgress fills in status/progress from SSE.
        // Seed from the REQUEST ROW, which already carries the last known
        // put.io telemetry (RequestContext maps putioTransferStatus/
        // Progress/Speed/Eta off the GraphQL payload). Fabricating
        // 'DOWNLOADING'/0 here would show the requester "0.0% complete,
        // 0 KB/s" for a download actually at 87% — and not merely until the
        // next tick: `shouldEmit` fires only on a progress/completion/status
        // change or a stall transition, a stalled transfer backs off to 5
        // minutes, and a put.io-COMPLETED transfer on a no-processor
        // deployment stops emitting entirely.
          if (shouldTrackTransferForRequest({
                transferStatus: request.putioTransferStatus,
                requestStatus: request.status
              })) {
            seedTransfer(
              request.putioTransferStatus || 'DOWNLOADING',
              request.movie.title || 'Active Transfer',
              request.putioTransferProgress ?? 0,
              request.putioTransferSpeed ?? 0,
              request.putioTransferEta ?? null
            );
          } else if (activeTransfer && activeTransfer.id === request.putioTransferId) {
            setActiveTransfer(null);
          }
          return;
        }

        try {
          const transferData = await api.getPutioTransfer(request.putioTransferId);
          const transfer = transferData.transfer;

            // Follow the REQUEST, not the put.io transfer: put.io reporting
            // COMPLETED is exactly when the processor's final mile STARTS, and
            // the old `status !== 'COMPLETED'` guard unmounted the block right
            // then. The render guard's `status !== 'available'` is the single
            // exit — do not add a second one here.
            if (transfer &&
                shouldTrackTransferForRequest({
                  transferStatus: transfer.status,
                  requestStatus: request.status
                })) {

              seedTransfer(
                transfer.status,
                transfer.name || request.movie.title || 'Active Transfer',
                transfer.percentDone || 0,
                request.putioTransferSpeed ?? 0,
                request.putioTransferEta ?? null
              );
            } else if (activeTransfer && activeTransfer.id === request.putioTransferId) {
              setActiveTransfer(null);
            }
        } catch (apiError) {
          console.warn('Failed to check live transfer status:', apiError);
          // Clear transfer on API error to avoid showing stale data
          if (activeTransfer) {
            setActiveTransfer(null);
          }
        }
      } else {
        // Clear transfer if current movie has no putioTransferId
        if (activeTransfer) {
          setActiveTransfer(null);
        }
      }
    } catch (error) {
      console.error('Error checking existing transfer:', error);
      // Clear transfer on error
      if (activeTransfer) {
        setActiveTransfer(null);
      }
    }
  }, [user, anyMovieRequest, activeTransfer]);

  // Check for existing transfers when requests change
  useEffect(() => {
    if (anyMovieRequest) {
      checkExistingTransfer();
    }
  }, [anyMovieRequest, checkExistingTransfer]);

  const handleTransferComplete = (transferId: number) => {
    console.log(`Transfer ${transferId} completed`);
  };

  const handleTransferError = (error: string) => {
    console.error('Transfer error:', error);
    setActionError(`Transfer error: ${error}`);
  };

  const handleDismissTransfer = () => {
    setActiveTransfer(null);
  };

  const handlePlayMovie = async () => {
    if (!enrichedMovie?.title) return;

    // If in-app streaming is enabled and we have a rating key, open the player modal
    if (isStreamingEnabled && plexRatingKey) {
      setIsPlayerOpen(true);
      return;
    }

    // Otherwise, fall back to opening Plex Web in a new tab
    setPlexLoading(true);
    try {
      const year = enrichedMovie.release_date ? new Date(enrichedMovie.release_date).getFullYear().toString() : undefined;
      const data = await api.getPlexMovieUrl(enrichedMovie.title, year);

      if (data.url) {
        window.open(data.url, '_blank');
      } else {
        console.error('No Plex URL returned');
      }
    } catch (error) {
      console.error('Error getting Plex URL:', error);
    } finally {
      setPlexLoading(false);
    }
  };

  // Handle flag for deletion toggle
  const handleFlagForDeletion = useCallback(async () => {
    if (!movieId || !enrichedMovie?.title) {
      console.warn('Missing movieId or movie title');
      return;
    }

    try {
      const action = isFlaggedForDeletion ? 'unmark' : 'mark';
      const result = await apiClient.flagByTmdbId({
        tmdbId: movieId,
        mediaType: 'movie',
        title: enrichedMovie.title,
        action
      });
      setIsFlaggedForDeletion(result.markedForDeletion);
      // Update plexRatingKey if we didn't have it before
      if (!plexRatingKey && result.plexRatingKey) {
        setPlexRatingKey(result.plexRatingKey);
      }
    } catch (error) {
      console.error('Error toggling deletion flag:', error);
      setActionError('Failed to update deletion flag');
    }
  }, [movieId, enrichedMovie?.title, isFlaggedForDeletion, plexRatingKey]);

  // Handle delete from Plex
  const handleDeleteFromPlex = useCallback(async () => {
    if (!plexRatingKey || !enrichedMovie?.title) return;

    try {
      const result = await apiClient.deleteMedia([{
        plexRatingKey,
        mediaType: 'movie',
        title: enrichedMovie.title
      }]);

      if (result.summary.success > 0) {
        // Refresh the page to update availability status
        window.location.reload();
      } else {
        const failedItem = result.results.find((r: { success: boolean; error?: string }) => !r.success);
        setActionError(failedItem?.error || 'Failed to delete from Plex');
      }
    } catch (error) {
      console.error('Error deleting from Plex:', error);
      setActionError('Failed to delete from Plex');
    }
  }, [plexRatingKey, enrichedMovie?.title, setActionError]);

  // When drawer is open on mobile/tablet, it handles the display
  // Return null to prevent duplicate content rendering behind the drawer
  if (isDrawerHandlingDisplay) {
    return null;
  }

  if (!movieId || (!movie && !loading)) {
    return (
      <div className="min-h-screen bg-plex-black flex items-center justify-center">
        <div className="text-center">
          <p className="text-white text-xl mb-4">Movie not found</p>
          <Button onClick={handleBack}>Go Back</Button>
        </div>
      </div>
    );
  }

  if (loading && !movie) {
    return (
      <div className="min-h-screen bg-plex-black">
        <SkeletonLoader />
      </div>
    );
  }


  return (
    <div className="min-h-[448px] sm:min-h-[576px] md:min-h-[640px] lg:min-h-[704px] bg-gradient-to-b from-black/20 via-black/30 to-black/40 relative">
    <>
      <MovieDetailsContainer
        movie={movie}
        movieDetails={movieDetails}
        enrichedMovie={enrichedMovie}
        scrollY={scrollY}
        backdropLoaded={backdropLoaded}
        backdropFadingOut={backdropFadingOut}
        showStickyBanner={showStickyBanner}
        onBackdropLoad={() => setBackdropLoaded(true)}
        onBackdropError={() => setBackdropLoaded(true)}
        elementRef={elementRef}
        posterRef={posterRef}
        userRequest={userRequest}
        anyMovieRequest={anyMovieRequest}
        isRequestedByAnyone={isRequestedByAnyone}
        onNavigate={handleNavigateWithFadeOut}
        onScrollableContainerRef={(ref) => {
          scrollableContainerRef.current = ref;
          setScrollableContainerAvailable(!!ref?.current);
        }}
        origin={state?.origin}
        isEnriched={isEnriched}
        heroPaused={showTrailerModal || isPlayerOpen}
        heroAside={
          <HeroCredits
            leadLabel="Director"
            leads={movieDetails?.directorInfo
              ? [{ id: movieDetails.directorInfo.id, name: movieDetails.directorInfo.name }]
              : movieDetails?.director ? [{ name: movieDetails.director }] : []}
            cast={cast.slice(0, 4).map((c) => ({ id: c.id, name: c.name }))}
            onPersonClick={handlePersonClick}
            onPersonSearch={handlePersonSearch}
          />
        }
      >
      {/* Title with ref for sticky banner detection */}
      <div ref={titleRef}>
        <MovieInfo
          movieDetails={movieDetails}
          enrichedMovie={enrichedMovie}
          onPersonSearch={handlePersonSearch}
          onCompanySearch={handleCompanySearch}
          onPersonClick={handlePersonClick}
          isAvailable={enrichedMovie.isAvailableOnPlex}
          userRequest={userRequest}
          anyMovieRequest={anyMovieRequest}
          isRequestedByAnyone={isRequestedByAnyone}
          backgroundSquareRef={backgroundSquareRef}
          scrollContainerRef={scrollableContainerRef.current || undefined}
          user={user}
          movieId={movieId}
          isBlocked={isBlocked}
          isTorrentSearchEnabled={isTorrentSearchEnabled}
          onPlayTrailer={() => setShowTrailerModal(true)}
          onPlayMovie={handlePlayMovie}
          onBlockMovie={() => setShowBlockDialog(true)}
          onUnblockMovie={handleUnblockMovie}
          onRejectRequest={async () => {
            if (!anyMovieRequest) return;
            try {
              await updateRequestStatus(anyMovieRequest.id, 'rejected');
            } catch (error) {
              console.error('Error rejecting request:', error);
            }
          }}
          onMarkUnavailable={async () => {
            console.log('Mark unavailable:', movie?.title);
          }}
          onDownloadStart={(transferData) => {
            setActiveTransfer({
              id: transferData.id,
              requestId: parseInt((userRequest || anyMovieRequest)?.id || '0'),
              name: movieDetails?.title || 'Downloaded Movie',
              status: transferData.status,
              progress: transferData.progress || 0,
              // A just-started transfer genuinely has no rate or ETA yet, so
              // these zeros are honest rather than fabricated. The REST poll
              // (admin) or SSE (non-admin) fills them on the first tick.
              speed: 0,
              eta: null
            });
            fetchRequests();
            broadcastDownloadingMoviesRefresh();
          }}
          onRefreshPlexAvailability={handleRefreshPlexAvailability}
          isRefreshingPlex={isRefreshingPlex}
          plexLoading={plexLoading}
          onCancelRequest={userRequest ? () => handleCancelRequest(userRequest) : undefined}
          isCancelingRequest={isCancelingRequest}
          onSubmitRequest={handleSubmitRequest}
          isSubmitting={isSubmitting}
          plexRatingKey={plexRatingKey}
          onFlagForDeletion={handleFlagForDeletion}
          onDeleteFromPlex={handleDeleteFromPlex}
          isFlaggedForDeletion={isFlaggedForDeletion}
          hasWatchProgress={hasWatchProgress}
          viewOffset={watchStatus?.viewOffset}
          duration={watchStatus?.duration}
          isWatched={effectiveIsWatched}
          isTogglingWatched={isTogglingWatched}
          onToggleWatched={handleToggleWatched}
          isOnWatchlist={movieId ? isOnWatchlist(movieId) : false}
          isTogglingWatchlist={isTogglingWatchlist}
          onToggleWatchlist={user?.hasPlexToken ? handleToggleWatchlist : undefined}
          likeMark={explicitMark.mark}
          isMarkPending={explicitMark.isPending}
          onToggleLike={user ? explicitMark.toggleLike : undefined}
          onToggleDislike={user ? explicitMark.toggleDislike : undefined}
        />
      </div>

      {/* Movie Actions */}
      <div className="pb-6 lg:pb-8">
        <MovieActions
          movie={movie}
          error={actionError}
          showSuccess={showSuccess}
          isCancelingRequest={isCancelingRequest}
          isBlockingMovie={isBlockingMovie}
          blockReason={blockReason}
          showBlockDialog={showBlockDialog}
          onBlockMovie={handleBlockMovie}
          onRejectRequest={async (rejectionReason?: string) => {
            if (!anyMovieRequest) return;
            try {
              await updateRequestStatus(anyMovieRequest.id, 'rejected', rejectionReason);
            } catch (error) {
              console.error('Error rejecting request:', error);
            }
          }}
          onHideBlockDialog={() => {
            setShowBlockDialog(false);
            setBlockReason('');
          }}
          onBlockReasonChange={setBlockReason}
        />
      </div>

      {/* Cast Section - First section if it exists */}
      {cast.length > 0 && (
        <div className={`w-auto -mx-4 sm:-mx-6 lg:mx-auto lg:w-full lg:max-w-[1680px] pl-4 sm:pl-6 lg:pl-6 xl:pl-8 pr-0 relative z-10 lg:pt-4 pt-6 ${(movieId && isRelatedMoviesEnabled) ? 'pb-0' : 'pb-2'} flex flex-col`}>
          <CastSection cast={cast} />
        </div>
      )}

      {/* Extras Section - Videos (trailers, clips, featurettes, behind the scenes) */}
      {movieId && (
        <div className="w-auto -mx-4 sm:-mx-6 lg:mx-auto lg:w-full lg:max-w-[1680px] pl-4 sm:pl-6 lg:pl-6 xl:pl-8 pr-0 relative z-10 pt-4 pb-4">
          <ExtrasSection
            contentId={movieId.toString()}
            contentTitle={enrichedMovie?.title || movieDetails?.title || ''}
            contentType="movie"
            clearLogo={enrichedMovie?.clearLogo || movieDetails?.clearLogo}
            // Desktop moves the links and networks out of the hero to here.
            footer={!isSmallOrMedium ? (
              <DetailLinks
                mediaType="movie"
                tmdbId={movieId}
                imdbId={enrichedMovie?.imdb_id || movieDetails?.imdb_id}
                title={enrichedMovie?.title || movieDetails?.title || ''}
                networks={enrichedMovie?.watch_providers}
              />
            ) : undefined}
          />
        </div>
      )}

      {/* Active Transfer Progress - Only show if transfer belongs to current movie and not yet available */}
      {activeTransfer && anyMovieRequest &&
       activeTransfer.requestId === parseInt(anyMovieRequest.id) &&
       anyMovieRequest.status !== 'available' &&
       anyMovieRequest.status !== 'downloaded' && (
        <div className="space-y-2">
          <h3 className="text-lg font-semibold text-white">Download Progress</h3>
          <TransferProgress
            transferId={activeTransfer.id}
            initialName={activeTransfer.name}
            initialStatus={activeTransfer.status}
            initialProgress={activeTransfer.progress}
            initialSpeed={activeTransfer.speed}
            initialEta={activeTransfer.eta}
            // /api/putio is requireAdmin; non-admins run SSE-only.
            restAccess={!!user?.isAdmin}
            // REST-only Plex warnings live on the downloading list, not on SSE.
            plexMissing={activeTransferPlex.plexMissing}
            plexMismatch={activeTransferPlex.plexMismatch}
            onComplete={handleTransferComplete}
            onError={handleTransferError}
            onDismiss={handleDismissTransfer}
          />
        </div>
      )}

      {/* Related Movies Section */}
      {movieId && isRelatedMoviesEnabled && (
        <div className={`w-auto -mx-4 sm:-mx-6 lg:mx-auto lg:w-full lg:max-w-[1680px] pl-4 sm:pl-6 lg:pl-6 xl:pl-8 pr-0 relative z-10 ${cast.length > 0 ? 'pt-4 pb-4 [&>div]:mb-0' : 'pt-4 pb-4'}`}>
          <RelatedMovies movieId={movieId} />
        </div>
      )}

      {/* Universe / studio shelf ("Marvel Cinematic Universe", "More from Pixar").
          Shares the Related Movies setting; renders nothing for most movies. */}
      {movieId && isRelatedMoviesEnabled && (
        <UniverseShelf
          movieId={movieId}
          dedupeAgainstRelatedOf={movieId}
          className="w-auto -mx-4 sm:-mx-6 lg:mx-auto lg:w-full lg:max-w-[1680px] pl-4 sm:pl-6 lg:pl-6 xl:pl-8 pr-0 relative z-10 pt-4 pb-4 [&>div]:mb-0"
        />
      )}

      {/* First Actor Movies Section */}
      {cast.length > 0 && (
        <div className={`w-auto -mx-4 sm:-mx-6 lg:mx-auto lg:w-full lg:max-w-[1680px] pl-4 sm:pl-6 lg:pl-6 xl:pl-8 pr-0 relative z-10 pt-4 pb-4`}>
          <ActorMovies actor={cast[0]} excludeContentId={movieId} dedupeAgainstRelatedOf={isRelatedMoviesEnabled ? movieId : undefined} />
        </div>
      )}

      {/* Second Actor Movies Section */}
      {cast.length > 1 && (
        <div className={`w-auto -mx-4 sm:-mx-6 lg:mx-auto lg:w-full lg:max-w-[1680px] pl-4 sm:pl-6 lg:pl-6 xl:pl-8 pr-0 relative z-10 pt-4 pb-4`}>
          <ActorMovies actor={cast[1]} excludeContentId={movieId} dedupeAgainstRelatedOf={isRelatedMoviesEnabled ? movieId : undefined} />
        </div>
      )}

      {/* Featured In Lists Section */}
      {movieId && (
        <div className="w-auto -mx-4 sm:-mx-6 lg:mx-auto lg:w-full lg:max-w-[1680px] pl-4 sm:pl-6 lg:pl-6 xl:pl-8 pr-0 relative z-10 pt-4 pb-8">
          <FeaturedInLists tmdbId={movieId} mediaType="movie" />
        </div>
      )}

    </MovieDetailsContainer>


    {/* Trailer Modal */}
    <TrailerModal
      isOpen={showTrailerModal}
      onClose={() => setShowTrailerModal(false)}
      contentId={movieId?.toString() || ''}
      contentTitle={enrichedMovie?.title || movieDetails?.title || ''}
      contentType="movie"
      clearLogo={enrichedMovie?.clearLogo || movieDetails?.clearLogo}
    />

    {/* Plex Player Modal - for in-app streaming */}
    {plexRatingKey && (
      <PlexPlayerModal
        isOpen={isPlayerOpen}
        onClose={() => setIsPlayerOpen(false)}
        ratingKey={plexRatingKey}
        title={enrichedMovie?.title || movieDetails?.title || ''}
        year={enrichedMovie?.release_date ? new Date(enrichedMovie.release_date).getFullYear() : undefined}
        clearLogo={enrichedMovie?.clearLogo || movieDetails?.clearLogo || undefined}
      />
    )}
    </>
    </div>
  );
};