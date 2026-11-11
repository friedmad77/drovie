// "Recently available for you" shelf.
// Reuses the existing enriched recently-added Plex endpoint, then ranks those
// local-library titles by the user's taste vector.

import { internalGet, normalizeItems, dedupe } from '../../../../shared/utils/internalApi';
import { PersonalizedSection, TasteVector, SHELF_ID } from '../../types';
import { rerankByVector } from './scoring';

export async function recentlyAvailableShelf(
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  const data = await internalGet(
    '/api/movies/plex/recently-added',
    { limit: '40' },
    authHeader,
  );
  if (!data) return null;

  const items = rerankByVector(
    dedupe(normalizeItems(data), excludeTmdbIds) as { genre_ids?: number[]; popularity?: number }[],
    vector,
  );
  if (items.length === 0) return null;

  return {
    id: SHELF_ID.recentlyAvailable,
    title: 'Recently available for you',
    type: 'media',
    source: SHELF_ID.recentlyAvailable,
    mediaType: 'movie',
    reason: 'Fresh Plex additions ranked against your taste profile.',
    confidence: vector.totalSignals >= 20 ? 'high' : 'medium',
    items,
  };
}
