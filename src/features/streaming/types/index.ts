/**
 * Streaming feature types
 */

export interface StreamSession {
  sessionId: string;
  streamUrl: string;
  duration: number;
  resumeOffset: number;
  hasPreviewThumbnails: boolean;
  subtitles: SubtitleTrack[];
  audioTracks: AudioTrack[];
}

export interface SubtitleTrack {
  id: string;
  language: string;
  title: string;
  codec: string;
}

export interface AudioTrack {
  id: string;
  language: string;
  title: string;
  codec: string;
}

export interface PlaybackState {
  isPlaying: boolean;
  isPaused: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  isFullscreen: boolean;
  error: string | null;
}

export interface StreamingQuality {
  value: 'auto' | '1080' | '720' | '480' | '360';
  label: string;
  bitrate?: number;
}

export const STREAMING_QUALITIES: StreamingQuality[] = [
  { value: 'auto', label: 'Auto' },
  { value: '1080', label: '1080p', bitrate: 12000 },
  { value: '720', label: '720p', bitrate: 4000 },
  { value: '480', label: '480p', bitrate: 2000 },
  { value: '360', label: '360p', bitrate: 1000 }
];
