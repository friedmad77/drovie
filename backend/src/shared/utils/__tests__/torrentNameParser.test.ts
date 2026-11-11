import {
  parseTorrentName,
  calculateEncodeQualityScore,
  ParsedTorrentName
} from '../torrentNameParser';

describe('torrentNameParser', () => {
  describe('parseTorrentName', () => {
    describe('video codec detection', () => {
      it('should detect x265/HEVC variants', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x265').videoCodec).toBe('x265');
        expect(parseTorrentName('Movie.2024.1080p.BluRay.H.265').videoCodec).toBe('x265');
        expect(parseTorrentName('Movie.2024.1080p.BluRay.H265').videoCodec).toBe('x265');
        expect(parseTorrentName('Movie.2024.1080p.BluRay.HEVC').videoCodec).toBe('x265');
      });

      it('should detect x264/H.264 variants', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x264').videoCodec).toBe('x264');
        expect(parseTorrentName('Movie.2024.1080p.BluRay.H.264').videoCodec).toBe('x264');
        expect(parseTorrentName('Movie.2024.1080p.BluRay.H264').videoCodec).toBe('x264');
      });

      it('should detect AVC', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.REMUX.AVC').videoCodec).toBe('AVC');
      });

      it('should detect AV1', () => {
        expect(parseTorrentName('Movie.2024.1080p.WEB-DL.AV1').videoCodec).toBe('AV1');
      });

      it('should detect XviD and DivX', () => {
        expect(parseTorrentName('Movie.2024.DVDRip.XviD').videoCodec).toBe('XviD');
        expect(parseTorrentName('Movie.2024.DVDRip.DivX').videoCodec).toBe('DivX');
      });

      it('should return null for unknown codec', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay').videoCodec).toBeNull();
      });
    });

    describe('audio codec detection', () => {
      it('should detect TrueHD Atmos', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.TrueHD.7.1.Atmos').audioCodec).toBe('TrueHD Atmos');
      });

      it('should detect TrueHD without Atmos', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.TrueHD.7.1').audioCodec).toBe('TrueHD');
      });

      it('should detect DTS-HD MA', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.DTS-HD.MA.5.1').audioCodec).toBe('DTS-HD MA');
        expect(parseTorrentName('Movie.2024.1080p.BluRay.DTS-HD MA 5.1').audioCodec).toBe('DTS-HD MA');
      });

      it('should detect DTS:X', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.DTS-X').audioCodec).toBe('DTS:X');
      });

      it('should detect DTS-HD', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.DTS-HD.5.1').audioCodec).toBe('DTS-HD');
      });

      it('should detect DDP Atmos / E-AC-3 Atmos', () => {
        expect(parseTorrentName('Movie.2024.1080p.WEB-DL.DDP5.1.Atmos').audioCodec).toBe('DDP Atmos');
      });

      it('should detect DDP / E-AC-3', () => {
        expect(parseTorrentName('Movie.2024.1080p.WEB-DL.DDP5.1').audioCodec).toBe('DDP');
        expect(parseTorrentName('Movie.2024.1080p.WEB-DL.E-AC-3').audioCodec).toBe('DDP');
      });

      it('should detect DD / AC3', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.AC3').audioCodec).toBe('DD');
      });

      it('should detect FLAC', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.FLAC').audioCodec).toBe('FLAC');
      });

      it('should detect AAC', () => {
        expect(parseTorrentName('Movie.2024.720p.WEBRip.AAC').audioCodec).toBe('AAC');
      });

      it('should detect DTS (base)', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.DTS.5.1').audioCodec).toBe('DTS');
      });

      it('should return null for unknown audio', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay').audioCodec).toBeNull();
      });
    });

    describe('HDR detection', () => {
      it('should detect Dolby Vision + HDR10+', () => {
        expect(parseTorrentName('Movie.2024.2160p.BluRay.DV.HDR10+').hdr).toBe('DV HDR10+');
      });

      it('should detect Dolby Vision alone', () => {
        expect(parseTorrentName('Movie.2024.2160p.BluRay.DoVi').hdr).toBe('Dolby Vision');
        expect(parseTorrentName('Movie.2024.2160p.BluRay.DV.HDR').hdr).toBe('Dolby Vision');
      });

      it('should detect HDR10+', () => {
        expect(parseTorrentName('Movie.2024.2160p.BluRay.HDR10+').hdr).toBe('HDR10+');
      });

      it('should detect HDR10', () => {
        expect(parseTorrentName('Movie.2024.2160p.BluRay.HDR10').hdr).toBe('HDR10');
      });

      it('should detect generic HDR', () => {
        expect(parseTorrentName('Movie.2024.2160p.WEB-DL.HDR').hdr).toBe('HDR');
      });

      it('should detect HLG', () => {
        expect(parseTorrentName('Movie.2024.2160p.BluRay.HLG').hdr).toBe('HLG');
      });

      it('should return null for SDR content', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x264').hdr).toBeNull();
      });
    });

    describe('bit depth detection', () => {
      it('should detect 10-bit', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x265.10bit').bitDepth).toBe('10-bit');
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x265.10-bit').bitDepth).toBe('10-bit');
      });

      it('should detect 8-bit', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x264.8bit').bitDepth).toBe('8-bit');
      });

      it('should detect Hi10P as 10-bit', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.Hi10P').bitDepth).toBe('10-bit');
      });

      it('should return null when not specified', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x264').bitDepth).toBeNull();
      });
    });

    describe('REMUX detection', () => {
      it('should detect REMUX', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.REMUX.AVC').isRemux).toBe(true);
      });

      it('should not detect REMUX when not present', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x264').isRemux).toBe(false);
      });
    });

    describe('PROPER/REPACK detection', () => {
      it('should detect PROPER', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.PROPER.x264').isProper).toBe(true);
      });

      it('should detect REPACK', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.REPACK.x264').isRepack).toBe(true);
      });
    });

    describe('release group detection', () => {
      it('should extract release group from end of title', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x264-GROUP').releaseGroup).toBe('GROUP');
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x264-FGT').releaseGroup).toBe('FGT');
      });

      it('should ignore file extensions', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x264-GROUP.mkv').releaseGroup).toBe('GROUP');
      });

      it('should return null when no group', () => {
        expect(parseTorrentName('Movie.2024.1080p.BluRay.x264').releaseGroup).toBeNull();
      });
    });
  });

  describe('calculateEncodeQualityScore', () => {
    it('should score a REMUX with lossless audio highest', () => {
      const parsed: ParsedTorrentName = {
        videoCodec: 'AVC',
        audioCodec: 'TrueHD Atmos',
        hdr: 'Dolby Vision',
        bitDepth: '10-bit',
        isRemux: true,
        isProper: false,
        isRepack: false,
        releaseGroup: 'GROUP'
      };
      const result = calculateEncodeQualityScore(parsed);
      expect(result.score).toBeGreaterThanOrEqual(85);
    });

    it('should score x265 + DTS-HD MA higher than x264 + AAC', () => {
      const highQuality: ParsedTorrentName = {
        videoCodec: 'x265',
        audioCodec: 'DTS-HD MA',
        hdr: null,
        bitDepth: '10-bit',
        isRemux: false,
        isProper: false,
        isRepack: false,
        releaseGroup: null
      };
      const lowQuality: ParsedTorrentName = {
        videoCodec: 'x264',
        audioCodec: 'AAC',
        hdr: null,
        bitDepth: null,
        isRemux: false,
        isProper: false,
        isRepack: false,
        releaseGroup: null
      };
      const highScore = calculateEncodeQualityScore(highQuality);
      const lowScore = calculateEncodeQualityScore(lowQuality);
      expect(highScore.score).toBeGreaterThan(lowScore.score);
    });

    it('should differentiate HDR content from SDR', () => {
      const hdrParsed: ParsedTorrentName = {
        videoCodec: 'x265',
        audioCodec: 'DDP',
        hdr: 'HDR10',
        bitDepth: '10-bit',
        isRemux: false,
        isProper: false,
        isRepack: false,
        releaseGroup: null
      };
      const sdrParsed: ParsedTorrentName = {
        videoCodec: 'x265',
        audioCodec: 'DDP',
        hdr: null,
        bitDepth: null,
        isRemux: false,
        isProper: false,
        isRepack: false,
        releaseGroup: null
      };
      const hdrScore = calculateEncodeQualityScore(hdrParsed);
      const sdrScore = calculateEncodeQualityScore(sdrParsed);
      expect(hdrScore.score).toBeGreaterThan(sdrScore.score);
    });

    it('should give a low score for minimal encode info', () => {
      const minimal: ParsedTorrentName = {
        videoCodec: null,
        audioCodec: null,
        hdr: null,
        bitDepth: null,
        isRemux: false,
        isProper: false,
        isRepack: false,
        releaseGroup: null
      };
      const result = calculateEncodeQualityScore(minimal);
      expect(result.score).toBeLessThan(35);
    });

    it('should include detected parts in the description', () => {
      const parsed = parseTorrentName('Movie.2024.2160p.BluRay.x265.10bit.HDR.TrueHD.7.1.Atmos-GROUP');
      const result = calculateEncodeQualityScore(parsed);
      expect(result.detected).toContain('x265');
      expect(result.detected).toContain('TrueHD Atmos');
      expect(result.detected).toContain('HDR');
      expect(result.detected).toContain('10-bit');
    });

    it('should handle real-world torrent names', () => {
      const titles = [
        'The.Matrix.1999.2160p.UHD.BluRay.REMUX.HDR.HEVC.Atmos.TrueHD7.1-GROUP',
        'The.Matrix.1999.1080p.BluRay.x264.DTS-HD.MA.5.1-GROUP',
        'The.Matrix.1999.1080p.WEB-DL.DD5.1.H.264-GROUP',
        'The.Matrix.1999.720p.WEBRip.x264.AAC-GROUP',
        'The.Matrix.1999.1080p.BluRay.x265.10bit.DDP5.1.Atmos-GROUP',
      ];

      const scores = titles.map(t => {
        const parsed = parseTorrentName(t);
        return { title: t, ...calculateEncodeQualityScore(parsed) };
      });

      // REMUX with Atmos should rank highest
      expect(scores[0].score).toBeGreaterThan(scores[1].score);
      // BluRay x264 DTS-HD MA should rank above WEB-DL DD H.264
      expect(scores[1].score).toBeGreaterThan(scores[2].score);
      // x264+AAC (index 3) should rank below x264+DTS-HD MA (index 1)
      expect(scores[3].score).toBeLessThan(scores[1].score);
    });
  });
});
