/// <reference types="jest" />

/**
 * The genre map existed as two independent inline copies before this, and a
 * third was about to be added for the admin torrent email. These tests pin the
 * behaviours the call sites actually depend on.
 *
 * The `genre_ids` column is `json`, so callers legitimately receive either a
 * parsed array or a raw string depending on the path — both must work.
 */

import { TMDB_GENRES, getGenreNames } from '../tmdbGenres';

describe('getGenreNames', () => {
  it('maps ids to names', () => {
    expect(getGenreNames([28, 878])).toEqual(['Action', 'Science Fiction']);
  });

  it('accepts a JSON string, since genre_ids is a json column', () => {
    expect(getGenreNames('[35, 18]')).toEqual(['Comedy', 'Drama']);
  });

  it('labels unknown ids instead of dropping them', () => {
    // Silently shortening the list hides a new TMDB genre; a visible
    // "Genre 99999" does not.
    expect(getGenreNames([28, 99999])).toEqual(['Action', 'Genre 99999']);
  });

  it('returns an empty array for null, undefined and malformed JSON', () => {
    expect(getGenreNames(null)).toEqual([]);
    expect(getGenreNames(undefined)).toEqual([]);
    expect(getGenreNames('not json')).toEqual([]);
    expect(getGenreNames(42)).toEqual([]);
  });

  it('covers TV-only genre ids so one map serves both media types', () => {
    expect(getGenreNames([10765, 10768])).toEqual(['Sci-Fi & Fantasy', 'War & Politics']);
  });

  it('exposes an immutable map', () => {
    expect(Object.isFrozen(TMDB_GENRES)).toBe(true);
  });
});
