/**
 * The words people see for a request's state (PLX-299).
 *
 * One map for every web surface (cards, badges, queues, request history,
 * search chips), worded to match the iOS app, push notifications and email.
 * Stored statuses do not change; this is display text only.
 *
 * - `pending`    — waits for an admin (Radarr/Sonarr mode without auto-approve).
 * - `wanted`     — accepted and being looked for. Also where put.io-mode and
 *                  auto-approved requests start, so "Approved" rather than
 *                  "Wanted", which read as jargon.
 * - `acquiring`  — bytes are moving.
 * - `downloaded` — client-only display state from `deriveCardProgress`: the
 *                  file has landed but Plex hasn't indexed it yet. Never stored.
 * - `available`  — Plex has it.
 * - `rejected`   — an admin declined it.
 */
export const REQUEST_STATUS_LABELS = {
  pending: 'Waiting for approval',
  wanted: 'Approved',
  // Legacy stored value. The backend treats it as a live transfer
  // (IN_FLIGHT_STATUSES in putioTransferRelease.ts), like `acquiring`.
  approved: 'Downloading',
  acquiring: 'Downloading',
  downloaded: 'Adding to Plex',
  available: 'Ready to watch',
  rejected: 'Declined',
} as const;

export type LabelledRequestStatus = keyof typeof REQUEST_STATUS_LABELS;

/**
 * Label for a status string, or `fallback` when the status is unknown (a newer
 * backend may send one this build has never seen).
 */
export function requestStatusLabel(status: string | null | undefined, fallback = 'Unknown'): string {
  if (!status) return fallback;
  return (REQUEST_STATUS_LABELS as Record<string, string>)[status] ?? fallback;
}
