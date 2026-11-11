/**
 * Screener detection
 *
 * Detects whether a torrent's release title indicates a lower-quality "screener"
 * copy (pre-release/promotional). Used to automatically flag a request as a
 * screener when such a torrent is downloaded, so the UI can set expectations
 * with users and a follow-up feature can re-search for a higher-quality release.
 *
 * Matches recognised screener tags only: the full word "screener" and the
 * source-prefixed forms DVDSCR / BDSCR / WEBSCR / HDSCR (with any of `.`, `-`,
 * `_`, or space as a separator inside or around the token). A bare standalone
 * "SCR" is deliberately NOT matched — it collides with release-group names
 * (e.g. `...x264-SCR`) and would false-positive full-quality releases.
 *
 * Deliberately excludes CAM/TS/TELECINE — those are poor sources but are not
 * "screeners" and are handled separately by the torrent scoring service.
 *
 * The surrounding `(?:^|[^a-z0-9])` / `(?:[^a-z0-9]|$)` guards treat any
 * non-alphanumeric char (including `_`) as a separator, so underscore-delimited
 * releases like `Movie_2024_DVDScr_x264` are detected and substrings inside
 * real words (e.g. "manuscript") are not.
 */
const SCREENER_PATTERN = /(?:^|[^a-z0-9])(?:screener|dvd[\s._-]?scr|bd[\s._-]?scr|web[\s._-]?scr|hd[\s._-]?scr)(?:[^a-z0-9]|$)/i;

/**
 * Returns true when the given release title looks like a screener.
 */
export function isScreenerTitle(title?: string | null): boolean {
  if (!title) return false;
  return SCREENER_PATTERN.test(title);
}
