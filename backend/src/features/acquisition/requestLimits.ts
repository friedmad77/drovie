import { pool } from '../../shared/database/db';
import { createServiceLogger } from '../../utils/logger';
import settingsService from '../admin/services/settingsService';

const logger = createServiceLogger('RequestLimits');

/**
 * Weekly request limits (PLX-291).
 *
 * Each person may make so many movie requests and request so many TV seasons
 * in any rolling 7 days. The defaults are settings (`request_limit_movies_weekly`,
 * `request_limit_tv_weekly`); `users.request_limit_movies` / `request_limit_tv`
 * override them per person, and NULL there means "use the default". 0 means no
 * limit, wherever it is set.
 *
 * What counts:
 * - Movies: each movie request the person made in the window.
 * - TV: each distinct season (show + season number) the person asked for
 *   episodes of in the window. Asking for more episodes of a season already
 *   counted costs nothing, so a whole season is one request, not ten.
 * - Declined (`rejected`) requests don't count. "+1" follows live in
 *   `request_follows`, not `requests`, so they never count.
 * - Admins (the approvers) have no limit.
 *
 * A limit read failure fails open: a settings or database hiccup must not stop
 * people requesting.
 */

export type RequestLimitKind = 'movie' | 'tv';

export interface RequestLimitStatus {
  kind: RequestLimitKind;
  /** null: no limit (0, unset, or an admin). */
  limit: number | null;
  /** Requests (movies) or seasons (TV) counted in the last 7 days. */
  used: number;
  /** null when there is no limit. */
  remaining: number | null;
  /** When the oldest counted request leaves the window; null if nothing is counted or there is no limit. */
  resetsAt: string | null;
  /** True for admins, who are never limited. */
  exempt: boolean;
}

export const REQUEST_LIMIT_SETTING_KEYS: Record<RequestLimitKind, string> = {
  movie: 'request_limit_movies_weekly',
  tv: 'request_limit_tv_weekly',
};

const USER_COLUMNS: Record<RequestLimitKind, string> = {
  movie: 'request_limit_movies',
  tv: 'request_limit_tv',
};

const WINDOW_DAYS = 7;

