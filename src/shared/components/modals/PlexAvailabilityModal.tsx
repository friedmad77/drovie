import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle, Loader2, Server, X } from '../ui/icons';
import { FadeInPoster } from '../ui/FadeInPoster';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';

export interface PlexCheckResult {
  id: string;
  title: string;
  year?: number;
  posterPath?: string;
  status: 'pending' | 'checking' | 'found' | 'not_found' | 'error';
  errorMessage?: string;
  previousStatus?: string;
  newStatus?: string;
  // TV show specific fields
  type: 'movie' | 'tv_show';
  // For TV shows, additional information about seasons/episodes
  requestedSeasons?: number[];
  requestedEpisodes?: { [seasonNumber: number]: number[] };
  availableSeasons?: number[];
  availableEpisodes?: { [seasonNumber: number]: number[] };
  episodeAvailabilityDetails?: string; // Human-readable summary like "Season 1: 8/10 episodes available"
}

export interface PlexAvailabilityStats {
  total: number;
  checked: number;
  found: number;
  updated: number;
  errors: number;
  // Breakdown by type
  movies: {
    total: number;
    found: number;
    updated: number;
  };
  tvShows: {
    total: number;
    found: number;
    updated: number;
  };
}

interface PlexAvailabilityModalProps {
  isOpen: boolean;
  stats: PlexAvailabilityStats;
  results: PlexCheckResult[];
  isComplete: boolean;
  onClose: () => void;
}

