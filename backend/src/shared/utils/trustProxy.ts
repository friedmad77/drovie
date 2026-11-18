/**
 * Parse TRUST_PROXY into Express's `trust proxy` setting (PLX-397).
 *
 * Unset, blank, `false` or `0` → false: `req.ip` is the socket address and
 * X-Forwarded-For is ignored. A whole number → that many hops. `true` → trust
 * every hop (only safe when the app is unreachable except through the proxy).
 * Anything else is passed through as Express's own syntax, such as
 * `loopback` or `10.0.0.0/8, 172.16.0.0/12`.
 */
export function resolveTrustProxy(raw: string | undefined): boolean | number | string {
  const value = (raw ?? '').trim();
  if (value === '' || value.toLowerCase() === 'false') return false;
  if (value.toLowerCase() === 'true') return true;
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    return hops === 0 ? false : hops;
  }
  return value;
}
