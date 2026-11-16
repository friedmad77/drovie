/**
 * What to tell someone whose request was refused.
 *
 * The weekly request limit (PLX-291) comes back as a 409 with
 * `code: 'request_limit_reached'`, a readable `error`, and `requestLimit`
 * saying when the oldest counted request leaves the 7-day window. A kid
 * account asking for a title above its age-rating cap gets a 409 with
 * `code: 'content_rating_restricted'` and a readable `error`. Everything else
 * keeps the generic fallback.
 */

interface RequestLimitDetails {
  code?: string;
  requestLimit?: { resetsAt?: string | null };
}

function detailsOf(error: unknown): RequestLimitDetails | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const details = (error as { details?: unknown }).details;
  return details && typeof details === 'object' ? (details as RequestLimitDetails) : undefined;
}

export function isRequestLimitError(error: unknown): boolean {
  return detailsOf(error)?.code === 'request_limit_reached';
}

/** "You can request again on Thursday at 3:00 PM." */
export function freesUpSentence(resetsAt: string, now: Date = new Date()): string | null {
  const when = new Date(resetsAt);
  if (Number.isNaN(when.getTime())) return null;
  if (when.getTime() <= now.getTime()) return 'You can request again now.';
  const time = when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const sameDay = when.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const day = sameDay
    ? 'today'
    : when.toDateString() === tomorrow.toDateString()
      ? 'tomorrow'
      : `on ${when.toLocaleDateString(undefined, { weekday: 'long' })}`;
  return `You can request again ${day} at ${time}.`;
}

export function requestFailureMessage(error: unknown, fallback = 'Request failed'): string {
  const details = detailsOf(error);
  if (!(error instanceof Error) || !error.message) return fallback;
  if (details?.code === 'content_rating_restricted') return error.message;
  if (details?.code !== 'request_limit_reached') return fallback;
  const resetsAt = details.requestLimit?.resetsAt;
  const when = resetsAt ? freesUpSentence(resetsAt) : null;
  return when ? `${error.message} ${when}` : error.message;
}
