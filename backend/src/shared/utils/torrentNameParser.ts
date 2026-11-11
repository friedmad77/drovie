/**
 * Torrent Name Parser
 *
 * Extracts detailed quality attributes from torrent filenames to enable
 * fine-grained quality differentiation between torrents of the same resolution.
 *
 * Torrent naming conventions follow a well-established pattern:
 *   Title.Year.Resolution.Source.VideoCodec.AudioCodec-ReleaseGroup
 *
 * Example: "Movie.2024.1080p.BluRay.REMUX.AVC.DTS-HD.MA.5.1-GROUP"
 */

export interface ParsedTorrentName {
  videoCodec: string | null;
  audioCodec: string | null;
  hdr: string | null;
  bitDepth: string | null;
  isRemux: boolean;
  isProper: boolean;
  isRepack: boolean;
  releaseGroup: string | null;
}

/**
 * Hierarchical quality tiers for video codecs.
 * Higher values = better quality/efficiency.
 */
export const VIDEO_CODEC_SCORES: Record<string, number> = {
  'AV1': 100,
  'x265': 90,
  'H.265': 90,
  'HEVC': 90,
  'x264': 70,
  'H.264': 70,
  'AVC': 70,
  'VP9': 65,
  'MPEG-4': 30,
  'XviD': 20,
  'DivX': 20,
  'MPEG-2': 15,
};

/**
 * Hierarchical quality tiers for audio codecs.
 * Higher values = better audio quality.
 */
export const AUDIO_CODEC_SCORES: Record<string, number> = {
  'TrueHD Atmos': 100,
  'TrueHD': 95,
  'DTS-HD MA': 95,
  'DTS-HD': 85,
  'DTS:X': 90,
  'FLAC': 85,
  'LPCM': 85,
  'DDP Atmos': 80,
  'DDP': 70,
  'DD': 60,
  'AC3': 60,
  'DTS': 60,
  'AAC': 50,
  'MP3': 30,
};

/**
 * HDR format scores.
 * Higher values = better dynamic range capability.
 */
export const HDR_SCORES: Record<string, number> = {
  'DV HDR10+': 100,
  'Dolby Vision': 95,
  'HDR10+': 90,
  'HDR10': 80,
  'HDR': 70,
  'HLG': 60,
  'SDR': 0,
};

/**
 * Parse a torrent filename to extract quality attributes.
 */
export function parseTorrentName(title: string): ParsedTorrentName {
  return {
    videoCodec: extractVideoCodec(title),
    audioCodec: extractAudioCodec(title),
    hdr: extractHDR(title),
    bitDepth: extractBitDepth(title),
    isRemux: detectRemux(title),
    isProper: /\bPROPER\b/i.test(title),
    isRepack: /\bREPACK\b/i.test(title),
    releaseGroup: extractReleaseGroup(title),
  };
}

function extractVideoCodec(title: string): string | null {
  const t = title;

  if (/\bAV1\b/i.test(t)) return 'AV1';
  if (/\bx\.?265\b/i.test(t) || /\bH\.?265\b/i.test(t) || /\bHEVC\b/i.test(t)) return 'x265';
  if (/\bx\.?264\b/i.test(t) || /\bH\.?264\b/i.test(t)) return 'x264';
  if (/\bAVC\b/.test(t)) return 'AVC';
  if (/\bVP9\b/i.test(t)) return 'VP9';
  if (/\bXviD\b/i.test(t)) return 'XviD';
  if (/\bDivX\b/i.test(t)) return 'DivX';
  if (/\bMPEG-?4\b/i.test(t)) return 'MPEG-4';
  if (/\bMPEG-?2\b/i.test(t)) return 'MPEG-2';

  return null;
}

function extractAudioCodec(title: string): string | null {
  const t = title;

  if (/\bTrueHD\b.*\bAtmos\b/i.test(t) || /\bAtmos\b.*\bTrueHD\b/i.test(t)) return 'TrueHD Atmos';
  if (/\bTrueHD\b/i.test(t)) return 'TrueHD';

  if (/\bDTS[-. ]?HD[-. ]?MA\b/i.test(t)) return 'DTS-HD MA';
  if (/\bDTS[-. ]?X\b/i.test(t)) return 'DTS:X';
  if (/\bDTS[-. ]?HD\b/i.test(t)) return 'DTS-HD';

  if (/\bDD[P+][-. ]?\d*\.?\d*[-. ]?Atmos\b/i.test(t) || /\bDDP[-. ]?Atmos\b/i.test(t) || /\bE[-. ]?AC[-. ]?3[-. ]?Atmos\b/i.test(t)) return 'DDP Atmos';
  if (/\bDDP\d*\.?\d*\b/i.test(t) || /\bDD[+]\d*\.?\d*\b/i.test(t) || /\bE[-. ]?AC[-. ]?3\b/i.test(t)) return 'DDP';
  if ((/\bDD\d*\.?\d*\b/i.test(t) && !/\bDDP\d*\.?\d*\b/i.test(t) && !/\bDD[+]\d*\.?\d*\b/i.test(t)) || /\bAC[-. ]?3\b/i.test(t) || /\bDolby[-. ]?Digital\b/i.test(t)) return 'DD';

  if (/\bFLAC\b/i.test(t)) return 'FLAC';
  if (/\bLPCM\b/i.test(t)) return 'LPCM';
  if (/\bDTS\b/i.test(t) && !/\bDTS[-. ]?HD\b/i.test(t) && !/\bDTS[-. ]?X\b/i.test(t)) return 'DTS';
  if (/\bAAC\b/i.test(t)) return 'AAC';
  if (/\bMP3\b/i.test(t)) return 'MP3';

  return null;
}

