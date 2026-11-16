import { extractMediaInfo, EMPTY_MEDIA_INFO } from '../plexMediaInfo';

const media = (overrides: Record<string, unknown>, streams: Record<string, unknown>[] = []) => ({
  ...overrides,
  Part: [{ Stream: streams }],
});

describe('extractMediaInfo', () => {
  it('returns nothing for a missing Media array', () => {
    expect(extractMediaInfo(undefined)).toEqual(EMPTY_MEDIA_INFO);
    expect(extractMediaInfo([])).toEqual(EMPTY_MEDIA_INFO);
  });

  it('reads a 4K Dolby Vision + Atmos file with subtitles', () => {
    const info = extractMediaInfo([
      media({ videoResolution: '4k', audioChannels: 8 }, [
        { streamType: 1, DOVIPresent: true, displayTitle: '4K DoVi/HDR10 (HEVC Main 10)' },
        { streamType: 2, channels: 8, displayTitle: 'English (TRUEHD 7.1 Atmos)' },
        { streamType: 3, displayTitle: 'English (SRT)' },
      ]),
    ]);
    expect(info).toEqual({ resolution: '4K', hdr: 'Dolby Vision', audio: 'Dolby Atmos', channels: null, subtitles: true });
  });

  it('falls back to HDR10 from the transfer function and to a channel count', () => {
    const info = extractMediaInfo([
      media({ videoResolution: '1080', audioChannels: 6 }, [
        { streamType: 1, colorTrc: 'smpte2084', displayTitle: '1080p (HEVC Main 10)' },
        { streamType: 2, channels: 6, displayTitle: 'English (EAC3 5.1)' },
      ]),
    ]);
    expect(info).toEqual({ resolution: 'HD', hdr: 'HDR10', audio: null, channels: '5.1', subtitles: false });
  });

  it('picks the best of several versions', () => {
    const info = extractMediaInfo([
      media({ videoResolution: '720' }),
      media({ videoResolution: '4k' }, [{ streamType: 1, colorTrc: 'arib-std-b67' }]),
    ]);
    expect(info.resolution).toBe('4K');
    expect(info.hdr).toBe('HLG');
  });

  it('labels standard definition and plain stereo as nothing special', () => {
    const info = extractMediaInfo([media({ videoResolution: 'sd', audioChannels: 2 })]);
    expect(info).toEqual({ resolution: 'SD', hdr: null, audio: null, channels: null, subtitles: false });
  });
});
