import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { pool } from '../../shared/database/db';
import { createServiceLogger } from '../../utils/logger';
import { getContentRatings, refKey, type MediaRef, type RatedMediaType } from './contentRatingService';
import { describeCap, isAllowedUnderCap, isRatingCap, type RatingCap } from './ratingScale';

const logger = createServiceLogger('KidContentFilter');

/**
 * Kid accounts (PLX-291): titles above a person's age-rating cap are dropped
 * from Drovie's own browse surfaces (Discover, search, lists, For You, title
 * pages) and refused when requested. Plex library playback is left to Plex's
 * own managed-user restrictions.
 *
 * `kidContentFilter` is mounted in front of those routers. For a capped
 * caller it wraps `res.json`, finds every movie and show in the payload by
 * shape, looks their ratings up in one batch, and removes the ones above the
 * cap from every array. A payload that *is* a single title above the cap
 * (a title page) becomes a 404 with `code: "content_rating_restricted"`.
 * Uncapped callers, admins and anonymous requests pass straight through.
 */

export const RESTRICTED_CODE = 'content_rating_restricted';

// ---------------------------------------------------------------------------
// Who is asking

interface CachedCap { cap: RatingCap | null; at: number }
const capCache = new Map<number, CachedCap>();
const CAP_TTL_MS = 30_000;

/** Forget a cached cap, e.g. right after an admin changes it. */
export function forgetViewerCap(userId: number | string): void {
  capCache.delete(Number(userId));
}

/** A person's cap; null for no cap and for admins. */
export async function getViewerCap(userId: number | string): Promise<RatingCap | null> {
  const id = Number(userId);
  const hit = capCache.get(id);
  if (hit && Date.now() - hit.at < CAP_TTL_MS) return hit.cap;
  const { rows } = await pool.query('SELECT is_admin, max_content_rating FROM users WHERE id = $1', [id]);
  const row = rows[0];
  const cap = row && row.is_admin !== true && isRatingCap(row.max_content_rating) ? row.max_content_rating : null;
  capCache.set(id, { cap, at: Date.now() });
  return cap;
}

function userIdFromRequest(req: Request): number | null {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token || !process.env.JWT_SECRET) return null;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET) as { userId?: number };
    return typeof decoded.userId === 'number' ? decoded.userId : null;
  } catch {
    return null; // the route's own auth answers for a bad token
  }
}

// ---------------------------------------------------------------------------
// Finding titles in a payload

type Json = unknown;
const MAX_DEPTH = 8;

/** A movie or show, by shape. Cast, crew, genres, seasons and episodes don't match. */
export function mediaRefOf(node: Json): (MediaRef & { rating?: string }) | null {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return null;
  const o = node as Record<string, unknown>;
  const rawId = o.tmdbId ?? o.tmdb_id ?? o.id;
  const tmdbId = typeof rawId === 'number' ? rawId : typeof rawId === 'string' && /^\d+$/.test(rawId) ? Number(rawId) : NaN;
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return null;
  if (typeof o.title !== 'string' && typeof o.name !== 'string') return null;

  const declared = o.media_type ?? o.mediaType;
  let mediaType: RatedMediaType | null = null;
  if (declared === 'movie' || declared === 'tv') mediaType = declared;
  else if (declared !== undefined && declared !== null) return null; // person, collection, …
  else if ('original_title' in o || 'release_date' in o || (typeof o.title === 'string' && 'poster_path' in o)) mediaType = 'movie';
  else if ('first_air_date' in o || 'original_name' in o) mediaType = 'tv';
  if (!mediaType) return null;

  const carried = o.content_rating ?? o.contentRating ?? o.certification;
  const rating = typeof carried === 'string' && carried.trim() ? carried.trim() : undefined;
  return { mediaType, tmdbId, rating };
}

function collect(node: Json, depth: number, out: Array<MediaRef & { rating?: string }>): void {
  if (depth > MAX_DEPTH || !node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collect(item, depth + 1, out);
    return;
  }
  const ref = mediaRefOf(node);
  if (ref) out.push(ref);
  for (const value of Object.values(node as Record<string, unknown>)) {
    if (value && typeof value === 'object') collect(value, depth + 1, out);
  }
}

const BLOCKED = Symbol('blocked');

