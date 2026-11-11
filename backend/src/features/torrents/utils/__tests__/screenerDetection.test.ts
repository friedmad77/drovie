import { isScreenerTitle } from '../screenerDetection';

describe('isScreenerTitle', () => {
  it('detects recognised screener tags', () => {
    expect(isScreenerTitle('Some.Movie.2024.DVDScr.x264-GROUP')).toBe(true);
    expect(isScreenerTitle('Some Movie 2024 SCREENER 720p')).toBe(true);
    expect(isScreenerTitle('Some.Movie.2024.BDSCR.1080p')).toBe(true);
    expect(isScreenerTitle('Some.Movie.2024.WEB-SCR')).toBe(true);
    expect(isScreenerTitle('Some.Movie.2024.HDSCR')).toBe(true);
  });

  it('detects screener tags regardless of separator (dot, dash, underscore, space)', () => {
    expect(isScreenerTitle('Some_Movie_2024_DVDScr_x264')).toBe(true);
    expect(isScreenerTitle('Some.Movie.2024.DVD-SCR')).toBe(true);
    expect(isScreenerTitle('Some Movie 2024 WEB SCR')).toBe(true);
  });

  it('is case insensitive', () => {
    expect(isScreenerTitle('some.movie.2024.screener')).toBe(true);
    expect(isScreenerTitle('SOME.MOVIE.2024.DVDSCR')).toBe(true);
  });

  it('does not flag standard high-quality releases', () => {
    expect(isScreenerTitle('Some.Movie.2024.1080p.BluRay.x264-GROUP')).toBe(false);
    expect(isScreenerTitle('Some.Movie.2024.2160p.WEB-DL.DDP5.1')).toBe(false);
    expect(isScreenerTitle('Some.Movie.2024.720p.HDTV')).toBe(false);
  });

  it('does not false-positive on a bare standalone "SCR" token (e.g. release group)', () => {
    expect(isScreenerTitle('Some.Movie.2024.1080p.BluRay.x264-SCR')).toBe(false);
    expect(isScreenerTitle('SCR.Movie.Title.2024.1080p')).toBe(false);
  });

  it('does not match "scr" inside unrelated words', () => {
    expect(isScreenerTitle('The.Describe.Movie.2024.1080p')).toBe(false);
    expect(isScreenerTitle('Manuscript.2024.1080p')).toBe(false);
  });

  it('handles empty / nullish input', () => {
    expect(isScreenerTitle('')).toBe(false);
    expect(isScreenerTitle(undefined)).toBe(false);
    expect(isScreenerTitle(null)).toBe(false);
  });
});
