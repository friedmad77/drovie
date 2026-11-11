/**
 * PlexPlayer component
 * Fullscreen HLS video player with auto-hiding top and bottom banners
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useHlsPlayer } from '../hooks/useHlsPlayer';
import { TopBanner } from './TopBanner';
import { BottomBanner } from './BottomBanner';
import { Button } from '../../../shared/components/ui/Button';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';

interface PlexPlayerProps {
  streamUrl: string;
  title: string;
  subtitle?: string;  // For episode title
  year?: number;
  clearLogo?: string;
  duration?: number;
  resumeOffset?: number;
  sessionId?: string;
  hasPreviewThumbnails?: boolean;
  autoPlay?: boolean;
  isLoading?: boolean;
  error?: string | null;
  onClose: () => void;
  onRetry?: () => void;
  onProgress?: (timeMs: number) => void;
  onSeek?: (timeMs: number) => void;
  onPause?: (timeMs: number) => void;
  onPlay?: (timeMs: number) => void;
  onEnded?: () => void;
  onError?: (error: string) => void;
  className?: string;
}

export const PlexPlayer: React.FC<PlexPlayerProps> = ({
  streamUrl,
  title,
  subtitle,
  year,
  clearLogo,
  resumeOffset = 0,
  sessionId,
  hasPreviewThumbnails = false,
  autoPlay = true,
  isLoading: externalLoading = false,
  error: externalError = null,
  onClose,
  onRetry,
  onProgress,
  onSeek,
  onPause,
  onPlay,
  onEnded,
  onError,
  className = ''
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [showBanners, setShowBanners] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  const [hasShownInitialBanners, setHasShownInitialBanners] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubPreviewUrl, setScrubPreviewUrl] = useState<string | null>(null);
  const [videoDisplaySize, setVideoDisplaySize] = useState<{ width: number; height: number } | null>(null);
  const hideTimeoutRef = useRef<number | null>(null);
  const { isMobile, isTablet } = useViewportDetection();
  const isTouchDevice = isMobile || isTablet;

  const {
    videoRef,
    playbackState,
    play,
    pause,
    seek,
    setVolume,
    toggleMute,
    toggleFullscreen
  } = useHlsPlayer({
    streamUrl,
    resumeOffset,
    autoPlay,
    onProgress,
    onSeek,
    onEnded
  });

  // Handle error reporting
  useEffect(() => {
    if (playbackState.error && onError) {
      onError(playbackState.error);
    }
  }, [playbackState.error, onError]);

  // Calculate the actual displayed video size (accounting for object-contain)
  useEffect(() => {
    const video = videoRef.current;
    const container = containerRef.current;
    if (!video || !container) return;

    const updateVideoSize = () => {
      const videoWidth = video.videoWidth;
      const videoHeight = video.videoHeight;
      if (!videoWidth || !videoHeight) return;

      const containerRect = container.getBoundingClientRect();
      const containerWidth = containerRect.width;
      const containerHeight = containerRect.height;

      const videoAspect = videoWidth / videoHeight;
      const containerAspect = containerWidth / containerHeight;

      let displayWidth: number;
      let displayHeight: number;

      if (videoAspect > containerAspect) {
        // Video is wider than container - width constrained
        displayWidth = containerWidth;
        displayHeight = containerWidth / videoAspect;
      } else {
        // Video is taller than container - height constrained
        displayHeight = containerHeight;
        displayWidth = containerHeight * videoAspect;
      }

      setVideoDisplaySize({ width: displayWidth, height: displayHeight });
    };

    // Update on video metadata load
    video.addEventListener('loadedmetadata', updateVideoSize);
    // Update on resize
    window.addEventListener('resize', updateVideoSize);
    // Initial calculation if video already has dimensions
    updateVideoSize();

    return () => {
      video.removeEventListener('loadedmetadata', updateVideoSize);
      window.removeEventListener('resize', updateVideoSize);
    };
  }, [videoRef]);

  // Clear initializing state when video starts playing or has duration
  useEffect(() => {
    if (playbackState.duration > 0 || playbackState.isPlaying) {
      setIsInitializing(false);
    }
  }, [playbackState.duration, playbackState.isPlaying]);

  // Reset hide timer
  const resetHideTimer = useCallback(() => {
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
    }

    setShowBanners(true);

    // Auto-hide after 3 seconds of inactivity (whether playing or paused)
    hideTimeoutRef.current = window.setTimeout(() => {
      setShowBanners(false);
    }, 3000);
  }, []);

  // Show banners with slide-in animation after loading completes
  useEffect(() => {
    const showLoadingState = externalLoading || (!streamUrl && !externalError);
    const showError = externalError || playbackState.error;

    // When loading finishes and we haven't shown initial banners yet, slide them in
    if (!showLoadingState && !showError && !isInitializing && !hasShownInitialBanners) {
      setHasShownInitialBanners(true);
      // Small delay to ensure the banners are rendered before animating
      requestAnimationFrame(() => {
        resetHideTimer();
      });
    }
  }, [externalLoading, streamUrl, externalError, playbackState.error, isInitializing, hasShownInitialBanners, resetHideTimer]);

  // Show banners on mouse movement
  const handleMouseMove = useCallback(() => {
    resetHideTimer();
  }, [resetHideTimer]);

  // Wrapper for play that notifies parent
  const handlePlay = useCallback(() => {
    play();
    if (onPlay) {
      onPlay(playbackState.currentTime * 1000); // Convert to ms
    }
  }, [play, onPlay, playbackState.currentTime]);

  // Wrapper for pause that notifies parent
  const handlePause = useCallback(() => {
    pause();
    if (onPause) {
      onPause(playbackState.currentTime * 1000); // Convert to ms
    }
  }, [pause, onPause, playbackState.currentTime]);

  // Click/tap handler for video area
  const handleVideoClick = useCallback(
    (e: React.MouseEvent) => {
      // Don't handle if clicking on banners
      if ((e.target as HTMLElement).closest('.player-banner')) return;

      // On touch devices, tap shows/hides banners instead of toggling play/pause
      if (isTouchDevice) {
        if (hideTimeoutRef.current) {
          clearTimeout(hideTimeoutRef.current);
          hideTimeoutRef.current = null;
        }

        if (showBanners) {
          // Hide banners immediately on tap
          setShowBanners(false);
        } else {
          // Show banners and auto-hide after 3 seconds if playing
          setShowBanners(true);
          if (playbackState.isPlaying) {
            hideTimeoutRef.current = window.setTimeout(() => {
              setShowBanners(false);
            }, 3000);
          }
        }
        return;
      }

      // On desktop, click toggles play/pause
      if (playbackState.isPlaying) {
        handlePause();
      } else {
        handlePlay();
      }
    },
    [isTouchDevice, showBanners, playbackState.isPlaying, handlePlay, handlePause]
  );

  // Skip controls
  const handleSkipBack = useCallback(() => {
    seek(Math.max(0, playbackState.currentTime - 10));
  }, [playbackState.currentTime, seek]);

  const handleSkipForward = useCallback(() => {
    seek(Math.min(playbackState.duration, playbackState.currentTime + 30));
  }, [playbackState.currentTime, playbackState.duration, seek]);

  // Mobile scrubbing preview callbacks
  const handleScrubStart = useCallback(() => {
    setIsScrubbing(true);
    // Keep banners visible while scrubbing
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
  }, []);

  const handleScrubEnd = useCallback(() => {
    setIsScrubbing(false);
    setScrubPreviewUrl(null);
    // Restart hide timer after scrubbing ends
    if (playbackState.isPlaying) {
      hideTimeoutRef.current = window.setTimeout(() => {
        setShowBanners(false);
      }, 3000);
    }
  }, [playbackState.isPlaying]);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleScrubPreview = useCallback((thumbnailUrl: string | null, _time: number) => {
    setScrubPreviewUrl(thumbnailUrl);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only handle if player is focused
      if (!containerRef.current?.contains(document.activeElement) && document.activeElement !== document.body) {
        return;
      }

      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault();
          if (playbackState.isPlaying) {
            handlePause();
          } else {
            handlePlay();
          }
          break;
        case 'f':
          e.preventDefault();
          toggleFullscreen();
          break;
        case 'm':
          e.preventDefault();
          toggleMute();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          handleSkipBack();
          break;
        case 'ArrowRight':
          e.preventDefault();
          handleSkipForward();
          break;
        case 'ArrowUp':
          e.preventDefault();
          setVolume(Math.min(1, playbackState.volume + 0.1));
          break;
        case 'ArrowDown':
          e.preventDefault();
          setVolume(Math.max(0, playbackState.volume - 0.1));
          break;
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [playbackState, handlePlay, handlePause, handleSkipBack, handleSkipForward, setVolume, toggleMute, toggleFullscreen]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
      }
    };
  }, []);

  const showLoadingState = externalLoading || (!streamUrl && !externalError);
  const showError = externalError || playbackState.error;

  return (
    <div
      ref={containerRef}
      className={`relative bg-black overflow-hidden ${className}`}
      onMouseMove={!isTouchDevice ? handleMouseMove : undefined}
      onMouseLeave={!isTouchDevice ? () => playbackState.isPlaying && setShowBanners(false) : undefined}
      onClick={handleVideoClick}
      tabIndex={0}
    >
      {/* Video element */}
      {streamUrl && !showLoadingState && !showError && (
        <>
          <video
            ref={videoRef}
            className={`w-full h-full object-contain transition-opacity duration-150 ${
              isScrubbing && scrubPreviewUrl ? 'opacity-0' : 'opacity-100'
            }`}
            playsInline
          />
          {/* Fullscreen scrub preview (mobile only) - matches video display size */}
          {isScrubbing && scrubPreviewUrl && isTouchDevice && (
            <div className="absolute inset-0 flex items-center justify-center bg-black">
              <img
                src={scrubPreviewUrl}
                alt=""
                className="object-contain"
                style={videoDisplaySize ? {
                  maxWidth: videoDisplaySize.width,
                  maxHeight: videoDisplaySize.height,
                  width: '100%',
                  height: '100%'
                } : {
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain'
                }}
              />
            </div>
          )}
          {/* Transparent overlay to capture mouse events over video */}
          <div
            className="absolute inset-0"
            onMouseMove={!isTouchDevice ? handleMouseMove : undefined}
          />
        </>
      )}

      {/* Initial loading overlay (full black background) */}
      {(showLoadingState || isInitializing) && !showError && (
        <div className="absolute inset-0 flex items-center justify-center bg-black">
          <div className="flex flex-col items-center space-y-4">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-plex-orange" />
            <span className="text-white text-sm">
              {showLoadingState ? 'Preparing stream...' : 'Loading...'}
            </span>
          </div>
        </div>
      )}

      {/* Buffering spinner (transparent overlay, no text) */}
      {playbackState.isBuffering && !showLoadingState && !isInitializing && !showError && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-plex-orange" />
        </div>
      )}

      {/* Error overlay */}
      {showError && (
        <div className="absolute inset-0 flex items-center justify-center bg-black">
          <div className="text-center p-8">
            <p className="text-red-400 text-lg mb-4">{showError}</p>
            <div className="flex gap-4 justify-center">
              {onRetry && (
                <Button
                  onClick={(e) => {
                    e.stopPropagation();
                    onRetry();
                  }}
                  className="bg-plex-orange hover:bg-plex-orange/90 text-white"
                >
                  Try Again
                </Button>
              )}
              <Button
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                variant="secondary"
                className="border-white/30 text-white hover:bg-white/10"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Top Banner - slides down from top */}
      {!showLoadingState && !showError && (
        <div
          className={`player-banner absolute top-0 left-0 right-0 transform transition-transform duration-300 ease-in-out ${
            showBanners ? 'translate-y-0' : '-translate-y-full'
          }`}
          onMouseMove={handleMouseMove}
        >
          <TopBanner
            clearLogo={clearLogo}
            title={title}
            subtitle={subtitle}
            onClose={onClose}
          />
        </div>
      )}

      {/* Bottom Banner - slides up from bottom */}
      {!showLoadingState && !showError && (
        <div
          className={`player-banner absolute bottom-0 left-0 right-0 transform transition-transform duration-300 ease-in-out ${
            showBanners ? 'translate-y-0' : 'translate-y-full'
          }`}
          onMouseMove={handleMouseMove}
        >
          <BottomBanner
            title={title}
            year={year}
            playbackState={playbackState}
            sessionId={sessionId}
            hasPreviewThumbnails={hasPreviewThumbnails}
            onPlay={handlePlay}
            onPause={handlePause}
            onSeek={seek}
            onSkipBack={handleSkipBack}
            onSkipForward={handleSkipForward}
            onStop={onClose}
            onVolumeChange={setVolume}
            onToggleMute={toggleMute}
            onToggleFullscreen={toggleFullscreen}
            isFullscreen={playbackState.isFullscreen}
            onScrubStart={handleScrubStart}
            onScrubEnd={handleScrubEnd}
            onScrubPreview={isTouchDevice ? handleScrubPreview : undefined}
          />
        </div>
      )}
    </div>
  );
};

PlexPlayer.displayName = 'PlexPlayer';
