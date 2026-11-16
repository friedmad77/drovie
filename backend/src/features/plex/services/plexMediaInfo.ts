import plexService from './plexService';
import { plexFetch } from './plexHttpClient';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('PlexMediaInfo');

/**
 * The technical facts about a title's file that the detail hero shows as
 * badges, in the Apple TV style (4K, Dolby Vision, Dolby Atmos, CC).
 * Every field is null/false when unknown, so clients render nothing rather
 * than guess.
 */
export interface PlexMediaInfo {
  resolution: '4K' | 'HD' | 'SD' | null;
  hdr: 'Dolby Vision' | 'HDR10+' | 'HDR10' | 'HLG' | null;
  audio: 'Dolby Atmos' | 'DTS:X' | null;
  channels: '7.1' | '5.1' | null;
  subtitles: boolean;
}

export const EMPTY_MEDIA_INFO: PlexMediaInfo = {
  resolution: null,
  hdr: null,
  audio: null,
  channels: null,
  subtitles: false,
};

 
type PlexMedia = any;
type PlexStream = any;

const RESOLUTION_RANK: Record<string, number> = { '4K': 3, HD: 2, SD: 1 };

function resolutionOf(media: PlexMedia): PlexMediaInfo['resolution'] {
  const r = String(media?.videoResolution ?? '').toLowerCase();
  if (r === '4k' || r === '2160') return '4K';
  if (r === '1080' || r === '720') return 'HD';
  if (r) return 'SD';
  const width = Number(media?.width);
  if (width >= 3200) return '4K';
  if (width >= 1200) return 'HD';
  if (width > 0) return 'SD';
  return null;
}

function streamsOf(media: PlexMedia): PlexStream[] {
  const parts: any[] = Array.isArray(media?.Part) ? media.Part : [];
  return parts.flatMap((p) => (Array.isArray(p?.Stream) ? p.Stream : []));
}

const label = (s: PlexStream) =>
  `${s?.displayTitle ?? ''} ${s?.extendedDisplayTitle ?? ''} ${s?.title ?? ''}`.toLowerCase();

function hdrOf(streams: PlexStream[]): PlexMediaInfo['hdr'] {
  const video = streams.filter((s) => Number(s?.streamType) === 1);
  if (video.some((s) => s?.DOVIPresent === true || s?.DOVIPresent === '1' || /\bdovi\b|dolby vision/.test(label(s)))) {
    return 'Dolby Vision';
  }
  if (video.some((s) => label(s).includes('hdr10+'))) return 'HDR10+';
  if (video.some((s) => String(s?.colorTrc ?? '').toLowerCase() === 'smpte2084' || label(s).includes('hdr10'))) {
    return 'HDR10';
  }
  if (video.some((s) => String(s?.colorTrc ?? '').toLowerCase() === 'arib-std-b67' || /\bhlg\b/.test(label(s)))) {
    return 'HLG';
  }
  return null;
}

function audioOf(streams: PlexStream[]): PlexMediaInfo['audio'] {
  const audio = streams.filter((s) => Number(s?.streamType) === 2);
  let format: PlexMediaInfo['audio'] = null;
  if (audio.some((s) => label(s).includes('atmos'))) format = 'Dolby Atmos';
  else if (audio.some((s) => /dts[:-]?x\b/.test(label(s)) || String(s?.profile ?? '').toLowerCase() === 'dts:x')) {
    format = 'DTS:X';
  }
  return format;
}

function channelsOf(media: PlexMedia, streams: PlexStream[]): PlexMediaInfo['channels'] {
  const counts = [Number(media?.audioChannels), ...streams.filter((s) => Number(s?.streamType) === 2).map((s) => Number(s?.channels))]
    .filter((n) => Number.isFinite(n));
  const max = counts.length ? Math.max(...counts) : 0;
  if (max >= 8) return '7.1';
  if (max >= 6) return '5.1';
  return null;
}

/**
 * Reduce a Plex item's Media array to badges. With several versions of the
 * file, the best one wins (highest resolution, then the first listed).
 */
export function extractMediaInfo(mediaArray: unknown): PlexMediaInfo {
  const media: PlexMedia[] = Array.isArray(mediaArray) ? mediaArray : [];
  if (media.length === 0) return { ...EMPTY_MEDIA_INFO };

  const best = media.reduce((a, b) =>
    (RESOLUTION_RANK[resolutionOf(b) ?? ''] ?? 0) > (RESOLUTION_RANK[resolutionOf(a) ?? ''] ?? 0) ? b : a
  );
  const streams = streamsOf(best);
  const audio = audioOf(streams);

  return {
    resolution: resolutionOf(best),
    hdr: hdrOf(streams),
    audio,
    channels: audio ? null : channelsOf(best, streams),
    subtitles: media.some((m) => streamsOf(m).some((s) => Number(s?.streamType) === 3)),
  };
}
 

const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; info: PlexMediaInfo }>();

async function fetchMetadata(baseUrl: string, token: string, path: string) {
  const response = await plexFetch(`${baseUrl}${path}`, {
    headers: { Accept: 'application/json', 'X-Plex-Token': token },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
   
  const data = (await response.json()) as any;
  return data?.MediaContainer?.Metadata?.[0] ?? null;
}

/**
 * Media info for a Plex rating key. A show or season has no file of its own,
 * so it reports its first episode's.
 */
export async function getMediaInfo(ratingKey: string): Promise<PlexMediaInfo> {
  const hit = cache.get(ratingKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.info;

  try {
    const { serverUrl, token } = await plexService.getPlexConfig();
    if (!serverUrl || !token) return { ...EMPTY_MEDIA_INFO };

    let item = await fetchMetadata(serverUrl, token, `/library/metadata/${ratingKey}`);
    if (item && (item.type === 'show' || item.type === 'season')) {
      const leaf = await fetchMetadata(
        serverUrl,
        token,
        `/library/metadata/${ratingKey}/allLeaves?X-Plex-Container-Start=0&X-Plex-Container-Size=1`
      );
      // The leaves listing omits streams, so read the episode itself.
      item = leaf?.ratingKey ? await fetchMetadata(serverUrl, token, `/library/metadata/${leaf.ratingKey}`) : null;
    }

    const info = extractMediaInfo(item?.Media);
    cache.set(ratingKey, { at: Date.now(), info });
    return info;
  } catch (error) {
    logger.debug(`Media info lookup failed for ${ratingKey}: ${error instanceof Error ? error.message : String(error)}`);
    return { ...EMPTY_MEDIA_INFO };
  }
}
