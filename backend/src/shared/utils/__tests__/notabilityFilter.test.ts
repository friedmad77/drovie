import { passesLanguageNotability, filterByNotability } from '../notabilityFilter';

jest.mock('../configHelper', () => ({
  __esModule: true,
  default: {
    getMinForeignVoteCount: jest.fn(),
    getMinForeignTvVoteCount: jest.fn(),
  },
}));

import configHelper from '../configHelper';
const mockedConfig = configHelper as jest.Mocked<typeof configHelper>;

describe('passesLanguageNotability', () => {
  it('keeps English titles regardless of vote count', () => {
    expect(passesLanguageNotability({ original_language: 'en', vote_count: 0 }, 1000)).toBe(true);
  });

  it('keeps titles with no original_language (unclassifiable, e.g. Plex items)', () => {
    expect(passesLanguageNotability({ vote_count: 0 }, 1000)).toBe(true);
  });

  it('keeps non-English titles that meet the threshold', () => {
    expect(passesLanguageNotability({ original_language: 'ko', vote_count: 18000 }, 1000)).toBe(true);
  });

  it('keeps non-English titles exactly at the threshold', () => {
    expect(passesLanguageNotability({ original_language: 'fr', vote_count: 1000 }, 1000)).toBe(true);
  });

  it('drops non-English titles below the threshold', () => {
    expect(passesLanguageNotability({ original_language: 'ko', vote_count: 42 }, 1000)).toBe(false);
  });

  it('treats a missing vote_count as zero for non-English titles', () => {
    expect(passesLanguageNotability({ original_language: 'ja' }, 1000)).toBe(false);
  });

  it('is case-insensitive on the language code', () => {
    expect(passesLanguageNotability({ original_language: 'EN', vote_count: 0 }, 1000)).toBe(true);
  });

  it('admits all languages when the threshold is zero', () => {
    expect(passesLanguageNotability({ original_language: 'ko', vote_count: 0 }, 0)).toBe(true);
  });
});

describe('filterByNotability', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedConfig.getMinForeignVoteCount.mockResolvedValue(1000);
    mockedConfig.getMinForeignTvVoteCount.mockResolvedValue(200);
  });

  const items = [
    { original_language: 'en', vote_count: 5 },      // English → keep
    { original_language: 'ko', vote_count: 18000 },  // notable foreign → keep
    { original_language: 'ko', vote_count: 10 },     // obscure foreign → drop (movie) / drop (tv)
    { vote_count: 0 },                                // unclassifiable → keep
  ];

  it('uses the movie threshold for kind=movie', async () => {
    const result = await filterByNotability(items, 'movie');
    expect(result).toHaveLength(3);
    expect(mockedConfig.getMinForeignVoteCount).toHaveBeenCalled();
    expect(mockedConfig.getMinForeignTvVoteCount).not.toHaveBeenCalled();
  });

  it('uses the lower TV threshold for kind=tv', async () => {
    // The ko/10 item is still below 200, so it is dropped; ko/18000 kept.
    const result = await filterByNotability(items, 'tv');
    expect(result).toHaveLength(3);
    expect(mockedConfig.getMinForeignTvVoteCount).toHaveBeenCalled();
  });

  it('returns everything when the threshold is zero', async () => {
    mockedConfig.getMinForeignVoteCount.mockResolvedValue(0);
    const result = await filterByNotability(items, 'movie');
    expect(result).toHaveLength(4);
  });

  it('short-circuits on an empty list without reading settings', async () => {
    const result = await filterByNotability([], 'movie');
    expect(result).toEqual([]);
    expect(mockedConfig.getMinForeignVoteCount).not.toHaveBeenCalled();
  });

  it('fails open (keeps everything) when the settings lookup throws', async () => {
    mockedConfig.getMinForeignVoteCount.mockRejectedValue(new Error('db down'));
    const result = await filterByNotability(items, 'movie');
    expect(result).toEqual(items);
  });
});
