import React, { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useDetailsDrawer } from '../../contexts/DetailsDrawerContext';
import { DrawerNavigationStack } from './DrawerNavigationStack';
import { X, ChevronLeft } from '../ui/icons';

// Key for identifying drawer history entries
const DRAWER_HISTORY_STATE_KEY = 'detailsDrawerOpen';

/**
 * DetailsDrawer - Bottom sheet drawer for movie/TV details on mobile/tablet.
 *
 * Features:
 * - Covers ~85-90% of screen (visible home page edge behind)
 * - Pull-down gesture to close
 * - Backdrop tap to close
 * - Navigation stack with slide animations
 * - URL sync (updates URL as navigation happens)
 */
export const DetailsDrawer: React.FC = () => {
  const location = useLocation();
  const {
    state,
    closeDrawer,
    navigateBack,
    setAnimating,
    isAtRoot,
    currentEntry,
    canGoBack,
  } = useDetailsDrawer();

  const [isDrawerAnimating, setIsDrawerAnimating] = useState(false);

  // Track if we've pushed our history entry
  const hasHistoryEntryRef = useRef(false);

  // Pull-down-to-close gesture state
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef(0);
  const lastMoveYRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  const drawerHeightRef = useRef<number>(0);
  const drawerPanelRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Title banner scroll state
  const [titleBannerOpacity, setTitleBannerOpacity] = useState(0);

  // Subtitle state (e.g., "Filmography" for person details)
  const [headerSubtitle, setHeaderSubtitle] = useState<string | null>(null);

  // Clear subtitle when navigating to a different entry
  useEffect(() => {
    setHeaderSubtitle(null);
  }, [currentEntry?.id]);

  const isTouchDevice = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }, []);

  const { isOpen } = state;

  // Handle drawer open animation
  useEffect(() => {
    if (isOpen) {
      // Capture height for drag-close animation
      requestAnimationFrame(() => {
        const h = drawerPanelRef.current?.getBoundingClientRect().height;
        drawerHeightRef.current = h || window.innerHeight * 0.9;
      });

      // Trigger slide-up animation
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsDrawerAnimating(true);
        });
      });
    }
  }, [isOpen]);

  // Track if we need to call history.back() when drawer closes
  const needsHistoryBackRef = useRef(false);

  // Handle drawer close with animation
  const handleClose = useCallback(() => {
    setIsDrawerAnimating(false);
    // Wait for animation to complete before closing
    setTimeout(() => {
      // Mark that we need to go back in history (will happen in useEffect after scroll restoration)
      if (hasHistoryEntryRef.current) {
        needsHistoryBackRef.current = true;
        hasHistoryEntryRef.current = false;
      }
      closeDrawer();
    }, 300);
  }, [closeDrawer]);

  // Handle back navigation within drawer
  const handleBack = useCallback(() => {
    if (isAtRoot) {
      // At root - close drawer entirely
      handleClose();
    } else {
      // Navigate back in stack
      navigateBack();
      // Note: URL update happens in DrawerNavigationStack after animation
    }
  }, [isAtRoot, handleClose, navigateBack]);

  // Backdrop opacity calculation
  const getBackdropOpacity = () => {
    if (!isDrawerAnimating) return 0;
    if (!isDragging) return 1;
    const h = drawerHeightRef.current || window.innerHeight * 0.9;
    const progress = Math.min(dragOffsetY / (h * 0.4), 1);
    return 1 - progress;
  };

  // Panel transform calculation
  const getPanelTranslateY = () => {
    if (!isDrawerAnimating) {
      // Slide fully off-screen when closed
      return drawerHeightRef.current || window.innerHeight;
    }
    return Math.max(0, dragOffsetY);
  };

  // Determine if drag should start - ONLY from the handle
  // We don't allow drag from scroll area because it interferes with iOS scroll
  const shouldStartDrag = (target: EventTarget | null) => {
    if (!isTouchDevice) return false;
    const el = target as HTMLElement | null;

    // Only allow drag from handle area - not from scroll content
    const startedOnHandle = Boolean(el?.closest?.('[data-details-drawer-handle="true"]'));
    return startedOnHandle;
  };

  const onPointerDownPanel = useCallback((e: React.PointerEvent) => {
    if (!isDrawerAnimating) return;
    if (e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;

    // Prevent browser from interpreting this as a scroll gesture
    e.preventDefault();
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

    const h = drawerHeightRef.current || window.innerHeight * 0.9;
    const totalDelta = Math.max(0, dragOffsetY);

    // Velocity estimate (downward pixels/ms)
    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTimeRef.current);
    const dy = e.clientY - lastMoveYRef.current;
    const velocity = Math.max(0, dy / dt);

    // Close if dragged far enough or fast enough
    const shouldClose = totalDelta > Math.min(160, h * 0.4) || velocity > 0.8;
    setIsDragging(false);
    setDragOffsetY(0);

    if (shouldClose) {
      handleClose();
    }
  }, [dragOffsetY, handleClose, isDragging]);

  // Get saved scroll position from context (captured BEFORE render triggers)
  const { savedScrollY } = state;

  // Track scroll position to restore and previous isOpen state
  const scrollYRef = useRef(0);
  const wasOpenRef = useRef(false);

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
  // IMPORTANT: Skip entirely when opened from SearchDrawer - it handles its own scroll management
  useLayoutEffect(() => {
    if (state.isFromSearchDrawer) {
      return;
    }

    if (isOpen && !wasOpenRef.current) {
      scrollYRef.current = savedScrollY;
      wasOpenRef.current = true;
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      const scrollYToRestore = scrollYRef.current;
      const shouldGoBack = needsHistoryBackRef.current;
      needsHistoryBackRef.current = false;

      // Restore scroll position
      window.scrollTo(0, scrollYToRestore);

      // Handle history navigation AFTER scroll is restored
      if (shouldGoBack) {
        window.history.back();
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            window.scrollTo(0, scrollYToRestore);
          });
        });
      }
    }
  }, [isOpen, savedScrollY, state.isFromSearchDrawer]);

  // Prevent background scroll via wheel events only
  // Touch events are not blocked - the backdrop prevents background interaction
  // and blocking touchmove interferes with the drag-to-close gesture
  useEffect(() => {
    if (!isOpen || state.isFromSearchDrawer) return;

    const preventWheelScroll = (e: WheelEvent) => {
      const target = e.target as HTMLElement;

      // Allow scrolling inside the drawer's scroll container
      const scrollContainer = scrollContainerRef.current;
      if (scrollContainer?.contains(target)) {
        return;
      }

      // Prevent wheel scroll on backdrop and other areas
      e.preventDefault();
    };

    document.addEventListener('wheel', preventWheelScroll, { passive: false });

    return () => {
      document.removeEventListener('wheel', preventWheelScroll);
    };
  }, [isOpen, state.isFromSearchDrawer]);

  // Animation complete handler
  useEffect(() => {
    if (!isOpen && !isDrawerAnimating) {
      setAnimating(false);
    }
  }, [isOpen, isDrawerAnimating, setAnimating]);

  // Detect iOS standalone mode (PWA launched from home screen)
  // On iOS PWA, pushState can trigger Safari UI to appear, so we skip it
  const isIOSStandalone = typeof window !== 'undefined' &&
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

  // Browser back button handling
  // When the drawer opens, we push a history entry so the back button can interact with the drawer
  // Skip on iOS standalone mode as pushState triggers Safari UI to appear
  // Skip when opened from SearchDrawer - it handles its own history management
  useEffect(() => {
    if (state.isFromSearchDrawer) return;

    if (isOpen && !hasHistoryEntryRef.current && !isIOSStandalone) {
      // Push a history entry so we can intercept the back button
      // Use window.location.pathname for full path (pushState doesn't use React Router basename)
      window.history.pushState(
        { [DRAWER_HISTORY_STATE_KEY]: true, stackIndex: state.currentIndex },
        '',
        window.location.pathname
      );
      hasHistoryEntryRef.current = true;
    }
  }, [isOpen, state.currentIndex, isIOSStandalone, state.isFromSearchDrawer]);

  // Listen for popstate (browser back/forward) events
  // Skip on iOS standalone mode since we don't push history entries there
  // Skip when opened from SearchDrawer - it handles its own history management
  useEffect(() => {
    if (!isOpen || isIOSStandalone || state.isFromSearchDrawer) return;

    const handlePopState = () => {
      if (hasHistoryEntryRef.current) {
        // The user pressed back - handle it within the drawer
        if (canGoBack) {
          // Navigate back in the drawer stack
          navigateBack();
          // Push a new entry to replace the one we just consumed
          // Use window.location.pathname for full path (pushState doesn't use React Router basename)
          window.history.pushState(
            { [DRAWER_HISTORY_STATE_KEY]: true, stackIndex: state.currentIndex - 1 },
            '',
            window.location.pathname
          );
        } else {
          // At root - close the drawer (history already went back)
          hasHistoryEntryRef.current = false;
          setIsDrawerAnimating(false);
          setTimeout(() => {
            closeDrawer();
            // No navigation needed - URL is already at origin path
          }, 300);
        }
      }
    };

    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isOpen, canGoBack, navigateBack, closeDrawer, state.currentIndex, location.pathname, isIOSStandalone, state.isFromSearchDrawer]);

  // Clean up history entry when drawer closes
  useEffect(() => {
    if (!isOpen && hasHistoryEntryRef.current) {
      hasHistoryEntryRef.current = false;
    }
  }, [isOpen]);

  // Don't render if:
  // 1. Not open and not animating out
  // 2. Details are being shown inside SearchDrawer (isFromSearchDrawer = true)
  if (!isOpen && !isDrawerAnimating) {
    return null;
  }

  // When details are opened from SearchDrawer, they're shown inline there
  // The standalone DetailsDrawer should not render in that case
  if (state.isFromSearchDrawer) {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-[400]">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 transition-opacity duration-300"
        style={{ opacity: getBackdropOpacity() }}
        onClick={handleClose}
        aria-hidden="true"
      />

      {/* Drawer Panel */}
      <div
        ref={drawerPanelRef}
        onPointerDown={onPointerDownPanel}
        onPointerMove={onPointerMovePanel}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className={`
          absolute inset-x-0 bottom-0
          bg-plex-dark
          rounded-t-3xl overflow-hidden
          transform transition-transform ease-out
          ${isDragging ? 'duration-0' : 'duration-300'}
          flex flex-col
          shadow-2xl
          border-t border-white/20
        `}
        style={{
          top: 'env(safe-area-inset-top)',
          transform: `translateY(${getPanelTranslateY()}px)`,
          touchAction: isDragging ? 'none' : 'pan-y',
        }}
      >
        {/* Title Banner - Fades in on scroll, contains navigation buttons when visible */}
        {/* Also serves as drag handle for pull-down-to-close gesture */}
        <div
          className="absolute top-0 left-0 right-0 z-50 rounded-t-3xl cursor-grab active:cursor-grabbing"
          data-details-drawer-handle="true"
          style={{
            // Prevent browser scroll gesture interpretation on this handle
            touchAction: 'none',
            // Banner background fades in: 0% → 60%
            backgroundColor: `rgba(0, 0, 0, ${0.6 * titleBannerOpacity})`,
            backdropFilter: `blur(${24 * titleBannerOpacity}px)`,
            WebkitBackdropFilter: `blur(${24 * titleBannerOpacity}px)`,
            borderBottom: titleBannerOpacity > 0.1 ? `1px solid rgba(255, 255, 255, ${0.1 * titleBannerOpacity})` : 'none',
          }}
        >
          {/* Drag handle indicator */}
          <div className="flex justify-center pt-2 pb-1">
            <div className="w-10 h-1 bg-white/40 rounded-full" />
          </div>

          {/* Navigation row - always present, vertically centered */}
          <div className="flex items-center justify-between px-4 pb-3">
            {/* Left Button: Back arrow (deeper level) or empty spacer (root level) */}
            {canGoBack ? (
              <button
                onClick={handleBack}
                className="icon-button"
                style={{
                  // Button background fades OUT: 60% → 0% (inverse of banner)
                  backgroundColor: `rgba(0, 0, 0, ${0.6 * (1 - titleBannerOpacity)})`,
                  backdropFilter: `blur(${12 * (1 - titleBannerOpacity)}px)`,
                  WebkitBackdropFilter: `blur(${12 * (1 - titleBannerOpacity)}px)`,
                }}
                aria-label="Go back"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            ) : (
              <div className="w-10" />
            )}

            {/* Title - crossfade between plain title and title+subtitle */}
            <div
              className="flex-1 relative px-2 h-6 overflow-hidden"
              style={{
                opacity: titleBannerOpacity,
                transform: `translateY(${8 * (1 - titleBannerOpacity)}px)`,
              }}
            >
              {/* Plain title - fades out and slides up when subtitle appears */}
              <h2
                className="absolute inset-0 text-white font-semibold text-base text-center truncate flex items-center justify-center transition-all duration-300 ease-out"
                style={{
                  opacity: headerSubtitle ? 0 : 1,
                  transform: `translateY(${headerSubtitle ? -8 : 0}px)`,
                }}
              >
                {currentEntry?.title || ''}
              </h2>

              {/* Title with subtitle - fades in and slides up when subtitle appears */}
              <h2
                className="absolute inset-0 text-white font-semibold text-base text-center truncate flex items-center justify-center gap-2 transition-all duration-300 ease-out"
                style={{
                  opacity: headerSubtitle ? 1 : 0,
                  transform: `translateY(${headerSubtitle ? 0 : 8}px)`,
                }}
              >
                <span className="truncate">{currentEntry?.title || ''}</span>
                <span className="text-gray-400 font-normal whitespace-nowrap">
                  · {headerSubtitle}
                </span>
              </h2>
            </div>

            {/* Right Button: Close X (always) */}
            <button
              onClick={handleClose}
              className="icon-button"
              style={{
                // Button background fades OUT: 60% → 0% (inverse of banner)
                backgroundColor: `rgba(0, 0, 0, ${0.6 * (1 - titleBannerOpacity)})`,
                backdropFilter: `blur(${12 * (1 - titleBannerOpacity)}px)`,
                WebkitBackdropFilter: `blur(${12 * (1 - titleBannerOpacity)}px)`,
              }}
              aria-label="Close drawer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content - Full height, squareBackground goes to top */}
        <DrawerNavigationStack
          scrollContainerRef={scrollContainerRef}
          onScrollChange={(scrollTop) => {
            // Calculate title banner opacity based on scroll
            const threshold = 150; // Pixels to scroll before title is fully visible
            const opacity = Math.min(1, Math.max(0, scrollTop / threshold));
            setTitleBannerOpacity(opacity);
          }}
          onSubtitleChange={setHeaderSubtitle}
        />
      </div>
    </div>,
    document.body
  );
};

DetailsDrawer.displayName = 'DetailsDrawer';
