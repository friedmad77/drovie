/**
 * Attach the signed-in user's token to every fetch of Drovie's own API.
 *
 * Browse routes (movies, TV, search, lists, discover) used to answer without
 * sign-in, so a few dozen call sites never sent the token. The server now
 * requires it (PLX-398); this keeps those call sites working without
 * threading headers through each one. A request that already sets
 * Authorization is left alone, and other origins never see the token.
 */

const DEV_API_ORIGIN = 'http://localhost:3001';

function apiOrigins(): Set<string> {
  const origins = new Set<string>([window.location.origin]);
  const configured = import.meta.env.VITE_API_URL as string | undefined;
  if (configured) {
    try {
      origins.add(new URL(configured, window.location.href).origin);
    } catch {
      // Unparseable: same-origin only.
    }
  }
  if (!import.meta.env.PROD) origins.add(DEV_API_ORIGIN);
  return origins;
}

export function isDrovieApiUrl(input: string, origins: Set<string> = apiOrigins()): boolean {
  let url: URL;
  try {
    url = new URL(input, window.location.href);
  } catch {
    return false;
  }
  return origins.has(url.origin) && /(^|\/)api\//.test(url.pathname);
}

export function installApiAuthFetch(): void {
  const original = window.fetch.bind(window);
  const origins = apiOrigins();

  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const token = localStorage.getItem('authToken');
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!token || !isDrovieApiUrl(url, origins)) return original(input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (headers.has('Authorization')) return original(input, init);
    headers.set('Authorization', `Bearer ${token}`);
    return original(input, { ...init, headers });
  };
}
