import dns from 'dns';
import net from 'net';

/**
 * Input checks for the routes that forward a caller-supplied path or URL to
 * Plex or an image host (PLX-391, PLX-393, PLX-395).
 *
 * Every one of those routes appends a Plex token or fetches from inside the
 * operator's network, so the input has to be pinned to an exact shape. A
 * prefix check is not enough: URL parsing resolves `..` (and `%2e%2e`)
 * segments, so `/library/metadata/1/thumb/../../../../accounts` arrives at
 * Plex as `/accounts`.
 */

/** A Plex poster/thumb path: `/library/metadata/<ratingKey>/thumb/<timestamp>`. */
const PLEX_THUMB_PATH = /^\/library\/metadata\/\d+\/thumb\/\d+$/;

export function isSafePlexThumbPath(path: unknown): path is string {
  return typeof path === 'string' && PLEX_THUMB_PATH.test(path);
}

/**
 * The part of a stream-proxy URL after the session id. Plex's HLS manifests
 * reference `session/<id>/<n>/<file>` and plain segment names; anything else,
 * and any dot segment or encoded character, is refused.
 */
const STREAM_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;

export function isSafeStreamProxyPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || path.length > 512) return false;
  if (path === 'master.m3u8') return true;
  const parts = path.split('/');
  return parts.every(part => part !== '.' && part !== '..' && STREAM_SEGMENT.test(part));
}

// ---------------------------------------------------------------------------
// proxy-image

export type ProxyImageSource = 'Plex' | 'Fanart.tv' | 'TMDB';

/**
 * `<ip-with-dashes>.<hash>.plex.direct`. Plex's DNS answers any such name
 * with the IP written in it, so the hostname alone says nothing about where
 * the request goes; only the hash ties it to a particular server.
 */
const PLEX_DIRECT = /^([0-9a-f-]+)\.([0-9a-z]+)\.plex\.direct$/i;

export function plexDirectHash(hostname: string | null | undefined): string | null {
  const m = hostname ? PLEX_DIRECT.exec(hostname) : null;
  return m ? m[2].toLowerCase() : null;
}

/** The IP a plex.direct name encodes, or null. IPv4 `1-2-3-4`; IPv6 uses dashes for colons. */
export function plexDirectIp(hostname: string | null | undefined): string | null {
  const m = hostname ? PLEX_DIRECT.exec(hostname) : null;
  if (!m) return null;
  const v4 = m[1].replace(/-/g, '.');
  if (net.isIPv4(v4)) return v4;
  const v6 = m[1].replace(/-/g, ':');
  return net.isIPv6(v6) ? v6 : null;
}

/**
 * Match a hostname against the proxy-image allowlist. Matches on the parsed
 * hostname (exact host or proper subdomain suffix), never a substring.
 *
 *   - TMDB / Fanart.tv / plex.tv: fixed public hosts
 *   - plexHost: the operator-configured Plex server host (may be a LAN host/IP)
 *   - *.plex.direct: only names for the configured server (same hash, or
 *     encoding the configured server's IP). Any other plex.direct name can
 *     point anywhere, loopback and cloud metadata included.
 */
export function matchProxyImageSource(
  hostname: string,
  plexHost: string | null
): ProxyImageSource | null {
  const h = hostname.toLowerCase();
  const isSuffix = (suffix: string) => h === suffix || h.endsWith(`.${suffix}`);

  if (isSuffix('tmdb.org') || isSuffix('themoviedb.org')) return 'TMDB';
  if (isSuffix('fanart.tv')) return 'Fanart.tv';
  if (isSuffix('plex.tv')) return 'Plex';
  if (plexHost && h === plexHost.toLowerCase()) return 'Plex';

  if (h.endsWith('.plex.direct') && plexHost) {
    const configured = plexHost.toLowerCase();
    const hash = plexDirectHash(h);
    if (hash && hash === plexDirectHash(configured)) return 'Plex';
    const ip = plexDirectIp(h);
    if (ip && (ip === configured || ip === plexDirectIp(configured))) return 'Plex';
  }
  return null;
}

/** Loopback, private, link-local, CGNAT, multicast and other non-public ranges. */
export function isNonPublicAddress(address: string): boolean {
  let ip = address.toLowerCase();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);

  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19));
  }
  if (net.isIPv6(ip)) {
    return ip === '::' || ip === '::1' ||
      ip.startsWith('fc') || ip.startsWith('fd') ||
      ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb') ||
      ip.startsWith('ff');
  }
  return true; // not an address at all
}

type Lookup = (hostname: string) => Promise<string[]>;

const systemLookup: Lookup = async (hostname) => {
  if (net.isIP(hostname)) return [hostname];
  const records = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return records.map(r => r.address);
};

/**
 * Where may proxy-image fetch from? Public hosts must resolve to public
 * addresses. A non-public address is allowed only when it is where the
 * configured Plex server itself resolves, since a LAN Plex is normal.
 */
export async function resolvesToAllowedAddress(
  hostname: string,
  plexHost: string | null,
  lookup: Lookup = systemLookup
): Promise<boolean> {
  let addresses: string[];
  try {
    addresses = await lookup(hostname);
  } catch {
    return false;
  }
  if (addresses.length === 0) return false;
  if (addresses.every(a => !isNonPublicAddress(a))) return true;

  if (!plexHost) return false;
  let plexAddresses: string[];
  try {
    plexAddresses = await lookup(plexHost);
  } catch {
    return false;
  }
  const allowed = new Set(plexAddresses.map(a => a.toLowerCase().replace(/^::ffff:/, '')));
  return addresses.every(a => !isNonPublicAddress(a) || allowed.has(a.toLowerCase().replace(/^::ffff:/, '')));
}

/** Largest image proxy-image will relay. Posters and backdrops are well under this. */
export const MAX_PROXY_IMAGE_BYTES = 20 * 1024 * 1024;

export function isImageContentType(value: unknown): value is string {
  return typeof value === 'string' && /^image\/[a-z0-9.+-]+(\s*;.*)?$/i.test(value.trim());
}
