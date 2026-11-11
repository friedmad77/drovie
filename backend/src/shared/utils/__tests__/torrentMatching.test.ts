import { isMovieMatch } from '../torrentMatching';

describe('isMovieMatch', () => {
  describe('Predator franchise disambiguation', () => {
    it('should NOT match "Predator: Badlands" with "Predator: Killer of Killers"', () => {
      const torrentTitle = 'Predator.Killer.of.Killers.2024.1080p.WEB-DL.x264';
      const movieTitle = 'Predator: Badlands';
      const year = 2025;

      const result = isMovieMatch(torrentTitle, movieTitle, year);

      expect(result).toBe(false);
    });

    it('should match "Predator: Badlands" with correct torrent', () => {
      const torrentTitle = 'Predator.Badlands.2025.1080p.WEB-DL.x264';
      const movieTitle = 'Predator: Badlands';
      const year = 2025;

      const result = isMovieMatch(torrentTitle, movieTitle, year);

      expect(result).toBe(true);
    });

    it('should match "Predator: Killer of Killers" with correct torrent', () => {
      const torrentTitle = 'Predator.Killer.of.Killers.2024.1080p.BluRay.x264';
      const movieTitle = 'Predator: Killer of Killers';
      const year = 2024;

      const result = isMovieMatch(torrentTitle, movieTitle, year);

      expect(result).toBe(true);
    });

    it('should handle colon variations in torrent titles', () => {
      const torrentTitle1 = 'Predator: Badlands (2025) 1080p';
      const torrentTitle2 = 'Predator - Badlands 2025 1080p';
      const movieTitle = 'Predator: Badlands';
      const year = 2025;

      expect(isMovieMatch(torrentTitle1, movieTitle, year)).toBe(true);
      expect(isMovieMatch(torrentTitle2, movieTitle, year)).toBe(true);
    });
  });

  describe('Year validation', () => {
    it('should accept year within ±1 tolerance', () => {
      const torrentTitle = 'Test.Movie.2024.1080p';
      const movieTitle = 'Test Movie';

      expect(isMovieMatch(torrentTitle, movieTitle, 2024)).toBe(true);
      expect(isMovieMatch(torrentTitle, movieTitle, 2023)).toBe(true);
      expect(isMovieMatch(torrentTitle, movieTitle, 2025)).toBe(true);
    });

    it('should reject year outside tolerance', () => {
      const torrentTitle = 'Test.Movie.2024.1080p';
      const movieTitle = 'Test Movie';

      expect(isMovieMatch(torrentTitle, movieTitle, 2022)).toBe(false);
      expect(isMovieMatch(torrentTitle, movieTitle, 2026)).toBe(false);
    });

    it('should match when year not provided', () => {
      const torrentTitle = 'Test.Movie.2024.1080p';
      const movieTitle = 'Test Movie';

      expect(isMovieMatch(torrentTitle, movieTitle)).toBe(true);
    });
  });

  describe('Title normalization', () => {
    it('should handle punctuation variations', () => {
      const movieTitle = "Don't Look Up";
      const torrentTitle1 = 'Dont.Look.Up.2021.1080p';
      const torrentTitle2 = "Don't.Look.Up.2021.1080p";

      expect(isMovieMatch(torrentTitle1, movieTitle, 2021)).toBe(true);
      expect(isMovieMatch(torrentTitle2, movieTitle, 2021)).toBe(true);
    });

    it('should handle special characters', () => {
      const movieTitle = 'The Matrix: Resurrections';
      const torrentTitle = 'The.Matrix.Resurrections.2021.1080p';

      expect(isMovieMatch(torrentTitle, movieTitle, 2021)).toBe(true);
    });

    it('should handle different separators', () => {
      const movieTitle = 'Spider-Man: No Way Home';
      const torrentTitle1 = 'Spider.Man.No.Way.Home.2021.1080p';
      const torrentTitle2 = 'Spider-Man.No.Way.Home.2021.1080p';
      const torrentTitle3 = 'Spider_Man_No_Way_Home_2021_1080p';

      expect(isMovieMatch(torrentTitle1, movieTitle, 2021)).toBe(true);
      expect(isMovieMatch(torrentTitle2, movieTitle, 2021)).toBe(true);
      expect(isMovieMatch(torrentTitle3, movieTitle, 2021)).toBe(true);
    });
  });

  describe('Edge cases', () => {
    it('should handle movie titles that are substrings of others', () => {
      const movieTitle = 'The Thing';
      const wrongTorrent = 'The.Thing.About.Pam.2022.1080p';
      const correctTorrent = 'The.Thing.1982.1080p';

      expect(isMovieMatch(wrongTorrent, movieTitle, 1982)).toBe(false); // Wrong year
      expect(isMovieMatch(correctTorrent, movieTitle, 1982)).toBe(true);
    });

    it('should handle word reordering fallback', () => {
      // When substring match fails, falls back to word-based matching
      const movieTitle = 'Kill Bill';
      const torrentTitle = 'Bill.Kill.2003.1080p'; // Reversed order

      // This should still match via word fallback (all words present)
      expect(isMovieMatch(torrentTitle, movieTitle, 2003)).toBe(true);
    });

    it('should filter out short words in word fallback', () => {
      const movieTitle = 'A Star Is Born';
      const torrentTitle = 'Star.Is.Born.2018.1080p'; // Missing "A" (short word)

      // Should still match because short words (length <= 2) are filtered
      expect(isMovieMatch(torrentTitle, movieTitle, 2018)).toBe(true);
    });
  });
});
