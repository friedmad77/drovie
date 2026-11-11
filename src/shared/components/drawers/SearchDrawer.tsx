import React, { useState, useEffect, useCallback, useRef, useMemo, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { X, ChevronLeft } from '../ui/icons';
import { useUI } from '../../contexts/UIContext';
import { useBreadcrumbs } from '../../contexts/BreadcrumbContext';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';
import { useDetailsDrawer, createEntryId, DrawerNavigationEntry } from '../../contexts/DetailsDrawerContext';
import { MovieSearchContainer, ExposedSearchState } from '../../../features/search/components/MovieSearchContainer';
import { CompactHeaderSearch } from '../../../features/search/components/CompactHeaderSearch';
import { MobileMovieCard } from '../ui/MobileMovieCard';
import { TVShowCard } from '../../../features/tv-shows/components/TVShowCard';
import { PersonSearchCard } from '../../../features/search/components/PersonSearchCard';
import { PlexPlayerModal } from '../../../features/streaming/components/PlexPlayerModal';
import { DrawerNavigationStack } from './DrawerNavigationStack';
import { useRequests } from '../../contexts/RequestContext';
import { Movie, TVShow, PersonSearchResult } from '../../types';

type SearchDrawerMode = 'search' | 'details';

interface SearchResultsData {
  movies: Movie[];
  tvShows: TVShow[];
  people: PersonSearchResult[];
  loading: boolean;
  error: string | null;
  loadingMore: boolean;
  totalResults: number;
  hasSearched: boolean;
  searchQuery?: string;
  searchField: 'movie' | 'person' | 'company' | 'tv';
  handleCardClick: (movie: Movie) => void;
  handleTVShowClick: (tvShow: TVShow) => void;
  handlePersonClick: (person: PersonSearchResult) => void;
}

export const SearchDrawer: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, modals: { closeSearchDrawer } } = useUI();
  const { requests, addRequestWithAvailability, deleteRequest } = useRequests();
  const { modals: { openProcessingModal, updateProcessingModal } } = useUI();
  const { addBreadcrumb } = useBreadcrumbs();

  const [isDrawerAnimating, setIsDrawerAnimating] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResultsData | null>(null);
  const [exposedSearchState, setExposedSearchState] = useState<ExposedSearchState | null>(null);
  const [playerTVShow, setPlayerTVShow] = useState<TVShow | null>(null);
  const clearSearchRef = useRef<() => void>(() => {});
  const focusSearchRef = useRef<() => void>(() => {});
  const compactInputRef = useRef<HTMLInputElement>(null);
  const drawerPanelRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const detailsScrollRef = useRef<HTMLDivElement>(null);

  // Mode switching for inline details display
  const [mode, setMode] = useState<SearchDrawerMode>('search');
  const [, setIsModeSwitching] = useState(false);
  const hasDetailsModeHistoryRef = useRef(false);
  const { isDesktop } = useViewportDetection();
  // Use JavaScript-measured safe area to avoid iOS PWA env() bugs
  const { bottomHeightStyle } = useSafeAreaInsets();
  const {
    state: detailsState,
    openDrawer: openDetailsInContext,
    navigateForward,
    navigateBack,
    closeDrawer: closeDetailsContext,
    isAtRoot: isDetailsAtRoot,
    currentEntry,
  } = useDetailsDrawer();

  // Title banner scroll state for details mode
  const [detailsTitleBannerOpacity, setDetailsTitleBannerOpacity] = useState(0);

  // Pull-down-to-close gesture state (mobile/touch)
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef(0);
  const lastMoveYRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  const drawerHeightRef = useRef<number>(0);

  const isOpen = state.modals.searchDrawer.isOpen;

  // Track scroll position for position:fixed scroll lock technique
  const scrollYRef = useRef(0);
  const wasOpenRef = useRef(false);

  const isIOS = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    // iPadOS reports as MacIntel with touch points.
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }, []);

  const isTouchDevice = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }, []);

  const tryFocusSearch = useCallback(() => {
    // Focus the compact header search input (preferred) or fallback to MovieSearchContainer's input
    if (compactInputRef.current) {
      compactInputRef.current.focus({ preventScroll: true });
    } else {
      focusSearchRef.current?.();
    }
  }, []);

  // Handle drawer open animation and check if we should clear results
  useEffect(() => {
    if (isOpen) {
      // Capture height for drag-close animation.
      // Use RAF so layout is settled after portal mount.
      requestAnimationFrame(() => {
        const h = drawerPanelRef.current?.getBoundingClientRect().height;
        drawerHeightRef.current = h || window.innerHeight;
      });

      // Check if we should clear search results (set by close button on details pages)
      const shouldClear = sessionStorage.getItem('clear-search-drawer');
      if (shouldClear === 'true') {
        sessionStorage.removeItem('clear-search-drawer');
        setSearchResults(null);
        // Clear the search input via ref
        if (clearSearchRef.current) {
          clearSearchRef.current();
        }
      }

      // Trigger animation after mount (non-iOS). On iOS, we flip visible immediately
      // so focus can happen as part of the same user gesture that opened the drawer.
      if (!isIOS) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setIsDrawerAnimating(true);
          });
        });
      }
    }
  }, [isIOS, isOpen]);

  // iOS Safari: focus must be extremely "close" to the user tap.
  // We also skip the initial slide animation to make the input visible immediately.
  useLayoutEffect(() => {
    if (!isOpen || !isIOS) return;
    setIsDrawerAnimating(true);
    tryFocusSearch();
  }, [isIOS, isOpen, tryFocusSearch]);

  // Handle drawer close with animation
  const handleClose = useCallback(() => {
    setIsDrawerAnimating(false);
    // Wait for animation to complete before closing
    // Scroll lock cleanup happens in useLayoutEffect when isOpen changes
    setTimeout(() => {
      // Clear search state so drawer is fresh when reopened
      setSearchResults(null);
      clearSearchRef.current?.();
      // Also clear sessionStorage directly - the component may unmount before its
      // state persistence effect can save the cleared state
      try {
        sessionStorage.removeItem('movie-search-state');
        sessionStorage.removeItem('movie-search-type');
      } catch {
        // Ignore sessionStorage errors
      }
      // Reset to search mode if in details mode
      if (mode === 'details') {
        // Save origin path before closing context (which clears it)
        const originPath = detailsState.originPath || '/';
        closeDetailsContext();
        hasDetailsModeHistoryRef.current = false;
        setMode('search');
        setDetailsTitleBannerOpacity(0);
        // Navigate back to the original page (homepage), not the current movie URL
        navigate(originPath, { replace: true });
      }
      closeSearchDrawer();
    }, 300);
  }, [closeSearchDrawer, mode, closeDetailsContext, navigate, detailsState.originPath]);

  const getBackdropOpacity = () => {
    if (!isDrawerAnimating) return 0;
    if (!isDragging) return 1;
    const h = drawerHeightRef.current || window.innerHeight;
    const progress = Math.min(dragOffsetY / (h * 0.9), 1);
    return 1 - progress;
  };

  const getPanelTranslateY = () => {
    if (!isDrawerAnimating) {
      // slide fully off-screen when closed
      return drawerHeightRef.current || window.innerHeight;
    }
    return Math.max(0, dragOffsetY);
  };

  const shouldStartDrag = (target: EventTarget | null) => {
    if (!isTouchDevice) return false;
    // Allow dragging from header area always.
    const el = target as HTMLElement | null;
    const startedOnHandle = Boolean(el?.closest?.('[data-search-drawer-handle="true"]'));
    if (startedOnHandle) return true;

    // Also allow dragging from the scroll area if it's already scrolled to the top.
    const scroller = scrollContainerRef.current;
    if (!scroller || !el) return false;
    const startedInScrollArea = scroller.contains(el);
    if (!startedInScrollArea) return false;
    return scroller.scrollTop <= 0;
  };

  const onPointerDownPanel = useCallback((e: React.PointerEvent) => {
    if (!isDrawerAnimating) return;
    if (e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;

    // Prevent browser from interpreting this as a scroll gesture
    e.preventDefault();
    // Capture pointer so we keep receiving move events.
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffsetY(0);
    dragStartYRef.current = e.clientY;
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isDrawerAnimating]);

  const onPointerMovePanel = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;
    e.preventDefault();

    const delta = e.clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : 0);
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isDragging]);

  const endDrag = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;

    const h = drawerHeightRef.current || window.innerHeight;
    const totalDelta = Math.max(0, dragOffsetY);

    // Basic velocity estimate (downward pixels/ms)
    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTimeRef.current);
    const dy = e.clientY - lastMoveYRef.current;
    const velocity = Math.max(0, dy / dt);

    const shouldClose = totalDelta > Math.min(160, h * 0.25) || velocity > 0.8;
    setIsDragging(false);
    setDragOffsetY(0);

    if (shouldClose) {
      handleClose();
    }
  }, [dragOffsetY, handleClose, isDragging]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleClose();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, handleClose]);

  // Track scroll position for restoration (no body style modifications to avoid iOS viewport issues)
  useLayoutEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      scrollYRef.current = window.scrollY;
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      // Restore scroll position after drawer closes
      window.scrollTo(0, scrollYRef.current);
    }
  }, [isOpen]);

  // Prevent background scroll via wheel events only
  // Touch events are not blocked - the backdrop prevents background interaction
  // and blocking touchmove interferes with the drag-to-close gesture
  useEffect(() => {
    if (!isOpen) return;

    const preventWheelScroll = (e: WheelEvent) => {
      const target = e.target as HTMLElement;

      // Allow scrolling inside the drawer's scroll containers
      const scrollContainer = scrollContainerRef.current;
      const detailsScroll = detailsScrollRef.current;
      if (scrollContainer?.contains(target) || detailsScroll?.contains(target)) {
        return;
      }

      // Prevent wheel scroll on backdrop and other areas
      e.preventDefault();
    };

    document.addEventListener('wheel', preventWheelScroll, { passive: false });

    return () => {
      document.removeEventListener('wheel', preventWheelScroll);
    };
  }, [isOpen]);

  // Detect iOS standalone mode (PWA launched from home screen)
  // On iOS PWA, pushState can trigger Safari UI to appear, so we skip it
  const isIOSStandalone = typeof window !== 'undefined' &&
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

  // Browser back button handling for details mode
  // When we switch to details mode, push a history entry so back button works
  // Skip on iOS standalone mode as pushState triggers Safari UI to appear
  useEffect(() => {
    if (mode === 'details' && !hasDetailsModeHistoryRef.current && !isIOSStandalone) {
      // Use window.location.pathname (full path) instead of React Router's location.pathname
      // because pushState expects the full URL path, not the basename-relative path
      window.history.pushState(
        { searchDrawerDetails: true, stackIndex: detailsState.currentIndex },
        '',
        window.location.pathname
      );
      hasDetailsModeHistoryRef.current = true;
    }
  }, [mode, detailsState.currentIndex, isIOSStandalone]);

  // Listen for popstate events when in details mode
  // Skip on iOS standalone mode since we don't push history entries there
  useEffect(() => {
    if (mode !== 'details' || !isOpen || isIOSStandalone) return;

    const handlePopState = () => {
      if (hasDetailsModeHistoryRef.current) {
        // Handle back in details mode
        if (!isDetailsAtRoot) {
          // Navigate back in details stack
          navigateBack();
          // Push a new entry to maintain the back button behavior
          // Use window.location.pathname for full path (pushState doesn't use React Router basename)
          window.history.pushState(
            { searchDrawerDetails: true, stackIndex: detailsState.currentIndex - 1 },
            '',
            window.location.pathname
          );
        } else {
          // At root of details - go back to search mode
          // Save origin path before closing context (which clears it)
          const originPath = detailsState.originPath || '/';
          hasDetailsModeHistoryRef.current = false;
          closeDetailsContext();
          setIsModeSwitching(true);
          setDetailsTitleBannerOpacity(0);
          requestAnimationFrame(() => {
            setMode('search');
            // Navigate back to the original page (homepage), not the current movie URL
            navigate(originPath, { replace: true });
            setTimeout(() => setIsModeSwitching(false), 300);
          });
        }
      }
    };

    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [mode, isOpen, isDetailsAtRoot, navigateBack, closeDetailsContext, navigate, detailsState.originPath, detailsState.currentIndex, isIOSStandalone]);

  // Clean up history entry when mode changes back to search
  useEffect(() => {
    if (mode === 'search' && hasDetailsModeHistoryRef.current) {
      hasDetailsModeHistoryRef.current = false;
    }
  }, [mode]);

  // Handle search results
  const handleSearchResults = useCallback((results: SearchResultsData) => {
    setSearchResults(results);
  }, []);

  // Handle movie click - on mobile/tablet show inline, on desktop navigate
  const handleMovieClick = useCallback((movie: Movie) => {
    // Blur active element to dismiss iOS keyboard
    (document.activeElement as HTMLElement)?.blur?.();

    if (!isDesktop) {
      // Mobile/tablet: Show details inline with slide animation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('movie', movie.id),
        type: 'movie',
        contentId: movie.id,
        data: movie,
        title: movie.title,
      };

      if (mode === 'details' && detailsState.isOpen) {
        // Already in details mode - navigate forward
        navigateForward(entry);
      } else {
        // Switch from search to details mode
        openDetailsInContext(entry, location.pathname, true);
        setIsModeSwitching(true);
        requestAnimationFrame(() => {
          setMode('details');
          setTimeout(() => setIsModeSwitching(false), 300);
        });
      }

      // Update URL (skip on iOS standalone to avoid Safari UI appearing)
      if (!isIOSStandalone) {
        navigate(`/movie/${movie.id}`, { replace: true });
      }
    } else {
      // Desktop: Close drawer and navigate to full page
      const originPath = location.pathname;

      addBreadcrumb({
        id: 'search-drawer',
        name: 'Search',
        path: 'search-drawer'
      });

      handleClose();
      setTimeout(() => {
        navigate(`/movie/${movie.id}`, {
          state: {
            movie,
            from: originPath,
            context: 'search' as const
          }
        });
      }, 300);
    }
  }, [isDesktop, mode, detailsState.isOpen, navigateForward, openDetailsInContext, location.pathname, navigate, addBreadcrumb, handleClose]);

  // Handle TV show click - on mobile/tablet show inline, on desktop navigate
  const handleTVShowClick = useCallback((tvShow: TVShow) => {
    // Blur active element to dismiss iOS keyboard
    (document.activeElement as HTMLElement)?.blur?.();

    if (!isDesktop) {
      // Mobile/tablet: Show details inline with slide animation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('tvshow', tvShow.id),
        type: 'tvshow',
        contentId: tvShow.id,
        data: tvShow,
        title: tvShow.name,
      };

      if (mode === 'details' && detailsState.isOpen) {
        // Already in details mode - navigate forward
        navigateForward(entry);
      } else {
        // Switch from search to details mode
        openDetailsInContext(entry, location.pathname, true);
        setIsModeSwitching(true);
        requestAnimationFrame(() => {
          setMode('details');
          setTimeout(() => setIsModeSwitching(false), 300);
        });
      }

      // Update URL (skip on iOS standalone to avoid Safari UI appearing)
      if (!isIOSStandalone) {
        navigate(`/tv/${tvShow.id}`, { replace: true });
      }
    } else {
      // Desktop: Close drawer and navigate to full page
      const originPath = location.pathname;

      addBreadcrumb({
        id: 'search-drawer',
        name: 'Search',
        path: 'search-drawer'
      });

      handleClose();
      setTimeout(() => {
        navigate(`/tv/${tvShow.id}`, {
          state: {
            tvShow,
            from: originPath,
            context: 'search' as const
          }
        });
      }, 300);
    }
  }, [isDesktop, mode, detailsState.isOpen, navigateForward, openDetailsInContext, location.pathname, navigate, addBreadcrumb, handleClose]);

  // Handle person click - on mobile/tablet show inline, on desktop navigate
  const handlePersonClick = useCallback((person: PersonSearchResult) => {
    // Blur active element to dismiss iOS keyboard
    (document.activeElement as HTMLElement)?.blur?.();

    // Generate slug for URL
    const slug = person.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    if (!isDesktop) {
      // Mobile/tablet: Show details inline with slide animation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('person', person.id),
        type: 'person',
        contentId: person.id,
        data: person,
        title: person.name,
      };

      if (mode === 'details' && detailsState.isOpen) {
        // Already in details mode - navigate forward
        navigateForward(entry);
      } else {
        // Switch from search to details mode
        openDetailsInContext(entry, location.pathname, true);
        setIsModeSwitching(true);
        requestAnimationFrame(() => {
          setMode('details');
          setTimeout(() => setIsModeSwitching(false), 300);
        });
      }

      // Update URL (skip on iOS standalone to avoid Safari UI appearing)
      if (!isIOSStandalone) {
        navigate(`/person/${person.id}/${slug}`, { replace: true });
      }
    } else {
      // Desktop: Close drawer and navigate to full page
      const originPath = location.pathname;

      addBreadcrumb({
        id: 'search-drawer',
        name: 'Search',
        path: 'search-drawer'
      });

      handleClose();
      setTimeout(() => {
        navigate(`/person/${person.id}/${slug}`, {
          state: {
            person,
            from: originPath,
            context: 'search' as const
          }
        });
      }, 300);
    }
  }, [isDesktop, mode, detailsState.isOpen, navigateForward, openDetailsInContext, location.pathname, navigate, addBreadcrumb, handleClose, isIOSStandalone]);

  // Handle back from details to search
  const handleDetailsBack = useCallback(() => {
    if (isDetailsAtRoot) {
      // At root of details - go back to search mode
      closeDetailsContext();
      setIsModeSwitching(true);
      setDetailsTitleBannerOpacity(0);
      requestAnimationFrame(() => {
        setMode('search');
        // Restore URL to original path
        navigate(location.pathname, { replace: true });
        setTimeout(() => setIsModeSwitching(false), 300);
      });
    } else {
      // Navigate back in details stack
      navigateBack();
    }
  }, [isDetailsAtRoot, closeDetailsContext, navigateBack, navigate, location.pathname]);

  // Handle request movie
  const handleRequestMovie = useCallback(async (movie: Movie) => {
    openProcessingModal(
      movie.title,
      movie.poster_path && movie.poster_path !== 'undefined' ? movie.poster_path : undefined
    );
    updateProcessingModal({
      steps: [
        { id: 'create', label: 'Creating request...', status: 'pending' },
        { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
      ],
      torrentAvailability: undefined,
      isComplete: false
    });

    try {
      await addRequestWithAvailability(
        movie,
        undefined,
        (step: string, data?: unknown) => {
          if (step === 'creating') {
            updateProcessingModal({
              steps: [
                { id: 'create', label: 'Creating request...', status: 'processing' },
                { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
              ]
            });
          } else if (step === 'checking-availability') {
            updateProcessingModal({
              steps: [
                { id: 'create', label: 'Creating request...', status: 'completed' },
                { id: 'availability', label: 'Checking torrent availability...', status: 'processing' }
              ]
            });
          } else if (step === 'completed') {
            const result = data as { count?: number; healthScore?: number; bestQuality?: string | null; bestSeeders?: number };
            const torrentResult = result ? {
              count: result.count || 0,
              healthScore: result.healthScore || 0,
              bestQuality: result.bestQuality || null,
              bestSeeders: result.bestSeeders || 0
            } : undefined;

            updateProcessingModal({
              steps: [
                { id: 'create', label: 'Creating request...', status: 'completed' },
                { id: 'availability', label: 'Checking torrent availability...', status: 'completed' }
              ],
              torrentAvailability: torrentResult,
              isComplete: true
            });
          }
        }
      );
    } catch (error) {
      console.error('Failed to request movie:', error);
      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating request...', status: 'error', errorMessage: 'Request failed' },
          { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
        ],
        isComplete: true
      });
    }
  }, [addRequestWithAvailability, openProcessingModal, updateProcessingModal]);

  // Handle cancel request
  const handleCancelRequest = useCallback(async (movie: Movie) => {
    try {
      const movieRequest = requests.find(request =>
        request.movie.id === movie.id && request.status !== 'rejected'
      );
      if (movieRequest) {
        await deleteRequest(movieRequest.id);
      }
    } catch (error) {
      console.error('Failed to cancel request:', error);
    }
  }, [deleteRequest, requests]);

  const handlePlayClick = useCallback((tvShow: TVShow) => {
    if (tvShow.plexRatingKey) {
      setPlayerTVShow(tvShow);
    }
  }, []);

  const handlePlayerClose = useCallback(() => {
    setPlayerTVShow(null);
  }, []);

  // Sort movies based on MovieSearchContainer's exposed sort state
  const sortedMovies = useMemo(() => {
    if (!searchResults?.movies) return [];
    const movies = [...searchResults.movies];
    const sortBy = exposedSearchState?.sortBy || 'popularity';
    const sortOrder = exposedSearchState?.sortOrder || 'desc';
    const dir = sortOrder === 'asc' ? 1 : -1;

    return movies.sort((a, b) => {
      switch (sortBy) {
        case 'popularity':
          return dir * ((a.popularity || 0) - (b.popularity || 0));
        case 'vote_average':
          return dir * ((a.vote_average || 0) - (b.vote_average || 0));
        case 'release_date': {
          const dateA = a.release_date ? new Date(a.release_date).getTime() : 0;
          const dateB = b.release_date ? new Date(b.release_date).getTime() : 0;
          return dir * (dateA - dateB);
        }
        case 'rotten_tomatoes':
          return dir * ((a.rotten_tomatoes?.critics_score ?? -1) - (b.rotten_tomatoes?.critics_score ?? -1));
        case 'title':
          return dir * (a.title || '').localeCompare(b.title || '');
        default:
          return 0;
      }
    });
  }, [searchResults?.movies, exposedSearchState?.sortBy, exposedSearchState?.sortOrder]);

  // Sort TV shows based on MovieSearchContainer's exposed sort state
  const sortedTVShows = useMemo(() => {
    if (!searchResults?.tvShows) return [];
    const shows = [...searchResults.tvShows];
    const sortBy = exposedSearchState?.sortBy || 'popularity';
    const sortOrder = exposedSearchState?.sortOrder || 'desc';
    const dir = sortOrder === 'asc' ? 1 : -1;

    return shows.sort((a, b) => {
      switch (sortBy) {
        case 'popularity':
          return dir * ((a.popularity || 0) - (b.popularity || 0));
        case 'vote_average':
          return dir * ((a.vote_average || 0) - (b.vote_average || 0));
        case 'release_date': {
          const dateA = a.first_air_date ? new Date(a.first_air_date).getTime() : 0;
          const dateB = b.first_air_date ? new Date(b.first_air_date).getTime() : 0;
          return dir * (dateA - dateB);
        }
        case 'title':
          return dir * (a.name || '').localeCompare(b.name || '');
        default:
          return 0;
      }
    });
  }, [searchResults?.tvShows, exposedSearchState?.sortBy, exposedSearchState?.sortOrder]);

  if (!isOpen) {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-[400]">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm transition-opacity duration-300"
        style={{ opacity: getBackdropOpacity() }}
        onClick={handleClose}
      />

      {/* Drawer - slides up from bottom with gap at top */}
      <div
        ref={drawerPanelRef}
        onTransitionEnd={(e) => {
          // Focus after the open animation finishes (desktop + non-iOS).
          if (!isIOS && isOpen && isDrawerAnimating && e.propertyName === 'transform') {
            tryFocusSearch();
          }
        }}
        onPointerDown={onPointerDownPanel}
        onPointerMove={onPointerMovePanel}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        style={{
          transform: `translateY(${getPanelTranslateY()}px)`,
          // While dragging, prevent the browser from interpreting the gesture as scroll.
          touchAction: isDragging ? 'none' : 'pan-y',
          top: 'env(safe-area-inset-top)'
        }}
        className={`fixed inset-x-0 bottom-0 z-10 bg-black/40 backdrop-blur-xl border-t border-white/20 flex flex-col transform transition-transform ease-out rounded-t-2xl overflow-hidden ${
          isDragging ? 'duration-0' : 'duration-300'
        }`}
      >
        {/* Header - Search mode has static header, Details mode has scroll-based title banner */}
        {mode === 'search' ? (
          /* Search mode: Static header */
          <div
            className="relative"
            data-search-drawer-handle="true"
            style={{ touchAction: 'none' }}
          >
            {/* Drag handle indicator */}
            <div className="flex justify-center pt-2 pb-1">
              <div className="w-10 h-1 bg-white/40 rounded-full" />
            </div>
            <div className="flex items-center justify-center px-4 pb-3">
              <h2 className="text-lg font-semibold text-white truncate text-center">
                Search
              </h2>
            </div>
            {/* Close button - vertically centered across entire header */}
            <button
              onClick={handleClose}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-gray-400 hover:text-white transition-colors rounded-full hover:bg-plex-gray"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        ) : (
          /* Details mode: Scroll-based title banner (matches DetailsDrawer) */
          <div
            className="absolute top-0 left-0 right-0 z-50 rounded-t-2xl cursor-grab active:cursor-grabbing"
            data-search-drawer-handle="true"
            style={{
              // Prevent browser scroll gesture interpretation on this handle
              touchAction: 'none',
              // Banner background fades in: 0% → 60%
              backgroundColor: `rgba(0, 0, 0, ${0.6 * detailsTitleBannerOpacity})`,
              backdropFilter: `blur(${24 * detailsTitleBannerOpacity}px)`,
              WebkitBackdropFilter: `blur(${24 * detailsTitleBannerOpacity}px)`,
              borderBottom: detailsTitleBannerOpacity > 0.1 ? `1px solid rgba(255, 255, 255, ${0.1 * detailsTitleBannerOpacity})` : 'none',
            }}
          >
            {/* Drag handle indicator */}
            <div className="flex justify-center pt-2 pb-1">
              <div className="w-10 h-1 bg-white/40 rounded-full" />
            </div>

            {/* Navigation row - always present, vertically centered */}
            <div className="flex items-center justify-between px-4 pb-3">
              {/* Back Button */}
              <button
                onClick={handleDetailsBack}
                className="icon-button"
                style={{
                  // Button background fades OUT: 60% → 0% (inverse of banner)
                  backgroundColor: `rgba(0, 0, 0, ${0.6 * (1 - detailsTitleBannerOpacity)})`,
                  backdropFilter: `blur(${12 * (1 - detailsTitleBannerOpacity)}px)`,
                  WebkitBackdropFilter: `blur(${12 * (1 - detailsTitleBannerOpacity)}px)`,
                }}
                aria-label="Go back"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>

              {/* Title - fades in and slides up with banner */}
              <h2
                className="flex-1 text-white font-semibold text-base text-center truncate px-2"
                style={{
                  opacity: detailsTitleBannerOpacity,
                  transform: `translateY(${8 * (1 - detailsTitleBannerOpacity)}px)`,
                }}
              >
                {currentEntry?.title || ''}
              </h2>

              {/* Close Button */}
              <button
                onClick={handleClose}
                className="icon-button"
                style={{
                  // Button background fades OUT: 60% → 0% (inverse of banner)
                  backgroundColor: `rgba(0, 0, 0, ${0.6 * (1 - detailsTitleBannerOpacity)})`,
                  backdropFilter: `blur(${12 * (1 - detailsTitleBannerOpacity)}px)`,
                  WebkitBackdropFilter: `blur(${12 * (1 - detailsTitleBannerOpacity)}px)`,
                }}
                aria-label="Close drawer"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
          </div>
        )}

        {/* Content container with mode switching - use absolute positioning for iOS compatibility */}
        {/* In search mode, content starts below header (52px). In details mode, content fills drawer and title banner floats on top */}
        <div className={`absolute left-0 right-0 bottom-0 overflow-hidden ${mode === 'search' ? 'top-[52px]' : 'top-0'}`}>
          {/* Search content - slides left when switching to details */}
          <div
            className={`absolute inset-0 flex flex-col transition-transform duration-300 ease-out ${
              mode === 'details' ? '-translate-x-full' : 'translate-x-0'
            }`}
          >
            {/* Hidden MovieSearchContainer - runs search logic/hooks only */}
            <div className="hidden">
              <MovieSearchContainer
                renderSearchOnly={true}
                hideFilters={true}
                onSearchResults={handleSearchResults}
                onClearSearchRef={clearSearchRef}
                onFocusSearchRef={focusSearchRef}
                onSearchStateExpose={setExposedSearchState}
              />
            </div>

            {/* Compact search controls */}
            {exposedSearchState && (
              <div className="px-4 pt-3 pb-2">
                <CompactHeaderSearch
                  state={exposedSearchState}
                  inputRef={compactInputRef}
                  hideSortAndFilters
                  useDrawerForMore
                />
              </div>
            )}

            {/* Search Results */}
            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-y-auto px-4 py-4"
              style={{
                // iOS Safari: Enable momentum scrolling
                WebkitOverflowScrolling: 'touch',
              }}
            >
              {searchResults?.loading && (
                <div className="flex items-center justify-center py-12">
                  <div className="text-center">
                    <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-plex-orange mx-auto mb-3"></div>
                    <p className="text-gray-400 text-sm">Searching...</p>
                  </div>
                </div>
              )}

              {searchResults?.error && !searchResults.loading && (
                <div className="text-center py-8">
                  <div className="bg-red-900/50 border border-red-600 rounded-lg p-4">
                    <p className="text-red-300 font-medium">Search Error</p>
                    <p className="text-red-200 text-sm mt-1">{searchResults.error}</p>
                  </div>
                </div>
              )}

              {!searchResults?.loading && !searchResults?.error && searchResults?.hasSearched &&
               searchResults.movies.length === 0 && searchResults.tvShows.length === 0 && searchResults.people.length === 0 && (
                <div className="text-center py-12">
                  <p className="text-gray-300">No results found</p>
                  <p className="text-gray-400 text-sm mt-1">Try a different search term</p>
                </div>
              )}

              {/* Movie Results */}
              {!searchResults?.loading && !searchResults?.error && searchResults && sortedMovies.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center space-x-2">
                    <h3 className="text-sm font-medium text-gray-400 uppercase tracking-wider">Movies</h3>
                    <span className="text-xs text-gray-500">{sortedMovies.length}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {sortedMovies.map((movie) => (
                      <MobileMovieCard
                        key={movie.id}
                        movie={movie}
                        onClick={() => handleMovieClick(movie)}
                        onRequestMovie={() => handleRequestMovie(movie)}
                        onCancelRequest={() => handleCancelRequest(movie)}
                        hideRequestButton={true}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* TV Show Results */}
              {!searchResults?.loading && !searchResults?.error && searchResults && sortedTVShows.length > 0 && (
                <div className={`space-y-3 ${sortedMovies.length > 0 ? 'mt-6' : ''}`}>
                  <div className="flex items-center space-x-2">
                    <h3 className="text-sm font-medium text-gray-400 uppercase tracking-wider">TV Shows</h3>
                    <span className="text-xs text-gray-500">{sortedTVShows.length}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {sortedTVShows.map((tvShow) => (
                      <TVShowCard
                        key={tvShow.id}
                        tvShow={tvShow}
                        onClick={() => handleTVShowClick(tvShow)}
                        showStatusBadgeOnPoster={true}
                        hideCardActionsMenu={true}
                        showPlayButton={true}
                        onPlayClick={handlePlayClick}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* People Results */}
              {!searchResults?.loading && !searchResults?.error && searchResults && searchResults.people.length > 0 && (
                <div className={`space-y-3 ${sortedMovies.length > 0 || sortedTVShows.length > 0 ? 'mt-6' : ''}`}>
                  <div className="flex items-center space-x-2">
                    <h3 className="text-sm font-medium text-gray-400 uppercase tracking-wider">People</h3>
                    <span className="text-xs text-gray-500">{searchResults.people.length}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {searchResults.people.map((person) => (
                      <PersonSearchCard
                        key={person.id}
                        person={person}
                        onClick={() => handlePersonClick(person)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Initial state - no search yet */}
              {!searchResults?.hasSearched && !searchResults?.loading && (
                <div className="text-center py-12">
                  <p className="text-gray-400">Search for movies, TV shows, and people</p>
                  <p className="text-gray-500 text-sm mt-1">Type in the search box above to find content</p>
                </div>
              )}
            </div>
          </div>

          {/* Details content - slides in from right */}
          <div
            className={`absolute inset-0 transition-transform duration-300 ease-out ${
              mode === 'details' ? 'translate-x-0' : 'translate-x-full'
            }`}
          >
            {mode === 'details' && detailsState.isOpen && (
              <DrawerNavigationStack
                scrollContainerRef={detailsScrollRef}
                onScrollChange={(scrollTop) => {
                  // Calculate title banner opacity based on scroll (same as DetailsDrawer)
                  const threshold = 150;
                  const opacity = Math.min(1, Math.max(0, scrollTop / threshold));
                  setDetailsTitleBannerOpacity(opacity);
                }}
              />
            )}
          </div>
        </div>

        {/* Bottom safe area - only in search mode; details mode handled by DrawerNavigationStack */}
        {mode === 'search' && <div style={bottomHeightStyle} />}
      </div>

      {/* Plex Player Modal for TV Shows */}
      {playerTVShow && playerTVShow.plexRatingKey && (
        <PlexPlayerModal
          isOpen={true}
          onClose={handlePlayerClose}
          ratingKey={playerTVShow.plexRatingKey}
          title={playerTVShow.name}
          year={playerTVShow.first_air_date ? new Date(playerTVShow.first_air_date).getFullYear() : undefined}
        />
      )}

    </div>,
    document.body
  );
};

export default SearchDrawer;
