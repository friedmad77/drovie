// GET  /api/taste/profile                       — current user's profile + cached summary.
// POST /api/taste/profile/regenerate            — force-regen current user's summary.
// GET  /api/taste/profile/admin/:id             — admin read of another user's profile.
// POST /api/taste/profile/admin/:id/regenerate  — admin force-regen another user's summary.

import express, { Response } from 'express';
import { requireAuth, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import { pool } from '../../../shared/database/db';
import auditLogService from '../../admin/services/auditLogService';
import tasteProfileBuilder, { StructuredTasteProfile } from '../services/tasteProfileBuilder';
import tasteSignalService from '../services/tasteSignalService';
import tasteSummaryService, {
  CachedTasteSummary,
  REGEN_SIGNAL_DELTA,
  MIN_SIGNALS_FOR_GENERATION,
} from '../services/tasteSummaryService';

const logger = createServiceLogger('Personalization-ProfileRoute');
const router = express.Router();

interface TasteProfileResponse {
  structured: StructuredTasteProfile;
  summary: CachedTasteSummary['summary'] | null;
  generatedAt: string | null;
  signalCountAtGeneration: number | null;
  isStale: boolean;
  minSignalsRequired: number;
  regenThreshold: number;
}

// `liveSignalCount` overrides the value embedded in the cached structured
// profile. The structured-profile row is cached for 24h, so without this
// override the iOS taste-portrait card would keep displaying "3 of 10
// signals" for up to a day after the user takes the survey or likes more
// titles. Reading the live COUNT(*) here is cheaper than invalidating the
// cache on every signal write (which would force a full profile rebuild on
// the next read and on the background summary-regen path).
function buildResponse(
  structured: StructuredTasteProfile,
  cached: CachedTasteSummary | null,
  liveSignalCount: number,
): TasteProfileResponse {
  const structuredLive = { ...structured, signalCount: liveSignalCount };
  const isStale = cached !== null
    && structuredLive.signalCount - cached.signalCountAtGeneration >= REGEN_SIGNAL_DELTA;
  return {
    structured: structuredLive,
    summary: cached?.summary ?? null,
    generatedAt: cached?.generatedAt ?? null,
    signalCountAtGeneration: cached?.signalCountAtGeneration ?? null,
    isStale,
    minSignalsRequired: MIN_SIGNALS_FOR_GENERATION,
    regenThreshold: REGEN_SIGNAL_DELTA,
  };
}

// Parses :userId from the request, validates it, and looks up the user row.
// On failure, writes the appropriate error response and returns null so the
// caller can early-return.
async function resolveTargetUser(
  req: AuthenticatedRequest,
  res: Response,
): Promise<{ id: number; username: string } | null> {
  const targetUserId = Number.parseInt(req.params.userId, 10);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    res.status(400).json({ error: 'userId must be a positive integer' });
    return null;
  }

  const userResult = await pool.query<{ id: number; username: string }>(
    'SELECT id, username FROM users WHERE id = $1',
    [targetUserId],
  );
  if (userResult.rows.length === 0) {
    res.status(404).json({ error: 'User not found' });
    return null;
  }
  return userResult.rows[0];
}

// `generateAndPersist` returns null in two cases: signal count below the
// minimum, or no Anthropic API key configured. Render the right 422 message
// so the client can tell the user what to do.
function respondWithMissingCached(
  res: Response,
  structured: StructuredTasteProfile,
  targetUsername?: string,
): void {
  const isAdmin = targetUsername !== undefined;
  if (structured.signalCount < MIN_SIGNALS_FOR_GENERATION) {
    res.status(422).json({
      error: isAdmin
        ? `User has only ${structured.signalCount} taste signals; ` +
          `at least ${MIN_SIGNALS_FOR_GENERATION} are required.`
        : `Need at least ${MIN_SIGNALS_FOR_GENERATION} taste signals to generate a summary ` +
          `(you have ${structured.signalCount}).`,
      signalCount: structured.signalCount,
      minSignalsRequired: MIN_SIGNALS_FOR_GENERATION,
      ...(targetUsername !== undefined && { targetUsername }),
    });
    return;
  }
  res.status(422).json({
    error: 'Anthropic API key is not configured. Add it in admin settings to enable taste summaries.',
    ...(targetUsername !== undefined && { targetUsername }),
  });
}

