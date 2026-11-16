/**
 * Plex hands out connection URIs like
 * `https://192-168-1-50.<server id>.plex.direct:32400`. They are real
 * addresses: Plex owns *.plex.direct, the first label is the IP with dashes,
 * and the name resolves back to that IP with a valid HTTPS certificate. They
 * just read badly, so the setup wizard shows the IP and port instead and keeps
 * the full URI for the title tooltip (PLX-350).
 */
export interface PlexAddress {
  /** What to show: `192.168.1.50:32400`, or the host and port as given. */
  display: string;
  /** https, whether or not the host is a plex.direct name. */
  secure: boolean;
  /** The URI was a plex.direct name whose IPv4 address we decoded. */
  plexDirect: boolean;
}

const PLEX_DIRECT = /^(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})\.[0-9a-f]+\.plex\.direct$/i;

export function plexAddress(uri: string): PlexAddress {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return { display: uri, secure: false, plexDirect: false };
  }
  const secure = url.protocol === 'https:';
  const port = url.port || (secure ? '443' : '80');
  const match = PLEX_DIRECT.exec(url.hostname);
  if (match && match.slice(1).every((octet) => Number(octet) <= 255)) {
    return { display: `${match.slice(1).join('.')}:${port}`, secure, plexDirect: true };
  }
  return { display: `${url.hostname}:${port}`, secure, plexDirect: false };
}
