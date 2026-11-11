import {
  normalizeTransferName, namesMatch, correlateTransfer, MIN_MATCH_LENGTH,
} from '../transferCorrelation';

describe('normalizeTransferName', () => {
  it('strips a media extension, case, and punctuation', () => {
    expect(normalizeTransferName('Some.Film.2026.2160p.WEB-DL.mkv'))
      .toBe('somefilm20262160pwebdl');
  });

  it('leaves a non-media extension alone', () => {
    expect(normalizeTransferName('Film.2026.part1')).toBe('film2026part1');
  });
});

describe('namesMatch', () => {
  it('matches a put.io FOLDER name against the processor FILE name inside it', () => {
    expect(namesMatch('Some.Film.2026.2160p.WEB-DL', 'Some.Film.2026.2160p.WEB-DL.mkv')).toBe(true);
  });

  it('matches irrespective of separators and case', () => {
    expect(namesMatch('some_film_2026_2160p', 'Some.Film.2026.2160P.mkv')).toBe(true);
  });

  it('rejects unrelated names', () => {
    expect(namesMatch('Some.Film.2026.2160p', 'Other.Movie.1999.1080p')).toBe(false);
  });

  it('refuses to match when either side is shorter than the floor', () => {
    expect('up2026'.length).toBeLessThan(MIN_MATCH_LENGTH);
    // Would otherwise be a substring of almost anything.
    expect(namesMatch('Up.2026', 'Up.2026.Group.Release.2160p.mkv')).toBe(false);
  });
});

describe('correlateTransfer', () => {
  it('returns the single matching request id', () => {
    expect(correlateTransfer('Some.Film.2026.2160p.WEB-DL.mkv', [
      { requestId: '1', transferName: 'Some.Film.2026.2160p.WEB-DL' },
      { requestId: '2', transferName: 'Other.Movie.1999.1080p' },
    ])).toBe('1');
  });

  it('returns null when NO candidate matches', () => {
    expect(correlateTransfer('Nothing.Like.It.2026.2160p.mkv', [
      { requestId: '1', transferName: 'Some.Film.2026.2160p.WEB-DL' },
    ])).toBeNull();
  });

  it('returns null when TWO candidates match — ambiguity must never drive state', () => {
    expect(correlateTransfer('Some.Film.2026.2160p.WEB-DL.mkv', [
      { requestId: '1', transferName: 'Some.Film.2026.2160p.WEB-DL' },
      { requestId: '2', transferName: 'Some.Film.2026.2160p.WEB-DL' },
    ])).toBeNull();
  });

  it('ignores candidates with no stored name', () => {
    expect(correlateTransfer('Some.Film.2026.2160p.WEB-DL.mkv', [
      { requestId: '1', transferName: null },
      { requestId: '2', transferName: 'Some.Film.2026.2160p.WEB-DL' },
    ])).toBe('2');
  });
});
