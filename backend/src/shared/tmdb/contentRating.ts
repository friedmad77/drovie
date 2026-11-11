/**
 * US content-rating extraction from a TMDB release-dates payload.
 *
 * Lives in `shared/tmdb/` rather than on `movieEnrichmentService` so that
 * `shared/tmdb/movieDetails.ts` can use it without a `shared/` → `features/`
 * import. That inversion also dragged the database pool and fanartService into
 * what should be a thin TMDB helper, and left the tree one obvious edit away
 * from a require cycle: the natural next use of `fetchMovieWithContentRating`
 * is inside `movieEnrichmentService` itself, which would have closed the loop.
 * Under CommonJS that resolves to a partially-initialized export rather than an
 * error — a silent, load-order-dependent failure.
 *
 * This function is pure and dependency-free. Keep it that way.
 */

/** The subset of a TMDB release-dates payload this module reads. */
export interface TMDBReleaseDatesPayload {
  results?: Array<{
    iso_3166_1: string;
    release_dates: Array<{ certification: string }>;
  }>;
}

/**
 * Pull the US certification (e.g. "PG-13") out of a TMDB release-dates payload.
 *
 * Returns the first US entry carrying a *non-empty* certification. TMDB
 * regularly lists several US releases (theatrical, digital, physical) where
 * only some are certified, so taking `release_dates[0]` blindly yields an empty
 * string for many titles — a real difference, not a stylistic one.
 *
 * Returns undefined when there is no US entry, no certified US entry, or the
 * payload is empty.
 */
export function extractUSContentRating(
  releaseDatesData: TMDBReleaseDatesPayload
): string | undefined {
  const usRelease = releaseDatesData.results?.find(
    (result: { iso_3166_1: string }) => result.iso_3166_1 === 'US'
  );
  if (usRelease && usRelease.release_dates && usRelease.release_dates.length > 0) {
    const certifiedRelease = usRelease.release_dates.find(
      (release: { certification: string }) => release.certification && release.certification.trim() !== ''
    );
    return certifiedRelease?.certification || undefined;
  }
  return undefined;
}
