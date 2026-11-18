/**
 * Access-token revocation (PLX-399).
 *
 * Every access token carries `tv`, the user's `token_version` when it was
 * issued. A token whose `tv` differs from the row's current value has been
 * revoked. Tokens minted before the column existed carry no `tv`, and a row
 * read without the column has none either: both count as 0.
 */
export interface TokenVersioned {
  tv?: unknown;
}

export function tokenVersionOf(user: { token_version?: unknown } | null | undefined): number {
  const v = Number(user?.token_version ?? 0);
  return Number.isInteger(v) ? v : 0;
}

export function isAccessTokenCurrent(decoded: TokenVersioned, user: { token_version?: unknown }): boolean {
  const tv = Number(decoded.tv ?? 0);
  return Number.isInteger(tv) && tv === tokenVersionOf(user);
}
