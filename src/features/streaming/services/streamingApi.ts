/**
 * Streaming API service
 * Handles communication with backend streaming endpoints
 */

import { StreamSession } from '../types';

// Use runtime hostname detection like apiClient does
const isDevelopment = typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
const API_BASE = isDevelopment ? 'http://localhost:3001' : '';
const BASE_URL = `${API_BASE}/api/plex/stream`;

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem('authToken');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
  };
}

/**
 * Check if in-app streaming is enabled
 */
export async function isStreamingEnabled(): Promise<boolean> {
  try {
    const response = await fetch(`${BASE_URL}/enabled`, {
      headers: getAuthHeaders(),
      credentials: 'include'
    });

    if (!response.ok) {
      console.error('Streaming enabled check failed:', response.status, response.statusText);
      return false;
    }

    const data = await response.json();
    return data.enabled === true;
  } catch (error) {
    console.error('Error checking streaming status:', error);
    return false;
  }
}

/**
 * Create a streaming session for a media item
 */
export async function createStreamSession(
  ratingKey: string,
  quality?: string
): Promise<StreamSession | null> {
  try {
    const response = await fetch(`${BASE_URL}/session`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ ratingKey, quality })
    });

    if (!response.ok) {
      const error = await response.json();
      console.error('Failed to create stream session:', error);
      return null;
    }

    const session = await response.json();

    // Convert relative stream URL to absolute URL
    // The backend returns a relative path like /api/plex/stream/proxy/...
    // We need to prepend the API_BASE for development
    if (session.streamUrl && session.streamUrl.startsWith('/')) {
      session.streamUrl = `${API_BASE}${session.streamUrl}`;
    }

    return session;
  } catch (error) {
    console.error('Error creating stream session:', error);
    return null;
  }
}

/**
 * Update playback progress (for saving resume position)
 */
export async function updatePlaybackProgress(
  sessionId: string,
  timeMs: number,
  state: 'playing' | 'paused' | 'stopped'
): Promise<boolean> {
  try {
    const response = await fetch(`${BASE_URL}/progress`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ sessionId, timeMs, state })
    });

    return response.ok;
  } catch (error) {
    console.error('Error updating playback progress:', error);
    return false;
  }
}

/**
 * Send timeline update for Plex dashboard "Now Playing" visibility
 * Should be called periodically (every 10-30 seconds) while playing
 */
export async function sendTimelineUpdate(
  sessionId: string,
  timeMs: number,
  state: 'playing' | 'paused' | 'stopped'
): Promise<boolean> {
  try {
    const response = await fetch(`${BASE_URL}/timeline`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ sessionId, timeMs, state })
    });

    return response.ok;
  } catch (error) {
    console.error('Error sending timeline update:', error);
    return false;
  }
}

/**
 * End a streaming session
 */
export async function endStreamSession(sessionId: string): Promise<boolean> {
  try {
    const response = await fetch(`${BASE_URL}/session/${sessionId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include'
    });

    return response.ok;
  } catch (error) {
    console.error('Error ending stream session:', error);
    return false;
  }
}

/**
 * Get the proxy URL for streaming
 * Note: Returns a full URL to handle both development and production
 */
export function getStreamProxyUrl(sessionId: string): string {
  return `${BASE_URL}/proxy/${sessionId}/master.m3u8`;
}

/**
 * Get auth headers for streaming requests
 * Exported for use by HLS loader configuration
 */
export function getStreamAuthHeaders(): Record<string, string> {
  return getAuthHeaders();
}