/** A stored limit as a number, or null for "no limit". 0, blank and junk all mean no limit. */
export function parseLimit(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

export class RequestLimitError extends Error {
  readonly code = 'request_limit_reached';
  // 409, not 403: the web client treats 403 as an auth failure and refreshes the
  // token, and not 429: PlexDrop retries a 429 as throttling.
  readonly httpStatus = 409;

  constructor(public readonly status: RequestLimitStatus) {
    super(limitMessage(status));
    this.name = 'RequestLimitError';
  }

  /** JSON body for REST routes. */
  toBody() {
    return { error: this.message, code: this.code, requestLimit: this.status };
  }
}

function limitMessage(status: RequestLimitStatus): string {
  const limit = status.limit ?? 0;
  if (status.kind === 'movie') {
    return `You've used all ${limit} of your movie requests for this week.`;
  }
  const remaining = status.remaining ?? 0;
  return remaining > 0
    ? `That's more seasons than you have left this week (${remaining} of ${limit}). Ask for fewer seasons, or try again later.`
    : `You've used all ${limit} of your TV season requests for this week.`;
}

interface SeasonKey {
  tmdbId: number | string;
  season: number | string;
}

const seasonId = (s: SeasonKey) => `${Number(s.tmdbId)}:${Number(s.season)}`;

async function resolveLimit(userId: number | string, kind: RequestLimitKind): Promise<{ limit: number | null; exempt: boolean }> {
  const { rows } = await pool.query(
    `SELECT is_admin, ${USER_COLUMNS[kind]} AS override FROM users WHERE id = $1`,
    [userId],
  );
  const user = rows[0];
  if (user?.is_admin === true) return { limit: null, exempt: true };
  if (user && user.override !== null && user.override !== undefined) {
    return { limit: parseLimit(user.override), exempt: false };
  }
  const setting = await settingsService.getSetting(REQUEST_LIMIT_SETTING_KEYS[kind]);
  return { limit: parseLimit(setting?.value), exempt: false };
}

interface Usage {
  used: number;
  /** Counted seasons, for TV. */
  seasons: Set<string>;
  resetsAt: Date | null;
}

async function currentUsage(userId: number | string, kind: RequestLimitKind): Promise<Usage> {
  if (kind === 'movie') {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS used, MIN(requested_at) AS oldest
         FROM requests
        WHERE user_id = $1
          AND COALESCE(content_type, 'movie') = 'movie'
          AND status IS DISTINCT FROM 'rejected'
          AND requested_at > CURRENT_TIMESTAMP - INTERVAL '${WINDOW_DAYS} days'`,
      [userId],
    );
    const oldest = rows[0]?.oldest ? new Date(rows[0].oldest) : null;
    return {
      used: Number(rows[0]?.used ?? 0),
      seasons: new Set(),
      resetsAt: oldest ? new Date(oldest.getTime() + WINDOW_DAYS * 86_400_000) : null,
    };
  }

  // A season stays counted until its newest episode request leaves the window.
  const { rows } = await pool.query(
    `SELECT tmdb_id, season_number, MAX(requested_at) AS newest
       FROM requests
      WHERE user_id = $1
        AND content_type = 'episode'
        AND status IS DISTINCT FROM 'rejected'
        AND requested_at > CURRENT_TIMESTAMP - INTERVAL '${WINDOW_DAYS} days'
      GROUP BY tmdb_id, season_number`,
    [userId],
  );
  const seasons = new Set<string>(rows.map(r => seasonId({ tmdbId: r.tmdb_id, season: r.season_number })));
  let first: number | null = null;
  for (const r of rows) {
    if (!r.newest) continue;
    const t = new Date(r.newest).getTime();
    if (first === null || t < first) first = t;
  }
  return {
    used: seasons.size,
    seasons,
    resetsAt: first === null ? null : new Date(first + WINDOW_DAYS * 86_400_000),
  };
}

function toStatus(kind: RequestLimitKind, limit: number | null, exempt: boolean, usage: Usage): RequestLimitStatus {
  return {
    kind,
    limit,
    used: usage.used,
    remaining: limit === null ? null : Math.max(0, limit - usage.used),
    resetsAt: limit === null || !usage.resetsAt ? null : usage.resetsAt.toISOString(),
    exempt,
  };
}

/** Where someone stands against one limit. Fails open (no limit) on error. */
export async function getRequestLimitStatus(userId: number | string, kind: RequestLimitKind): Promise<RequestLimitStatus> {
  try {
    const { limit, exempt } = await resolveLimit(userId, kind);
    const usage = limit === null
      ? { used: 0, seasons: new Set<string>(), resetsAt: null }
      : await currentUsage(userId, kind);
    return toStatus(kind, limit, exempt, usage);
  } catch (error) {
    logger.warn(`Could not read the ${kind} request limit for user ${userId}; not limiting:`, error);
    return { kind, limit: null, used: 0, remaining: null, resetsAt: null, exempt: false };
  }
}

/**
 * Throw `RequestLimitError` if this request would take the person over their
 * weekly limit. For TV pass the seasons the request touches; seasons already
 * counted this week cost nothing.
 *
 * Two requests racing can both pass and overshoot by one. That is accepted:
 * the limit is a guardrail for a household server, not a billing meter.
 */
export async function assertWithinRequestLimit(
  userId: number | string,
  kind: RequestLimitKind,
  seasons: SeasonKey[] = [],
): Promise<void> {
  let limit: number | null;
  let exempt: boolean;
  let usage: Usage;
  try {
    ({ limit, exempt } = await resolveLimit(userId, kind));
    if (limit === null) return;
    usage = await currentUsage(userId, kind);
  } catch (error) {
    logger.warn(`Could not check the ${kind} request limit for user ${userId}; allowing the request:`, error);
    return;
  }

  const cost = kind === 'movie'
    ? 1
    : new Set(seasons.map(seasonId).filter(id => !usage.seasons.has(id))).size;
  if (cost === 0) return;

  if (usage.used + cost > limit) {
    throw new RequestLimitError(toStatus(kind, limit, exempt, usage));
  }
}

/** The seasons an episode request body touches: `{ "1": [1, 2], "2": [3] }` → seasons 1 and 2. */
export function seasonsInEpisodeRequest(tmdbId: number | string, requestedEpisodes: Record<string, unknown> | null | undefined): SeasonKey[] {
  if (!requestedEpisodes || typeof requestedEpisodes !== 'object') return [];
  return Object.entries(requestedEpisodes)
    .filter(([season, episodes]) => !Number.isNaN(parseInt(season, 10)) && Array.isArray(episodes) && episodes.length > 0)
    .map(([season]) => ({ tmdbId, season: parseInt(season, 10) }));
}
