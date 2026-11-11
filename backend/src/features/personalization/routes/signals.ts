// POST /api/taste/signals — batch ingest of taste signals.
// DELETE /api/taste/signals/:tmdbId?mediaType=movie — undo (remove all
//                                                     signals for a title).

import express from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import tasteSignalService from '../services/tasteSignalService';
import {
  TasteSignal,
  TasteSignalKind,
  TasteSignalSource,
  MediaType,
} from '../types';

const logger = createServiceLogger('Personalization-SignalsRoute');
const router = express.Router();

const MAX_BATCH_SIZE = 100;

const VALID_KINDS = new Set<TasteSignalKind>([
  'like', 'dislike', 'watched', 'abandoned',
  'requested', 'request_cancelled',
  'watchlist_add', 'watchlist_remove',
  'this_or_that_pick', 'this_or_that_drop',
]);
const VALID_SOURCES = new Set<TasteSignalSource>(['explicit', 'implicit', 'survey']);
const VALID_MEDIA_TYPES = new Set<MediaType>(['movie', 'tv', 'person']);

// Per-user write cap on top of generalLimiter — clients batch but should not
// flush more than ~100 batches/min in normal use. Mounted AFTER requireAuth
// so req.user is guaranteed to be present; no IP fallback (which would both
// bypass per-user enforcement and trip the IPv6 validator).
const tasteSignalsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many signal writes, please slow down' },
  keyGenerator: (req) => `taste-signals:${(req as AuthenticatedRequest).user!.id}`,
});

function validateSignal(raw: unknown, idx: number): { ok: true; signal: TasteSignal } | { ok: false; error: string } {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, error: `signals[${idx}] must be an object` };
  }
  const s = raw as Record<string, unknown>;

  if (typeof s.tmdbId !== 'number' || !Number.isInteger(s.tmdbId) || s.tmdbId <= 0) {
    return { ok: false, error: `signals[${idx}].tmdbId must be a positive integer` };
  }
  if (typeof s.mediaType !== 'string' || !VALID_MEDIA_TYPES.has(s.mediaType as MediaType)) {
    return { ok: false, error: `signals[${idx}].mediaType must be 'movie', 'tv', or 'person'` };
  }
  if (typeof s.kind !== 'string' || !VALID_KINDS.has(s.kind as TasteSignalKind)) {
    return { ok: false, error: `signals[${idx}].kind is invalid` };
  }
  if (typeof s.source !== 'string' || !VALID_SOURCES.has(s.source as TasteSignalSource)) {
    return { ok: false, error: `signals[${idx}].source must be 'explicit', 'implicit', or 'survey'` };
  }
  if (typeof s.weight !== 'number' || !Number.isFinite(s.weight)) {
    return { ok: false, error: `signals[${idx}].weight must be a finite number` };
  }
  if (s.occurredAt !== undefined && typeof s.occurredAt !== 'string') {
    return { ok: false, error: `signals[${idx}].occurredAt must be an ISO 8601 string when provided` };
  }

  return {
    ok: true,
    signal: {
      tmdbId: s.tmdbId,
      mediaType: s.mediaType as MediaType,
      kind: s.kind as TasteSignalKind,
      source: s.source as TasteSignalSource,
      weight: s.weight,
      occurredAt: s.occurredAt as string | undefined,
    },
  };
}

router.post('/signals', requireAuth, tasteSignalsLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const body = req.body as { signals?: unknown };

    if (!Array.isArray(body?.signals)) {
      return res.status(400).json({ error: 'Body must be { signals: TasteSignal[] }' });
    }
    if (body.signals.length === 0) {
      return res.json({ accepted: 0 });
    }
    if (body.signals.length > MAX_BATCH_SIZE) {
      return res.status(400).json({ error: `Batch too large (max ${MAX_BATCH_SIZE} signals per request)` });
    }

    const validated: TasteSignal[] = [];
    for (let i = 0; i < body.signals.length; i++) {
      const result = validateSignal(body.signals[i], i);
      if (!result.ok) return res.status(400).json({ error: result.error });
      validated.push(result.signal);
    }

    const accepted = await tasteSignalService.writeBatch(user.id, validated);
    res.json({ accepted });
  } catch (error) {
    logger.error('Error writing taste signals:', error);
    res.status(500).json({ error: 'Failed to write taste signals' });
  }
});

/**
 * GET /api/taste/explicit-marks?mediaType=movie
 *
 * Returns the user's explicit (user-tapped) like + dislike marks so the iOS
 * client can hydrate per-title icon state on a fresh launch. Without this,
 * a returning user who liked a movie last week sees an unfilled thumb the
 * next time they open the detail view.
 *
 * Implicit signals (requested, watched, etc.) aren't included — those don't
 * map to a user-facing toggle.
 */
router.get('/explicit-marks', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const mediaTypeRaw = (req.query.mediaType as string | undefined) ?? 'movie';
    if (!VALID_MEDIA_TYPES.has(mediaTypeRaw as MediaType)) {
      return res.status(400).json({ error: "mediaType must be 'movie', 'tv', or 'person'" });
    }
    const marks = await tasteSignalService.getExplicitMarks(user.id, mediaTypeRaw as MediaType);
    res.json(marks);
  } catch (error) {
    logger.error('Error fetching explicit marks:', error);
    res.status(500).json({ error: 'Failed to fetch explicit marks' });
  }
});

router.delete('/signals/:tmdbId', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const tmdbId = Number.parseInt(req.params.tmdbId, 10);
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
      return res.status(400).json({ error: 'tmdbId must be a positive integer' });
    }

    const mediaTypeRaw = (req.query.mediaType as string | undefined) ?? 'movie';
    if (!VALID_MEDIA_TYPES.has(mediaTypeRaw as MediaType)) {
      return res.status(400).json({ error: "mediaType must be 'movie', 'tv', or 'person'" });
    }

    // Optional kind filter — when present, only that signal kind is removed.
    // Lets the iOS client clear an opposing dislike when the user taps Like
    // without nuking unrelated signals (watchlist_add, watched, etc.).
    // Absent = full clear, the original behavior.
    const kindRaw = req.query.kind as string | undefined;
    if (kindRaw !== undefined && !VALID_KINDS.has(kindRaw as TasteSignalKind)) {
      return res.status(400).json({ error: 'Invalid kind' });
    }

    const deleted = await tasteSignalService.deleteForTitle(
      user.id, tmdbId, mediaTypeRaw as MediaType,
      kindRaw as TasteSignalKind | undefined,
    );
    res.json({ deleted });
  } catch (error) {
    logger.error('Error deleting taste signals:', error);
    res.status(500).json({ error: 'Failed to delete taste signals' });
  }
});

export default router;
