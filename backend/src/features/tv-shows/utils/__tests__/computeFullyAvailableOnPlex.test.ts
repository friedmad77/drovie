import { computeFullyAvailableOnPlex } from '../computeFullyAvailableOnPlex';
import { TVShowAvailability } from '../../../plex/services/plexUtils';

// Fixed "now" so air_date comparisons are deterministic.
const NOW = new Date('2026-06-21T00:00:00Z');

// Helper to build an availableSeasons entry where the given episode numbers are present.
const season = (present: number[]) => ({
  isAvailable: true,
  availableEpisodes: Object.fromEntries(present.map((n) => [n, { isAvailable: true }])),
});

// A show with two fully-aired non-specials seasons of 3 episodes each.
const twoSeasons = [
  { season_number: 1, episode_count: 3, air_date: '2024-01-01' },
  { season_number: 2, episode_count: 3, air_date: '2025-01-01' },
];

const fullyAvailable: TVShowAvailability = {
  isAvailable: true,
  availableSeasons: {
    1: season([1, 2, 3]),
    2: season([1, 2, 3]),
  },
};

describe('computeFullyAvailableOnPlex', () => {
  it('returns true when all aired episodes of all non-specials seasons are present', () => {
    expect(computeFullyAvailableOnPlex(twoSeasons, fullyAvailable, NOW)).toBe(true);
  });

  it('returns false when one aired episode is missing', () => {
    const availability: TVShowAvailability = {
      isAvailable: true,
      availableSeasons: { 1: season([1, 2, 3]), 2: season([1, 2]) }, // S2 missing ep 3
    };
    expect(computeFullyAvailableOnPlex(twoSeasons, availability, NOW)).toBe(false);
  });

  it('ignores a future-air_date season (does not block true)', () => {
    const seasons = [
      ...twoSeasons,
      { season_number: 3, episode_count: 10, air_date: '2027-01-01' }, // not aired yet
    ];
    expect(computeFullyAvailableOnPlex(seasons, fullyAvailable, NOW)).toBe(true);
  });

  it('ignores a season with no air_date (treated as not started)', () => {
    const seasons = [
      ...twoSeasons,
      { season_number: 3, episode_count: 10, air_date: null }, // unknown air date
    ];
    expect(computeFullyAvailableOnPlex(seasons, fullyAvailable, NOW)).toBe(true);
  });

  it('does not let specials (season 0) affect the result', () => {
    const seasons = [
      { season_number: 0, episode_count: 5, air_date: '2023-01-01' }, // specials, missing on Plex
      ...twoSeasons,
    ];
    // Specials are absent from availableSeasons but must be ignored.
    expect(computeFullyAvailableOnPlex(seasons, fullyAvailable, NOW)).toBe(true);
  });

  it('returns false when availability is null', () => {
    expect(computeFullyAvailableOnPlex(twoSeasons, null, NOW)).toBe(false);
  });

  it('returns false when the show is not available on Plex', () => {
    expect(
      computeFullyAvailableOnPlex(twoSeasons, { isAvailable: false, availableSeasons: {} }, NOW)
    ).toBe(false);
  });

  it('returns false when there are no availableSeasons', () => {
    expect(
      computeFullyAvailableOnPlex(twoSeasons, { isAvailable: true } as TVShowAvailability, NOW)
    ).toBe(false);
  });

  it('returns false when no season has started airing', () => {
    const seasons = [{ season_number: 1, episode_count: 3, air_date: '2027-01-01' }];
    expect(computeFullyAvailableOnPlex(seasons, fullyAvailable, NOW)).toBe(false);
  });

  it('returns false when seasons is undefined', () => {
    expect(computeFullyAvailableOnPlex(undefined, fullyAvailable, NOW)).toBe(false);
  });

  it('counts only episodes flagged isAvailable in availableEpisodes', () => {
    const availability: TVShowAvailability = {
      isAvailable: true,
      availableSeasons: {
        1: season([1, 2, 3]),
        2: {
          isAvailable: true,
          availableEpisodes: {
            1: { isAvailable: true },
            2: { isAvailable: true },
            3: { isAvailable: false }, // present in map but not actually available
          },
        },
      },
    };
    expect(computeFullyAvailableOnPlex(twoSeasons, availability, NOW)).toBe(false);
  });

  it('round-trips through the cache-hit shape (enriched_data.seasons + plex_availability_data)', () => {
    // Mirrors what the cache-hit path passes: seasons from the enriched blob (which retain
    // episode_count/air_date) and the persisted plex_availability_data object.
    const enrichedSeasons = [
      { season_number: 1, episode_count: 3, air_date: '2024-01-01', episodes: [], episodesLazyLoaded: false },
      { season_number: 2, episode_count: 3, air_date: '2025-01-01', episodes: [], episodesLazyLoaded: false },
    ];
    expect(computeFullyAvailableOnPlex(enrichedSeasons, fullyAvailable, NOW)).toBe(true);
  });
});
