import crypto from 'crypto';
import type { Request } from 'express';

/**
 * A per-process secret that marks a request as coming from this server
 * itself over loopback (`internalGet`). Browse routes require sign-in
 * (PLX-398), but some internal callers have no user token to forward: the
 * Discover batch fetches public shelves without one, and taste signals look
 * titles up from background work. They send this header instead.
 *
 * It is generated at startup and never leaves the process, so nothing outside
 * the server can know it. A request carrying it is treated as anonymous: it
 * gets no `req.user`, exactly as these calls behaved before sign-in was
 * required.
 */
export const INTERNAL_REQUEST_HEADER = 'x-drovie-internal';

const secret = crypto.randomBytes(32).toString('hex');

export function internalRequestToken(): string {
  return secret;
}

export function isInternalRequest(req: Request): boolean {
  const value = req.headers[INTERNAL_REQUEST_HEADER];
  if (typeof value !== 'string' || value.length !== secret.length) return false;
  return crypto.timingSafeEqual(Buffer.from(value), Buffer.from(secret));
}
