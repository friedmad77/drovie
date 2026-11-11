// "More <genre> you'd like" shelf generator.
// Picks the top-scoring genre from the user's vector and queries the existing
// /api/movies/discover endpoint with that genre filter.

import { internalGet, normalizeItems, dedupe } from '../../../../shared/utils/internalApi';
import tasteVectorService from '../tasteVectorService';
import { PersonalizedSection, TasteVector, SHELF_ID } from '../../types';
import { rerankByVector } from './scoring';

// Maps the small set of TMDB movie genre IDs we care about for shelf labels
// to a more conversational name. Genres we don't map fall back to "More
// movies you'd like" — never blank.
const GENRE_LABELS: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV movies',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
};

export async function topGenresShelf(
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  const topIds = tasteVectorService.topGenreIds(vector, 1);
  if (topIds.length === 0) return null;

  const genreId = topIds[0];
  const data = await internalGet(
    '/api/movies/discover',
    {
      with_genres: String(genreId),
      sort_by: 'popularity.desc',
    },
    authHeader,
  );
  if (!data) return null;

  // TMDB returns these already sorted by popularity for the picked genre,
  // but we re-rank so titles that *also* match the user's other top genres
  // outrank single-genre matches. Cold-vector users keep TMDB's order.
  const items = rerankByVector(
    dedupe(normalizeItems(data), excludeTmdbIds) as { genre_ids?: number[]; popularity?: number }[],
    vector,
  );
  if (items.length === 0) return null;

  const label = GENRE_LABELS[genreId] ?? 'More movies';
  return {
    id: `${SHELF_ID.topGenre}:${genreId}`,
    title: `More ${label} you'd like`,
    type: 'media',
    source: SHELF_ID.topGenre,
    mediaType: 'movie',
    reason: 'Your recent positive signals make this one of your strongest genre matches.',
    confidence: vector.totalSignals >= 15 ? 'high' : 'medium',
    items,
  };
}
