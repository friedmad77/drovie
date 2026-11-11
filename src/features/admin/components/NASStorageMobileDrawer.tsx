import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft } from '../../../shared/components/ui/icons';
import { useUI } from '../../../shared/contexts/UIContext';
import { NASStoragePage } from '../pages/NASStoragePage';
import { MovieDetailsContent } from '../../movies/components/MovieDetailsContent';
import { TVShowDetailsContent } from '../../tv-shows/components/TVShowDetailsContent';

interface DetailView {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
}

/**
 * NASStorageMobileDrawer - Full-screen bottom drawer for NAS Storage on mobile.
 * Uses double-rAF animation pattern from BottomDrawer for reliable open timing.
 * Supports inline detail view that slides in from the right.
 */
export const NASStorageMobileDrawer: React.FC = () => {
  const { state: { modals }, modals: { closeNASStorageDrawer } } = useUI();
  const isOpen = modals.nasStorageDrawer.isOpen;

  const [isAnimating, setIsAnimating] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);

  // Detail view state
  const [detailView, setDetailView] = useState<DetailView | null>(null);
  const [detailVisible, setDetailVisible] = useState(false);
  const detailScrollRef = useRef<HTMLDivElement>(null);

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

  // Double-rAF animation (same pattern as BottomDrawer)
  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => {
        const h = drawerRef.current?.getBoundingClientRect().height;
        drawerHeightRef.current = h || window.innerHeight * 0.95;
      });
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsAnimating(true);
        });
      });
    } else {
      setIsAnimating(false);
      // Clear detail view when drawer closes
      setDetailView(null);
      setDetailVisible(false);
    }
  }, [isOpen]);

  // Prevent background scroll
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [isOpen]);

  const handleClose = useCallback(() => {
    setIsAnimating(false);
    setTimeout(() => closeNASStorageDrawer(), 300);
  }, [closeNASStorageDrawer]);

  // Open detail view with slide-in animation
  const handleOpenDetail = useCallback((tmdbId: number, mediaType: 'movie' | 'tv', title: string) => {
    setDetailView({ tmdbId, mediaType, title });
    // Use rAF to ensure DOM renders before triggering animation
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setDetailVisible(true);
      });
    });
  }, []);

  // Close detail view with slide-out animation
  const handleCloseDetail = useCallback(() => {
    setDetailVisible(false);
    setTimeout(() => setDetailView(null), 300);
  }, []);

  const shouldStartDrag = useCallback((target: EventTarget | null) => {
    if (!isTouchDevice) return false;
    const el = target as HTMLElement | null;
    return Boolean(el?.closest?.('[data-nas-drawer-handle="true"]'));
  }, [isTouchDevice]);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (!isAnimating || e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffsetY(0);
    dragStartYRef.current = e.clientY;
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isAnimating, shouldStartDrag]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging || e.pointerType !== 'touch') return;
    e.preventDefault();
    const delta = e.clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : 0);
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isDragging]);

  const endDrag = useCallback((e: React.PointerEvent) => {
    if (!isDragging || e.pointerType !== 'touch') return;
    const h = drawerHeightRef.current || window.innerHeight * 0.95;
    const totalDelta = Math.max(0, dragOffsetY);
    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTimeRef.current);
    const dy = e.clientY - lastMoveYRef.current;
    const velocity = Math.max(0, dy / dt);
    const shouldClose = totalDelta > Math.min(160, h * 0.4) || velocity > 0.8;
    setIsDragging(false);
    setDragOffsetY(0);
    if (shouldClose) handleClose();
  }, [dragOffsetY, handleClose, isDragging]);

  if (!isOpen) return null;

  const getTransform = () => {
    if (!isAnimating) return 'translateY(100%)';
    if (isDragging) return `translateY(${Math.max(0, dragOffsetY)}px)`;
    return 'translateY(0)';
  };

  const getBackdropOpacity = () => {
    if (!isAnimating) return 0;
    if (!isDragging) return 1;
    const h = drawerHeightRef.current || window.innerHeight * 0.95;
    return 1 - Math.min(dragOffsetY / (h * 0.4), 1);
  };

  return createPortal(
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 transition-opacity duration-300"
        style={{ zIndex: 450, opacity: getBackdropOpacity() }}
        onClick={handleClose}
      />

      {/* Full-screen drawer */}
      <div
        ref={drawerRef}
        className={`fixed left-0 right-0 bg-black rounded-t-2xl overflow-hidden border-t border-white/20 ${
          isDragging ? 'duration-0' : 'transition-transform duration-300 ease-out'
        }`}
        style={{
          zIndex: 460,
          transform: getTransform(),
          top: 'env(safe-area-inset-top)',
          bottom: 0,
          touchAction: 'none',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {/* Header */}
        <div className="relative z-10">
          {/* Drag handle */}
          <div
            className="flex justify-center pt-3 pb-1 cursor-grab active:cursor-grabbing"
            data-nas-drawer-handle="true"
            style={{ touchAction: 'none' }}
          >
            <div className="w-10 h-1 bg-white/40 rounded-full" />
          </div>

          {/* Title row */}
          <div className="flex items-center justify-between px-4 pb-3">
            <div className="w-10" />
            <h2 className="text-white font-semibold text-base">NAS Storage</h2>
            <button
              onClick={handleClose}
              className="w-10 h-10 flex items-center justify-center rounded-full text-gray-400 hover:text-white transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable NAS content */}
        <div
          className="overflow-y-auto"
          style={{
            height: 'calc(100% - 72px)',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          <NASStoragePage isDrawer onOpenDetail={handleOpenDetail} />
        </div>

        {/* Detail view panel - slides in from the right */}
        {detailView && (
          <div
            className={`absolute inset-0 z-20 bg-plex-dark transition-transform duration-300 ease-out ${
              detailVisible ? 'translate-x-0' : 'translate-x-full'
            }`}
          >
            {/* Detail header */}
            <div className="flex items-center gap-2 px-3 py-3 border-b border-gray-800 bg-plex-dark/95 backdrop-blur">
              <button
                onClick={handleCloseDetail}
                className="flex items-center gap-1 text-gray-400 hover:text-white transition-colors py-1 px-1 min-h-[44px]"
              >
                <ChevronLeft className="w-5 h-5" />
                <span className="text-sm">Media Management</span>
              </button>
            </div>

            {/* Detail content */}
            <div
              ref={detailScrollRef}
              className="overflow-y-auto"
              style={{
                height: 'calc(100% - 56px)',
                WebkitOverflowScrolling: 'touch',
              }}
            >
              {detailView.mediaType === 'movie' ? (
                <MovieDetailsContent
                  movieId={detailView.tmdbId}
                  isInDrawer
                  scrollContainerRef={detailScrollRef}
                  onBack={handleCloseDetail}
                />
              ) : (
                <TVShowDetailsContent
                  tvShowId={detailView.tmdbId}
                  isInDrawer
                  scrollContainerRef={detailScrollRef}
                  onBack={handleCloseDetail}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </>,
    document.body
  );
};

NASStorageMobileDrawer.displayName = 'NASStorageMobileDrawer';