function extractHDR(title: string): string | null {
  const t = title;

  const hasDV = /\b(?:DV|DoVi|Dolby[-. ]?Vision)\b/i.test(t);
  const hasHDR10Plus = /\bHDR10[+P]/i.test(t);
  const hasHDR10 = /\bHDR10\b/i.test(t) && !hasHDR10Plus;
  const hasHDR = /\bHDR\b/i.test(t) && !hasHDR10 && !hasHDR10Plus;
  const hasHLG = /\bHLG\b/i.test(t);

  if (hasDV && hasHDR10Plus) return 'DV HDR10+';
  if (hasDV && (hasHDR10 || hasHDR)) return 'Dolby Vision';
  if (hasDV) return 'Dolby Vision';
  if (hasHDR10Plus) return 'HDR10+';
  if (hasHDR10) return 'HDR10';
  if (hasHDR) return 'HDR';
  if (hasHLG) return 'HLG';

  return null;
}

function extractBitDepth(title: string): string | null {
  const match = title.match(/\b(8|10|12)[-. ]?bit\b/i);
  if (match) return `${match[1]}-bit`;

  if (/\bHi10P?\b/i.test(title)) return '10-bit';

  return null;
}

function detectRemux(title: string): boolean {
  return /\bREMUX\b/i.test(title);
}

function extractReleaseGroup(title: string): string | null {
  const match = title.match(/-([A-Za-z0-9]+)(?:\.[a-z]{2,4})?$/);
  if (match) {
    const group = match[1];
    const falsePositives = ['dl', 'DL', 'rip', 'Rip', 'rarbg', 'RARBG', 'eztv', 'EZTV',
      'mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm'];
    if (falsePositives.some(fp => fp.toLowerCase() === group.toLowerCase())) {
      return null;
    }
    return group;
  }
  return null;
}

/**
 * Calculate a composite "encode quality" score (0-100) from parsed attributes.
 * This score differentiates torrents of the same resolution and source.
 */
export function calculateEncodeQualityScore(parsed: ParsedTorrentName): {
  score: number;
  detected: string;
  reasoning: string;
} {
  let score = 0;
  let maxPossible = 0;
  const detectedParts: string[] = [];
  const reasons: string[] = [];

  // Video codec (0-40 points, 40% weight)
  maxPossible += 40;
  if (parsed.videoCodec) {
    const codecKey = Object.keys(VIDEO_CODEC_SCORES).find(
      k => k.toLowerCase() === parsed.videoCodec!.toLowerCase()
    );
    const codecScore = codecKey ? VIDEO_CODEC_SCORES[codecKey] : 40;
    const points = (codecScore / 100) * 40;
    score += points;
    detectedParts.push(parsed.videoCodec);
    reasons.push(`Video: ${parsed.videoCodec} (${Math.round(points)}/40)`);
  } else {
    score += 15;
    reasons.push('Video: Unknown codec (15/40)');
  }

  // Audio codec (0-25 points, 25% weight)
  maxPossible += 25;
  if (parsed.audioCodec) {
    const audioKey = Object.keys(AUDIO_CODEC_SCORES).find(
      k => k.toLowerCase() === parsed.audioCodec!.toLowerCase()
    );
    const audioScore = audioKey ? AUDIO_CODEC_SCORES[audioKey] : 40;
    const points = (audioScore / 100) * 25;
    score += points;
    detectedParts.push(parsed.audioCodec);
    reasons.push(`Audio: ${parsed.audioCodec} (${Math.round(points)}/25)`);
  } else {
    score += 10;
    reasons.push('Audio: Unknown codec (10/25)');
  }

  // HDR (0-20 points, 20% weight)
  maxPossible += 20;
  if (parsed.hdr) {
    const hdrKey = Object.keys(HDR_SCORES).find(
      k => k.toLowerCase() === parsed.hdr!.toLowerCase()
    );
    const hdrScore = hdrKey ? HDR_SCORES[hdrKey] : 50;
    const points = (hdrScore / 100) * 20;
    score += points;
    detectedParts.push(parsed.hdr);
    reasons.push(`HDR: ${parsed.hdr} (${Math.round(points)}/20)`);
  } else {
    reasons.push('HDR: Not detected (0/20)');
  }

  // Bit depth bonus (0-5 points)
  maxPossible += 5;
  if (parsed.bitDepth) {
    const depth = parseInt(parsed.bitDepth);
    if (depth >= 10) {
      score += 5;
      detectedParts.push(parsed.bitDepth);
      reasons.push(`Bit depth: ${parsed.bitDepth} (5/5)`);
    } else {
      score += 2;
      detectedParts.push(parsed.bitDepth);
      reasons.push(`Bit depth: ${parsed.bitDepth} (2/5)`);
    }
  }

  // REMUX bonus (0-10 points)
  maxPossible += 10;
  if (parsed.isRemux) {
    score += 10;
    detectedParts.push('REMUX');
    reasons.push('REMUX: Yes, lossless from disc (+10)');
  }

  // Normalize to 0-100
  const normalizedScore = Math.min(100, Math.round((score / maxPossible) * 100));

  // PROPER/REPACK slight bonus (doesn't affect score range but improves over base)
  let bonusNote = '';
  if (parsed.isProper) bonusNote = ' [PROPER]';
  if (parsed.isRepack) bonusNote = ' [REPACK]';

  const detected = detectedParts.length > 0
    ? detectedParts.join(' / ') + bonusNote
    : 'No encode details detected' + bonusNote;

  const reasoning = reasons.length > 0
    ? reasons.join('; ')
    : 'No video/audio codec, HDR, or bit depth info found in torrent name';

  return { score: normalizedScore, detected, reasoning };
}
