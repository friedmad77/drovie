/**
 * Rating gate — whether a TMDB title is real enough to list in search results
 * and filmographies.
 *
 * These lists used to require `vote_average > 0` to keep empty TMDB stubs out.
 * That also hid every brand-new release: a title has no average until someone
 * rates it, which can take weeks for a streaming documentary, so typing its
 * exact name found nothing. A title now passes if it has a rating OR a poster.
 * Real releases almost always carry a poster from day one; stubs usually don't.
 *
 * Pass the RAW TMDB `poster_path` (before posterUrl), or any truthy URL.
 *
 * Discovery shelves keep their stricter `vote_average > 0` rule on purpose:
 * nobody asked for those titles by name, so unrated ones are just noise there.
 */
export function passesRatingGate(item: {
  vote_average?: number | null;
  poster_path?: string | null;
}): boolean {
  return (item.vote_average ?? 0) > 0 || Boolean(item.poster_path);
}
