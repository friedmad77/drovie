/**
 * The single source of truth for what a shelf card's progress ring shows and
 * when it is allowed to draw its "done" checkmark.
 *
 * THE BUG THIS EXISTS TO FIX
 * --------------------------
 * The cards used to read both the ring value and the "Downloaded" badge
 * straight off put.io telemetry: `progress >= 100 || status === 'COMPLETED'`.
 * But put.io reporting COMPLETED is precisely the moment the
 * putio-plex-processor's work STARTS — the file is still in put.io's cloud and
 * has to be pulled to local disk (rclone), copied to the media share, and
 * indexed by Plex. Since the availability flip was delayed to wait for that
 * (see backend/src/features/external-services/CLAUDE.md), the card sat at a green checkmark and a
 * "Downloaded" badge for up to 30 minutes while the file did not yet exist on
 * the server. The stage caption added alongside it explained the wait but the
 * ring itself still lied.
 *
 * THE RULES
 * ---------
 * They are deliberately the same rules `TransferStageStepper` applies on the
 * details page, so the two surfaces cannot disagree about the same transfer:
 * the value follows whichever system is actually moving bytes right now, and a
 * stage with no measurement renders indeterminate rather than inventing one.
 *
 * DEPLOYABILITY GUARANTEE
 * -----------------------
 * `stage` is populated ONLY by the SSE merge in DownloadingMoviesContext /
 * DownloadingEpisodesContext — never by the REST list endpoint. Every card sees
 * `undefined` on first paint, on a backend with no processor, and on any
 * emitter that does not derive a stage. Anything that is not one of the three
 * final-mile stages therefore falls through to the exact put.io rules the cards
 * used before this function existed. Absence changes nothing.
 */

/** The stages during which the file is in transit BETWEEN put.io and Plex. */
const FINAL_MILE_STAGES = new Set(['library_download', 'library_copy', 'plex_scan']);

/**
 * The one final-mile stage that means the file has actually landed on the media
 * share. Only Plex indexing is outstanding, so this — and not put.io's
 * COMPLETED — is what the card's checkmark is allowed to mean.
 *
 * It is transient by construction (the same poll tick that yields `plex_scan`
 * also flips the request to `available`, which drops the row out of the
 * downloading list), so in the normal flow the card is far more likely to
 * simply disappear than to show this. That is correct: the checkmark is the
 * honest rendering of the rare frame where it does appear.
 */
const LANDED_STAGE = 'plex_scan';

/**
 * Radarr/Sonarr stages: queued → downloading → importing → waiting for Plex.
 * The Arr queue has its own vocabulary, so these are separate from the put.io
 * final-mile stages above. They are derived on the client from the queue
 * state (`arrStageFromQueueState`); the backend sends only that state.
 */
export const ARR_STAGES = ['arr_queued', 'arr_downloading', 'arr_importing', 'arr_plex'] as const;
export type ArrStage = typeof ARR_STAGES[number];
const ARR_STAGE_SET = new Set<string>(ARR_STAGES);

/**
 * Map Radarr's (later Sonarr's) one-word queue state to a stage. The words are
 * what `queueState()` in radarrQueueMonitor.ts emits: Radarr's
 * `trackedDownloadState`, `status`, or 'warning'. Anything unknown counts as
 * downloading, so a new Arr state still shows its progress.
 */
export function arrStageFromQueueState(state: string | null | undefined): ArrStage {
  switch (state) {
    case 'queued':
    case 'delay':
    case 'paused':
    case 'downloadClientUnavailable':
      return 'arr_queued';
    case 'importPending':
    case 'importing':
    case 'importBlocked':
      return 'arr_importing';
    case 'imported':
      return 'arr_plex';
    default:
      return 'arr_downloading';
  }
}

export interface CardProgressInput {
  /** put.io transfer status (DOWNLOADING / COMPLETING / SEEDING / COMPLETED / ERROR). */
  status: string | null | undefined;
  /** put.io's `percent_done`. Pinned at 100 for the whole COMPLETING phase. */
  progress: number | null | undefined;
  /** put.io's separate `completion_percent`, meaningful only during COMPLETING. */
  completionProgress: number | null | undefined;
  /**
   * Derived per-tick by the put.io poller and delivered over SSE only.
   * Deliberately typed loose: a newer backend emitting a stage this build has
   * never heard of must fall through to the put.io rules, not crash.
   */
  stage?: string | null;
  /** The processor's own progress through the CURRENT final-mile stage. */
  localProgress?: number | null;
  /**
   * Backend flag: put.io finished at least 2 hours ago and Plex still has not
   * indexed the file (REST-only, absent on older backends). Wins over every
   * other rule: the transfer IS done, but the green checkmark would lie, since
   * the file never showed up (e.g. the wrong show was downloaded).
   */
  plexMissing?: boolean;
}

