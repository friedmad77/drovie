/**
 * Picks the YouTube formats a native Apple client can actually play.
 *
 * The consumers are PlexDrop's iOS and tvOS players. iOS stitches separate
 * video and audio streams together with `AVMutableComposition`, and that has
 * two hard requirements:
 *
 * - **Codec.** AVPlayer decodes H.264 (`avc1`) reliably. It cannot decode VP9,
 *   and AV1 only works on recent hardware. yt-dlp labels VP9 and AV1 streams
 *   `ext: 'mp4'` too, so filtering on `ext` alone lets them through.
 * - **Transport.** A composition needs a progressive file. An HLS playlist
 *   (`protocol: 'm3u8_native'`, also labelled `mp4`) has no tracks to insert.
 *
 * YouTube never serves H.264 above 1080p. So a selector that sorts by height
 * first, with no codec check, picks VP9/AV1 for every trailer uploaded at 1440p
 * or 4K. Those were exactly the trailers that silently failed to play (e.g.
 * Dune: Part Three, whose top format is VP9-over-HLS at 2160p), while 1080p
 * uploads worked because H.264 happened to win the bitrate tie-break.
 *
 * The cost is a 1080p ceiling on trailers. AVPlayer couldn't play anything
 * above that from YouTube anyway.
 */

export interface YtDlpFormat {
  url: string;
  ext: string;
  vcodec: string;
  acodec: string;
  protocol?: string;
  height?: number;
  tbr?: number;
  vbr?: number;
  abr?: number;
}

export interface YouTubeFormatSelection {
  /** Muxed H.264+AAC stream (usually 360p), the single-URL fallback. */
  muxed?: YtDlpFormat;
  /** Best H.264 video-only stream. */
  video?: YtDlpFormat;
  /** Best AAC audio-only stream. */
  audio?: YtDlpFormat;
}

const isProgressive = (f: YtDlpFormat): boolean => f.protocol === undefined || f.protocol === 'https';
const isH264 = (codec: string | undefined): boolean => !!codec && codec.startsWith('avc1');
const isAAC = (codec: string | undefined): boolean => !!codec && codec.startsWith('mp4a');
const hasNo = (codec: string | undefined): boolean => codec === 'none';

export function selectYouTubeFormats(formats: YtDlpFormat[]): YouTubeFormatSelection {
  const playable = formats.filter(f => !!f.url && isProgressive(f));

  const video = playable
    .filter(f => isH264(f.vcodec) && hasNo(f.acodec))
    .sort((a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || b.vbr || 0) - (a.tbr || a.vbr || 0))[0];

  const audio = playable
    .filter(f => isAAC(f.acodec) && hasNo(f.vcodec))
    .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0))[0];

  // Muxed: target 720p, closest wins, then bitrate.
  const muxed = playable
    .filter(f => isH264(f.vcodec) && isAAC(f.acodec))
    .sort((a, b) => {
      const aDiff = Math.abs((a.height || 0) - 720);
      const bDiff = Math.abs((b.height || 0) - 720);
      if (aDiff !== bDiff) return aDiff - bDiff;
      return (b.tbr || 0) - (a.tbr || 0);
    })[0];

  return { muxed, video, audio };
}
