// GET /api/taste/directors — directors the caller likely likes, inferred from
// their positive taste signals (recency-decayed) plus explicit person thumbs.
//
// Thumbs up/down on a director are NOT a new endpoint: they reuse the existing
// taste-signal pipeline. The client toggles a director by POSTing to
// /api/taste/signals with `{ tmdbId: <directorId>, mediaType: 'person',
// kind: 'like' | 'dislike', source: 'explicit', weight: 1 | -1 }` and clears a
// mark via DELETE /api/taste/signals/:tmdbId?mediaType=person. The current mark
// is echoed back on each director here as `thumb` so the client can hydrate
// filled state without a second call.
//
// Mounted under /api/taste by routes/index.ts.

import express from 'express';
import { requireAuth, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import directorRecommendationService, { MAX_DIRECTORS } from '../services/directorRecommendationService';
import tasteVectorService from '../services/tasteVectorService';
import { RecommendedDirectorsResponse } from '../types';

const logger = createServiceLogger('Personalization-DirectorsRoute');
const router = express.Router();

// Widen the seed pool above the default vector cap so the recurring-director
// signal has more credits to recur across. The for-you aggregator path stays
// at the default (it only needs the top-1 director per shelf); this widening
// is exclusive to the standalone /directors endpoint where users see a list.
const DIRECTORS_SEED_CAP = 30;

router.get('/directors', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.user!.id;
    const authHeader = req.headers.authorization;

    let limit = MAX_DIRECTORS;
    if (req.query.limit !== undefined) {
      const parsed = Number.parseInt(req.query.limit as string, 10);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_DIRECTORS) {
        return res.status(400).json({ error: `limit must be an integer between 1 and ${MAX_DIRECTORS}` });
      }
      limit = parsed;
    }

    // Compute the vector here with a wider seed cap, then hand it to the
    // service via `vector` so it doesn't recompute at the default cap.
    const vector = await tasteVectorService.computeUserTasteVector(
      userId, { maxSeedTitles: DIRECTORS_SEED_CAP },
    );
    const directors = await directorRecommendationService.getRecommendedDirectors(
      userId, authHeader, { limit, vector },
    );

    const response: RecommendedDirectorsResponse = {
      directors,
      generatedAt: new Date().toISOString(),
    };
    res.json(response);
  } catch (error) {
    logger.error('Error computing recommended directors:', error);
    res.status(500).json({ error: 'Failed to compute recommended directors' });
  }
});

export default router;
