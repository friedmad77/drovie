import React, { useState, useEffect, useCallback, useRef, useMemo, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { X, ChevronLeft } from '../ui/icons';
import { useUI } from '../../contexts/UIContext';
import { useBreadcrumbs } from '../../contexts/BreadcrumbContext';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';
import { useDetailsDrawer, createEntryId, DrawerNavigationEntry } from '../../contexts/DetailsDrawerContext';
import { DrawerNavigationStack } from './DrawerNavigationStack';
import { Movie, TVShow, PersonSearchResult } from '../../types';
import { useUnifiedSearch, takeSearchHandoff } from '../../../features/search/unified/useUnifiedSearch';
import { UnifiedSearchInput } from '../../../features/search/unified/UnifiedSearchInput';
import { UnifiedSearchResults } from '../../../features/search/unified/UnifiedSearchResults';
import { personSlug } from '../../../features/search/unified/mapping';

type SearchDrawerMode = 'search' | 'details';

export const SearchDrawer: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, modals: { closeSearchDrawer } } = useUI();
  const { addBreadcrumb } = useBreadcrumbs();

  const [isDrawerAnimating, setIsDrawerAnimating] = useState(false);
  const search = useUnifiedSearch();
  const { setQuery: setSearchQuery, searchStudio, clear: clearSearch } = search;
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
    compactInputRef.current?.focus({ preventScroll: true });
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
        clearSearch();
      }

      // A detail page can open search on a name (director, creator) or on a
      // studio's movies.
      const handoff = takeSearchHandoff();
      if (handoff && 'studio' in handoff) searchStudio(handoff.studio);
      else if (handoff) setSearchQuery(handoff.query);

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
  }, [isIOS, isOpen, clearSearch, searchStudio, setSearchQuery]);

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
      clearSearch();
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
  }, [closeSearchDrawer, mode, closeDetailsContext, navigate, detailsState.originPath, clearSearch]);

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

    const slug = personSlug(person.name);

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
            <div className="px-4 pt-3 pb-2">
              <UnifiedSearchInput search={search} inputRef={compactInputRef} />
            </div>

            {/* Search Results */}
            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-y-auto py-3"
              style={{
                // iOS Safari: Enable momentum scrolling
                WebkitOverflowScrolling: 'touch',
              }}
            >
              <UnifiedSearchResults
                search={search}
                layout="list"
                gutterClass="px-4"
                onSelectMovie={handleMovieClick}
                onSelectShow={handleTVShowClick}
                onSelectPerson={handlePersonClick}
              />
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

    </div>,
    document.body
  );
};

export default SearchDrawer;
