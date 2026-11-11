// Shared TMDB image URL helpers.
//
// All hand-built `https://image.tmdb.org/t/p/<size><path>` strings in the
// backend should go through these helpers. They return `undefined` for
// missing paths so callers can use `??` fallbacks cleanly.

// 'w300' is not in TMDB's documented poster sizes but the image CDN accepts
// arbitrary `wNNN` widths and several existing email/notification flows rely
// on it. Kept in the union so those sites stay type-checked.
export type PosterSize = 'w92' | 'w154' | 'w185' | 'w300' | 'w342' | 'w500' | 'w780' | 'original';
export type BackdropSize = 'w300' | 'w780' | 'w1280' | 'original';
export type ProfileSize = 'w45' | 'w185' | 'h632' | 'original';

// w500 is the APNs sweet spot for poster attachments (~50–150 KB, well under
// the 10 MB cap) — keep it as the posterUrl default.
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

function buildUrl(path: string | null | undefined, size: string): string | undefined {
  if (!path) return undefined;
  return `${TMDB_IMAGE_BASE}/${size}${path}`;
}

export function posterUrl(path: string | null | undefined, size: PosterSize = 'w500'): string | undefined {
  return buildUrl(path, size);
}

export function backdropUrl(path: string | null | undefined, size: BackdropSize = 'original'): string | undefined {
  return buildUrl(path, size);
}

// Logos are transparent PNG wordmarks, usually well under 200 KB even at
// 'original', and clients render them large on the hero — default to it.
export type LogoSize = 'w92' | 'w185' | 'w300' | 'w500' | 'original';

export function logoUrl(path: string | null | undefined, size: LogoSize = 'original'): string | undefined {
  return buildUrl(path, size);
}

export function profileUrl(path: string | null | undefined, size: ProfileSize = 'w185'): string | undefined {
  return buildUrl(path, size);
}
