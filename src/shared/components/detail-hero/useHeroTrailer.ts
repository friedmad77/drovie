import { useEffect, useState } from 'react';
import { apiClient } from '../../utils/apiClient';

/**
 * Where the hero's trailer comes from.
 *
 * `streamUrl` is a direct, muted-playable MP4 from the yt-dlp endpoint the
 * native apps use. It is preferred because a bare `<video>` has no YouTube
 * chrome and tells us exactly when the first frame is on screen. It can still
 * fail in the browser: YouTube signs those URLs for the server's IP, so a
 * viewer on another network gets a 403. `youtubeKey` is always kept as the
 * fallback, played through a muted embed.
 */
export interface HeroTrailerSource {
  youtubeKey: string;
  streamUrl: string | null;
  /** True when the direct stream carries audio (a muxed format). */
  streamHasAudio: boolean;
}

interface VideosResponse {
  results?: Array<{ key: string; site?: string; type?: string }>;
}

interface StreamResponse {
  url?: string;
  videoUrl?: string;
  audioUrl?: string;
}

// One lookup per title per page load. Navigating movie → season → show and
// back must not refetch, and the stream endpoint runs yt-dlp on a miss.
const sourceCache = new Map<string, Promise<HeroTrailerSource | null>>();

async function resolveSource(contentType: 'movie' | 'tv', tmdbId: string): Promise<HeroTrailerSource | null> {
  const videosEndpoint = contentType === 'tv' ? `/api/tv/${tmdbId}/videos` : `/api/movies/${tmdbId}/videos`;
  const res = await fetch(videosEndpoint);
  if (!res.ok) return null;
  const data = (await res.json()) as VideosResponse;
  // The backend already filters to YouTube trailers and sorts best-first.
  const key = data.results?.find((v) => !!v.key)?.key;
  if (!key) return null;

  let streamUrl: string | null = null;
  let streamHasAudio = false;
  try {
    const stream = await apiClient.get<StreamResponse>(`/api/movies/youtube/${key}/stream`, { cache: false });
    streamUrl = stream.url || stream.videoUrl || null;
    // When the backend found only split formats, `url` is the video-only one.
    streamHasAudio = !!stream.url && !(stream.videoUrl && stream.url === stream.videoUrl);
  } catch {
    // 404 (no Apple-playable format) or 503 (yt-dlp failed): embed only.
  }
  return { youtubeKey: key, streamUrl, streamHasAudio };
}

export function useHeroTrailer(
  contentType: 'movie' | 'tv' | undefined,
  tmdbId: string | number | null | undefined,
  enabled: boolean,
): HeroTrailerSource | null {
  const [source, setSource] = useState<HeroTrailerSource | null>(null);

  useEffect(() => {
    setSource(null);
    if (!enabled || !contentType || tmdbId == null || tmdbId === '') return;
    const cacheKey = `${contentType}:${tmdbId}`;
    let promise = sourceCache.get(cacheKey);
    if (!promise) {
      promise = resolveSource(contentType, String(tmdbId)).catch(() => null);
      sourceCache.set(cacheKey, promise);
      // A failed lookup is not remembered, so the next visit can retry.
      promise.then((result) => {
        if (!result) sourceCache.delete(cacheKey);
      });
    }
    let cancelled = false;
    promise.then((result) => {
      if (!cancelled) setSource(result);
    });
    return () => {
      cancelled = true;
    };
  }, [contentType, tmdbId, enabled]);

  return source;
}

/** Test seam: forget every cached lookup. */
export function __resetHeroTrailerCache(): void {
  sourceCache.clear();
}
