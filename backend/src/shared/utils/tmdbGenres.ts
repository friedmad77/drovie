/**
 * TMDB genre id → name.
 *
 * Single source of truth. This map previously existed as two independent copies
 * (`features/requests/routes/requests.ts` and `shared/graphql/resolvers/request.ts`)
 * and a third was about to be added for the admin torrent email — which is how
 * copies drift.
 *
 * Covers TMDB's *movie* genre list. TV-only ids (10759 Action & Adventure,
 * 10762 Kids, 10763 News, 10764 Reality, 10765 Sci-Fi & Fantasy, 10766 Soap,
 * 10767 Talk, 10768 War & Politics) are deliberately included too, so the same
 * map serves both media types.
 */
export const TMDB_GENRES: Readonly<Record<number, string>> = Object.freeze({
  // Movie genres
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
  878: 'Science Fiction',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  // TV-only genres
  10759: 'Action & Adventure',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
});

/**
 * Map TMDB genre ids to display names.
 *
 * Accepts the shapes `requests.genre_ids` actually comes back as: a real array,
 * a JSON string (the column is `json`, and some drivers/paths hand it back
 * unparsed), or null. Unknown ids fall back to `Genre <id>` rather than being
 * dropped, so a new TMDB genre shows up as visibly unmapped instead of silently
 * shortening the list.
 */
export function getGenreNames(genreIds: unknown): string[] {
  let ids: unknown = genreIds;

  if (typeof ids === 'string') {
    try {
      ids = JSON.parse(ids);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(ids)) return [];

  return ids
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id))
    .map((id) => TMDB_GENRES[id] || `Genre ${id}`);
}
