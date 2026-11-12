/**
 * "in 12 min", "3 h ago", or a date for anything more than a day away.
 * Used for background-job last/next run times.
 */
export function formatRelativeRun(iso: string, now: number = Date.now()): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return 'at an unknown time';
  const diffMin = Math.round((at - now) / 60_000);
  const abs = Math.abs(diffMin);
  if (abs < 1) return 'just now';
  if (abs >= 24 * 60) {
    return `on ${new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
  }
  const amount = abs < 60 ? `${abs} min` : `${Math.round(abs / 60)} h`;
  return diffMin > 0 ? `in ${amount}` : `${amount} ago`;
}
