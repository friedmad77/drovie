// "Coming soon for you" shelf generator.
// Calls TMDB upcoming via the existing /api/movies/discover endpoint with a
// release-date window starting today. Re-ranks by genre overlap with the
// user's vector so a sci-fi fan sees Dune-likes ahead of rom-coms.

import { internalGet, normalizeItems, dedupe } from '../../../../shared/utils/internalApi';
import { PersonalizedSection, TasteVector, SHELF_ID } from '../../types';
import { rerankByVector } from './scoring';

// How far out we'll surface upcoming releases — bigger windows produce more
// noise, smaller windows produce empty shelves around release-date droughts.
const WINDOW_DAYS = 90;

function isoDateNDaysFromNow(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export async function comingSoonShelf(
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  const today = isoDateNDaysFromNow(0);
  const horizon = isoDateNDaysFromNow(WINDOW_DAYS);

  const data = await internalGet(
    '/api/movies/discover',
    {
      'primary_release_date.gte': today,
      'primary_release_date.lte': horizon,
      sort_by: 'popularity.desc',
      // Upcoming movies have vote_average=0 until release; without this the
      // discover route strips ~95% of the forward window and the shelf ends
      // up below MIN_SHELF_SIZE.
      include_unrated: 'true',
    },
    authHeader,
  );
  if (!data) return null;

  const items = rerankByVector(
    dedupe(normalizeItems(data), excludeTmdbIds) as { genre_ids?: number[]; popularity?: number }[],
    vector,
  );
  if (items.length === 0) return null;

  return {
    id: SHELF_ID.comingSoon,
    title: 'Coming soon for you',
    type: 'media',
    source: SHELF_ID.comingSoon,
    mediaType: 'movie',
    reason: 'Upcoming releases ranked by how closely their genres match your taste.',
    confidence: vector.totalSignals >= 15 ? 'high' : 'medium',
    items,
  };
}
