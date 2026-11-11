/**
 * Correlates a processor transfer (identified only by FILENAME) back to a
 * plex-request request (keyed on putio_transfer_id).
 *
 * put.io commonly names a FOLDER — "Some.Film.2026.2160p.WEB-DL" — while the
 * processor names the FILE inside it — "…WEB-DL.mkv". Hence containment
 * rather than equality. That looseness is also why ambiguity is rejected
 * outright: this correlation gates a STATE change, not just a progress bar.
 */

const MEDIA_EXTENSION = /\.(mkv|mp4|avi|m4v|mov|ts|wmv|flv|webm)$/i;

/** Shortest normalized name allowed to participate in a containment match. */
export const MIN_MATCH_LENGTH = 8;

export interface CorrelationCandidate {
  requestId: string;
  transferName: string | null;
}

export function normalizeTransferName(raw: string): string {
  return raw.replace(MEDIA_EXTENSION, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function namesMatch(a: string, b: string): boolean {
  const na = normalizeTransferName(a);
  const nb = normalizeTransferName(b);
  // A short name is a substring of far too much to be evidence of anything.
  if (na.length < MIN_MATCH_LENGTH || nb.length < MIN_MATCH_LENGTH) return false;
  return na.includes(nb) || nb.includes(na);
}

/** The request id, or null when there is no match OR more than one. */
export function correlateTransfer(
  transferName: string,
  candidates: CorrelationCandidate[]
): string | null {
  const matches = candidates.filter(
    (c) => c.transferName !== null && namesMatch(transferName, c.transferName)
  );
  return matches.length === 1 ? matches[0].requestId : null;
}