// Runs the regen + returns the structured profile to use for the response.
// On success, reuses the profile baked into the cached result (saves a DB
// round-trip). On null (threshold/no-key), fetches fresh so the caller can
// disambiguate the failure mode. Throws on Anthropic/generation errors.
async function regenAndLoadStructured(
  userId: number,
  options: { notifyUser?: boolean } = {},
): Promise<{ cached: CachedTasteSummary | null; structured: StructuredTasteProfile }> {
  const cached = await tasteSummaryService.generateAndPersist(userId, options);
  const structured = cached?.structuredProfile
    ?? await tasteProfileBuilder.getDailyStructuredProfile(userId);
  return { cached, structured };
}

router.get('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const [structured, cached, liveSignalCount] = await Promise.all([
      tasteProfileBuilder.getDailyStructuredProfile(user.id),
      tasteSummaryService.getCachedSummary(user.id),
      tasteSignalService.countForUser(user.id),
    ]);
    // Self-heal from transient regen failures. A taste summary is normally
    // produced via `scheduleBackgroundRegeneration` on each signal write, but
    // if that call ever throws (Anthropic blip, container restart mid-flight,
    // parse error) there is no retry until the next signal write — leaving
    // the iOS client stuck on `.summaryPending` indefinitely. Fire-and-forget
    // here so the next /profile read after a failure self-heals. The in-flight
    // guard inside `scheduleBackgroundRegeneration` prevents read amplification.
    if (!cached && liveSignalCount >= MIN_SIGNALS_FOR_GENERATION) {
      tasteSummaryService.scheduleBackgroundRegeneration(user.id, liveSignalCount);
    }
    res.json(buildResponse(structured, cached, liveSignalCount));
  } catch (error) {
    logger.error('Error fetching taste profile:', error);
    res.status(500).json({ error: 'Failed to fetch taste profile' });
  }
});

router.post('/profile/regenerate', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  try {
    const { cached, structured } = await regenAndLoadStructured(user.id);
    if (!cached) {
      return respondWithMissingCached(res, structured);
    }
    // Regen just rebuilt the structured profile, so structured.signalCount
    // is already the live count — no extra SELECT needed.
    res.json(buildResponse(structured, cached, structured.signalCount));
  } catch (error) {
    logger.error(`Taste summary regen failed for user ${user.id}:`, error);
    res.status(502).json({ error: 'Taste summary generation failed' });
  }
});

router.post('/profile/admin/:userId/regenerate', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const target = await resolveTargetUser(req, res);
  if (!target) return;

  try {
    // Admin force-regens shouldn't push to the target user — they didn't trigger it.
    const { cached, structured } = await regenAndLoadStructured(target.id, { notifyUser: false });

    // Fire-and-forget audit entry so a logging hiccup doesn't block the response.
    auditLogService.logEvent(
      req,
      'admin_action',
      {
        action: 'regenerate_taste_summary',
        targetUserId: target.id,
        targetUsername: target.username,
        viewerUserId: req.user!.id,
        viewerUsername: req.user!.username,
        success: cached !== null,
      },
      req.user!.id,
    ).catch(err => logger.warn('Failed to write admin_action audit entry:', err));

    if (!cached) {
      return respondWithMissingCached(res, structured, target.username);
    }

    res.json({
      ...buildResponse(structured, cached, structured.signalCount),
      targetUsername: target.username,
    });
  } catch (error) {
    logger.error(`Admin taste summary regen failed for user ${target.id}:`, error);
    res.status(502).json({ error: 'Taste summary generation failed' });
  }
});

router.get('/profile/admin/:userId', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const target = await resolveTargetUser(req, res);
  if (!target) return;

  try {
    const [structured, cached, liveSignalCount] = await Promise.all([
      tasteProfileBuilder.getDailyStructuredProfile(target.id),
      tasteSummaryService.getCachedSummary(target.id),
      tasteSignalService.countForUser(target.id),
    ]);

    auditLogService.logEvent(
      req,
      'admin_view',
      {
        target: 'taste_profile',
        targetUserId: target.id,
        targetUsername: target.username,
        viewerUserId: req.user!.id,
        viewerUsername: req.user!.username,
      },
      req.user!.id,
    ).catch(err => logger.warn('Failed to write admin_view audit entry:', err));

    res.json({
      ...buildResponse(structured, cached, liveSignalCount),
      targetUsername: target.username,
    });
  } catch (error) {
    logger.error('Error fetching admin taste profile:', error);
    res.status(500).json({ error: 'Failed to fetch taste profile' });
  }
});

export default router;
