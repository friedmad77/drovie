/**
 * Hook for managing HLS video playback with hls.js
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import Hls from 'hls.js';
import { PlaybackState } from '../types';
import { getStreamAuthHeaders } from '../services/streamingApi';

interface UseHlsPlayerOptions {
  streamUrl: string | null;
  resumeOffset?: number;
  autoPlay?: boolean;
  onProgress?: (timeMs: number) => void;
  onSeek?: (timeMs: number) => void;
  onEnded?: () => void;
}

interface UseHlsPlayerResult {
  videoRef: React.RefObject<HTMLVideoElement>;
  playbackState: PlaybackState;
  play: () => void;
  pause: () => void;
  seek: (time: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  toggleFullscreen: () => void;
  destroy: () => void;
}

const initialPlaybackState: PlaybackState = {
  isPlaying: false,
  isPaused: true,
  isBuffering: false,
  currentTime: 0,
  duration: 0,
  volume: 1,
  isMuted: false,
  isFullscreen: false,
  error: null
};

export function useHlsPlayer({
  streamUrl,
  resumeOffset = 0,
  autoPlay = false,
  onProgress,
  onSeek,
  onEnded
}: UseHlsPlayerOptions): UseHlsPlayerResult {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const progressIntervalRef = useRef<number | null>(null);
  const networkRetryCountRef = useRef<number>(0);
  const maxNetworkRetries = 3;

  const [playbackState, setPlaybackState] = useState<PlaybackState>(initialPlaybackState);

  // Initialize HLS when stream URL changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !streamUrl) return;

    // Clean up previous instance
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    // Reset retry counter for new stream
    networkRetryCountRef.current = 0;

    // Check for native HLS support (Safari)
    // Note: Safari's native HLS doesn't support custom headers easily
    // For now, we'll use hls.js if available, which works in Safari too
    if (video.canPlayType('application/vnd.apple.mpegurl') && !Hls.isSupported()) {
      // Fallback for very old Safari versions without hls.js support
      video.src = streamUrl;
      if (resumeOffset > 0) {
        video.currentTime = resumeOffset / 1000;
      }
      if (autoPlay) {
        video.play().catch(err => {
          // Ignore AbortError - happens when play() is interrupted by new load or unmount
          if (err.name !== 'AbortError') {
            console.error('Autoplay failed:', err);
          }
        });
      }
    } else if (Hls.isSupported()) {
      const authHeaders = getStreamAuthHeaders();
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 90,
        // Add auth headers to all XHR requests
        xhrSetup: (xhr: XMLHttpRequest) => {
          Object.entries(authHeaders).forEach(([key, value]) => {
            xhr.setRequestHeader(key, value);
          });
        }
      });

      hls.loadSource(streamUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (resumeOffset > 0) {
          video.currentTime = resumeOffset / 1000;
        }
        if (autoPlay) {
          video.play().catch(err => {
            // Ignore AbortError - happens when play() is interrupted by new load or unmount
            if (err.name !== 'AbortError') {
              console.error('Autoplay failed:', err);
            }
          });
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              // Check if it's an HTTP error that won't be fixed by retrying
              if (data.response && data.response.code !== undefined && data.response.code >= 400) {
                const responseCode = data.response.code;
                console.error(`HTTP error ${responseCode}: ${data.response.text || 'Stream unavailable'}`);
                setPlaybackState(prev => ({
                  ...prev,
                  error: responseCode === 404
                    ? 'Stream session expired or not found'
                    : responseCode === 400
                    ? 'Stream temporarily unavailable. Please try again.'
                    : `Stream error (${responseCode})`
                }));
                hls.destroy();
              } else {
                // Transient network error - try to recover with limited retries
                networkRetryCountRef.current++;
                if (networkRetryCountRef.current <= maxNetworkRetries) {
                  console.error(`Network error, trying to recover (attempt ${networkRetryCountRef.current}/${maxNetworkRetries})...`);
                  hls.startLoad();
                } else {
                  console.error('Network error: max retries exceeded');
                  setPlaybackState(prev => ({
                    ...prev,
                    error: 'Unable to connect to stream. Please try again.'
                  }));
                  hls.destroy();
                }
              }
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              console.error('Media error, trying to recover...');
              hls.recoverMediaError();
              break;
            default:
              console.error('Fatal error:', data);
              setPlaybackState(prev => ({
                ...prev,
                error: 'Playback error occurred'
              }));
              hls.destroy();
              break;
          }
        }
      });

      // Reset retry count when manifest is successfully loaded
      hls.on(Hls.Events.MANIFEST_LOADED, () => {
        networkRetryCountRef.current = 0;
      });

      hlsRef.current = hls;
    } else {
      setPlaybackState(prev => ({
        ...prev,
        error: 'HLS playback is not supported in this browser'
      }));
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [streamUrl, resumeOffset, autoPlay]);

  // Set up video event listeners
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handlePlay = () => {
      setPlaybackState(prev => ({
        ...prev,
        isPlaying: true,
        isPaused: false
      }));
    };

    const handlePause = () => {
      setPlaybackState(prev => ({
        ...prev,
        isPlaying: false,
        isPaused: true
      }));
    };

    const handleTimeUpdate = () => {
      setPlaybackState(prev => ({
        ...prev,
        currentTime: video.currentTime
      }));
    };

    const handleDurationChange = () => {
      setPlaybackState(prev => ({
        ...prev,
        duration: video.duration
      }));
    };

    const handleVolumeChange = () => {
      setPlaybackState(prev => ({
        ...prev,
        volume: video.volume,
        isMuted: video.muted
      }));
    };

    const handleWaiting = () => {
      setPlaybackState(prev => ({
        ...prev,
        isBuffering: true
      }));
    };

    const handleCanPlay = () => {
      setPlaybackState(prev => ({
        ...prev,
        isBuffering: false
      }));
    };

    const handleEnded = () => {
      setPlaybackState(prev => ({
        ...prev,
        isPlaying: false,
        isPaused: true
      }));
      onEnded?.();
    };

    const handleError = () => {
      setPlaybackState(prev => ({
        ...prev,
        error: 'Video playback error'
      }));
    };

    video.addEventListener('play', handlePlay);
    video.addEventListener('pause', handlePause);
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('durationchange', handleDurationChange);
    video.addEventListener('volumechange', handleVolumeChange);
    video.addEventListener('waiting', handleWaiting);
    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('ended', handleEnded);
    video.addEventListener('error', handleError);

    return () => {
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('durationchange', handleDurationChange);
      video.removeEventListener('volumechange', handleVolumeChange);
      video.removeEventListener('waiting', handleWaiting);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('ended', handleEnded);
      video.removeEventListener('error', handleError);
    };
  }, [onEnded]);

  // Progress reporting interval
  useEffect(() => {
    if (!onProgress || !playbackState.isPlaying) {
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }
      return;
    }

    progressIntervalRef.current = window.setInterval(() => {
      const video = videoRef.current;
      if (video) {
        onProgress(video.currentTime * 1000);
      }
    }, 10000); // Report every 10 seconds

    return () => {
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
      }
    };
  }, [playbackState.isPlaying, onProgress]);

  // Fullscreen change listener
  useEffect(() => {
    const handleFullscreenChange = () => {
      setPlaybackState(prev => ({
        ...prev,
        isFullscreen: !!document.fullscreenElement
      }));
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const play = useCallback(() => {
    videoRef.current?.play().catch(err => {
      // Ignore AbortError - happens when play() is interrupted by new load or unmount
      if (err.name !== 'AbortError') {
        console.error('Play failed:', err);
      }
    });
  }, []);

  const pause = useCallback(() => {
    videoRef.current?.pause();
  }, []);

  const seek = useCallback((time: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      // Report seek position immediately so the new position is saved
      // Uses onSeek (with 'paused' state) to actually persist to Plex
      if (onSeek) {
        onSeek(time * 1000);
      }
    }
  }, [onSeek]);

  const setVolume = useCallback((volume: number) => {
    if (videoRef.current) {
      videoRef.current.volume = Math.max(0, Math.min(1, volume));
    }
  }, []);

  const toggleMute = useCallback(() => {
    if (videoRef.current) {
      videoRef.current.muted = !videoRef.current.muted;
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current || videoRef.current?.parentElement;
    if (!container) return;

    if (document.fullscreenElement) {
      document.exitFullscreen().catch(console.error);
    } else {
      container.requestFullscreen().catch(console.error);
    }
  }, []);

  const destroy = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current);
    }
  }, []);

  return {
    videoRef,
    playbackState,
    play,
    pause,
    seek,
    setVolume,
    toggleMute,
    toggleFullscreen,
    destroy
  };
}
