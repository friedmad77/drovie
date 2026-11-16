/** Mirrors `PlexMediaInfo` in backend/src/features/plex/services/plexMediaInfo.ts. */
export interface MediaInfo {
  resolution: '4K' | 'HD' | 'SD' | null;
  hdr: 'Dolby Vision' | 'HDR10+' | 'HDR10' | 'HLG' | null;
  audio: 'Dolby Atmos' | 'DTS:X' | null;
  channels: '7.1' | '5.1' | null;
  subtitles: boolean;
}

/** The badges for a set of media info, in the Apple TV order. */
export function qualityBadges(info: MediaInfo | null): Array<{ key: string; label: string; filled?: boolean; title: string }> {
  if (!info) return [];
  const badges: Array<{ key: string; label: string; filled?: boolean; title: string }> = [];
  if (info.resolution === '4K' || info.resolution === 'HD') {
    badges.push({ key: 'res', label: info.resolution, filled: true, title: info.resolution === '4K' ? '4K Ultra HD' : 'High definition' });
  }
  if (info.hdr) badges.push({ key: 'hdr', label: info.hdr, title: info.hdr });
  if (info.audio) badges.push({ key: 'audio', label: info.audio, title: info.audio });
  else if (info.channels) badges.push({ key: 'ch', label: info.channels, title: `${info.channels} surround` });
  if (info.subtitles) badges.push({ key: 'cc', label: 'CC', title: 'Subtitles available' });
  return badges;
}

