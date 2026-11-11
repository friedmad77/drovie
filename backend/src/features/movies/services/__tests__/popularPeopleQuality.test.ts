import {
  hasNotableWork,
  isQualityPopularPerson,
  NotabilityThresholds,
  POPULAR_PEOPLE_MIN_NOTABLE_CREDITS,
  PopularPersonTMDB,
} from '../popularPeopleService';

/**
 * Base fixture for a "good" popular-person entry. Individual tests override
 * the field they're exercising so each case reads as a single deviation from
 * a known-good baseline.
 *
 * It carries TWO qualifying credits because the gate requires
 * POPULAR_PEOPLE_MIN_NOTABLE_CREDITS of them — see the "credit count" block
 * below for why. Tests that aren't about the count keep two so they isolate
 * the variable they actually mean to test.
 */
const basePerson: PopularPersonTMDB = {
  id: 1,
  name: 'Jane Doe',
  adult: false,
  profile_path: '/jane.jpg',
  known_for_department: 'Acting',
  popularity: 42,
  known_for: [
    {
      id: 10,
      title: 'A Notable Film',
      media_type: 'movie',
      poster_path: '/film.jpg',
      original_language: 'en',
      vote_count: 5000,
    },
    {
      id: 11,
      title: 'Another Notable Film',
      media_type: 'movie',
      poster_path: '/film2.jpg',
      original_language: 'en',
      vote_count: 4000,
    },
  ],
};

// Production defaults from configHelper (min_foreign_vote_count = 1000,
// min_foreign_tv_vote_count = 200).
const thresholds: NotabilityThresholds = { movie: 1000, tv: 200 };

describe('isQualityPopularPerson', () => {
  it('keeps a person with an image, non-adult flag, and notable credits', () => {
    expect(isQualityPopularPerson(basePerson, thresholds)).toBe(true);
  });

  it('rejects a person with no profile image', () => {
    expect(isQualityPopularPerson({ ...basePerson, profile_path: null }, thresholds)).toBe(false);
  });

  it('rejects adult-film performers', () => {
    expect(isQualityPopularPerson({ ...basePerson, adult: true }, thresholds)).toBe(false);
  });

  it('rejects a person with no known_for works', () => {
    expect(isQualityPopularPerson({ ...basePerson, known_for: [] }, thresholds)).toBe(false);
    expect(isQualityPopularPerson({ ...basePerson, known_for: undefined }, thresholds)).toBe(false);
  });

  it('keeps a recognizable person whose credits lack posters', () => {
    // Named credits without a poster_path still qualify: TMDB routinely omits
    // posters for older titles, and rejecting on it would drop genuinely
    // recognizable people.
    expect(
      isQualityPopularPerson(
        {
          ...basePerson,
          known_for: [
            { id: 10, title: 'Older Film', media_type: 'movie', poster_path: null, original_language: 'en', vote_count: 400 },
            { id: 11, title: 'Older Film II', media_type: 'movie', poster_path: null, original_language: 'en', vote_count: 300 },
          ],
        },
        thresholds
      )
    ).toBe(true);
  });

  it('rejects a person whose works have no title/name', () => {
    expect(
      isQualityPopularPerson(
        {
          ...basePerson,
          known_for: [
            { id: 10, media_type: 'movie', poster_path: '/poster.jpg', original_language: 'en', vote_count: 5000 },
            { id: 11, media_type: 'movie', poster_path: '/poster2.jpg', original_language: 'en', vote_count: 4000 },
          ],
        },
        thresholds
      )
    ).toBe(false);
  });
});

