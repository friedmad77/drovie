import { isAccessTokenCurrent, tokenVersionOf } from '../accessTokenVersion';

describe('access token version (PLX-399)', () => {
  it('treats a token or row without a version as 0', () => {
    expect(tokenVersionOf({})).toBe(0);
    expect(isAccessTokenCurrent({}, {})).toBe(true);
    expect(isAccessTokenCurrent({}, { token_version: 0 })).toBe(true);
  });

  it('refuses a token older than the row', () => {
    expect(isAccessTokenCurrent({ tv: 0 }, { token_version: 1 })).toBe(false);
    expect(isAccessTokenCurrent({}, { token_version: 1 })).toBe(false);
    expect(isAccessTokenCurrent({ tv: 3 }, { token_version: 3 })).toBe(true);
  });
});
