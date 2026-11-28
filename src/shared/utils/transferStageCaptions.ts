/**
 * Short, card-sized captions for the "final mile" of a download — the phase
 * AFTER put.io reports COMPLETED, while the putio-plex-processor pulls the
 * file to the library, copies it to the media share and waits for Plex.
 *
 * Why this lives here and not in TransferStageStepper:
 * - The stepper's own CAPTIONS map is written for a full-width detail panel
 *   ("Waiting for Plex to index"). The cards are dense; they need shorter
 *   strings. Importing the component just to reach a constant would drag a
 *   React component into every card's module graph for a string lookup.
 * - Three card surfaces (MovieCard, MobileMovieCard, EpisodeList) share these
 *   strings, so they must not be copy-pasted three times.
 *
 * DEPLOYABILITY GUARANTEE: `getTransferStageCaption` returns null for anything
 * that is not one of the three final-mile stages — including `undefined`, which
 * is what every card sees on first paint, on a backend with no processor, and
 * on any `transfer:progress` event from an emitter that doesn't derive a stage.
 * Null means "render exactly what we rendered before this feature existed".
 */
import type { PlexMismatch } from './apiTypes';

export const FINAL_MILE_CARD_CAPTIONS = {
  library_download: 'Downloading to library',
  library_copy: 'Copying to media share',
  plex_scan: 'Waiting for Plex',
} as const;

/**
 * Shown instead of "Downloading to library" while the library download is the
 * NEXT step rather than the current one.
 *
 * `computeStage` returns `library_download` the moment put.io reports
 * COMPLETED, but the processor runs on a 5-minute cron, so nothing may touch
 * the transfer for minutes. Captioning that window "Downloading to library"
 * asserts an activity the backend knows is not happening — a smaller version of
 * the unexplained-100% problem this whole feature exists to remove.
 */
export const LIBRARY_QUEUED_CAPTION = 'Queued for library';

/**
 * Shown when put.io finished long ago (>= 2h) but Plex never indexed the file.
 * Replaces every stage caption: the stage is stale by then.
 */
export const PLEX_MISSING_CAPTION = 'Not found on Plex';

/**
 * Shown when Plex indexed the download as a different movie (the backend's
 * `plexMismatch`). Outranks `PLEX_MISSING_CAPTION`: it says what went wrong.
 */
export const PLEX_MISMATCH_CAPTION = 'Plex matched a different movie';

/** Full sentence for a wide panel: "Plex matched this as The Runner (2026). Fix the match in Plex." */
export function plexMismatchSentence(m: PlexMismatch): string {
  const matched = m.year != null ? `${m.title} (${m.year})` : m.title;
  return `Plex matched this as ${matched}. Fix the match in Plex.`;
}

/**
 * The two Plex warning flags as the cards consume them, from a REST transfer.
 *
 * A mismatch is a kind of "not on Plex", so it also raises `plexMissing`: every
 * surface that already draws the amber warning (rings, badges, admin shelves)
 * lights up with no change of its own, and only the copy needs to know which.
 * Absent fields are an older server and read as no warning.
 */
export function plexWarningFlags(
  t: { plexMissing?: boolean; plexMismatch?: PlexMismatch | null } | undefined,
): { plexMissing: boolean; plexMismatch: PlexMismatch | null } {
  const plexMismatch = t?.plexMismatch ?? null;
  return { plexMissing: (t?.plexMissing ?? false) || plexMismatch != null, plexMismatch };
}

/**
 * Captions for the Radarr/Sonarr stages (see `arrStageFromQueueState`).
 * Plain downloading keeps no caption, like a put.io download.
 */
export const ARR_CARD_CAPTIONS: Record<string, string> = {
  arr_queued: 'Queued',
  arr_importing: 'Importing to library',
  arr_plex: 'Waiting for Plex',
};

export type FinalMileStage = keyof typeof FINAL_MILE_CARD_CAPTIONS;

/**
 * Caption for a transfer stage, or null when the card should render unchanged.
 *
 * Deliberately takes a loose `string` rather than the `TransferStage` union:
 * the value arrives off an SSE payload, so a newer backend emitting a stage
 * this build has never heard of must fall through to null, not crash or render
 * `undefined`.
 */
export function getTransferStageCaption(
  stage: string | null | undefined,
  opts: { started?: boolean; plexMissing?: boolean; plexMismatch?: boolean } = {},
): string | null {
  if (opts.plexMismatch) return PLEX_MISMATCH_CAPTION;
  if (opts.plexMissing) return PLEX_MISSING_CAPTION;
  if (!stage) return null;
  // Only `library_download` has a "next step, not current step" window worth
  // distinguishing: `library_copy` and `plex_scan` are only ever reported once
  // the processor is demonstrably working on this transfer.
  //
  // `started` defaults to true so a caller that cannot tell keeps the previous
  // wording rather than silently claiming everything is queued. Callers derive
  // it from `localProgress != null`, which is a proxy, not a truth: the
  // processor also reports null progress for the first few seconds of a real
  // download, before rclone's first stats tick. Erring that way costs a few
  // seconds of "Queued" on a transfer that just started, and saves up to five
  // minutes of claiming a download that has not begun.
  if (stage === 'library_download' && opts.started === false) {
    return LIBRARY_QUEUED_CAPTION;
  }
  if (stage in ARR_CARD_CAPTIONS) return ARR_CARD_CAPTIONS[stage];
  return (FINAL_MILE_CARD_CAPTIONS as Record<string, string>)[stage] ?? null;
}
