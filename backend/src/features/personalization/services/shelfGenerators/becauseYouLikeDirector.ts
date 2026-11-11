// "Because you like <director>" shelf — unlike the actor shelf (which fires
// only on an explicit person thumb), this one is driven by the inferred
// director ranking: the director who recurs most across the titles the user
// has positively signalled, with explicit thumbs layered on top. The shelf
// then surfaces more of that director's work, re-ranked against the user's
// genre vector.

import { createServiceLogger } from '../../../../utils/logger';
import { internalGet } from '../../../../shared/utils/internalApi';
import settingsService from '../../../admin/services/settingsService';
import directorRecommendationService from '../directorRecommendationService';
import {
  PersonalizedSection,
  SHELF_ID,
  TasteVector,
} from '../../types';
import { rerankByVector } from './scoring';
import { rankedPersonCreditCandidates } from './personCreditCandidates';

const logger = createServiceLogger('Personalization-BecauseYouLikeDirector');

// Mirror the actor shelf's gate. The director's score is a sum of decayed
// title weights (+0.5 for an explicit thumb), so a single recently-watched
// film by a director clears this comfortably while a lone faint signal won't.
const TOP_DIRECTOR_MIN_SCORE = 0.5;
const CANDIDATE_LIMIT = 20;

export async function becauseYouLikeDirector(
  userId: number,
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  // Admin kill-switch. isFeatureEnabled returns false on error — safe default
  // is to skip the shelf if the setting can't be read.
  if (!(await settingsService.isFeatureEnabled('enable_for_you_director_shelf'))) return null;

  // The recommendation service already walks credits + applies thumbs; ask for
  // just the top director.
  const top = (await directorRecommendationService.getRecommendedDirectors(
    userId, authHeader, { limit: 1, vector },
  ))[0];
  if (!top || top.score < TOP_DIRECTOR_MIN_SCORE || !top.name) return null;

  const credits = await internalGet<unknown>(
    `/api/movies/person/${top.tmdbId}/credits/fast`,
    { job: 'Director' },
    authHeader,
  );
  if (!credits) return null;

  const items = rerankByVector(
    rankedPersonCreditCandidates(credits, excludeTmdbIds, CANDIDATE_LIMIT),
    vector,
  );
  if (items.length === 0) return null;

  logger.debug(`Built director shelf for user ${userId}: ${top.name} (${items.length} items)`);

  return {
    id: `${SHELF_ID.becauseYouLikeDirector}:${top.tmdbId}`,
    title: `Because you like ${top.name}`,
    type: 'media',
    source: SHELF_ID.becauseYouLikeDirector,
    mediaType: 'movie',
    reason: `${top.name} directed films you've enjoyed, so these picks feature more of their work and still match your broader taste.`,
    confidence: top.score >= 1 ? 'high' : 'medium',
    items,
  };
}
