/**
 * Hook for managing Plex streaming sessions
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { StreamSession } from '../types';
import {
  createStreamSession,
  endStreamSession,
  updatePlaybackProgress,
  sendTimelineUpdate,
  isStreamingEnabled
} from '../services/streamingApi';

interface UsePlexStreamOptions {
  ratingKey: string;
  autoPlay?: boolean;
  quality?: string;
}

interface UsePlexStreamResult {
  session: StreamSession | null;
  isLoading: boolean;
  error: string | null;
  isEnabled: boolean;
  startSession: () => Promise<void>;
  endSession: () => Promise<void>;
  reportProgress: (timeMs: number, state: 'playing' | 'paused' | 'stopped') => Promise<void>;
  reportTimeline: (timeMs: number, state: 'playing' | 'paused' | 'stopped') => Promise<void>;
}

export function usePlexStream({ ratingKey, quality }: UsePlexStreamOptions): UsePlexStreamResult {
  const [session, setSession] = useState<StreamSession | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isEnabled, setIsEnabled] = useState(false);

  const sessionRef = useRef<StreamSession | null>(null);
  const sessionEndedRef = useRef<boolean>(false);
  // Track when session was ended to prevent immediate restart
  const sessionEndedAtRef = useRef<number>(0);

  // Check if streaming is enabled on mount
  useEffect(() => {
    isStreamingEnabled().then(setIsEnabled);
  }, []);

  // Keep ref in sync with state
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const startSession = useCallback(async () => {
    if (!ratingKey) {
      setError('No rating key provided');
      return;
    }

    // Prevent immediate restart after ending a session
    // This guards against race conditions when the modal is closing
    const timeSinceEnd = Date.now() - sessionEndedAtRef.current;
    if (timeSinceEnd < 1000) {
      console.log(`[usePlexStream] Ignoring startSession - session ended ${timeSinceEnd}ms ago`);
      return;
    }

    setIsLoading(true);
    setError(null);
    // Reset the ended flag for new session
    sessionEndedRef.current = false;

    try {
      const newSession = await createStreamSession(ratingKey, quality);

      if (!newSession) {
        throw new Error('Failed to create streaming session');
      }

      setSession(newSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start streaming');
    } finally {
      setIsLoading(false);
    }
  }, [ratingKey, quality]);

  const endSession = useCallback(async () => {
    const currentSession = sessionRef.current;
    if (!currentSession || sessionEndedRef.current) return;

    // Mark session as ended to prevent duplicate calls
    sessionEndedRef.current = true;
    // Record when session ended to prevent immediate restart
    sessionEndedAtRef.current = Date.now();

    try {
      await endStreamSession(currentSession.sessionId);
    } catch (err) {
      console.error('Error ending session:', err);
    } finally {
      setSession(null);
    }
  }, []);

  const reportProgress = useCallback(
    async (timeMs: number, state: 'playing' | 'paused' | 'stopped') => {
      const currentSession = sessionRef.current;
      // Don't send progress updates if session is null or already ended
      if (!currentSession || sessionEndedRef.current) return;

      await updatePlaybackProgress(currentSession.sessionId, timeMs, state);
    },
    []
  );

  // Report timeline update for Plex dashboard "Now Playing" visibility
  const reportTimeline = useCallback(
    async (timeMs: number, state: 'playing' | 'paused' | 'stopped') => {
      const currentSession = sessionRef.current;
      // Don't send timeline updates if session is null or already ended
      if (!currentSession || sessionEndedRef.current) return;

      await sendTimelineUpdate(currentSession.sessionId, timeMs, state);
    },
    []
  );

  // Cleanup on unmount - only if session wasn't already ended
  useEffect(() => {
    return () => {
      const currentSession = sessionRef.current;
      if (currentSession && !sessionEndedRef.current) {
        sessionEndedRef.current = true;
        endStreamSession(currentSession.sessionId).catch(console.error);
      }
    };
  }, []);

  return {
    session,
    isLoading,
    error,
    isEnabled,
    startSession,
    endSession,
    reportProgress,
    reportTimeline
  };
}

/**
 * Hook for checking if streaming is enabled (cached)
 */
export function useStreamingEnabled(): { isEnabled: boolean; isLoading: boolean } {
  const [isEnabled, setIsEnabled] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    isStreamingEnabled()
      .then(setIsEnabled)
      .catch(() => setIsEnabled(false))
      .finally(() => setIsLoading(false));
  }, []);

  return { isEnabled, isLoading };
}
