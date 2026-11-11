/**
 * PlexPlayerModal component
 * Fullscreen overlay for the Plex video player
 */

import React, { useEffect, useCallback, useRef, useState } from 'react';
import { usePlexStream } from '../hooks/usePlexStream';
import { PlexPlayer } from './PlexPlayer';
import { invalidateWatchStatus } from '../../movies/hooks/useBatchedMovieWatchStatus';

interface PlexPlayerModalProps {
  isOpen: boolean;
  onClose: () => void;
  ratingKey: string;
  title: string;
  subtitle?: string;  // For episode title
  year?: number;
  clearLogo?: string;
  onPlaybackComplete?: () => void;  // For next episode handling
}

export const PlexPlayerModal: React.FC<PlexPlayerModalProps> = ({
  isOpen,
  onClose,
  ratingKey,
  title,
  subtitle,
  year,
  clearLogo,
  onPlaybackComplete
}) => {
  const {
    session,
    isLoading,
    error,
    startSession,
    endSession,
    reportProgress,
    reportTimeline
  } = usePlexStream({ ratingKey });

  // Track last known progress time for sending on close
  const lastProgressTimeRef = useRef<number>(0);

  // Track playback state for timeline updates
  const isPlayingRef = useRef<boolean>(false);
  const timelineIntervalRef = useRef<number | null>(null);

  // Track fade-in animation state
  const [isVisible, setIsVisible] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  // Trigger fade-in when modal opens
  useEffect(() => {
    if (isOpen) {
      // Small delay to ensure the element is mounted before animating
      requestAnimationFrame(() => {
        setIsVisible(true);
      });
    } else {
      setIsVisible(false);
      setIsClosing(false);
    }
  }, [isOpen]);

  // Start session when modal opens
  // Don't start a new session if we're in the process of closing
  useEffect(() => {
    if (isOpen && ratingKey && !session && !isLoading && !isClosing) {
      startSession();
    }
  }, [isOpen, ratingKey, session, isLoading, isClosing, startSession]);

  // Retry wrapper for network resilience on progress updates
  const reportProgressWithRetry = useCallback(
    async (timeMs: number, state: 'playing' | 'paused' | 'stopped') => {
      const maxRetries = 3;
      let attempt = 0;

      while (attempt < maxRetries) {
        try {
          await reportProgress(timeMs, state);
          return; // Success - exit retry loop
        } catch (error) {
          attempt++;

          if (attempt === maxRetries) {
            // Final attempt failed - log but don't block playback
            console.error('Failed to update progress after retries:', error);
            // Don't show toast for background progress updates
            // Just log for debugging purposes
          } else {
            // Retry with exponential backoff: 500ms, 1s, 2s
            await new Promise(resolve =>
              setTimeout(resolve, 500 * Math.pow(2, attempt - 1))
            );
          }
        }
      }
    },
    [reportProgress]
  );

  // Retry wrapper for timeline updates (Plex dashboard visibility)
  const reportTimelineWithRetry = useCallback(
    async (timeMs: number, state: 'playing' | 'paused' | 'stopped') => {
      const maxRetries = 2; // Fewer retries for timeline (less critical than progress)

      for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
          await reportTimeline(timeMs, state);
          return;
        } catch (error) {
          if (attempt === maxRetries - 1) {
            // Timeline failures are less critical - just log
            console.warn('Timeline update failed:', error);
          } else {
            await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
          }
        }
      }
    },
    [reportTimeline]
  );

  // Send periodic timeline updates for Plex dashboard "Now Playing" visibility
  // Every 10 seconds while playing
  useEffect(() => {
    if (!session) return;

    // Delay initial timeline update to allow transcode session to be fully established
    // This prevents 500 errors from the ping endpoint when session isn't ready yet
    const initialTimeoutId = window.setTimeout(async () => {
      try {
        await reportTimeline(lastProgressTimeRef.current || session.resumeOffset || 0, 'playing');
      } catch (error) {
        console.warn('Initial timeline update failed:', error);
      }
    }, 2000); // Wait 2 seconds before first update

    // Set up interval for periodic updates
    timelineIntervalRef.current = window.setInterval(() => {
      if (isPlayingRef.current && lastProgressTimeRef.current > 0) {
        reportTimelineWithRetry(lastProgressTimeRef.current, 'playing');
      }
    }, 10000); // Every 10 seconds

    return () => {
      clearTimeout(initialTimeoutId);
      if (timelineIntervalRef.current) {
        clearInterval(timelineIntervalRef.current);
        timelineIntervalRef.current = null;
      }
      // Note: "stopped" timeline is sent by handleClose, not here
      // to avoid duplicate calls and ensure proper sequencing
    };
  }, [session, reportTimeline, reportTimelineWithRetry]);

  // Clean up session on close - send final progress before ending
  const handleClose = useCallback(async () => {
    // Start fade-out animation
    setIsClosing(true);
    setIsVisible(false);

    // Clear timeline interval
    if (timelineIntervalRef.current) {
      clearInterval(timelineIntervalRef.current);
      timelineIntervalRef.current = null;
    }

    // Send stopped state to both progress (saves resume position) and timeline (removes from dashboard)
    // Important: Send these BEFORE endSession() stops the transcode
    if (lastProgressTimeRef.current > 0) {
      await reportProgress(lastProgressTimeRef.current, 'stopped');
      await reportTimeline(lastProgressTimeRef.current, 'stopped');
    }
    await endSession();

    // Wait for fade-out animation to complete (300ms) plus time for Plex to persist
    await new Promise(resolve => setTimeout(resolve, 500));

    // Invalidate watch status cache to refresh progress bars across the app
    invalidateWatchStatus();
    onClose();
  }, [endSession, onClose, reportProgress, reportTimeline]);

  // Report progress periodically and track last known time
  const handleProgress = useCallback(
    (timeMs: number) => {
      lastProgressTimeRef.current = timeMs;
      isPlayingRef.current = true;
      reportProgressWithRetry(timeMs, 'playing');
    },
    [reportProgressWithRetry]
  );

  // Report seek position immediately with 'paused' state to save resume point
  const handleSeek = useCallback(
    (timeMs: number) => {
      lastProgressTimeRef.current = timeMs;
      isPlayingRef.current = false;
      reportProgressWithRetry(timeMs, 'paused');
      reportTimeline(timeMs, 'paused');
    },
    [reportProgressWithRetry, reportTimeline]
  );

  // Handle pause - send paused state to Plex dashboard
  const handlePause = useCallback(
    (timeMs: number) => {
      lastProgressTimeRef.current = timeMs;
      isPlayingRef.current = false;
      reportProgressWithRetry(timeMs, 'paused');
      reportTimeline(timeMs, 'paused');
    },
    [reportProgressWithRetry, reportTimeline]
  );

  // Handle play/resume - send playing state to Plex dashboard
  const handlePlay = useCallback(
    (timeMs: number) => {
      lastProgressTimeRef.current = timeMs;
      isPlayingRef.current = true;
      reportTimeline(timeMs, 'playing');
    },
    [reportTimeline]
  );

  // Handle video ended
  const handleEnded = useCallback(() => {
    if (session) {
      isPlayingRef.current = false;
      // Only send progress update - timeline will be handled by endSession stopping the transcode
      reportProgress(session.duration, 'stopped');
      // Notify parent of playback completion (for next episode handling)
      if (onPlaybackComplete) {
        onPlaybackComplete();
      }
    }
  }, [session, reportProgress, onPlaybackComplete]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  // Prevent body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen && !isClosing) return null;

  // Fullscreen overlay with fade animation
  return (
    <div
      className={`fixed inset-0 z-[500] bg-black transition-opacity duration-300 ease-in-out ${
        isVisible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <PlexPlayer
        streamUrl={session?.streamUrl || ''}
        title={title}
        subtitle={subtitle}
        year={year}
        clearLogo={clearLogo}
        duration={session?.duration}
        resumeOffset={session?.resumeOffset}
        sessionId={session?.sessionId}
        hasPreviewThumbnails={session?.hasPreviewThumbnails}
        isLoading={isLoading}
        error={error}
        onClose={handleClose}
        onRetry={startSession}
        onProgress={handleProgress}
        onSeek={handleSeek}
        onPause={handlePause}
        onPlay={handlePlay}
        onEnded={handleEnded}
        className="w-full h-full"
      />
    </div>
  );
};

PlexPlayerModal.displayName = 'PlexPlayerModal';
