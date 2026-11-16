import { describe, it, expect } from 'vitest';
import { qualityBadges } from '../../../src/shared/components/detail-hero/qualityBadges';

describe('qualityBadges', () => {
  it('orders resolution, HDR, audio, then CC', () => {
    expect(
      qualityBadges({ resolution: '4K', hdr: 'Dolby Vision', audio: 'Dolby Atmos', channels: null, subtitles: true }).map((b) => b.label)
    ).toEqual(['4K', 'Dolby Vision', 'Dolby Atmos', 'CC']);
  });

  it('shows the channel layout only when there is no immersive audio format', () => {
    expect(qualityBadges({ resolution: 'HD', hdr: null, audio: null, channels: '5.1', subtitles: false }).map((b) => b.label)).toEqual(['HD', '5.1']);
  });

  it('shows nothing for standard definition or no info', () => {
    expect(qualityBadges({ resolution: 'SD', hdr: null, audio: null, channels: null, subtitles: false })).toEqual([]);
    expect(qualityBadges(null)).toEqual([]);
  });
});
