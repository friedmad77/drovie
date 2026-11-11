// Builds a per-user TasteVector from `taste_signals` + `user_taste_preferences`.
// Genre scores (from cached TMDB metadata) + top positively-weighted seed
// titles. Cast/director vectors not yet modeled.

import { pool } from '../../../shared/database/db';
import movieCacheService from '../../movies/services/movieCacheService';
import tvShowCacheService from '../../tv-shows/services/tvShowCacheService';
import {
  MediaType,
  SeedTitle,
  TasteSignalKind,
  TasteVector,
  TASTE_HALF_LIFE_DAYS,
  recencyDecay,
} from '../types';

// Default cap on how many seed titles we surface — keeps the becauseYouWatched/
// becauseYouRequested generators cheap and avoids burning TMDB quota on
// long tails of weakly-positive titles. Callers that want a wider sample
// (e.g. the standalone /api/taste/directors endpoint, which scans every seed's
// crew for recurring directors) can pass `maxSeedTitles` to opt out.
const MAX_SEED_TITLES = 10;

// Bound the per-user signal SELECT for power users. Signals older than 4
// half-lives contribute < 6.25% of their original weight — dropping them
// is below noise. Hard LIMIT is a defensive cap on top of that.
const SIGNAL_RECENCY_DAYS = TASTE_HALF_LIFE_DAYS * 4;
const SIGNAL_HARD_LIMIT = 5000;

interface TasteSignalRow {
  tmdb_id: number;
  media_type: MediaType;
  kind: TasteSignalKind;
  weight: string;            // NUMERIC comes back as string from pg
  occurred_at: Date;
}

// Internal accumulator: weight + set of signal kinds that contributed.
// Converted to SeedTitle[] at the end of computeUserTasteVector.
interface TitleAccumulator {
  tmdbId: number;
  mediaType: MediaType;
  weight: number;
  kinds: Set<TasteSignalKind>;
}

interface PreferencesRow {
  muted_genre_ids: number[] | null;
  boosted_genre_ids: number[] | null;
  personalization_enabled: boolean | null;
}

class TasteVectorService {
  /**
   * Compute the vector for a user. Reads taste_signals + preferences in two
   * queries. Heavy lifting (joining to TMDB to get genres for each title)
   * happens here once so generators don't re-do it.
   *
   * `maxSeedTitles` overrides the default cap on `positiveTitles` for
   * callers that need a wider sample (e.g. walking each seed's credits for
   * recurring people). Negative titles stay at the default — no consumer
   * benefits from widening them.
   */
  async computeUserTasteVector(
    userId: number,
    options: { maxSeedTitles?: number } = {},
  ): Promise<TasteVector> {
    const seedCap = Math.max(1, options.maxSeedTitles ?? MAX_SEED_TITLES);
    const [signalsResult, prefsResult] = await Promise.all([
      pool.query<TasteSignalRow>(
        `SELECT tmdb_id, media_type, kind, weight, occurred_at
         FROM taste_signals
         WHERE user_id = $1
           AND occurred_at > NOW() - ($2 || ' days')::interval
         ORDER BY occurred_at DESC
         LIMIT $3`,
        [userId, SIGNAL_RECENCY_DAYS, SIGNAL_HARD_LIMIT],
      ),
      pool.query<PreferencesRow>(
        `SELECT muted_genre_ids, boosted_genre_ids, personalization_enabled
         FROM user_taste_preferences
         WHERE user_id = $1`,
        [userId],
      ),
    ]);

    const signals = signalsResult.rows;
    const totalSignals = signals.length;

    const prefs = prefsResult.rows[0];
    const mutedGenreIds = new Set(prefs?.muted_genre_ids ?? []);
    const boostedGenreIds = new Set(prefs?.boosted_genre_ids ?? []);
    const personalizationEnabled = prefs?.personalization_enabled ?? true;

    // Per-title weight after recency decay. Multiple signals on the same
    // title get summed (a watched + liked title should outrank a watched
    // alone). The per-title `kinds` set is what lets shelf generators pick
    // truthful seeds — e.g. only titles with `watched`/`like` for the
    // "Because you watched X" shelf.
    const titleWeights = new Map<string, TitleAccumulator>();
    const now = Date.now();
    for (const row of signals) {
      const weight = parseFloat(row.weight);
      if (!Number.isFinite(weight) || weight === 0) continue;
      const decayed = weight * recencyDecay(row.occurred_at, now);

      const key = `${row.media_type}:${row.tmdb_id}`;
      const existing = titleWeights.get(key);
      if (existing) {
        existing.weight += decayed;
        existing.kinds.add(row.kind);
      } else {
        titleWeights.set(key, {
          tmdbId: row.tmdb_id,
          mediaType: row.media_type,
          weight: decayed,
          kinds: new Set([row.kind]),
        });
      }
    }

    const toSeed = (acc: TitleAccumulator): SeedTitle => ({
      tmdbId: acc.tmdbId,
      mediaType: acc.mediaType,
      weight: acc.weight,
      kinds: Array.from(acc.kinds),
    });

    const positiveTitles = Array.from(titleWeights.values())
      .filter(t => t.weight > 0)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, seedCap)
      .map(toSeed);

