/**
 * Computes whether an entire TV show is already available on Plex.
 *
 * `true` ⇔ every aired episode of every non-specials season (season_number > 0)
 * is available on Plex.
 *
 * Option A (conservative, count-based — no extra TMDB calls): for each non-specials
 * season whose air_date has already passed, require Plex's available-episode count to
 * be ≥ the TMDB season episode_count. The show is fully available iff this holds for
 * every started season and there is at least one started season.
 *
 * Semantics:
 * - Specials (season 0) never affect the result.
 * - Future/unaired seasons (air_date in the future, or no air_date) are ignored.
 * - Fail safe: when Plex availability is unknown/unavailable, return false so the
 *   client shows Request rather than a dead Play button.
 *
 * Pure and side-effect free so it can run on both the fresh and cached enrichment
 * paths and be unit-tested in isolation. `now` is injectable for deterministic tests.
 */
import { TVShowAvailability } from '../../plex/services/plexUtils';

interface SeasonLike {
  season_number?: number;
  episode_count?: number;
  air_date?: string | null;
}

export function computeFullyAvailableOnPlex(
  seasons: SeasonLike[] | undefined,
  availability: TVShowAvailability | null | undefined,
  now: Date = new Date()
): boolean {
  // Fail safe: no resolved Plex availability → not fully available.
  if (!availability?.isAvailable || !availability.availableSeasons) return false;
  if (!Array.isArray(seasons)) return false;

  let startedSeasonCount = 0;

  for (const season of seasons) {
    if (season.season_number == null || season.season_number <= 0) continue; // skip specials
    if (!season.air_date) continue; // unknown air date → treat as not started
    if (new Date(season.air_date) > now) continue; // future season → ignore

    const expected = season.episode_count ?? 0;
    if (expected <= 0) continue; // nothing to require for this season

    startedSeasonCount++;

    const seasonAvail = availability.availableSeasons[season.season_number];
    const have = seasonAvail?.availableEpisodes
      ? Object.values(seasonAvail.availableEpisodes).filter((ep) => ep?.isAvailable).length
      : 0;

    if (have < expected) return false; // a started season is missing episodes
  }

  return startedSeasonCount > 0;
}
