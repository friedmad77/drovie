import { REQUEST_STATUS_LABELS } from './requestStatusLabels';

// Visual treatment for active-transfer status badges shared across the
// admin shelves (ReadyForDownload, PendingApprovals, UserRequests).
// Amber takes precedence over blue when the transfer is stalled, mirroring
// the CircularProgress spinner's amber-paused variant.

export type TransferBadgeState = {
  isDownloaded: boolean;
  isStalled: boolean;
  // put.io finished >= 2h ago but Plex never indexed it: amber "Not on Plex"
  // rather than a blue "Downloading" that would imply bytes are still moving.
  plexMissing?: boolean;
  // Plex indexed it as a different movie: amber "Wrong Plex match".
  plexMismatch?: boolean;
};

export function transferBadgeClasses({ isDownloaded, isStalled, plexMissing, plexMismatch }: TransferBadgeState): string {
  if (plexMissing || plexMismatch) {
    return 'bg-amber-900/50 border border-amber-600 text-amber-300';
  }
  if (isDownloaded || !isStalled) {
    return 'bg-blue-900/50 border border-blue-600 text-blue-300';
  }
  return 'bg-amber-900/50 border border-amber-600 text-amber-300';
}

export function transferBadgeText({ isDownloaded, isStalled, plexMissing, plexMismatch }: TransferBadgeState): string {
  if (plexMismatch) return 'Wrong Plex match';
  if (plexMissing) return 'Not on Plex';
  if (isDownloaded) return REQUEST_STATUS_LABELS.downloaded;
  return isStalled ? 'Stalled' : REQUEST_STATUS_LABELS.acquiring;
}
