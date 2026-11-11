import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, RefreshCw, Sparkles } from '../../../shared/components/ui/icons';
import { MovieListCard } from '../../../shared/components/ui/MovieListSection';
import { useSafeAreaInsets } from '../../../shared/hooks/useSafeAreaInsets';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import type { Movie } from '../../../shared/types';

const IS_TOUCH_DEVICE = typeof window !== 'undefined' &&
  ('ontouchstart' in window || navigator.maxTouchPoints > 0);

const CLOSE_ANIMATION_MS = 300;
const DRAG_CLOSE_MIN_PX = 160;
const DRAG_CLOSE_HEIGHT_RATIO = 0.25;

interface ForYouShelfDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  movies: Movie[];
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

export const ForYouShelfDrawer: React.FC<ForYouShelfDrawerProps> = ({
  isOpen,
  onClose,
  title,
  movies,
  onRefresh,
  isRefreshing = false,
}) => {
  const { bottomPaddingStyle } = useSafeAreaInsets();
  const { getMovieRequestStatus } = useRequests();
  const { navigateToMovie, navigateToEpisode } = useDetailsNavigation();
  const [isAnimating, setIsAnimating] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef(0);
  const drawerPanelRef = useRef<HTMLDivElement>(null);
  const drawerHeightRef = useRef<number>(0);

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => {
        const h = drawerPanelRef.current?.getBoundingClientRect().height;
        drawerHeightRef.current = h || window.innerHeight;
        requestAnimationFrame(() => setIsAnimating(true));
      });
    } else {
      setIsAnimating(false);
    }
  }, [isOpen]);

  const handleClose = useCallback(() => {
    setIsAnimating(false);
    setTimeout(() => onClose(), CLOSE_ANIMATION_MS);
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, handleClose]);

  const handleMovieClick = useCallback((movie: Movie) => {
    if (
      movie.contentType === 'episode' &&
      movie.episodeInfo?.showId &&
      movie.episodeInfo?.seasonNumber &&
      movie.episodeInfo?.episodeNumber
    ) {
      navigateToEpisode({
        tvShowId: movie.episodeInfo.showId,
        seasonNumber: movie.episodeInfo.seasonNumber,
        episodeNumber: movie.episodeInfo.episodeNumber,
        episodeTitle: movie.episodeInfo.episodeTitle,
      });
    } else {
      navigateToMovie({ movie, context: 'discover' });
    }
    handleClose();
  }, [navigateToMovie, navigateToEpisode, handleClose]);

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
    if (!IS_TOUCH_DEVICE) return false;
    const el = target as HTMLElement | null;
    return Boolean(el?.closest?.('[data-bottom-drawer-handle="true"]'));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!isAnimating) return;
    if (e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffsetY(0);
    dragStartYRef.current = e.clientY;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;
    e.preventDefault();
    const delta = e.clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : 0);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;
    const h = drawerHeightRef.current || window.innerHeight;
    const totalDelta = Math.max(0, dragOffsetY);
    const shouldClose = totalDelta > Math.min(DRAG_CLOSE_MIN_PX, h * DRAG_CLOSE_HEIGHT_RATIO);
    setIsDragging(false);
    setDragOffsetY(0);
    if (shouldClose) handleClose();
  };

  if (!isOpen) return null;

  return createPortal(
    <>
      <div
        className="fixed inset-0 bg-black/50 transition-opacity duration-300"
        style={{ zIndex: 450, opacity: getBackdropOpacity() }}
        onClick={handleClose}
      />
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
        <div
          className="absolute top-0 left-0 right-0 z-30 rounded-t-2xl cursor-grab active:cursor-grabbing bg-black/60 backdrop-blur-xl border-b border-white/10"
          data-bottom-drawer-handle="true"
          style={{ touchAction: 'none' }}
        >
          <div className="flex justify-center pt-2 pb-1">
            <div className="w-10 h-1 bg-white/40 rounded-full" />
          </div>
          <div className="flex items-center justify-between px-4 pb-3 gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Sparkles className="h-5 w-5 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-lg font-semibold text-white truncate">
                {title}
              </h2>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {onRefresh && (
                <button
                  onClick={onRefresh}
                  disabled={isRefreshing}
                  className="p-2 rounded-full bg-plex-gray/50 hover:bg-plex-gray/70 transition-colors disabled:opacity-50"
                  aria-label="Refresh"
                  title="Refresh"
                >
                  <RefreshCw
                    className={`h-4 w-4 text-plex-orange ${isRefreshing ? 'animate-spin' : ''}`}
                  />
                </button>
              )}
              <button
                onClick={handleClose}
                className="p-2 text-gray-400 hover:text-white transition-colors rounded-full hover:bg-plex-gray"
                aria-label="Close drawer"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
          </div>
        </div>

        <div className="h-full overflow-y-auto" style={bottomPaddingStyle}>
          <div className="h-16 shrink-0" />
          <div className="px-4 py-4">
            {movies.length === 0 ? (
              <div className="text-center py-12 text-gray-400">
                <Sparkles className="h-12 w-12 mx-auto mb-4 text-gray-600" />
                <p>No items to show.</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {movies.map((movie, index) => (
                  <MovieListCard
                    key={movie.id}
                    movie={movie}
                    index={index}
                    onMovieClick={handleMovieClick}
                    getMovieRequestStatus={getMovieRequestStatus}
                    isEager={index < 8}
                    fullWidth
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
};
