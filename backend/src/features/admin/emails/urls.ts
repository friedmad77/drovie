/**
 * URL helpers for React Email templates.
 *
 * `appUrl` reaches these templates from several different call sites — the
 * `email_app_url` setting, the `APP_URL` env var, or a hard-coded fallback — and
 * only some of those strip a trailing slash before passing it in. Templates must
 * therefore never concatenate a path straight onto it: with the normalized value
 * `http://example.com/plex`, `${appUrl}tv/123` rendered as
 * `http://example.com/plextv/123`.
 *
 * `joinUrl` is slash-agnostic in both directions — it tolerates a base with or
 * without a trailing slash and segments with or without leading slashes.
 */

import { stripTrailingSlashes } from '../../../shared/utils/safeText';

export function joinUrl(base: string, ...segments: Array<string | number | undefined | null>): string {
  const trimmedBase = stripTrailingSlashes(String(base ?? ''));

  const path = segments
    .filter((segment) => segment !== undefined && segment !== null && segment !== '')
    .map((segment) => String(segment).replace(/^\/+|\/+$/g, ''))
    .filter((segment) => segment.length > 0)
    .join('/');

  return path ? `${trimmedBase}/${path}` : trimmedBase;
}
