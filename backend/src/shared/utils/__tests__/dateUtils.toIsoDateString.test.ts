/// <reference types="jest" />

/**
 * `toIsoDateString` exists because node-postgres hands back a `date` column as a
 * JS `Date`, while every consumer downstream (notably the email templates, which
 * call `.split('-')` on it) is typed and written for a `YYYY-MM-DD` string.
 *
 * The timezone case below is the reason this is a helper rather than an inline
 * `.toISOString().slice(0, 10)`. pg parses a bare `date` into *local* midnight,
 * so in any zone east of UTC `toISOString()` rolls the calendar day backwards
 * and the show's first-air year can land in the wrong year at a year boundary.
 */

import { toIsoDateString } from '../dateUtils';

describe('toIsoDateString', () => {
  it('passes a YYYY-MM-DD string through untouched', () => {
    expect(toIsoDateString('2023-07-23')).toBe('2023-07-23');
  });

  it('converts a Date to its calendar day', () => {
    expect(toIsoDateString(new Date(2023, 6, 23))).toBe('2023-07-23');
  });

  it('uses local calendar parts, not UTC, so an east-of-UTC zone keeps the day', () => {
    // Local midnight on Jan 1 — `toISOString()` in a UTC+N zone would report
    // the previous December 31, moving the year as well as the day.
    expect(toIsoDateString(new Date(2024, 0, 1))).toBe('2024-01-01');
  });

  it('trims a full timestamp string to the date portion', () => {
    expect(toIsoDateString('2023-07-23T00:00:00.000Z')).toBe('2023-07-23');
  });

  it('returns undefined for null, undefined and an invalid Date', () => {
    expect(toIsoDateString(null)).toBeUndefined();
    expect(toIsoDateString(undefined)).toBeUndefined();
    expect(toIsoDateString(new Date('nonsense'))).toBeUndefined();
  });
});
