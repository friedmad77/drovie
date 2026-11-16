// When the "Sharpen your picks" shelf may appear (PLX-337, PLX-339). Per user,
// in this browser: like the skips, it's a convenience, not state worth a table.

/** Fewer titles than this isn't worth a shelf; wait until more have piled up. */
export const MIN_QUEUE_TO_SHOW = 4;
/**
 * The shelf rests only after a finished round: every card rated or skipped,
 * and then either nothing left to rate or the user didn't ask for more. A
 * round left half done just comes back on the next visit.
 */
export const COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;

export interface Schedule {
  /** The shelf stays away until this time. */
  restUntil?: number;
}

const scheduleStorageKey = (userId: string | number) => `drovie.rateQueue.schedule.${userId}`;

export const readSchedule = (userId: string | number): Schedule => {
  try {
    const raw = window.localStorage.getItem(scheduleStorageKey(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Schedule) : {};
  } catch {
    return {};
  }
};

export const writeSchedule = (userId: string | number, schedule: Schedule) => {
  try {
    window.localStorage.setItem(scheduleStorageKey(userId), JSON.stringify(schedule));
  } catch {
    // Without storage the shelf simply shows whenever there's enough to rate.
  }
};

export const isResting = (schedule: Schedule, now: number): boolean =>
  typeof schedule.restUntil === 'number' && now < schedule.restUntil;

export const startRest = (userId: string | number, now = Date.now()) =>
  writeSchedule(userId, { restUntil: now + COOLDOWN_MS });

export const endRest = (userId: string | number) => writeSchedule(userId, {});
