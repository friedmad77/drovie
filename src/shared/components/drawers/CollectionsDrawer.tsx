import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { X, ChevronLeft } from '../ui/icons';
import { useUI } from '../../contexts/UIContext';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';
import { useDetailsDrawer, createEntryId, DrawerNavigationEntry } from '../../contexts/DetailsDrawerContext';
import { DrawerNavigationStack } from './DrawerNavigationStack';
import { BrowseListsContent } from '../../../features/search/components/BrowseListsContent';

type CollectionsDrawerMode = 'collections' | 'details';

interface ListData {
  id: number;
  name: string;
  description: string;
  category: string;
  media_type?: 'movie' | 'tv' | 'mixed';
  movie_count: number;
  tv_count?: number;
  item_count?: number;
}

export const CollectionsDrawer: React.FC = () => {
  const { state: { modals }, modals: { closeCollectionsDrawer } } = useUI();
  const location = useLocation();
  const { bottomPaddingStyle } = useSafeAreaInsets();

  const {
    state: detailsState,
    openDrawer: openDetailsInContext,
    closeDrawer: closeDetailsContext,
    navigateBack,
    isAtRoot: isDetailsAtRoot,
    currentEntry,
  } = useDetailsDrawer();

  const [mode, setMode] = useState<CollectionsDrawerMode>('collections');
  const [isAnimating, setIsAnimating] = useState(false);
  const [, setIsModeSwitching] = useState(false);
  const [detailsTitleBannerOpacity, setDetailsTitleBannerOpacity] = useState(0);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [displayedCategory, setDisplayedCategory] = useState<string | null>(null);
  const [categoryAnim, setCategoryAnim] = useState<'in' | 'out' | null>(null);
  const categoryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detailsScrollRef = useRef<HTMLDivElement>(null);
  const drawerPanelRef = useRef<HTMLDivElement>(null);
  const collectionsScrollRef = useRef<HTMLDivElement>(null);

  // Pull-down-to-close gesture state
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef(0);
  const lastMoveYRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  const drawerHeightRef = useRef<number>(0);

  const isTouchDevice = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }, []);

  const isOpen = modals.collectionsDrawer.isOpen;

  // Animate open
  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => {
        const h = drawerPanelRef.current?.getBoundingClientRect().height;
        drawerHeightRef.current = h || window.innerHeight;
      });
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsAnimating(true);
        });
      });
    } else {
      setIsAnimating(false);
    }
  }, [isOpen]);

  // Reset internal state after close animation finishes
  useEffect(() => {
    if (!isOpen && !isAnimating) {
      const timer = setTimeout(() => {
        if (mode === 'details') {
          closeDetailsContext();
        }
        setMode('collections');
        setDetailsTitleBannerOpacity(0);
        setActiveCategory(null);
        setDisplayedCategory(null);
        setCategoryAnim(null);
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [isOpen, isAnimating, mode, closeDetailsContext]);

  const handleClose = useCallback(() => {
    setIsAnimating(false);
    setTimeout(() => {
      if (mode === 'details') {
        closeDetailsContext();
      }
      setMode('collections');
      setDetailsTitleBannerOpacity(0);
      setActiveCategory(null);
      setDisplayedCategory(null);
      setCategoryAnim(null);
      closeCollectionsDrawer();
    }, 300);
  }, [mode, closeDetailsContext, closeCollectionsDrawer]);

  // Pull-down-to-close gesture handlers
  const getBackdropOpacity = () => {
    if (!isAnimating) return 0;
    if (!isDragging) return 1;
    const h = drawerHeightRef.current || window.innerHeight;
    const progress = Math.min(dragOffsetY / (h * 0.9), 1);
    return 1 - progress;
  };

  const getPanelTranslateY = () => {
    if (!isAnimating) return drawerHeightRef.current || window.innerHeight;
    return Math.max(0, dragOffsetY);
  };

  const shouldStartDrag = (target: EventTarget | null) => {
    if (!isTouchDevice) return false;
    const el = target as HTMLElement | null;
    return Boolean(el?.closest?.('[data-bottom-drawer-handle="true"]'));
  };

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (!isAnimating) return;
    if (e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;

    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffsetY(0);
    dragStartYRef.current = e.clientY;
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isAnimating]); // eslint-disable-line react-hooks/exhaustive-deps

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;
    e.preventDefault();

    const delta = e.clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : 0);
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isDragging]);

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;

    const h = drawerHeightRef.current || window.innerHeight;
    const totalDelta = Math.max(0, dragOffsetY);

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

  // Animate category name in/out of drawer header
  useEffect(() => {
    if (categoryTimeoutRef.current) {
      clearTimeout(categoryTimeoutRef.current);
    }

    if (activeCategory) {
      // New category or changed category - animate in
      setDisplayedCategory(activeCategory);
      setCategoryAnim('in');
    } else if (displayedCategory) {
      // Category gone - animate out, then clear
      setCategoryAnim('out');
      categoryTimeoutRef.current = setTimeout(() => {
        setDisplayedCategory(null);
        setCategoryAnim(null);
      }, 200);
    }
  }, [activeCategory]); // eslint-disable-line react-hooks/exhaustive-deps

  // Track which category header has scrolled behind the drawer header
  const handleCollectionsScroll = useCallback(() => {
    const container = collectionsScrollRef.current;
    if (!container) return;

    const headerHeight = 64; // h-16 spacer
    const headers = container.querySelectorAll('[data-category-name]');
    let active: string | null = null;

    headers.forEach((header) => {
      const containerRect = container.getBoundingClientRect();
      const headerRect = header.getBoundingClientRect();
      const relativeTop = headerRect.top - containerRect.top;

      if (relativeTop < headerHeight - 8) {
        active = header.getAttribute('data-category-name');
      }
    });

    setActiveCategory(active);
  }, []);

  const handleListClick = useCallback((list: ListData) => {
    const entry: DrawerNavigationEntry = {
      id: createEntryId('list', list.id),
      type: 'list',
      contentId: list.id,
      data: {
        id: list.id,
        name: list.name,
        description: list.description,
        category: list.category,
        media_type: (list.media_type || 'movie') as 'movie' | 'tv' | 'mixed',
        movie_count: list.movie_count,
        tv_count: list.tv_count || 0,
        item_count: list.item_count || 0,
        is_pinned: false,
      },
      title: list.name,
    };

    openDetailsInContext(entry, location.pathname, true);
    setIsModeSwitching(true);
    requestAnimationFrame(() => {
      setMode('details');
      setTimeout(() => setIsModeSwitching(false), 300);
    });
  }, [openDetailsInContext, location.pathname]);

  const handleDetailsBack = useCallback(() => {
    if (isDetailsAtRoot) {
      closeDetailsContext();
      setIsModeSwitching(true);
      setDetailsTitleBannerOpacity(0);
      requestAnimationFrame(() => {
        setMode('collections');
        setTimeout(() => setIsModeSwitching(false), 300);
      });
    } else {
      navigateBack();
    }
  }, [isDetailsAtRoot, closeDetailsContext, navigateBack]);

  if (!isOpen) return null;

  return createPortal(
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 transition-opacity duration-300"
        style={{ zIndex: 450, opacity: getBackdropOpacity() }}
        onClick={handleClose}
      />
      {/* Drawer */}
      <div
        ref={drawerPanelRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={`fixed bottom-0 left-0 right-0 bg-plex-black border-t border-white/20 rounded-t-2xl shadow-2xl ease-out overflow-hidden ${
          isDragging ? 'duration-0' : 'transition-transform duration-300'
        }`}
        style={{
          zIndex: 460,
          top: 'env(safe-area-inset-top)',
          transform: `translateY(${getPanelTranslateY()}px)`,
          touchAction: isDragging ? 'none' : 'pan-y',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Collections Header */}
        {mode === 'collections' && (
          <div className="absolute top-0 left-0 right-0 z-30 rounded-t-2xl cursor-grab active:cursor-grabbing bg-black/60 backdrop-blur-xl border-b border-white/10" data-bottom-drawer-handle="true" style={{ touchAction: 'none' }}>
            <div className="flex justify-center pt-2 pb-1">
              <div className="w-10 h-1 bg-white/40 rounded-full" />
            </div>
            <div className="flex items-center justify-center px-12 pb-3">
              <h2 className="text-lg font-semibold text-white truncate text-center">
                Collections
                {displayedCategory && (
                  <span
                    key={displayedCategory}
                    className="inline-block"
                    style={{
                      animation: categoryAnim === 'out'
                        ? 'drawerCategoryFadeOut 200ms ease-in both'
                        : 'drawerCategoryFadeIn 250ms ease-out both',
                    }}
                  >
                    <span className="text-gray-500 mx-1.5">·</span>
                    <span className="text-gray-400 font-normal">{displayedCategory}</span>
                  </span>
                )}
              </h2>
            </div>
            <button
              onClick={handleClose}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-gray-400 hover:text-white transition-colors rounded-full hover:bg-plex-gray"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        )}

        {/* Details Header - scroll-based title banner */}
        {mode === 'details' && (
          <div
            className="absolute top-0 left-0 right-0 z-50 rounded-t-2xl cursor-grab active:cursor-grabbing"
            data-bottom-drawer-handle="true"
            style={{
              touchAction: 'none',
              backgroundColor: `rgba(0, 0, 0, ${0.6 * detailsTitleBannerOpacity})`,
              backdropFilter: `blur(${24 * detailsTitleBannerOpacity}px)`,
              WebkitBackdropFilter: `blur(${24 * detailsTitleBannerOpacity}px)`,
              borderBottom: detailsTitleBannerOpacity > 0.1 ? `1px solid rgba(255, 255, 255, ${0.1 * detailsTitleBannerOpacity})` : 'none',
            }}
          >
            <div className="flex justify-center pt-2 pb-1">
              <div className="w-10 h-1 bg-white/40 rounded-full" />
            </div>
            <div className="flex items-center justify-between px-4 pb-3">
              <button
                onClick={handleDetailsBack}
                className="icon-button"
                style={{
                  backgroundColor: `rgba(0, 0, 0, ${0.6 * (1 - detailsTitleBannerOpacity)})`,
                  backdropFilter: `blur(${12 * (1 - detailsTitleBannerOpacity)}px)`,
                  WebkitBackdropFilter: `blur(${12 * (1 - detailsTitleBannerOpacity)}px)`,
                }}
                aria-label="Go back"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <h2
                className="flex-1 text-white font-semibold text-base text-center truncate px-2"
                style={{
                  opacity: detailsTitleBannerOpacity,
                  transform: `translateY(${8 * (1 - detailsTitleBannerOpacity)}px)`,
                }}
              >
                {currentEntry?.title || ''}
              </h2>
              <button
                onClick={handleClose}
                className="icon-button"
                style={{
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

        {/* Content container with mode switching */}
        <div className="absolute inset-0 overflow-hidden">
          {/* Collections content - slides left when switching to details */}
          <div
            className={`h-full transition-transform duration-300 ease-out ${
              mode === 'details' ? 'absolute inset-0 -translate-x-full' : 'translate-x-0'
            }`}
          >
            <div ref={collectionsScrollRef} onScroll={handleCollectionsScroll} className="h-full overflow-y-auto" style={bottomPaddingStyle}>
              {/* Spacer for the absolutely-positioned header */}
              <div className="h-16 shrink-0" />
              <BrowseListsContent
                onListClick={handleListClick}
                compact
                scrollContainerRef={collectionsScrollRef}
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
                  const threshold = 150;
                  const opacity = Math.min(1, Math.max(0, scrollTop / threshold));
                  setDetailsTitleBannerOpacity(opacity);
                }}
              />
            )}
          </div>
        </div>
      </div>
    </>,
    document.body
  );
};