describe('hasNotableWork — credit count', () => {
  /**
   * Yvonne Yung Hung (TMDB 122822), taken verbatim from /person/popular on
   * 2026-08-13. She is the case this rule exists for: a Hong Kong Category III
   * performer who reached the shelf on ONE qualifying credit — *The Legend of
   * Drunken Master* (cn, 1114 votes, 11% over the 1000 floor), in which she is
   * billed 11th of 49 as "Ling's Friend at ABC Cafe". Her other two known_for
   * credits are Category III films with 73 and 23 votes.
   *
   * The single-credit rule measured the notability of the TITLE, not of the
   * person or their significance within it, so an incidental bit part in one
   * famous film was enough.
   */
  const yvonneYungHung: PopularPersonTMDB = {
    id: 122822,
    name: 'Yvonne Yung Hung',
    adult: false,
    profile_path: '/d7tO5Z1UdpMfutCdW2zfLfXCOfO.jpg',
    known_for_department: 'Acting',
    popularity: 26.3653,
    known_for: [
      { id: 12207, title: 'The Legend of Drunken Master', media_type: 'movie', original_language: 'cn', vote_count: 1114 },
      { id: 32629, title: 'A Chinese Torture Chamber Story', media_type: 'movie', original_language: 'cn', vote_count: 73 },
      { id: 67120, title: 'Sex and the Emperor', media_type: 'movie', original_language: 'cn', vote_count: 23 },
    ],
  };

  it('rejects a performer carried by a single notable credit', () => {
    expect(hasNotableWork(yvonneYungHung, thresholds)).toBe(false);
    expect(isQualityPopularPerson(yvonneYungHung, thresholds)).toBe(false);
  });

  it('requires at least POPULAR_PEOPLE_MIN_NOTABLE_CREDITS qualifying credits', () => {
    const credit = (id: number, votes: number) => ({
      id,
      title: `Film ${id}`,
      media_type: 'movie' as const,
      original_language: 'ko',
      vote_count: votes,
    });

    // One over the floor → not enough. Two → enough.
    expect(hasNotableWork({ ...basePerson, known_for: [credit(1, 5000)] }, thresholds)).toBe(false);
    expect(
      hasNotableWork({ ...basePerson, known_for: [credit(1, 5000), credit(2, 5000)] }, thresholds)
    ).toBe(true);
    expect(POPULAR_PEOPLE_MIN_NOTABLE_CREDITS).toBe(2);
  });

  it('does not count credits that fail the gate toward the minimum', () => {
    // Three credits, but only one clears the foreign floor — same shape as the
    // Yvonne case, stated directly.
    expect(
      hasNotableWork(
        {
          ...basePerson,
          known_for: [
            { id: 1, title: 'Notable', media_type: 'movie', original_language: 'cn', vote_count: 2000 },
            { id: 2, title: 'Obscure', media_type: 'movie', original_language: 'cn', vote_count: 50 },
            { id: 3, title: 'Obscure II', media_type: 'movie', original_language: 'cn', vote_count: 10 },
          ],
        },
        thresholds
      )
    ).toBe(false);
  });

  it('does not count unnamed credits toward the minimum', () => {
    expect(
      hasNotableWork(
        {
          ...basePerson,
          known_for: [
            { id: 1, title: 'Named', media_type: 'movie', original_language: 'en', vote_count: 5000 },
            { id: 2, media_type: 'movie', original_language: 'en', vote_count: 5000 },
          ],
        },
        thresholds
      )
    ).toBe(false);
  });
});

