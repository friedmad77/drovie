// "Because you like <actor>" shelf — explicit `media_type='person'` signals
// drive the pick; implicit cast-of-seed scoring was considered but each
// seed would need an uncached TMDB credits fetch, so deferred.

import { createServiceLogger } from '../../../../utils/logger';
import { internalGet } from '../../../../shared/utils/internalApi';
import personCacheService from '../../../movies/services/personCacheService';
import settingsService from '../../../admin/services/settingsService';
import {
  PersonalizedSection,
  SHELF_ID,
  TasteVector,
} from '../../types';
import { rerankByVector } from './scoring';
import { rankedPersonCreditCandidates } from './personCreditCandidates';
import { loadExplicitPersonScores } from '../explicitPersonScores';

const logger = createServiceLogger('Personalization-BecauseYouLikeActor');

// Only seed a shelf when the top actor clears this decayed score. One fresh
// explicit like = 1.0; a year-old like decays to ~0.25. Threshold sits below
// both so the shelf fires on a single recent thumb.
const TOP_ACTOR_MIN_SCORE = 0.5;
const CANDIDATE_LIMIT = 20;

function pickTopActor(scores: Map<number, number>): { id: number; score: number } | null {
  let top: { id: number; score: number } | null = null;
  for (const [id, score] of scores) {
    if (score < TOP_ACTOR_MIN_SCORE) continue;
    if (!top || score > top.score) top = { id, score };
  }
  return top;
}

export async function becauseYouLikeActor(
  userId: number,
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  // Admin kill-switch. isFeatureEnabled returns false on error — safe default
  // is to skip the shelf if the setting can't be read.
  if (!(await settingsService.isFeatureEnabled('enable_for_you_actor_shelf'))) return null;

  const explicit = await loadExplicitPersonScores(userId);
  if (explicit.size === 0) return null;

  const top = pickTopActor(explicit);
  if (!top) return null;

  // Name resolve (7d person_cache, usually warm) and credits fetch are
  // independent given top.id — parallelize.
  const [person, credits] = await Promise.all([
    personCacheService.getOrFetchPerson(top.id, { include: ['bio'] }).catch(err => {
      logger.debug(`Failed to resolve actor ${top.id} name:`, err);
      return null;
    }),
    internalGet<unknown>(`/api/movies/person/${top.id}/credits/fast`, { job: 'Actor' }, authHeader),
  ]);

  const actorName = person?.name;
  if (!actorName || !credits) return null;

  const items = rerankByVector(
    rankedPersonCreditCandidates(credits, excludeTmdbIds, CANDIDATE_LIMIT),
    vector,
  );
  if (items.length === 0) return null;

  return {
    id: `${SHELF_ID.becauseYouLikeActor}:${top.id}`,
    title: `Because you like ${actorName}`,
    type: 'media',
    source: SHELF_ID.becauseYouLikeActor,
    mediaType: 'movie',
    reason: `You explicitly liked ${actorName}, so these picks feature more of their work and still match your broader taste.`,
    confidence: top.score >= 1 ? 'high' : 'medium',
    items,
  };
}
