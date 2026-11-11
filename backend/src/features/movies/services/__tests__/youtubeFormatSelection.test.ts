/// <reference types="jest" />

import { selectYouTubeFormats, YtDlpFormat } from '../youtubeFormatSelection';

const f = (
  id: string,
  vcodec: string,
  acodec: string,
  protocol: string,
  height?: number,
  tbr?: number,
  abr?: number,
): YtDlpFormat => ({ url: `https://example.test/${id}`, ext: id.startsWith('a') ? 'm4a' : 'mp4', vcodec, acodec, protocol, height, tbr, abr });

// Trimmed from `yt-dlp -F` for Dune: Part Three "Final Trailer" (uJqaGLmZpGo),
// captured 2026-11-08 with yt-dlp 2026.10.26 from the prod backend image.
const duneFinalTrailer: YtDlpFormat[] = [
  f('233', 'none', 'unknown', 'm3u8_native'),
  f('234', 'none', 'unknown', 'm3u8_native'),
  f('a139', 'none', 'mp4a.40.5', 'https', undefined, 49, 49),
  f('a140', 'none', 'mp4a.40.2', 'https', undefined, 130, 130),
  f('18', 'avc1.42001E', 'mp4a.40.2', 'https', 360, 500),
  f('136', 'avc1.4D401F', 'none', 'https', 720, 519),
  f('270', 'avc1.640028', 'none', 'm3u8_native', 1080, 2875),
  f('137', 'avc1.640028', 'none', 'https', 1080, 1419),
  f('614', 'vp09.00.40.08', 'none', 'm3u8_native', 1080, 1779),
  f('399', 'av01.0.08M.08', 'none', 'https', 1080, 559),
  f('620', 'vp09.00.50.08', 'none', 'm3u8_native', 1440, 6609),
  f('400', 'av01.0.12M.08', 'none', 'https', 1440, 1705),
  f('625', 'vp09.00.50.08', 'none', 'm3u8_native', 2160, 18440),
  f('401', 'av01.0.12M.08', 'none', 'https', 2160, 4133),
];

const id = (fmt?: YtDlpFormat) => fmt?.url.split('/').pop();

describe('selectYouTubeFormats', () => {
  it('picks progressive H.264 for a 4K upload rather than the taller VP9/AV1 streams', () => {
    const sel = selectYouTubeFormats(duneFinalTrailer);
    expect(id(sel.video)).toBe('137');
    expect(id(sel.audio)).toBe('a140');
    expect(id(sel.muxed)).toBe('18');
  });

  it('never returns an HLS playlist, even when it has the highest bitrate', () => {
    const sel = selectYouTubeFormats(duneFinalTrailer);
    for (const pick of [sel.video, sel.audio, sel.muxed]) {
      expect(pick?.protocol).toBe('https');
    }
  });

  it('returns no video when only VP9/AV1 video-only streams exist', () => {
    const sel = selectYouTubeFormats(duneFinalTrailer.filter(x => !x.vcodec.startsWith('avc1')));
    expect(sel.video).toBeUndefined();
    expect(sel.muxed).toBeUndefined();
    expect(id(sel.audio)).toBe('a140');
  });

  it('treats a missing protocol as progressive', () => {
    const sel = selectYouTubeFormats([{ url: 'https://example.test/x', ext: 'mp4', vcodec: 'avc1.64001F', acodec: 'none', height: 720 }]);
    expect(id(sel.video)).toBe('x');
  });
});
