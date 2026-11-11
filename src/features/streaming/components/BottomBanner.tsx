/**
 * BottomBanner component
 * Bottom banner for video player with progress bar, media info, and playback controls
 */

import React, { useCallback, useRef, useState, useEffect } from 'react';
import {
  PlaySolid,
  PauseSolid,
  SquareSolid,
  Replay10,
  Forward30,
  VolumeUp,
  VolumeDown,
  VolumeOff,
  Maximize,
  Minimize
} from '../../../shared/components/ui/icons';
import { PlaybackState } from '../types';

interface BottomBannerProps {
  title: string;
  year?: number;
  playbackState: PlaybackState;
  sessionId?: string;
  hasPreviewThumbnails?: boolean;
  onPlay: () => void;
  onPause: () => void;
  onSeek: (time: number) => void;
  onSkipBack: () => void;
  onSkipForward: () => void;
  onStop: () => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  isFullscreen: boolean;
  // Mobile scrubbing preview callbacks
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  onScrubPreview?: (thumbnailUrl: string | null, time: number) => void;
}

export const BottomBanner: React.FC<BottomBannerProps> = ({
  title,
  year,
  playbackState,
  sessionId,
  hasPreviewThumbnails = false,
  onPlay,
  onPause,
  onSeek,
  onSkipBack,
  onSkipForward,
  onStop,
  onVolumeChange,
  onToggleMute,
  onToggleFullscreen,
  isFullscreen,
  onScrubStart,
  onScrubEnd,
  onScrubPreview
}) => {
  const progressRef = useRef<HTMLDivElement>(null);
  const volumeRef = useRef<HTMLDivElement>(null);
  const [isHovering, setIsHovering] = useState(false);
  const [hoverTime, setHoverTime] = useState(0);
  const [isDraggingVolume, setIsDraggingVolume] = useState(false);
  const [isDraggingProgress, setIsDraggingProgress] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [thumbnailError, setThumbnailError] = useState(false);
  const thumbnailCache = useRef<Map<number, string>>(new Map());
  const isMobile = typeof window !== 'undefined' && 'ontouchstart' in window;

  // Determine which time to use for thumbnails (hover for desktop, scrub for mobile)
  const previewTime = isDraggingProgress ? scrubTime : hoverTime;
  const isShowingPreview = isHovering || isDraggingProgress;

  // Fetch thumbnail when hovering or scrubbing
  useEffect(() => {
    if (!isShowingPreview || !hasPreviewThumbnails || !sessionId || thumbnailError) {
      return;
    }

    // Round to nearest 5 seconds for BIF thumbnail (they're typically at 5s intervals)
    const roundedTime = Math.floor(previewTime / 5) * 5;

    // Check cache first
    const cached = thumbnailCache.current.get(roundedTime);
    if (cached) {
      setThumbnailUrl(cached);
      // Notify parent for mobile fullscreen preview
      if (isDraggingProgress && onScrubPreview) {
        onScrubPreview(cached, previewTime);
      }
      return;
    }

    // Fetch new thumbnail
    const fetchThumbnail = async () => {
      try {
        // Use same base URL pattern as streamingApi for auth consistency
        const isDevelopment = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        const apiBase = isDevelopment ? 'http://localhost:3001' : '';
        const url = `${apiBase}/api/plex/stream/thumbnail/${sessionId}/${roundedTime}`;

        // Get auth token like streamingApi does
        const token = localStorage.getItem('authToken');
        const headers: Record<string, string> = {};
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await fetch(url, {
          headers,
          credentials: 'include'
        });

        if (response.ok) {
          const blob = await response.blob();
          const objectUrl = URL.createObjectURL(blob);
          thumbnailCache.current.set(roundedTime, objectUrl);
          setThumbnailUrl(objectUrl);
          // Notify parent for mobile fullscreen preview
          if (isDraggingProgress && onScrubPreview) {
            onScrubPreview(objectUrl, previewTime);
          }
        } else if (response.status === 404) {
          // No thumbnails available, disable future attempts
          setThumbnailError(true);
        }
      } catch {
        // Silent fail - thumbnails are optional
      }
    };

    // Debounce thumbnail fetches (shorter delay when scrubbing)
    const timeoutId = setTimeout(fetchThumbnail, isDraggingProgress ? 50 : 100);
    return () => clearTimeout(timeoutId);
  }, [isShowingPreview, previewTime, hasPreviewThumbnails, sessionId, thumbnailError, isDraggingProgress, onScrubPreview]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    const cache = thumbnailCache.current;
    return () => {
      cache.forEach(url => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  const {
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted
  } = playbackState;

  // Calculate volume from mouse/touch position
  const calculateVolumeFromEvent = useCallback((clientX: number) => {
    if (!volumeRef.current) return;
    const rect = volumeRef.current.getBoundingClientRect();
    const percent = (clientX - rect.left) / rect.width;
    onVolumeChange(Math.max(0, Math.min(1, percent)));
  }, [onVolumeChange]);

  // Handle volume drag
  useEffect(() => {
    if (!isDraggingVolume) return;

    const handleMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      calculateVolumeFromEvent(e.clientX);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        calculateVolumeFromEvent(e.touches[0].clientX);
      }
    };

    const handleEnd = () => {
      setIsDraggingVolume(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleEnd);
    document.addEventListener('touchmove', handleTouchMove);
    document.addEventListener('touchend', handleEnd);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleEnd);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleEnd);
    };
  }, [isDraggingVolume, calculateVolumeFromEvent]);

  // Calculate progress time from mouse/touch position
  const calculateProgressFromEvent = useCallback((clientX: number) => {
    if (!progressRef.current || !duration) return 0;
    const rect = progressRef.current.getBoundingClientRect();
    const percent = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return percent * duration;
  }, [duration]);

  // Handle progress bar dragging (for mobile scrubbing)
  useEffect(() => {
    if (!isDraggingProgress) return;

    const handleMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      const time = calculateProgressFromEvent(e.clientX);
      setScrubTime(time);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        e.preventDefault();
        const time = calculateProgressFromEvent(e.touches[0].clientX);
        setScrubTime(time);
      }
    };

    const handleEnd = () => {
      // Seek to the scrub position
      onSeek(scrubTime);
      setIsDraggingProgress(false);
      onScrubEnd?.();
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleEnd);
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.addEventListener('touchend', handleEnd);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleEnd);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleEnd);
    };
  }, [isDraggingProgress, calculateProgressFromEvent, scrubTime, onSeek, onScrubEnd]);

  // Start progress drag handler
  const handleProgressDragStart = useCallback((clientX: number) => {
    const time = calculateProgressFromEvent(clientX);
    setScrubTime(time);
    setIsDraggingProgress(true);
    onScrubStart?.();
  }, [calculateProgressFromEvent, onScrubStart]);

  const formatTime = useCallback((seconds: number): string => {
    if (!isFinite(seconds) || isNaN(seconds)) return '0:00';

    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);

    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
  }, []);

  const handleProgressClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (!progressRef.current || !duration) return;

      const rect = progressRef.current.getBoundingClientRect();
      const percent = (e.clientX - rect.left) / rect.width;
      const newTime = percent * duration;
      onSeek(newTime);
    },
    [duration, onSeek]
  );

  const handleProgressHover = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!progressRef.current || !duration) return;

      const rect = progressRef.current.getBoundingClientRect();
      const percent = (e.clientX - rect.left) / rect.width;
      setHoverTime(percent * duration);
    },
    [duration]
  );

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
  const hoverProgress = duration > 0 ? (hoverTime / duration) * 100 : 0;
  const scrubProgress = duration > 0 ? (scrubTime / duration) * 100 : 0;
  // Show scrub position when dragging, otherwise show current progress
  const displayProgress = isDraggingProgress ? scrubProgress : progress;

  return (
    <div
      className="pt-6 pb-4 bg-white/5 backdrop-blur-xl border-t border-white/10 shadow-lg"
      style={{
        paddingLeft: 'max(1rem, env(safe-area-inset-left))',
        paddingRight: 'max(1rem, env(safe-area-inset-right))'
      }}
    >
      {/* Progress bar */}
      <div
        ref={progressRef}
        className="relative h-2 sm:h-1 bg-white/30 rounded-full cursor-pointer group sm:hover:h-1.5 transition-all touch-none"
        onClick={handleProgressClick}
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        onMouseMove={handleProgressHover}
        onMouseDown={(e) => {
          // Desktop drag support
          e.preventDefault();
          handleProgressDragStart(e.clientX);
        }}
        onTouchStart={(e) => {
          // Mobile drag support
          if (e.touches.length > 0) {
            e.stopPropagation();
            handleProgressDragStart(e.touches[0].clientX);
          }
        }}
      >
        {/* Desktop hover preview with thumbnail (hidden on mobile) */}
        {isHovering && !isMobile && (
          <div
            className="absolute transform -translate-x-1/2 pointer-events-none flex flex-col items-center"
            style={{ left: `${hoverProgress}%`, bottom: '100%', marginBottom: '8px' }}
          >
            {/* Thumbnail image */}
            {thumbnailUrl && (
              <div className="mb-1 rounded overflow-hidden shadow-lg border border-white/20">
                <img
                  src={thumbnailUrl}
                  alt=""
                  className="w-40 h-auto"
                  onError={() => setThumbnailError(true)}
                />
              </div>
            )}
            {/* Time label */}
            <div className="bg-black/90 text-white text-xs px-2 py-1 rounded whitespace-nowrap">
              {formatTime(hoverTime)}
            </div>
          </div>
        )}

        {/* Buffered */}
        <div
          className="absolute top-0 left-0 h-full bg-white/40 rounded-full"
          style={{ width: `${Math.min(progress + 5, 100)}%` }}
        />

        {/* Progress */}
        <div
          className="absolute top-0 left-0 h-full bg-plex-orange rounded-full"
          style={{ width: `${displayProgress}%` }}
        />

        {/* Thumb - always visible on mobile, hover-only on desktop */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 bg-white rounded-full shadow-lg transition-opacity ${
            isMobile ? 'w-4 h-4 opacity-100' : 'w-3 h-3 opacity-0 group-hover:opacity-100'
          }`}
          style={{ left: `${displayProgress}%`, transform: 'translate(-50%, -50%)' }}
        />
      </div>

      {/* Time labels under progress bar */}
      <div className="flex justify-between mt-1 mb-3">
        <span className="text-white/60 text-xs font-mono">
          {isDraggingProgress ? formatTime(scrubTime) : formatTime(currentTime)}
        </span>
        <span className="text-white/60 text-xs font-mono">
          -{isDraggingProgress ? formatTime(duration - scrubTime) : formatTime(duration - currentTime)}
        </span>
      </div>

      {/* Mobile portrait layout: stacked vertically */}
      <div className="sm:hidden">
        {/* Title row */}
        <div className="flex items-center justify-between mb-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-white text-sm font-semibold truncate">{title}</h2>
            {year && <div className="text-white/60 text-xs">{year}</div>}
          </div>
        </div>

        {/* Playback controls - 3 column layout for true centering */}
        <div className="flex items-center justify-between">
          {/* Left: Empty spacer to balance right side */}
          <div className="flex items-center invisible">
            <button className="p-2 rounded-full">
              <VolumeUp className="w-6 h-6" />
            </button>
          </div>

          {/* Center: Rewind, Play, Skip */}
          <div className="flex items-center gap-2">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onSkipBack();
              }}
              className="text-white/60 hover:text-white/80 transition-colors p-2 rounded-full"
              aria-label="Rewind 10 seconds"
            >
              <Replay10 className="w-7 h-7" />
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                if (isPlaying) {
                  onPause();
                } else {
                  onPlay();
                }
              }}
              className="text-white/80 hover:text-white transition-colors p-3 rounded-full bg-white/10 hover:bg-white/20"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <PauseSolid className="w-8 h-8" />
              ) : (
                <PlaySolid className="w-8 h-8 ml-0.5" />
              )}
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                onSkipForward();
              }}
              className="text-white/60 hover:text-white/80 transition-colors p-2 rounded-full"
              aria-label="Skip forward 30 seconds"
            >
              <Forward30 className="w-7 h-7" />
            </button>
          </div>

          {/* Right: Volume */}
          <div className="flex items-center">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggleMute();
              }}
              className="text-white/60 hover:text-white/80 transition-colors p-2 rounded-full"
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted || volume === 0 ? (
                <VolumeOff className="w-6 h-6" />
              ) : volume < 0.5 ? (
                <VolumeDown className="w-6 h-6" />
              ) : (
                <VolumeUp className="w-6 h-6" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Desktop/tablet layout: horizontal row */}
      <div className="hidden sm:flex items-center justify-between gap-4">
        {/* Left: Title, year */}
        <div className="flex-1 min-w-0">
          <h2 className="text-white text-sm font-semibold truncate">{title}</h2>
          {year && <div className="text-white/60 text-xs">{year}</div>}
        </div>

        {/* Center: Playback controls */}
        <div className="flex items-center gap-1">
          {/* Rewind 10s */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onSkipBack();
            }}
            className="text-white/60 hover:text-white/80 transition-colors p-1.5 rounded-full"
            aria-label="Rewind 10 seconds"
          >
            <Replay10 className="w-6 h-6" />
          </button>

          {/* Play/Pause */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (isPlaying) {
                onPause();
              } else {
                onPlay();
              }
            }}
            className="text-white/80 hover:text-white transition-colors p-2 rounded-full bg-white/10 hover:bg-white/20"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <PauseSolid className="w-6 h-6" />
            ) : (
              <PlaySolid className="w-6 h-6 ml-0.5" />
            )}
          </button>

          {/* Skip forward 30s */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onSkipForward();
            }}
            className="text-white/60 hover:text-white/80 transition-colors p-1.5 rounded-full"
            aria-label="Skip forward 30 seconds"
          >
            <Forward30 className="w-6 h-6" />
          </button>

          {/* Stop - hidden on mobile, visible on lg+ (desktop) */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onStop();
            }}
            className="hidden lg:block text-white/60 hover:text-white/80 transition-colors p-1.5 rounded-full"
            aria-label="Stop"
          >
            <SquareSolid className="w-5 h-5" />
          </button>
        </div>

        {/* Right: Volume and Fullscreen */}
        <div className="flex-1 flex justify-end">
          <div className="flex items-center gap-1.5">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggleMute();
              }}
              className="text-white/60 hover:text-white/80 transition-colors p-1.5 rounded-full"
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted || volume === 0 ? (
                <VolumeOff className="w-5 h-5" />
              ) : volume < 0.5 ? (
                <VolumeDown className="w-5 h-5" />
              ) : (
                <VolumeUp className="w-5 h-5" />
              )}
            </button>

            {/* Volume slider - hidden on mobile, visible on lg+ (desktop) */}
            <div
              ref={volumeRef}
              className="hidden lg:flex relative w-20 h-3 items-center cursor-pointer group"
              onMouseDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                setIsDraggingVolume(true);
                calculateVolumeFromEvent(e.clientX);
              }}
              onTouchStart={(e) => {
                e.stopPropagation();
                if (e.touches.length > 0) {
                  setIsDraggingVolume(true);
                  calculateVolumeFromEvent(e.touches[0].clientX);
                }
              }}
            >
              {/* Track background */}
              <div className="absolute w-full h-0.5 bg-white/30 rounded-full" />
              {/* Filled portion */}
              <div
                className="absolute h-0.5 bg-plex-orange rounded-full"
                style={{ width: `${(isMuted ? 0 : volume) * 100}%` }}
              />
              {/* Thumb */}
              <div
                className="absolute w-2 h-2 bg-white rounded-full shadow-sm transform -translate-x-1/2"
                style={{ left: `${(isMuted ? 0 : volume) * 100}%` }}
              />
            </div>

            {/* Fullscreen button - hidden on mobile, visible on lg+ (desktop) */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggleFullscreen();
              }}
              className="hidden lg:block text-white/60 hover:text-white/80 transition-colors p-1.5 rounded-full ml-1"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {isFullscreen ? (
                <Minimize className="w-6 h-6" />
              ) : (
                <Maximize className="w-6 h-6" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

BottomBanner.displayName = 'BottomBanner';
