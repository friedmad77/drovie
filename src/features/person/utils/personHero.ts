/**
 * Date and image helpers for the person hero (PersonDetailHero).
 */

import { PersonCredit, PersonDetails } from '../../../shared/types';
import { getBackdropUrl } from '../../../shared/utils/posterUtils';
import { generateKnownForCredits } from './knownFor';

export const toDate = (value?: string | number | null): Date | null => {
  if (value === null || value === undefined || value === '') return null;
  // Date-only strings are calendar days: parse them at noon UTC so no time
  // zone moves them to the day before.
  const date =
    typeof value === 'number' ? new Date(value) : new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const formatLongDate = (date: Date) =>
  date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** Whole years between two dates. */
export const ageBetween = (from: Date, to: Date): number => {
  let age = to.getUTCFullYear() - from.getUTCFullYear();
  const beforeBirthday =
    to.getUTCMonth() < from.getUTCMonth() ||
    (to.getUTCMonth() === from.getUTCMonth() && to.getUTCDate() < from.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
};

/**
 * The hero image: the backdrop of the person's highest-ranked "known for" work
 * (the same ranking as the Known for shelf), movies first, at full size.
 */
export const pickPersonBackdrop = (person: PersonDetails): { url: string; credit: PersonCredit } | null => {
  const ranked = generateKnownForCredits(person);
  const credit =
    ranked.find((c) => c.media_type === 'movie' && c.backdrop_path) ?? ranked.find((c) => c.backdrop_path);
  if (!credit?.backdrop_path) return null;
  // A full URL from the API may carry a small size; the hero wants the original.
  const url = credit.backdrop_path.startsWith('http')
    ? credit.backdrop_path.replace(/\/t\/p\/w\d+\//, '/t/p/original/')
    : getBackdropUrl(credit.backdrop_path, 'original');
  return url ? { url, credit } : null;
};
