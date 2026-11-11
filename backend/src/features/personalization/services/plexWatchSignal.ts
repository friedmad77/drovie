// Map a single Plex view-state response to a taste signal (or null).
// Shared between the movies and TV warmup services so neither depends on
// the other for this pure helper.

import { IMPLICIT_WEIGHTS } from '../types';

// Inferred from the existing watch-status conventions in the codebase:
// viewCount ≥ 1 OR viewOffset/duration ≥ 0.9 → watched.
const COMPLETION_RATIO = 0.9;
// "Bounced" within this band → abandoned.
const ABANDON_MIN_RATIO = 0.05;
const ABANDON_MAX_RATIO = 0.20;

export interface PlexWatchStatus {
  isWatched: boolean;
  viewCount?: number;
  viewOffset?: number;
  duration?: number;
  lastViewedAt?: number;
}

export interface DerivedSignal {
  tmdbId: number;
  kind: 'watched' | 'abandoned';
  weight: number;
  occurredAt: string;
}

/**
 * `lastViewedAt` from Plex is a unix-second epoch; we convert to ISO so the
 * timestamp matches the format used elsewhere in the schema.
 */
export function deriveSignal(tmdbId: number, status: PlexWatchStatus): DerivedSignal | null {
  const occurredAt = status.lastViewedAt
    ? new Date(status.lastViewedAt * 1000).toISOString()
    : new Date().toISOString();

  if (status.isWatched || (status.viewCount ?? 0) >= 1) {
    return {
      tmdbId,
      kind: 'watched',
      weight: IMPLICIT_WEIGHTS.watched,
      occurredAt,
    };
  }

  if (status.viewOffset && status.duration && status.duration > 0) {
    const ratio = status.viewOffset / status.duration;
    if (ratio >= ABANDON_MIN_RATIO && ratio < ABANDON_MAX_RATIO) {
      return {
        tmdbId,
        kind: 'abandoned',
        weight: IMPLICIT_WEIGHTS.abandoned,
        occurredAt,
      };
    }
    // Watched-by-completion: ≥ 90% but viewCount=0 (e.g. credits cut early)
    if (ratio >= COMPLETION_RATIO) {
      return {
        tmdbId,
        kind: 'watched',
        weight: IMPLICIT_WEIGHTS.watched,
        occurredAt,
      };
    }
  }

  return null;
}
