/**
 * The one-time setup code a fresh install asks for on its first sign-in
 * (PLX-396). Kept in sessionStorage rather than component state because the
 * Plex sign-in leaves the page and comes back before the login request is
 * sent. Cleared once a sign-in succeeds.
 */
const KEY = 'drovie_setup_code';

export function readSetupCode(): string | undefined {
  try {
    return sessionStorage.getItem(KEY)?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export function storeSetupCode(code: string): void {
  try {
    if (code.trim()) sessionStorage.setItem(KEY, code.trim());
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the code then can't survive the Plex redirect, but the
    // password form still sends it.
  }
}

export function clearSetupCode(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
