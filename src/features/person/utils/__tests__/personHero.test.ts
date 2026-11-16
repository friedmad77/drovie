import { describe, it, expect } from 'vitest';
import { ageBetween, pickPersonBackdrop, toDate } from '../personHero';
import type { PersonCredit, PersonDetails } from '../../../../shared/types';

const credit = (over: Partial<PersonCredit>): PersonCredit =>
  ({ id: 1, media_type: 'movie', title: 'A', vote_count: 100, ...over }) as PersonCredit;

const person = (over: Partial<PersonDetails>): PersonDetails =>
  ({ id: 9, name: 'Someone', known_for_department: 'Acting', ...over }) as PersonDetails;

describe('toDate', () => {
  it('reads a date-only string as that calendar day in any time zone', () => {
    expect(toDate('1974-03-03')?.getUTCDate()).toBe(3);
  });
  it('accepts a timestamp and rejects junk', () => {
    expect(toDate(0)?.getUTCFullYear()).toBe(1970);
    expect(toDate('not a date')).toBeNull();
    expect(toDate(null)).toBeNull();
  });
});

describe('ageBetween', () => {
  it('counts a birthday only once it has passed', () => {
    const born = toDate('1974-11-20')!;
    expect(ageBetween(born, toDate('2026-11-19')!)).toBe(51);
    expect(ageBetween(born, toDate('2026-11-20')!)).toBe(52);
  });
});

describe('pickPersonBackdrop', () => {
  it('prefers the best-known movie with a backdrop, at original size', () => {
    const result = pickPersonBackdrop(
      person({
        known_for: [
          credit({ id: 1, media_type: 'tv', name: 'Show', backdrop_path: '/tv.jpg' }),
          credit({ id: 2, title: 'No art' }),
          credit({ id: 3, title: 'Film', backdrop_path: 'https://image.tmdb.org/t/p/w780/film.jpg' }),
        ],
      }),
    );
    expect(result?.credit.id).toBe(3);
    expect(result?.url).toBe('https://image.tmdb.org/t/p/original/film.jpg');
  });

  it('falls back to a show, and to nothing', () => {
    expect(
      pickPersonBackdrop(person({ known_for: [credit({ media_type: 'tv', name: 'Show', backdrop_path: '/tv.jpg' })] }))?.url,
    ).toBe('https://image.tmdb.org/t/p/original/tv.jpg');
    expect(pickPersonBackdrop(person({ known_for: [] }))).toBeNull();
  });
});
