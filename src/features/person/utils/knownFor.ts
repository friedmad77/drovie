/**
 * "Known for" ranking shared by the Known for shelf and the person hero.
 */

import { Movie, TVShow, PersonCredit, PersonDetails } from '../../../shared/types';

export type ContentItem = Movie | TVShow;

/**
 * Convert PersonCredit to Movie or TVShow format
 * that ContentListSection expects
 */
export const creditToContentItem = (credit: PersonCredit): ContentItem => {
  if (credit.media_type === 'movie') {
    return {
      id: credit.id,
      title: credit.title || credit.name || 'Unknown',
      overview: '',
      poster_path: credit.poster_path,
      backdrop_path: credit.backdrop_path,
      release_date: credit.release_date || '',
      vote_average: credit.vote_average || 0,
      genre_ids: [],
      popularity: credit.popularity,
    } as Movie;
  } else {
    return {
      id: credit.id,
      name: credit.name || credit.title || 'Unknown',
      title: credit.name || credit.title, // Alias for compatibility
      overview: '',
      poster_path: credit.poster_path,
      backdrop_path: credit.backdrop_path,
      first_air_date: credit.first_air_date || '',
      vote_average: credit.vote_average || 0,
      genre_ids: [],
      popularity: credit.popularity,
    } as TVShow;
  }
};

/**
 * Score a credit for "known for" ranking
 * Prioritizes: lead roles, well-known content (high vote count), popularity
 */
const scoreCredit = (credit: PersonCredit): number => {
  let billingScore: number;

  if (credit.media_type === 'tv') {
    // For TV: use episode count as proxy for prominence
    const episodes = credit.episode_count ?? 1;
    billingScore = Math.min(100, episodes * 2);
  } else {
    // For movies: billing order (0 = lead, 10+ = minor)
    const order = credit.order ?? 100;
    billingScore = Math.max(0, 100 - (order * 10));
  }

  // Vote count indicates cultural recognition
  const votes = credit.vote_count ?? 0;
  const voteScore = Math.min(100, Math.log10(Math.max(1, votes)) * 25);

  // Popularity is a secondary factor
  const popScore = Math.min(50, (credit.popularity ?? 0) * 2);

  // Combined score: prominence (50%) + recognition (35%) + popularity (15%)
  return (billingScore * 0.5) + (voteScore * 0.35) + (popScore * 0.15);
};

/**
 * Generate "known for" credits from combined credits based on department
 */
export const generateKnownForCredits = (
  person: PersonDetails,
  maxCredits: number = 15
): PersonCredit[] => {
  const department = person.known_for_department?.toLowerCase();
  const credits = person.combined_credits;

  // For actors, use cast credits (or fall back to pre-computed known_for)
  if (department === 'acting' || !department) {
    // Use pre-computed known_for if available (already sorted by backend)
    if (person.known_for && person.known_for.length > 0) {
      return person.known_for;
    }
    // Fall back to scoring cast credits
    if (!credits?.cast) return [];

    const seen = new Set<string>();
    const unique: PersonCredit[] = [];

    for (const credit of credits.cast) {
      const key = `${credit.media_type}_${credit.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(credit);
      }
    }

    return unique
      .map(credit => ({ credit, score: scoreCredit(credit) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, maxCredits)
      .map(item => item.credit);
  }

  // For crew (directors, writers, producers, etc.), filter by matching department
  if (!credits?.crew) return [];

  const seen = new Set<string>();
  const unique: PersonCredit[] = [];

  for (const credit of credits.crew) {
    // Match department (case-insensitive)
    if (credit.department?.toLowerCase() !== department) continue;

    const key = `${credit.media_type}_${credit.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(credit);
    }
  }

  return unique
    .map(credit => ({ credit, score: scoreCredit(credit) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, maxCredits)
    .map(item => item.credit);
};