    // Dislikes / abandoned / cancelled requests: kept so the aggregator can
    // exclude them from recommendations. The `maxSeedTitles` override is
    // intentionally NOT applied here — every consumer of negativeTitles
    // (exclude set, telemetry) is fine with the default payload bound; the
    // override is only meaningful for callers walking positive-title credits.
    const negativeTitles = Array.from(titleWeights.values())
      .filter(t => t.weight < 0)
      .sort((a, b) => a.weight - b.weight)
      .slice(0, MAX_SEED_TITLES)
      .map(toSeed);

    const genreScores = await this.computeGenreScores(titleWeights, mutedGenreIds, boostedGenreIds);

    return {
      genreScores,
      positiveTitles,
      negativeTitles,
      totalSignals,
      mutedGenreIds,
      boostedGenreIds,
      personalizationEnabled,
    };
  }

  /**
   * Map title weights → genre weights using cached TMDB metadata. Movies and
   * TV shows contribute independently since TMDB uses separate genre-id
   * namespaces for each (e.g. movie 28 Action vs TV 10759 Action & Adventure),
   * which is fine — shelf generators query with the matching namespace.
   *
   * Titles without cached metadata simply don't contribute genre signal (no
   * extra TMDB calls here — would be too chatty).
   */
  private async computeGenreScores(
    titleWeights: Map<string, TitleAccumulator>,
    mutedGenreIds: Set<number>,
    boostedGenreIds: Set<number>,
  ): Promise<Map<number, number>> {
    const scores = new Map<number, number>();
    if (titleWeights.size === 0) return scores;

    await Promise.all([
      this.addMovieGenreScores(titleWeights, scores, mutedGenreIds, boostedGenreIds),
      this.addTvGenreScores(titleWeights, scores, mutedGenreIds, boostedGenreIds),
    ]);

    return scores;
  }

  private async addMovieGenreScores(
    titleWeights: Map<string, TitleAccumulator>,
    scores: Map<number, number>,
    mutedGenreIds: Set<number>,
    boostedGenreIds: Set<number>,
  ): Promise<void> {
    const movieIds = Array.from(titleWeights.values())
      .filter(t => t.mediaType === 'movie')
      .map(t => t.tmdbId);
    if (movieIds.length === 0) return;

    // The api_response_cache stores the full TMDB /movie/{id} payload under
    // cache_type 'tmdb_movie_details' keyed by tmdbId.
    const cached = await movieCacheService.apiCacheService.getCachedResponsesBatch(
      'tmdb_movie_details',
      movieIds,
    );

    for (const [tmdbIdStr, payload] of cached) {
      const tmdbId = parseInt(tmdbIdStr, 10);
      if (!Number.isFinite(tmdbId)) continue;
      const titleEntry = titleWeights.get(`movie:${tmdbId}`);
      if (!titleEntry) continue;

      // The tmdb_movie_details cache is written by the movie-details route as
      // `{ movieDetails: {...genres...}, releaseDates: ... }`. Older/alternate
      // callers (and tests) store `{ genres }` at the top level. Tolerate
      // both so topGenresShelf doesn't silently return empty when the cache
      // is populated the "real" way.
      const shaped = payload as
        | { genres?: { id: number }[]; movieDetails?: { genres?: { id: number }[] } }
        | null;
      const genres = shaped?.genres ?? shaped?.movieDetails?.genres ?? [];
      for (const g of genres) {
        if (mutedGenreIds.has(g.id)) continue;
        const boost = boostedGenreIds.has(g.id) ? 1.5 : 1.0;
        scores.set(g.id, (scores.get(g.id) ?? 0) + titleEntry.weight * boost);
      }
    }
  }

  /**
   * TV genres come from `tv_show_cache.enriched_data` — a JSONB blob written
   * by `tvShowEnrichmentService` containing the full TMDB show payload spread
   * at the top level, which includes `genres: [{id, name}]`.
   */
  private async addTvGenreScores(
    titleWeights: Map<string, TitleAccumulator>,
    scores: Map<number, number>,
    mutedGenreIds: Set<number>,
    boostedGenreIds: Set<number>,
  ): Promise<void> {
    const tvIds = Array.from(titleWeights.values())
      .filter(t => t.mediaType === 'tv')
      .map(t => t.tmdbId);
    if (tvIds.length === 0) return;

    const cached = await tvShowCacheService.getCachedTVShowsBatch(tvIds);
    for (const [tmdbId, entry] of cached) {
      const titleEntry = titleWeights.get(`tv:${tmdbId}`);
      if (!titleEntry) continue;
      const shaped = entry.enriched_data as { genres?: { id: number }[] } | null;
      const genres = shaped?.genres ?? [];
      for (const g of genres) {
        if (mutedGenreIds.has(g.id)) continue;
        const boost = boostedGenreIds.has(g.id) ? 1.5 : 1.0;
        scores.set(g.id, (scores.get(g.id) ?? 0) + titleEntry.weight * boost);
      }
    }
  }

  /**
   * Convenience: top-N genre IDs by score, descending. Used by topGenres
   * generator and shelf re-ranking. Returns positive-scoring genres only —
   * negative-scoring genres are titles the user has actively disliked.
   */
  topGenreIds(vector: TasteVector, n: number): number[] {
    return Array.from(vector.genreScores.entries())
      .filter(([, score]) => score > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([id]) => id);
  }
}

export default new TasteVectorService();