function prune(node: Json, depth: number, allowed: (ref: MediaRef & { rating?: string }) => boolean): Json | typeof BLOCKED {
  if (depth > MAX_DEPTH || !node || typeof node !== 'object') return node;
  if (Array.isArray(node)) {
    const kept: Json[] = [];
    for (const item of node) {
      const ref = mediaRefOf(item);
      if (ref && !allowed(ref)) continue;
      const pruned = prune(item, depth + 1, allowed);
      if (pruned !== BLOCKED) kept.push(pruned);
    }
    return kept;
  }
  const ref = mediaRefOf(node);
  if (ref && !allowed(ref)) return BLOCKED;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const pruned = prune(value, depth + 1, allowed);
    if (pruned === BLOCKED) return BLOCKED;
    out[key] = pruned;
  }
  return out;
}

/**
 * The payload with every title above the cap removed, or `null` when the
 * payload is itself (or holds, outside any list) a title above the cap.
 */
export async function filterPayloadForCap(body: Json, cap: RatingCap): Promise<Json | null> {
  const refs: Array<MediaRef & { rating?: string }> = [];
  collect(body, 0, refs);
  if (refs.length === 0) return body;

  const ratings = await getContentRatings(refs.filter(r => r.rating === undefined));
  const allowed = (ref: MediaRef & { rating?: string }) => {
    const rating = ref.rating ?? ratings.get(refKey(ref));
    return isAllowedUnderCap(rating, cap);
  };
  const pruned = prune(body, 0, allowed);
  return pruned === BLOCKED ? null : pruned;
}

export function restrictedBody(cap: RatingCap) {
  return {
    error: `This title is rated above ${describeCap(cap)}, so it isn't available on your account.`,
    code: RESTRICTED_CODE,
  };
}

// ---------------------------------------------------------------------------
// Middleware

export function kidContentFilter(): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const userId = userIdFromRequest(req);
    if (userId === null) return next();

    let cap: RatingCap | null;
    try {
      cap = await getViewerCap(userId);
    } catch (error) {
      // Fail closed (PLX-399): an unreadable cap must not serve a possibly
      // capped account the unfiltered payload.
      logger.warn(`Could not read the rating cap for user ${userId}:`, error);
      res.status(503).json({ error: 'Could not check age ratings. Try again in a moment.' });
      return;
    }
    if (!cap) return next();

    const originalJson = res.json.bind(res);
    res.json = ((body: Json) => {
      if (res.statusCode >= 400) return originalJson(body);
      filterPayloadForCap(body, cap)
        .then((filtered) => {
          res.setHeader('Cache-Control', 'private, no-store');
          if (filtered === null) {
            res.status(404);
            originalJson(restrictedBody(cap));
            return;
          }
          originalJson(filtered);
        })
        .catch((error) => {
          // Never hand a capped account the unfiltered payload.
          logger.error(`Kid content filter failed on ${req.method} ${req.originalUrl}:`, error);
          res.status(503);
          originalJson({ error: 'Could not check age ratings. Try again in a moment.' });
        });
      return res;
    }) as Response['json'];
    next();
  };
}

// ---------------------------------------------------------------------------
// Requests

export class ContentRestrictedError extends Error {
  readonly code = RESTRICTED_CODE;
  // 409 for the same reasons as the request limit: 403 reads as an auth
  // failure to the web client, 429 as throttling to PlexDrop.
  readonly httpStatus = 409;

  constructor(public readonly cap: RatingCap, public readonly rating: string | null | undefined) {
    super(rating
      ? `This title is rated ${rating}, above ${describeCap(cap)}, so it can't be requested on your account.`
      : `This title has no US age rating, so it can't be requested on an account limited to ${describeCap(cap)}.`);
    this.name = 'ContentRestrictedError';
  }

  toBody() {
    return { error: this.message, code: this.code, maxContentRating: this.cap, contentRating: this.rating ?? null };
  }
}

/**
 * Throw `ContentRestrictedError` when this person's cap rules the title out.
 * The rating is looked up server-side; a client-supplied one is not trusted.
 * A cap that can't be read refuses the request (the error propagates).
 */
export async function assertRequestAllowedForCap(userId: number | string, ref: MediaRef): Promise<void> {
  let cap: RatingCap | null;
  try {
    cap = await getViewerCap(userId);
  } catch (error) {
    // Fail closed (PLX-399): a kid account must not get a request through
    // because the database hiccuped. The route answers 500 and they retry.
    logger.warn(`Could not read the rating cap for user ${userId}; refusing the request:`, error);
    throw error;
  }
  if (!cap) return;
  const ratings = await getContentRatings([ref]);
  const rating = ratings.get(refKey(ref));
  if (!isAllowedUnderCap(rating, cap)) throw new ContentRestrictedError(cap, rating);
}