describe('hasNotableWork — foreign-language gate', () => {
  it('rejects a performer known only for low-profile foreign films', () => {
    // The shelf's original complaint: TMDB /person/popular is dominated by
    // performers whose credits this library does not carry.
    expect(
      hasNotableWork(
        {
          ...basePerson,
          known_for: [
            { id: 20, title: 'Obscure Foreign Film', media_type: 'movie', original_language: 'ta', vote_count: 30 },
            { id: 21, title: 'Obscure Foreign Film II', media_type: 'movie', original_language: 'ta', vote_count: 12 },
          ],
        },
        thresholds
      )
    ).toBe(false);
  });

  it('keeps a performer known for widely-rated foreign films', () => {
    // Parasite-class titles pass the app-wide gate, so their cast should too.
    expect(
      hasNotableWork(
        {
          ...basePerson,
          known_for: [
            { id: 21, title: 'Acclaimed Foreign Film', media_type: 'movie', original_language: 'ko', vote_count: 18000 },
            { id: 22, title: 'Acclaimed Foreign Film II', media_type: 'movie', original_language: 'ko', vote_count: 9000 },
          ],
        },
        thresholds
      )
    ).toBe(true);
  });

  it('judges TV credits against the lower TV threshold', () => {
    const drama = (id: number) => ({
      id,
      name: `A Foreign Drama ${id}`,
      media_type: 'tv' as const,
      original_language: 'ko',
      vote_count: 500,
    });

    // 500 clears the TV floor (200) but not the movie floor (1000) — proof the
    // per-media_type threshold is applied rather than a single global one.
    expect(hasNotableWork({ ...basePerson, known_for: [drama(22), drama(23)] }, thresholds)).toBe(true);
    expect(
      hasNotableWork(
        {
          ...basePerson,
          known_for: [
            { ...drama(22), media_type: 'movie' as const },
            { ...drama(23), media_type: 'movie' as const },
          ],
        },
        thresholds
      )
    ).toBe(false);
  });

  it('keeps a crossover performer with qualifying English credits', () => {
    expect(
      hasNotableWork(
        {
          ...basePerson,
          known_for: [
            { id: 23, title: 'Obscure Foreign Film', original_language: 'ja', vote_count: 12 },
            { id: 24, title: 'A Hollywood Blockbuster', original_language: 'en', vote_count: 30000 },
            { id: 25, title: 'Another Blockbuster', original_language: 'en', vote_count: 12000 },
          ],
        },
        thresholds
      )
    ).toBe(true);
  });

  it('keeps credits with no original_language (unclassifiable, fail open)', () => {
    expect(
      hasNotableWork(
        {
          ...basePerson,
          known_for: [
            { id: 25, title: 'Unclassified Film', vote_count: 3 },
            { id: 26, title: 'Unclassified Film II', vote_count: 1 },
          ],
        },
        thresholds
      )
    ).toBe(true);
  });

  it('lowercases media_type before selecting the threshold', () => {
    // mapPopularPerson normalizes this field with .toLowerCase(), so the gate
    // must too. The declared union type hides casing drift from the compiler,
    // and an uppercase 'TV' judged against the movie floor (1000) would
    // silently drop recognizable TV performers.
    const upperCaseTv = (id: number) => ({
      id,
      name: `A Foreign Drama ${id}`,
      media_type: 'TV' as unknown as 'tv',
      original_language: 'ko',
      vote_count: 500, // clears the TV floor (200), not the movie floor (1000)
    });
    expect(
      hasNotableWork({ ...basePerson, known_for: [upperCaseTv(28), upperCaseTv(29)] }, thresholds)
    ).toBe(true);
  });

  it('treats a credit with no media_type as a movie', () => {
    // mapPopularPerson defaults media_type to 'movie'; the gate must agree.
    expect(
      hasNotableWork(
        {
          ...basePerson,
          known_for: [
            { id: 26, title: 'Untyped Foreign Film', original_language: 'hi', vote_count: 500 },
            { id: 27, title: 'Untyped Foreign Film II', original_language: 'hi', vote_count: 400 },
          ],
        },
        thresholds
      )
    ).toBe(false);
  });

  it('admits all languages when thresholds are zero', () => {
    // Zero is the admin's "allow everything" setting. The credit-count rule
    // still applies — zero relaxes the language gate, not the minimum.
    const obscure = (id: number) => ({
      id,
      title: `Obscure Foreign Film ${id}`,
      media_type: 'movie' as const,
      original_language: 'ta',
      vote_count: 1,
    });
    expect(hasNotableWork({ ...basePerson, known_for: [obscure(27), obscure(28)] }, { movie: 0, tv: 0 })).toBe(true);
    expect(hasNotableWork({ ...basePerson, known_for: [obscure(27)] }, { movie: 0, tv: 0 })).toBe(false);
  });
});