export const PlexAvailabilityModal: React.FC<PlexAvailabilityModalProps> = ({
  isOpen,
  stats,
  results,
  isComplete,
  onClose
}) => {
  const { isMobile, isTablet } = useViewportDetection();
  const { bottomHeightStyle } = useSafeAreaInsets();
  const useBottomDrawer = isMobile || isTablet;

  // Drawer animation state
  const [isAnimating, setIsAnimating] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef(0);
  const lastMoveYRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  const drawerHeightRef = useRef<number>(0);
  const drawerRef = useRef<HTMLDivElement>(null);

  const isTouchDevice = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }, []);

  // Prevent body scroll when modal/drawer is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.body.style.overflow = 'auto';
    };
  }, [isOpen]);

  // Initialize drawer animation on open
  useEffect(() => {
    if (isOpen && useBottomDrawer) {
      // Measure drawer height
      requestAnimationFrame(() => {
        const h = drawerRef.current?.getBoundingClientRect().height;
        drawerHeightRef.current = h || 400;
      });
      // Trigger slide-up animation with double RAF
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsAnimating(true);
        });
      });
    } else if (!isOpen) {
      setIsAnimating(false);
      setIsDragging(false);
      setDragOffsetY(0);
    }
  }, [isOpen, useBottomDrawer]);

  // Close drawer with animation
  const handleClose = useCallback(() => {
    if (useBottomDrawer) {
      setIsAnimating(false);
      setIsDragging(false);
      setDragOffsetY(0);
      // Wait for animation before calling onClose
      setTimeout(() => {
        onClose();
      }, 300);
    } else {
      onClose();
    }
  }, [onClose, useBottomDrawer]);

  // Check if drag should start (only from handle area)
  const shouldStartDrag = useCallback((target: EventTarget | null) => {
    if (!isTouchDevice) return false;
    const el = target as HTMLElement | null;
    return Boolean(el?.closest?.('[data-plex-modal-drawer-handle="true"]'));
  }, [isTouchDevice]);

  // Pointer event handlers for pull-to-close gesture
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (!isAnimating) return;
    if (e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;

    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartYRef.current = e.clientY;
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isAnimating, shouldStartDrag]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;
    e.preventDefault();

    const delta = e.clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : 0); // Only allow downward drag
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isDragging]);

  const endDrag = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;

    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);

    const h = drawerHeightRef.current || 400;
    const totalDelta = Math.max(0, dragOffsetY);

    // Calculate velocity (downward pixels/ms)
    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTimeRef.current);
    const dy = e.clientY - lastMoveYRef.current;
    const velocity = Math.max(0, dy / dt);

    // Close if dragged far enough OR fast enough
    const shouldClose = totalDelta > Math.min(100, h * 0.3) || velocity > 0.8;

    setIsDragging(false);
    setDragOffsetY(0);

    if (shouldClose && isComplete) {
      handleClose();
    }
  }, [isDragging, dragOffsetY, handleClose, isComplete]);

  // Calculate drawer transform based on state
  const getDrawerTransform = useCallback(() => {
    if (!isAnimating) return 'translateY(100%)';
    if (isDragging) return `translateY(${Math.max(0, dragOffsetY)}px)`;
    return 'translateY(0)';
  }, [isAnimating, isDragging, dragOffsetY]);

  // Calculate backdrop opacity based on drag
  const getBackdropOpacity = useCallback(() => {
    if (!isAnimating) return 0;
    if (!isDragging) return 1;
    const h = drawerHeightRef.current || 400;
    const progress = Math.min(dragOffsetY / (h * 0.5), 1);
    return 1 - progress;
  }, [isAnimating, isDragging, dragOffsetY]);

  if (!isOpen) return null;

  const getResultIcon = (result: PlexCheckResult) => {
    switch (result.status) {
      case 'found':
        return <CheckCircle className="h-4 w-4 text-green-400 flex-shrink-0" />;
      case 'checking':
        return <Loader2 className="h-4 w-4 text-blue-400 animate-spin flex-shrink-0" />;
      case 'error':
        return (
          <div className="h-4 w-4 rounded-full bg-red-500 flex items-center justify-center flex-shrink-0">
            <span className="text-white text-xs">!</span>
          </div>
        );
      case 'not_found':
        return <div className="h-4 w-4 rounded-full bg-gray-600 flex-shrink-0"></div>;
      default:
        return <div className="h-4 w-4 rounded-full bg-gray-700 flex-shrink-0"></div>;
    }
  };

  const getResultTextColor = (result: PlexCheckResult) => {
    switch (result.status) {
      case 'found':
        return 'text-green-400';
      case 'checking':
        return 'text-blue-400';
      case 'error':
        return 'text-red-400';
      case 'not_found':
        return 'text-gray-400';
      default:
        return 'text-gray-500';
    }
  };

  const getResultStatusText = (result: PlexCheckResult) => {
    switch (result.status) {
      case 'found':
        return result.newStatus ? `Found & updated to ${result.newStatus}` : 'Found on Plex';
      case 'checking':
        return 'Checking...';
      case 'error':
        return result.errorMessage || 'Check failed';
      case 'not_found':
        return 'Not found on Plex';
      default:
        return 'Pending check';
    }
  };

  const progressPercentage = stats.total > 0 ? Math.min(100, Math.round((stats.checked / stats.total) * 100)) : 0;
  const currentlyChecking = results.find(r => r.status === 'checking');

  // Shared content components
  const renderHeader = (isDrawer: boolean) => (
    <div className={`flex items-center justify-between ${isDrawer ? 'px-5 py-4' : 'p-6'} border-b border-white/20`}>
      <div className="flex items-center space-x-3">
        <Server className={`h-6 w-6 ${!isComplete ? 'text-blue-400 animate-pulse' : 'text-green-400'}`} />
        <div>
          <h2 className={`${isDrawer ? 'text-lg' : 'text-xl'} font-semibold text-white`}>
            {isComplete ? 'Check Complete' : 'Checking Plex'}
          </h2>
          <p className="text-gray-400 text-sm">
            {isComplete
              ? `${stats.total} checked • ${stats.found} found • ${stats.updated} updated`
              : `Scanning requests against Plex...`
            }
          </p>
        </div>
      </div>
      {isComplete && (
        <button
          onClick={handleClose}
          className="p-2 text-gray-400 hover:text-white transition-colors rounded-lg hover:bg-white/10"
        >
          <X className="h-5 w-5" />
        </button>
      )}
    </div>
  );

  const renderProgressBar = () => (
    !isComplete && (
      <div className="px-5 pt-4">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm text-gray-300">
            {stats.checked} of {stats.total}
          </span>
          <span className="text-sm text-blue-400 font-medium">
            {progressPercentage}%
          </span>
        </div>
        <div className="w-full bg-white/20 rounded-full h-2">
          <div
            className="bg-gradient-to-r from-blue-400 to-blue-500 h-2 rounded-full transition-all duration-300 ease-out"
            style={{ width: `${progressPercentage}%` }}
          />
        </div>
      </div>
    )
  );

  const renderCurrentlyChecking = () => (
    !isComplete && currentlyChecking && (
      <div className="px-5 pt-4">
        <div className="bg-white/10 border border-white/20 rounded-xl p-3 backdrop-blur-sm">
          <div className="flex items-center space-x-3">
            <Loader2 className="h-5 w-5 text-blue-400 animate-spin flex-shrink-0" />
            <p className="text-blue-400 text-sm font-medium truncate">
              {currentlyChecking.title}
              {currentlyChecking.year && ` (${currentlyChecking.year})`}
            </p>
          </div>
        </div>
      </div>
    )
  );

  const renderResultsList = (isDrawer: boolean) => (
    <div className={`flex-1 overflow-y-auto ${isDrawer ? 'px-5' : 'px-6'} py-4 ${isDrawer ? 'max-h-80' : 'max-h-96'}`}>
      {results.length > 0 ? (
        <div className="space-y-2">
          {results.map((result) => (
            <div
              key={result.id}
              className="flex items-center space-x-3 p-3 bg-white/5 rounded-lg border border-white/10"
            >
              {/* Poster Thumbnail */}
              <div className="w-8 h-12 rounded overflow-hidden bg-white/10 flex-shrink-0 relative">
                <FadeInPoster
                  posterPath={result.posterPath || null}
                  alt={result.title}
                  className="w-full h-full object-cover"
                  fallbackClassName="w-full h-full bg-white/10 flex items-center justify-center"
                />
                {/* Type indicator */}
                <div className={`absolute bottom-0 left-0 right-0 text-[8px] text-center font-bold px-1 py-0.5 ${
                  result.type === 'tv_show' ? 'bg-purple-600 text-white' : 'bg-blue-600 text-white'
                }`}>
                  {result.type === 'tv_show' ? 'TV' : 'FILM'}
                </div>
              </div>

              {/* Status Icon */}
              {getResultIcon(result)}

              {/* Content Info */}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white truncate">
                  {result.title}
                  {result.year && <span className="text-gray-400 ml-1">({result.year})</span>}
                </p>
                <p className={`text-xs ${getResultTextColor(result)}`}>
                  {getResultStatusText(result)}
                </p>
                {/* TV Show episode details */}
                {result.type === 'tv_show' && result.episodeAvailabilityDetails && (
                  <p className="text-xs text-gray-400 mt-1">
                    {result.episodeAvailabilityDetails}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-center text-gray-400 py-8">
          <Server className="h-12 w-12 mx-auto mb-3 opacity-50" />
          <p>No requests to check</p>
          <p className="text-sm text-gray-500 mt-2">All requests are available or have other statuses</p>
        </div>
      )}
    </div>
  );

  const renderCloseButton = (isDrawer: boolean) => (
    isComplete && (
      <div className={`${isDrawer ? 'px-5 pb-5 pt-3' : 'p-6'} border-t border-white/20`}>
        <button
          onClick={handleClose}
          className={`w-full px-6 ${isDrawer ? 'py-4' : 'py-3'} bg-gradient-to-r from-plex-orange to-orange-500 text-white rounded-xl hover:from-plex-orange/90 hover:to-orange-500/90 transition-all duration-200 font-medium shadow-lg border border-orange-400/30 backdrop-blur-sm`}
        >
          Close
        </button>
      </div>
    )
  );

  // Mobile/Tablet: Bottom Drawer
  if (useBottomDrawer) {
    return createPortal(
      <div className="fixed inset-0 z-[300]">
        {/* Backdrop */}
        <div
          className="absolute inset-0 bg-black/60 transition-opacity duration-300"
          style={{ opacity: getBackdropOpacity() }}
          onClick={isComplete ? handleClose : undefined}
        />

        {/* Drawer */}
        <div
          ref={drawerRef}
          className={`absolute bottom-0 left-0 right-0 bg-plex-dark/95 backdrop-blur-2xl rounded-t-3xl shadow-2xl max-h-[85vh] flex flex-col transition-transform ease-out ${isDragging ? 'duration-0' : 'duration-300'}`}
          style={{
            transform: getDrawerTransform(),
            touchAction: isDragging ? 'none' : 'pan-y',
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {/* Drag Handle */}
          <div
            className="flex justify-center pt-3 pb-1 cursor-grab active:cursor-grabbing"
            data-plex-modal-drawer-handle="true"
            style={{ touchAction: 'none' }}
          >
            <div className="w-10 h-1 bg-gray-600 rounded-full" />
          </div>

          {/* Header */}
          {renderHeader(true)}

          {/* Progress Bar */}
          {renderProgressBar()}

          {/* Currently Checking */}
          {renderCurrentlyChecking()}

          {/* Results List */}
          {renderResultsList(true)}

          {/* Close Button */}
          {renderCloseButton(true)}

          {/* Safe area padding */}
          <div style={bottomHeightStyle} />
        </div>
      </div>,
      document.body
    );
  }

  // Desktop: Centered Modal
  return createPortal(
    <div className="fixed inset-0 z-[300] flex items-center justify-center pointer-events-none">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm pointer-events-auto" onClick={isComplete ? handleClose : undefined} />

      {/* Glass Modal */}
      <div className="relative bg-white/[0.08] border border-white/20 rounded-2xl shadow-2xl max-w-2xl w-full mx-4 max-h-[90vh] backdrop-blur-2xl pointer-events-auto overflow-hidden">
        {/* Header */}
        {renderHeader(false)}

        {/* Progress Bar */}
        {renderProgressBar()}

        {/* Currently Checking */}
        {renderCurrentlyChecking()}

        {/* Results List */}
        {renderResultsList(false)}

        {/* Close Button */}
        {renderCloseButton(false)}
      </div>
    </div>,
    document.body
  );
};
