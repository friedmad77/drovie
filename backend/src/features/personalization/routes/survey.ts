// Survey endpoints.
//
//   GET  /api/taste/survey/next            — single this-or-that pair (legacy)
//   POST /api/taste/survey/respond         — record one pick/drop (legacy)
//   GET  /api/taste/survey/pairs           — batched pairs (preferred for iOS)
//   POST /api/taste/survey/respond-batch   — batched responses
//   GET  /api/taste/survey/status          — lightweight read of last_pair_seen_at
//
// The legacy `/next` and `/respond` endpoints remain so the existing web
// survey UI keeps working; new clients should use the batched endpoints to
// avoid a round-trip per swipe. Mounted at /api/taste in src/index.ts.

import express from 'express';
import { requireAuth, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import tasteSurveyService from '../services/tasteSurveyService';
import {
  MediaType,
  SURVEY_BATCH_DEFAULT,
  SURVEY_BATCH_MAX,
} from '../types';

const logger = createServiceLogger('Personalization-SurveyRoute');
const router = express.Router();

const VALID_MEDIA_TYPES = new Set<MediaType>(['movie', 'tv']);
// Cap the batch endpoint body so a misbehaving client can't write thousands
// of survey signals in a single call. iOS sends ≤ SURVEY_BATCH_MAX per session.
const RESPOND_BATCH_MAX_RESPONSES = SURVEY_BATCH_MAX;

router.get('/survey/next', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const pair = await tasteSurveyService.getNextPair(user.id);
    res.json({ pair });
  } catch (error) {
    logger.error('Error building survey pair:', error);
    res.status(500).json({ error: 'Failed to build survey pair' });
  }
});

router.get('/survey/pairs', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const countRaw = req.query.count;
    const requested = typeof countRaw === 'string' ? parseInt(countRaw, 10) : SURVEY_BATCH_DEFAULT;
    if (!Number.isFinite(requested) || requested < 1) {
      return res.status(400).json({ error: 'count must be a positive integer' });
    }
    const count = Math.min(requested, SURVEY_BATCH_MAX);
    const batch = await tasteSurveyService.getPairBatch(user.id, count);
    if (!batch) {
      // TMDB key missing or other transient — surface as 503 so the client
      // can hide the survey UI without treating it as a permanent failure.
      return res.status(503).json({ error: 'Survey unavailable' });
    }
    res.json(batch);
  } catch (error) {
    logger.error('Error building survey batch:', error);
    res.status(500).json({ error: 'Failed to build survey batch' });
  }
});

router.post('/survey/respond', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const body = (req.body ?? {}) as Record<string, unknown>;

    const pickedTmdbId = body.pickedTmdbId;
    const droppedTmdbId = body.droppedTmdbId;
    const mediaTypeRaw = body.mediaType ?? 'movie';

    if (typeof pickedTmdbId !== 'number' || !Number.isInteger(pickedTmdbId) || pickedTmdbId <= 0) {
      return res.status(400).json({ error: 'pickedTmdbId must be a positive integer' });
    }
    if (typeof droppedTmdbId !== 'number' || !Number.isInteger(droppedTmdbId) || droppedTmdbId <= 0) {
      return res.status(400).json({ error: 'droppedTmdbId must be a positive integer' });
    }
    if (pickedTmdbId === droppedTmdbId) {
      return res.status(400).json({ error: 'pickedTmdbId and droppedTmdbId must differ' });
    }
    if (typeof mediaTypeRaw !== 'string' || !VALID_MEDIA_TYPES.has(mediaTypeRaw as MediaType)) {
      return res.status(400).json({ error: "mediaType must be 'movie' or 'tv'" });
    }

    await tasteSurveyService.recordResponse(
      user.id,
      pickedTmdbId,
      droppedTmdbId,
      mediaTypeRaw as MediaType,
    );
    res.json({ accepted: true });
  } catch (error) {
    logger.error('Error recording survey response:', error);
    res.status(500).json({ error: 'Failed to record survey response' });
  }
});

router.post('/survey/respond-batch', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawResponses = body.responses;

    if (!Array.isArray(rawResponses)) {
      return res.status(400).json({ error: 'responses must be an array' });
    }
    if (rawResponses.length === 0) {
      return res.status(400).json({ error: 'responses must not be empty' });
    }
    if (rawResponses.length > RESPOND_BATCH_MAX_RESPONSES) {
      return res.status(400).json({
        error: `responses must not exceed ${RESPOND_BATCH_MAX_RESPONSES} items`,
      });
    }

    const validated: Array<{ pickedTmdbId: number; droppedTmdbId: number; mediaType: MediaType }> = [];
    for (const [i, raw] of rawResponses.entries()) {
      if (!raw || typeof raw !== 'object') {
        return res.status(400).json({ error: `responses[${i}] must be an object` });
      }
      const r = raw as Record<string, unknown>;
      const pickedTmdbId = r.pickedTmdbId;
      const droppedTmdbId = r.droppedTmdbId;
      const mediaTypeRaw = r.mediaType ?? 'movie';

      if (typeof pickedTmdbId !== 'number' || !Number.isInteger(pickedTmdbId) || pickedTmdbId <= 0) {
        return res.status(400).json({ error: `responses[${i}].pickedTmdbId must be a positive integer` });
      }
      if (typeof droppedTmdbId !== 'number' || !Number.isInteger(droppedTmdbId) || droppedTmdbId <= 0) {
        return res.status(400).json({ error: `responses[${i}].droppedTmdbId must be a positive integer` });
      }
      if (pickedTmdbId === droppedTmdbId) {
        return res.status(400).json({ error: `responses[${i}]: pickedTmdbId and droppedTmdbId must differ` });
      }
      if (typeof mediaTypeRaw !== 'string' || !VALID_MEDIA_TYPES.has(mediaTypeRaw as MediaType)) {
        return res.status(400).json({ error: `responses[${i}].mediaType must be 'movie' or 'tv'` });
      }
      validated.push({ pickedTmdbId, droppedTmdbId, mediaType: mediaTypeRaw as MediaType });
    }

    const accepted = await tasteSurveyService.recordResponseBatch(user.id, validated);
    res.json({ accepted });
  } catch (error) {
    logger.error('Error recording survey batch:', error);
    res.status(500).json({ error: 'Failed to record survey batch' });
  }
});

router.get('/survey/status', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const status = await tasteSurveyService.getStatus(user.id);
    res.json(status);
  } catch (error) {
    logger.error('Error fetching survey status:', error);
    res.status(500).json({ error: 'Failed to fetch survey status' });
  }
});

export default router;
