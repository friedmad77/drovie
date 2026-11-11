// Person-aware shelf seeded from people inferred off positively signaled
// movie credits. It warms only the top few missing seed credits so /for-you
// can improve coverage without becoming an unbounded credits crawler.

import { internalGet } from '../../../../shared/utils/internalApi';
import { createServiceLogger } from '../../../../utils/logger';
import movieCacheService, { TMDBMovieCredits } from '../../../movies/services/movieCacheService';
import personCacheService from '../../../movies/services/personCacheService';
import { PersonalizedSection, SHELF_ID, TasteVector } from '../../types';
import { rankedPersonCreditCandidates } from './personCreditCandidates';
import { rerankByVector } from './scoring';

const MIN_INFERRED_PERSON_SCORE = 0.8;
const CANDIDATE_LIMIT = 24;
const MAX_CREDIT_SEEDS = 6;
const logger = createServiceLogger('Personalization-InferredPerson');

interface CreditPerson {
  id?: number;
  name?: string;
  job?: string;
  known_for_department?: string;
}

interface PersonSeed {
  id: number;
  name: string;
  score: number;
  job: 'Director' | 'Actor';
}

function addScore(
  scores: Map<number, PersonSeed>,
  person: CreditPerson,
  weight: number,
  job: 'Director' | 'Actor',
): void {
  if (!person.id || !person.name) return;
  const existing = scores.get(person.id);
  const contribution = job === 'Director' ? weight : weight * 0.55;
  if (existing) {
    existing.score += contribution;
    if (job === 'Director') existing.job = 'Director';
  } else {
    scores.set(person.id, { id: person.id, name: person.name, score: contribution, job });
  }
}

async function inferTopPerson(vector: TasteVector): Promise<PersonSeed | null> {
  const movieSeeds = vector.positiveTitles
    .filter(seed => seed.mediaType === 'movie')
    .slice(0, MAX_CREDIT_SEEDS);
  if (movieSeeds.length === 0) return null;

  const seedIds = movieSeeds.map(seed => seed.tmdbId);
  const creditsByMovie = await movieCacheService.getCachedTMDBMovieCreditsBatch(seedIds);
  const missingSeedIds = seedIds.filter(id => !creditsByMovie.has(String(id)));
  if (missingSeedIds.length > 0) {
    const warmed = await Promise.allSettled(
      missingSeedIds.map(async id => ({
        id,
        credits: await internalGet<TMDBMovieCredits>(`/api/movies/${id}/credits`, {}, undefined),
      })),
    );
    for (const result of warmed) {
      if (result.status !== 'fulfilled' || !result.value.credits) continue;
      creditsByMovie.set(String(result.value.id), result.value.credits);
    }
  }

  const scores = new Map<number, PersonSeed>();
  for (const seed of movieSeeds) {
    const credits = creditsByMovie.get(String(seed.tmdbId));
    if (!credits) continue;

    for (const person of credits.crew) {
      if (person.job === 'Director') addScore(scores, person, seed.weight, 'Director');
    }
    for (const person of credits.cast.slice(0, 5)) {
      addScore(scores, person, seed.weight, 'Actor');
    }
  }

  const top = Array.from(scores.values())
    .filter(person => person.score >= MIN_INFERRED_PERSON_SCORE)
    .sort((a, b) => b.score - a.score)[0];

  return top ?? null;
}

export async function inferredPersonShelf(
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  const seed = await inferTopPerson(vector);
  if (!seed) return null;

  const [person, credits] = await Promise.all([
    personCacheService.getOrFetchPerson(seed.id, { include: ['bio'] }).catch(err => {
      logger.debug(`Failed to resolve inferred person ${seed.id} name:`, err);
      return null;
    }),
    internalGet<unknown>(`/api/movies/person/${seed.id}/credits/fast`, { job: seed.job }, authHeader),
  ]);

  const name = person?.name ?? seed.name;
  if (!name || !credits) return null;

  const items = rerankByVector(
    rankedPersonCreditCandidates(credits, excludeTmdbIds, CANDIDATE_LIMIT),
    vector,
  );
  if (items.length === 0) return null;

  const title = seed.job === 'Director'
    ? `From directors you seem to like`
    : `Featuring people you keep coming back to`;

  return {
    id: `${SHELF_ID.inferredPerson}:${seed.id}`,
    title,
    type: 'media',
    source: SHELF_ID.inferredPerson,
    mediaType: 'movie',
    reason: `Your watched, liked, and requested movies point toward ${name}.`,
    confidence: vector.totalSignals >= 12 ? 'medium' : 'low',
    items,
  };
}
