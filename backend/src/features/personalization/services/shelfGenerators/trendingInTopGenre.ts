// "Trending in [top genre]" — cold-start fallback shelf.
//
// Fires when the user has at least one positive signal but not enough for
// the "Because you watched X" generators to produce a confident shelf. Reads
// the user's #1 genre out of the taste vector and queries the existing
// /api/movies/discover endpoint with that genre + popularity sort, so Band 2
// is never empty while the survey CTA pulls the user toward more signals.

import { internalGet, normalizeItems, dedupe } from '../../../../shared/utils/internalApi';
import tasteVectorService from '../tasteVectorService';
import { PersonalizedSection, TasteVector, SHELF_ID } from '../../types';

// Mirrors the label map in topGenres.ts. Kept in sync by hand — there are
// only ~20 movie genres so the duplication isn't worth pulling into a shared
// module yet.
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

export async function trendingInTopGenreShelf(
  vector: TasteVector,
  excludeTmdbIds: Set<number>,
  authHeader: string | undefined,
): Promise<PersonalizedSection | null> {
  const topIds = tasteVectorService.topGenreIds(vector, 1);
  if (topIds.length === 0) return null;

  const genreId = topIds[0];
  // No re-ranking here on purpose: with <10 signals the vector is too thin
  // to score reliably, so we lean on TMDB's popularity sort and call it a
  // day. The shelf's job is to give iOS *something* to render — not to be
  // a clever recommendation.
  const data = await internalGet(
    '/api/movies/discover',
    {
      with_genres: String(genreId),
      sort_by: 'popularity.desc',
    },
    authHeader,
  );
  if (!data) return null;

  const items = dedupe(normalizeItems(data), excludeTmdbIds);
  if (items.length === 0) return null;

  const label = GENRE_LABELS[genreId] ?? 'your top genre';
  return {
    id: `${SHELF_ID.trendingInTopGenre}:${genreId}`,
    title: `Trending in ${label}`,
    type: 'media',
    source: SHELF_ID.trendingInTopGenre,
    mediaType: 'movie',
    reason: 'We don\'t know you well yet — here\'s what\'s popular in the genre you\'ve responded to most.',
    confidence: 'low',
    items,
  };
}