export interface CardProgress {
  /** 0-100 for the ring. Meaningless — and never read — when `indeterminate`. */
  displayProgress: number;
  /**
   * True when nothing has measured this stage yet: the 5-minute-cron window
   * before rclone starts, and `library_copy`, which is a plain `cp` and reports
   * no progress at all. The ring must spin without a number; printing "0%"
   * there fabricates a measurement the backend never made.
   */
  indeterminate: boolean;
  /** Draw the checkmark and show the "Downloaded" badge. */
  isDownloaded: boolean;
  /** Draw the amber "Not found on Plex" warning instead of any checkmark. */
  plexMissing: boolean;
}

const clamp = (n: number): number => Math.min(Math.max(n, 0), 100);

export function deriveCardProgress({
  status,
  progress,
  completionProgress,
  stage,
  localProgress,
  plexMissing,
}: CardProgressInput): CardProgress {
  // put.io has been done for >= 2h and Plex never picked the file up. This
  // outranks even the final-mile stages: a stale stage must not paint a
  // checkmark or "Downloaded" badge for a file that is not in the library.
  if (plexMissing) {
    return { displayProgress: 100, indeterminate: false, isDownloaded: false, plexMissing: true };
  }

  if (stage && ARR_STAGE_SET.has(stage)) {
    switch (stage as ArrStage) {
      case 'arr_queued':
        // Nothing is moving yet: spin rather than print a 0% nobody measured.
        return { displayProgress: 0, indeterminate: true, isDownloaded: false, plexMissing: false };
      case 'arr_importing':
        // Radarr is copying the file into the library; it reports no progress.
        return { displayProgress: 100, indeterminate: true, isDownloaded: false, plexMissing: false };
      case 'arr_plex':
        return { displayProgress: 100, indeterminate: false, isDownloaded: true, plexMissing: false };
      default: {
        const p = typeof progress === 'number' && Number.isFinite(progress) ? clamp(progress) : 0;
        // 100% downloaded is not done: Radarr still has to import it.
        return { displayProgress: p, indeterminate: false, isDownloaded: false, plexMissing: false };
      }
    }
  }

  if (stage && FINAL_MILE_STAGES.has(stage)) {
    if (stage === LANDED_STAGE) {
      return { displayProgress: 100, indeterminate: false, isDownloaded: true, plexMissing: false };
    }
    const measured = typeof localProgress === 'number' && Number.isFinite(localProgress);
    return {
      displayProgress: measured ? clamp(localProgress as number) : 0,
      indeterminate: !measured,
      // Note that a local reading of 100 does NOT complete the card: rclone
      // finishing the library download only hands off to the copy step.
      isDownloaded: false,
      plexMissing: false,
    };
  }

  // ---- Pre-existing put.io rules, unchanged. ----
  const putioProgress = typeof progress === 'number' && Number.isFinite(progress) ? progress : 0;
  const isFinalizing = status === 'COMPLETING';
  // COMPLETING has its own measurement (`completion_percent`), and it is not
  // always there: put.io can report the status a tick before the number, and a
  // REST row on first paint may carry none at all. put.io's `percent_done` is
  // pinned at 100 throughout, so it cannot stand in. That leaves the phase
  // genuinely unmeasured — spin, rather than print a "0%" nobody measured.
  const finalizingMeasured =
    typeof completionProgress === 'number' && Number.isFinite(completionProgress);
  return {
    displayProgress: isFinalizing ? (finalizingMeasured ? (completionProgress as number) : 0) : putioProgress,
    indeterminate: isFinalizing && !finalizingMeasured,
    isDownloaded:
      !isFinalizing &&
      (putioProgress >= 100 ||
        status === 'COMPLETED' ||
        (status === 'SEEDING' && putioProgress >= 100)),
    plexMissing: false,
  };
}

/**
 * One reading for a group of episodes (a show's request), built from the
 * per-episode values each episode card would draw, so the group cannot
 * disagree with the cards inside it.
 *
 * - Anything unmeasured makes the group unmeasured. Averaging only the
 *   measured episodes biases the reading toward whichever way the unmeasured
 *   ones happened to fall: one episode waiting for Plex beside one still
 *   importing would read a confident 100% for a group that has not landed.
 * - Done only when every episode is done: an average of 100 across a
 *   partly-complete group must not draw a checkmark.
 * - One episode Plex never picked up is enough for the group to warn.
 */
export function aggregateCardProgress(perEpisode: CardProgress[]): CardProgress {
  if (perEpisode.length === 0) {
    return { displayProgress: 0, indeterminate: false, isDownloaded: false, plexMissing: false };
  }
  const measured = perEpisode.filter(p => !p.indeterminate);
  return {
    displayProgress: measured.length > 0
      ? measured.reduce((sum, p) => sum + p.displayProgress, 0) / measured.length
      : 0,
    indeterminate: measured.length < perEpisode.length,
    isDownloaded: perEpisode.every(p => p.isDownloaded),
    plexMissing: perEpisode.some(p => p.plexMissing),
  };
}
