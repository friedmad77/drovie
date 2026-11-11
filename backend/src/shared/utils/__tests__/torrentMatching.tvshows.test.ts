import { isEpisodeMatch, isSeasonMatch, showQueryVariants } from '../torrentMatching';

describe('TV Show Torrent Matching', () => {
  describe('isEpisodeMatch', () => {
    describe('Year-based disambiguation', () => {
      it('should match "Robin Hood" 2006 with correct year in torrent', () => {
        const torrentTitle = 'Robin.Hood.2006.S01E05.1080p.BluRay.x264';
        const showName = 'Robin Hood';
        const showYear = 2006;

        const result = isEpisodeMatch(torrentTitle, showName, 1, 5, showYear);

        expect(result).toBe(true);
      });

      it('should NOT match "Robin Hood" 2006 with wrong year in torrent', () => {
        const torrentTitle = 'Robin.Hood.2024.S01E05.1080p.WEB-DL.x264';
        const showName = 'Robin Hood';
        const showYear = 2006;  // Show is from 2006, but torrent says 2024

        const result = isEpisodeMatch(torrentTitle, showName, 1, 5, showYear);

        expect(result).toBe(false);
      });

      it('should match with ±1 year tolerance', () => {
        const showName = 'Doctor Who';
        const showYear = 2005;

        // Should match 2004, 2005, 2006
        expect(isEpisodeMatch('Doctor.Who.2004.S01E01.1080p', showName, 1, 1, showYear)).toBe(true);
        expect(isEpisodeMatch('Doctor.Who.2005.S01E01.1080p', showName, 1, 1, showYear)).toBe(true);
        expect(isEpisodeMatch('Doctor.Who.2006.S01E01.1080p', showName, 1, 1, showYear)).toBe(true);

        // Should NOT match 2003 or 2007
        expect(isEpisodeMatch('Doctor.Who.2003.S01E01.1080p', showName, 1, 1, showYear)).toBe(false);
        expect(isEpisodeMatch('Doctor.Who.2007.S01E01.1080p', showName, 1, 1, showYear)).toBe(false);
      });

      it('should still match when year not provided (backward compatibility)', () => {
        const torrentTitle = 'Robin.Hood.S01E05.1080p.WEB-DL.x264';
        const showName = 'Robin Hood';

        const result = isEpisodeMatch(torrentTitle, showName, 1, 5);  // No year

        expect(result).toBe(true);
      });

      it('should match torrents without year when show year is provided', () => {
        const torrentTitle = 'Robin.Hood.S01E05.1080p.WEB-DL.x264';  // No year in title
        const showName = 'Robin Hood';
        const showYear = 2006;

        const result = isEpisodeMatch(torrentTitle, showName, 1, 5, showYear);

        expect(result).toBe(true);
      });
    });

    describe('Robin Hood false match prevention', () => {
      it('should NOT match "Robin Hood" with "The Robin Hood of El Dorado"', () => {
        const torrentTitle = "Kevin Costner's The West S01E05 The Robin Hood of El Dorado";
        const showName = 'Robin Hood';
        const season = 1;
        const episode = 5;

        const result = isEpisodeMatch(torrentTitle, showName, season, episode);

        expect(result).toBe(false);
      });

      it('should match "Robin Hood" with correct torrent', () => {
        const torrentTitle = 'Robin.Hood.S01E05.1080p.WEB-DL.x264';
        const showName = 'Robin Hood';
        const season = 1;
        const episode = 5;

        const result = isEpisodeMatch(torrentTitle, showName, season, episode);

        expect(result).toBe(true);
      });

      it('should match "Robin Hood" with BBC version', () => {
        const torrentTitle = 'Robin.Hood.2006.S01E05.Turk.Flu.1080p.BluRay.x264';
        const showName = 'Robin Hood';
        const season = 1;
        const episode = 5;

        const result = isEpisodeMatch(torrentTitle, showName, season, episode);

        expect(result).toBe(true);
      });
    });

    describe('Basic episode matching', () => {
      it('should match standard s01e01 format', () => {
        const torrentTitle = 'Breaking.Bad.S01E01.1080p.BluRay.x264';
        const showName = 'Breaking Bad';

        expect(isEpisodeMatch(torrentTitle, showName, 1, 1)).toBe(true);
      });

      it('should match s1e1 format (no padding)', () => {
        const torrentTitle = 'The.Wire.s1e1.720p.WEB-DL';
        const showName = 'The Wire';

        expect(isEpisodeMatch(torrentTitle, showName, 1, 1)).toBe(true);
      });

      it('should match 1x01 format', () => {
        const torrentTitle = 'Friends.1x01.The.One.Where.Monica.Gets.a.Roommate.DVDRip';
        const showName = 'Friends';

        expect(isEpisodeMatch(torrentTitle, showName, 1, 1)).toBe(true);
      });

      it('should match season.1.episode.1 format', () => {
        const torrentTitle = 'The.Sopranos.Season.1.Episode.1.1080p';
        const showName = 'The Sopranos';

        expect(isEpisodeMatch(torrentTitle, showName, 1, 1)).toBe(true);
      });
    });

    describe('Punctuation and special characters', () => {
      it('should handle colons in show names', () => {
        const torrentTitle = 'Devils.Advocate.The.John.Wayne.Gacy.Story.S01E02.1080p';
        const showName = "Devil's Advocate: The John Wayne Gacy Story";

        expect(isEpisodeMatch(torrentTitle, showName, 1, 2)).toBe(true);
      });

      it('should handle hyphens and apostrophes', () => {
        const torrentTitle = "Greys.Anatomy.S15E10.HDTV.x264";
        const showName = "Grey's Anatomy";

        expect(isEpisodeMatch(torrentTitle, showName, 15, 10)).toBe(true);
      });

      it('should handle different separators (dots, underscores, hyphens)', () => {
        const showName = 'Game of Thrones';

        expect(isEpisodeMatch('Game.of.Thrones.S01E01', showName, 1, 1)).toBe(true);
        expect(isEpisodeMatch('Game_of_Thrones_S01E01', showName, 1, 1)).toBe(true);
        expect(isEpisodeMatch('Game-of-Thrones-S01E01', showName, 1, 1)).toBe(true);
      });
    });

    describe('False positive prevention', () => {
      it('should NOT match substring show names in unrelated content', () => {
        const torrentTitle = 'The.Office.S03E05.The.Coup.1080p';
        const showName = 'The Coup'; // Actual show "The Coup" should not match

        expect(isEpisodeMatch(torrentTitle, showName, 3, 5)).toBe(false);
      });

      it('should NOT match when episode number differs', () => {
        const torrentTitle = 'Breaking.Bad.S01E02.1080p.BluRay.x264';
        const showName = 'Breaking Bad';

        expect(isEpisodeMatch(torrentTitle, showName, 1, 1)).toBe(false);
      });

      it('should NOT match when season number differs', () => {
        const torrentTitle = 'Breaking.Bad.S02E01.1080p.BluRay.x264';
        const showName = 'Breaking Bad';

        expect(isEpisodeMatch(torrentTitle, showName, 1, 1)).toBe(false);
      });

      it('should NOT match partial show names', () => {
        const torrentTitle = 'Star.Trek.Discovery.S01E05.1080p';
        const showName = 'Star Trek'; // Different show

        expect(isEpisodeMatch(torrentTitle, showName, 1, 5)).toBe(false);
      });

      it('should NOT match when show name words appear separately', () => {
        // This is the key improvement - no word-based fallback
        const torrentTitle = 'The.Adventures.of.Sherlock.Holmes.S01E01.1080p';
        const showName = 'Sherlock'; // Just "Sherlock", not "The Adventures of Sherlock Holmes"

        expect(isEpisodeMatch(torrentTitle, showName, 1, 1)).toBe(false);
      });
    });

    describe('Episode number variations', () => {
      it('should match double-digit episodes', () => {
        const torrentTitle = 'The.Office.S05E14.Lecture.Circuit.Part.1.1080p';
        const showName = 'The Office';

        expect(isEpisodeMatch(torrentTitle, showName, 5, 14)).toBe(true);
      });

      it('should match high season numbers', () => {
        const torrentTitle = 'Law.and.Order.SVU.S24E03.720p.HDTV';
        const showName = 'Law and Order SVU';

        expect(isEpisodeMatch(torrentTitle, showName, 24, 3)).toBe(true);
      });
    });

    describe('Year-based show disambiguation', () => {
      it('should match correct version when year is in title', () => {
        const torrentTitle2006 = 'Doctor.Who.2005.S01E01.Rose.1080p.BluRay';
        const torrentTitle1963 = 'Doctor.Who.1963.S01E01.An.Unearthly.Child.DVDRip';
        const showName = 'Doctor Who';

        // Both should match - year doesn't affect episode matching
        expect(isEpisodeMatch(torrentTitle2006, showName, 1, 1)).toBe(true);
        expect(isEpisodeMatch(torrentTitle1963, showName, 1, 1)).toBe(true);
      });
    });
  });

  describe('isSeasonMatch', () => {
    describe('Robin Hood false match prevention', () => {
      it('should NOT match "Robin Hood" season pack with "The Robin Hood of El Dorado"', () => {
        const torrentTitle = "Kevin Costner's The West S01 Complete The Robin Hood Era";
        const showName = 'Robin Hood';
        const season = 1;

        const result = isSeasonMatch(torrentTitle, showName, season);

        expect(result).toBe(false);
      });

      it('should match "Robin Hood" with correct season pack', () => {
        const torrentTitle = 'Robin.Hood.S01.Complete.1080p.BluRay.x264';
        const showName = 'Robin Hood';
        const season = 1;

        const result = isSeasonMatch(torrentTitle, showName, season);

        expect(result).toBe(true);
      });
    });

    describe('Year matching (complete series packs)', () => {
      const wrongYearPack = 'Robin.Hood.2025.S01-S02.Complete.Series.1080p.WEB-DL';

      it('should NOT match a complete series pack for a different-year show when showYear is given', () => {
        expect(isSeasonMatch(wrongYearPack, 'Robin Hood', 1, 2006)).toBe(false);
      });

      it('should match a complete series pack for the same-year show', () => {
        expect(isSeasonMatch('Robin.Hood.2006.S01-S03.Complete.Series.1080p', 'Robin Hood', 1, 2006)).toBe(true);
      });

      it('should still match a pack with no year in the title when showYear is given', () => {
        expect(isSeasonMatch('Robin.Hood.S01-S03.Complete.Series.1080p', 'Robin Hood', 1, 2006)).toBe(true);
      });

      it('accepts any year when showYear is omitted (why callers must pass it)', () => {
        expect(isSeasonMatch(wrongYearPack, 'Robin Hood', 1)).toBe(true);
      });
    });

    describe('Dotted initialisms (P.I. vs PI vs P I)', () => {
      // "Magnum, P.I." is written three ways by release groups; all must match,
      // or a good pack like the OFT one below is silently rejected.
      it.each([
        'Magnum PI 1980 S01 1080p BluRay x264-OFT',
        'Magnum P I 1980 S01 REMASTERED 1080p BluRay x264-GUACAMOLE',
        'Magnum.P.I.1980.S01.1080p.BluRay',
        'Magnum P.I. S01 720p'
      ])('matches "%s" for show "Magnum, P.I."', (title) => {
        expect(isSeasonMatch(title, 'Magnum, P.I.', 1, 1980)).toBe(true);
      });

      it('still rejects a wrong-year pack written with collapsed initials', () => {
        expect(isSeasonMatch('Magnum PI 2018 S01 1080p', 'Magnum, P.I.', 1, 1980)).toBe(false);
      });

      it('collapses longer initialisms like S.W.A.T.', () => {
        expect(isSeasonMatch('SWAT 2017 S01 1080p WEB', 'S.W.A.T.', 1, 2017)).toBe(true);
        expect(isSeasonMatch('S W A T 2017 S01 1080p WEB', 'S.W.A.T.', 1, 2017)).toBe(true);
      });

      it('leaves a lone single-letter word alone', () => {
        // "A" must not fuse with the next word into "aman".
        expect(isSeasonMatch('A Man in Full S01 1080p', 'A Man in Full', 1)).toBe(true);
        expect(isSeasonMatch('Aman in Full S01 1080p', 'A Man in Full', 1)).toBe(false);
      });

      it('matches episodes written with collapsed initials', () => {
        expect(isEpisodeMatch('Magnum PI S01E03 1080p BluRay', 'Magnum, P.I.', 1, 3)).toBe(true);
      });
    });

    describe('showQueryVariants', () => {
      it('adds a collapsed-initialism variant so trackers find both spellings', () => {
        expect(showQueryVariants('Magnum, P.I.')).toEqual(['Magnum, P.I.', 'Magnum PI']);
        expect(showQueryVariants('S.W.A.T.')).toEqual(['S.W.A.T.', 'SWAT']);
      });

      it('returns just the name when there are no initialisms', () => {
        expect(showQueryVariants('Breaking Bad')).toEqual(['Breaking Bad']);
        expect(showQueryVariants('A Man in Full')).toEqual(['A Man in Full']);
        // A comma alone is not a reason to send a second query.
        expect(showQueryVariants('Love, Death & Robots')).toEqual(['Love, Death & Robots']);
      });
    });

    describe('Basic season pack matching', () => {
      it('should match standard S01 format', () => {
        const torrentTitle = 'Breaking.Bad.S01.Complete.1080p.BluRay.x264';
        const showName = 'Breaking Bad';

        expect(isSeasonMatch(torrentTitle, showName, 1)).toBe(true);
      });

      it('should match Season.01 format', () => {
        const torrentTitle = 'The.Wire.Season.01.1080p.WEB-DL';
        const showName = 'The Wire';

        expect(isSeasonMatch(torrentTitle, showName, 1)).toBe(true);
      });

      it('should match Season 1 format (no padding)', () => {
        const torrentTitle = 'Friends.Season.1.Complete.DVDRip';
        const showName = 'Friends';

        expect(isSeasonMatch(torrentTitle, showName, 1)).toBe(true);
      });

      it('should match with spaces around season number', () => {
        const torrentTitle = 'Game.of.Thrones S08 Complete.1080p';
        const showName = 'Game of Thrones';

        expect(isSeasonMatch(torrentTitle, showName, 8)).toBe(true);
      });
    });

    describe('Episode exclusion', () => {
      it('should NOT match individual episodes (s01e01 pattern)', () => {
        const torrentTitle = 'Breaking.Bad.S01E01.1080p.BluRay.x264';
        const showName = 'Breaking Bad';

        expect(isSeasonMatch(torrentTitle, showName, 1)).toBe(false);
      });

      it('should NOT match individual episodes (1x01 pattern)', () => {
        const torrentTitle = 'The.Wire.1x05.720p.WEB-DL';
        const showName = 'The Wire';

        expect(isSeasonMatch(torrentTitle, showName, 1)).toBe(false);
      });

      it('should NOT match when episode number is mentioned', () => {
        const torrentTitle = 'Friends.Season.1.Episode.5.DVDRip';
        const showName = 'Friends';

        expect(isSeasonMatch(torrentTitle, showName, 1)).toBe(false);
      });
    });

    describe('Punctuation handling', () => {
      it('should handle colons in show names', () => {
        const torrentTitle = 'Devils.Advocate.The.John.Wayne.Gacy.Story.S01.Complete';
        const showName = "Devil's Advocate: The John Wayne Gacy Story";

        expect(isSeasonMatch(torrentTitle, showName, 1)).toBe(true);
      });

      it('should handle apostrophes and hyphens', () => {
        const torrentTitle = "Greys.Anatomy.Season.15.Complete.1080p";
        const showName = "Grey's Anatomy";

        expect(isSeasonMatch(torrentTitle, showName, 15)).toBe(true);
      });
    });

    describe('False positive prevention', () => {
      it('should NOT match wrong season number', () => {
        const torrentTitle = 'Breaking.Bad.S02.Complete.1080p.BluRay.x264';
        const showName = 'Breaking Bad';

        expect(isSeasonMatch(torrentTitle, showName, 1)).toBe(false);
      });

      it('should NOT match partial show names', () => {
        const torrentTitle = 'Star.Trek.Discovery.S01.Complete.1080p';
        const showName = 'Star Trek'; // Different from "Star Trek Discovery"

        expect(isSeasonMatch(torrentTitle, showName, 1)).toBe(false);
      });

      it('should NOT match substring show names', () => {
        const torrentTitle = 'The.Office.US.S05.Complete.1080p';
        const showName = 'Office'; // Too generic

        expect(isSeasonMatch(torrentTitle, showName, 5)).toBe(false);
      });

      it('should NOT match when show name words appear separately', () => {
        // This is the key improvement - no word-based fallback
        const torrentTitle = 'The.Adventures.of.Sherlock.Holmes.S01.Complete.1080p';
        const showName = 'Sherlock'; // Different show

        expect(isSeasonMatch(torrentTitle, showName, 1)).toBe(false);
      });
    });

    describe('High season numbers', () => {
      it('should match double-digit season numbers', () => {
        const torrentTitle = 'Law.and.Order.SVU.S24.Complete.720p.HDTV';
        const showName = 'Law and Order SVU';

        expect(isSeasonMatch(torrentTitle, showName, 24)).toBe(true);
      });

      it('should handle .S01. with dots around it', () => {
        const torrentTitle = 'The.Simpsons.S12.1080p.AMZN.WEB-DL';
        const showName = 'The Simpsons';

        expect(isSeasonMatch(torrentTitle, showName, 12)).toBe(true);
      });
    });
  });
});
