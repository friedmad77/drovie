/**
 * The email templates treat `firstAirDate` as a `YYYY-MM-DD` string — nine call
 * sites do `data.firstAirDate.split('-')[0]` to render the show's year. The
 * interface says `string`, but callers hand it whatever a `SELECT` produced, and
 * a Postgres `date` column arrives as a JS `Date`. That mismatch threw
 * `TypeError: data.firstAirDate?.split is not a function` in production.
 *
 * Callers normalize at their own DB boundary; this is the backstop, so a future
 * caller that forgets degrades to a missing year rather than a thrown email.
 */

import { normalizeEmailDates } from '../emailService';

describe('normalizeEmailDates', () => {
  it('converts a Date firstAirDate to a YYYY-MM-DD string', () => {
    const out = normalizeEmailDates({ firstAirDate: new Date(2023, 6, 23) });

    expect(out.firstAirDate).toBe('2023-07-23');
    // The templates' actual usage must now work.
    expect(out.firstAirDate!.split('-')[0]).toBe('2023');
  });

  it('leaves an already-normalized string alone', () => {
    expect(normalizeEmailDates({ firstAirDate: '2019-04-15' }).firstAirDate).toBe('2019-04-15');
  });

  it('drops an unusable date rather than passing a non-string through', () => {
    expect(normalizeEmailDates({ firstAirDate: new Date('nonsense') }).firstAirDate).toBeUndefined();
    expect(normalizeEmailDates({ firstAirDate: null }).firstAirDate).toBeUndefined();
  });

  it('preserves the other fields untouched', () => {
    const out = normalizeEmailDates({
      firstAirDate: new Date(2023, 6, 23),
      tvShowTitle: 'Lioness',
      tvShowId: 113962,
    });

    expect(out.tvShowTitle).toBe('Lioness');
    expect(out.tvShowId).toBe(113962);
  });
});
