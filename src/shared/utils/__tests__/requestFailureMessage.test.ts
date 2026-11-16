import { describe, it, expect } from 'vitest';
import { freesUpSentence, isRequestLimitError, requestFailureMessage } from '../requestFailureMessage';

// PLX-291: a refused request over the weekly limit says why and when.

const limitError = (resetsAt: string | null) =>
  Object.assign(new Error("You've used all 3 of your movie requests for this week."), {
    status: 409,
    details: { code: 'request_limit_reached', requestLimit: { kind: 'movie', limit: 3, used: 3, remaining: 0, resetsAt } },
  });

describe('requestFailureMessage', () => {
  it('keeps the generic message for other failures', () => {
    expect(requestFailureMessage(new Error('HTTP 500'))).toBe('Request failed');
    expect(requestFailureMessage(Object.assign(new Error('This movie has already been requested'), { details: {} }))).toBe('Request failed');
    expect(requestFailureMessage(undefined, 'Nope')).toBe('Nope');
  });

  it('explains a limit and when it frees up', () => {
    const inThreeDays = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const message = requestFailureMessage(limitError(inThreeDays));
    expect(message).toMatch(/^You've used all 3 of your movie requests for this week\. You can request again on \w+ at /);
    expect(isRequestLimitError(limitError(null))).toBe(true);
  });

  it('shows the server message for a title above a kid account’s rating cap', () => {
    const error = Object.assign(new Error('This title is rated R, above PG-13 / TV-14, so it can’t be requested on your account.'), {
      status: 409,
      details: { code: 'content_rating_restricted', maxContentRating: 'PG-13', contentRating: 'R' },
    });
    expect(requestFailureMessage(error)).toBe(error.message);
    expect(isRequestLimitError(error)).toBe(false);
  });

  it('still explains the limit without a reset time', () => {
    expect(requestFailureMessage(limitError(null))).toBe("You've used all 3 of your movie requests for this week.");
  });
});

describe('freesUpSentence', () => {
  const now = new Date(2026, 10, 16, 9, 0);
  it('says today, tomorrow, or the weekday', () => {
    expect(freesUpSentence(new Date(2026, 10, 16, 18, 0).toISOString(), now)).toMatch(/^You can request again today at /);
    expect(freesUpSentence(new Date(2026, 10, 17, 8, 0).toISOString(), now)).toMatch(/^You can request again tomorrow at /);
    expect(freesUpSentence(new Date(2026, 10, 20, 8, 0).toISOString(), now)).toMatch(/^You can request again on \w+ at /);
  });

  it('says now for a time already passed, and nothing for junk', () => {
    expect(freesUpSentence(new Date(2026, 10, 15).toISOString(), now)).toBe('You can request again now.');
    expect(freesUpSentence('not a date', now)).toBeNull();
  });
});
