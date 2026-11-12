/** The next whole interval after `armedAt`, as an ISO time, or null when no timer is armed. */
export function nextTick(armedAt: number | null, intervalMinutes: number | null, now: number = Date.now()): string | null {
  if (armedAt === null || !intervalMinutes) return null;
  const intervalMs = intervalMinutes * 60 * 1000;
  const elapsed = Math.max(0, now - armedAt);
  return new Date(armedAt + (Math.floor(elapsed / intervalMs) + 1) * intervalMs).toISOString();
}
