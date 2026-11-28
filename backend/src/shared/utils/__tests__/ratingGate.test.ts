import { passesRatingGate } from '../ratingGate';

describe('passesRatingGate', () => {
  it('passes a rated title with no poster', () => {
    expect(passesRatingGate({ vote_average: 7.1, poster_path: null })).toBe(true);
  });

  it('passes an unrated new release that has a poster', () => {
    // Drink Coffee, Talk Fast (TMDB 1535652) two weeks after release: 0 votes.
    expect(passesRatingGate({ vote_average: 0, poster_path: '/fIuc0YcNxWr3FKaPtfqMHUmKPD.jpg' })).toBe(true);
  });

  it('drops an unrated stub with no poster', () => {
    expect(passesRatingGate({ vote_average: 0, poster_path: null })).toBe(false);
    expect(passesRatingGate({ vote_average: 0, poster_path: '' })).toBe(false);
  });

  it('treats missing fields as unrated and posterless', () => {
    expect(passesRatingGate({})).toBe(false);
    expect(passesRatingGate({ vote_average: null, poster_path: undefined })).toBe(false);
  });
});
