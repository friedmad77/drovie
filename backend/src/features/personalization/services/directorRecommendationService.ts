// Director recommendations — "directors a user likely likes".
//
// Inferred from the user's positive taste signals (watched / like / requested /
// watchlist_add / this_or_that_pick) on the titles a director worked on, with
// recency decay already applied by tasteVectorService. Mirrors the director
// half of tasteProfileBuilder.resolveTopPeople, but director-only and surfaced
// as its own ranked list instead of being capped alongside actors.
//
// Explicit person thumbs (stored as `media_type='person'` taste_signals, the
// same store the actor like/dislike feature uses) are layered on top: a
// thumbs-down excludes the director, a thumbs-up boosts their rank, and the
// current mark is echoed back as `thumb` so the client can render filled state
// without a separate /explicit-marks round-trip.

import { createServiceLogger } from '../../../utils/logger';
import { internalGet } from '../../../shared/utils/internalApi';
import movieCacheService from '../../movies/services/movieCacheService';
import personCacheService from '../../movies/services/personCacheService';
import tmdbCacheService from '../../movies/services/tmdbCacheService';
import tasteVectorService from './tasteVectorService';
import { loadExplicitPersonScores } from './explicitPersonScores';
import {
  MediaType,
  RecommendedDirector,
  RecommendedDirectorTitle,
  SeedTitle,
  TasteVector,
} from '../types';

const logger = createServiceLogger('Personalization-DirectorRecs');

// Explicit thumbs-up on a director adds this to their inferred credit score —
// matches the LIKE_BOOST used by tasteProfileBuilder.resolveTopPeople so the
// two surfaces rank a tapped director consistently.
const LIKE_BOOST = 0.5;

// Representative titles surfaced under each director. Same value as
// tasteProfileBuilder's PERSON_TITLES_COUNT.
const TITLES_PER_DIRECTOR = 5;

// Hard cap on returned directors — bounds the response and the downstream
// name/title hydration fan-out. Exported so the route layer can share the cap
// instead of redeclaring it.
export const MAX_DIRECTORS = 12;

interface DirectorAccumulator {
  tmdbId: number;
  name: string;
  profilePath: string | null;
  creditScore: number;
  // Contributing seed titles (the user's positive titles this director worked
  // on), kept for representative-title resolution. Sorted by weight later.
  titleSeeds: SeedTitle[];
}

class DirectorRecommendationService {
  /**
   * Ranked directors the user likely likes. Empty when personalization is off,
   * the user has no positive titles yet, or no cached/fetchable credits expose
   * a director. Read-only — never writes signals.
   */
  async getRecommendedDirectors(
    userId: number,
    authHeader: string | undefined,
    options: { limit?: number; vector?: TasteVector } = {},
  ): Promise<RecommendedDirector[]> {
    const limit = Math.max(1, Math.min(options.limit ?? MAX_DIRECTORS, MAX_DIRECTORS));

    // Reuse a precomputed vector when the caller already has one (the for-you
    // aggregator does) to avoid a second taste_signals scan per request.
    const vector = options.vector ?? await tasteVectorService.computeUserTasteVector(userId);
    if (!vector.personalizationEnabled || vector.positiveTitles.length === 0) {
      return [];
    }

    // Explicit person thumbs run in parallel with credit resolution — neither
    // depends on the other. `loadExplicitPersonScores` returns raw signed
    // scores; we project to 'up'/'down' below.
    const [creditsByTitleKey, explicitScores] = await Promise.all([
      this.resolveCredits(vector.positiveTitles, authHeader),
      loadExplicitPersonScores(userId),
    ]);
    const explicit = new Map<number, 'up' | 'down'>();
    for (const [id, score] of explicitScores) {
      if (score > 0) explicit.set(id, 'up');
      else if (score < 0) explicit.set(id, 'down');
    }

    // Walk each positive title's crew, accumulating per-director credit score.
    const directors = new Map<number, DirectorAccumulator>();
    for (const seed of vector.positiveTitles) {
      const credits = creditsByTitleKey.get(`${seed.mediaType}:${seed.tmdbId}`);
      if (!credits) continue;

      const seenInThisTitle = new Set<number>();
      for (const c of credits.crew ?? []) {
        if (c.job !== 'Director' || !c.id || seenInThisTitle.has(c.id)) continue;
        seenInThisTitle.add(c.id);

        const existing = directors.get(c.id);
        if (existing) {
          existing.creditScore += seed.weight;
          existing.titleSeeds.push(seed);
        } else {
          directors.set(c.id, {
            tmdbId: c.id,
            name: c.name ?? '',
            profilePath: (c.profile_path as string | undefined) ?? null,
            creditScore: seed.weight,
            titleSeeds: [seed],
          });
        }
      }
    }

    if (directors.size === 0) return [];

    // Apply explicit thumbs: dislike excludes the director from the ranking
    // outright; like adds a boost so an explicitly-tapped director outranks a
    // merely-inferred one. The surviving up-marks are echoed back as `thumb`
    // so the client can render filled state without a second call.
    const thumbByDirector = new Map<number, 'up'>();
    for (const [id, mark] of explicit) {
      if (mark === 'down') {
        directors.delete(id);
        continue;
      }
      const acc = directors.get(id);
      if (acc) {
        acc.creditScore += LIKE_BOOST;
        thumbByDirector.set(id, 'up');
      }
    }

    // Rank every viable candidate first. We slice AFTER name hydration so a
    // top candidate whose name we can't resolve doesn't shrink the response
    // below `limit` (or — in the shelf path with limit=1 — wipe it entirely);
    // runner-ups with valid names take its slot. The candidate set is bounded
    // by MAX_SEED_TITLES (10) × avg directors per title, so hydrating all of
    // them is cheap.
    const candidates = Array.from(directors.values())
      .filter(d => d.creditScore > 0)
      .sort((a, b) => b.creditScore - a.creditScore);

    if (candidates.length === 0) return [];

    // Resolve representative title metadata (title + poster) for every
    // contributing title across the candidates in one batched call.
    const titleRefByKey = await this.resolveTitleRefs(candidates);

    // Hydrate names for any director whose credit row lacked one (rare — TMDB
    // crew entries usually carry a name).
    const hydrated = await Promise.all(
      candidates.map(async d => {
        let name = d.name;
        let profilePath = d.profilePath;
        if (!name) {
          const person = await personCacheService
            .getOrFetchPerson(d.tmdbId, { include: ['bio'] })
            .catch(err => {
              logger.debug(`Failed to resolve director ${d.tmdbId} name:`, err);
              return null;
            });
          if (person) {
            name = person.name;
            if (profilePath === null) profilePath = person.profile_path ?? null;
          }
        }

        const titles = this.topTitlesFor(d.titleSeeds, titleRefByKey);

        const director: RecommendedDirector = {
          tmdbId: d.tmdbId,
          name,
          profilePath,
          score: d.creditScore,
          titleCount: d.titleSeeds.length,
          titles,
          thumb: thumbByDirector.get(d.tmdbId) ?? null,
        };
        return director;
      }),
    );

    // Drop unresolvable names, THEN slice — the filter mustn't eat into the
    // user-requested limit.
    return hydrated.filter(d => d.name.length > 0).slice(0, limit);
  }

  /**
   * Load credits for the positive seed titles, keyed `mediaType:tmdbId`.
   * Reads the credits cache first; warms movie misses through the internal
   * `/api/movies/:id/credits` route (which fetches + caches) and re-reads.
   * TV credits are served cache-only (populated by the taste-profile builder)
   * to avoid duplicating its TMDB-fetch-with-retry path here.
   */
  private async resolveCredits(
    positiveTitles: SeedTitle[],
    authHeader: string | undefined,
  ): Promise<Map<string, { crew?: { id?: number; name?: string; job?: string; profile_path?: unknown }[] }>> {
    const movieIds = positiveTitles.filter(t => t.mediaType === 'movie').map(t => t.tmdbId);
    const tvIds = positiveTitles.filter(t => t.mediaType === 'tv').map(t => t.tmdbId);

    const [movieCredits, tvCredits] = await Promise.all([
      movieCacheService.getCachedTMDBMovieCreditsBatch(movieIds),
      movieCacheService.getCachedTMDBTVCreditsBatch(tvIds),
    ]);

    // Warm missing movie credits, then re-read just those.
    const missingMovieIds = movieIds.filter(id => !movieCredits.has(String(id)));
    if (missingMovieIds.length > 0) {
      const CONCURRENCY = 4;
      for (let i = 0; i < missingMovieIds.length; i += CONCURRENCY) {
        await Promise.allSettled(
          missingMovieIds
            .slice(i, i + CONCURRENCY)
            .map(id => internalGet(`/api/movies/${id}/credits`, {}, authHeader)),
        );
      }
      const warmed = await movieCacheService.getCachedTMDBMovieCreditsBatch(missingMovieIds);
      for (const [k, v] of warmed) movieCredits.set(k, v);
    }

    const byKey = new Map<string, { crew?: { id?: number; name?: string; job?: string; profile_path?: unknown }[] }>();
    for (const [idStr, credits] of movieCredits) byKey.set(`movie:${idStr}`, credits);
    for (const [idStr, credits] of tvCredits) byKey.set(`tv:${idStr}`, credits);
    return byKey;
  }

  /**
   * Batch-resolve title metadata (title + poster) for every contributing seed
   * title across the ranked directors. One getOrFetchItems call; allowStale so
   * a slightly-expired cache entry still labels the title rather than blocking
   * on TMDB.
   */
  private async resolveTitleRefs(
    ranked: DirectorAccumulator[],
  ): Promise<Map<string, RecommendedDirectorTitle>> {
    const seen = new Set<string>();
    const queries: { tmdbId: number; mediaType: MediaType }[] = [];
    for (const d of ranked) {
      for (const seed of d.titleSeeds) {
        const key = `${seed.mediaType}:${seed.tmdbId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        queries.push({ tmdbId: seed.tmdbId, mediaType: seed.mediaType });
      }
    }
    if (queries.length === 0) return new Map();

    const refs = new Map<string, RecommendedDirectorTitle>();
    try {
      // getOrFetchItems serves from tmdb_cache and fills misses from TMDB,
      // returning { cached: Map<`${media_type}_${tmdb_id}`, TMDBCacheItem> }.
      const { cached } = await tmdbCacheService.getOrFetchItems(
        queries.map(q => ({ tmdb_id: q.tmdbId, media_type: q.mediaType as 'movie' | 'tv' })),
      );
      for (const item of cached.values()) {
        const mediaType = item.media_type as MediaType;
        refs.set(`${mediaType}:${item.tmdb_id}`, {
          tmdbId: item.tmdb_id,
          mediaType,
          title: item.title ?? '',
          posterPath: item.poster_path ?? null,
        });
      }
    } catch (err) {
      logger.warn('Failed to resolve representative title metadata:', err);
    }
    return refs;
  }

  /**
   * Top-N representative titles for a director, highest seed weight first,
   * deduped, dropping any title whose metadata couldn't be resolved.
   */
  private topTitlesFor(
    titleSeeds: SeedTitle[],
    titleRefByKey: Map<string, RecommendedDirectorTitle>,
  ): RecommendedDirectorTitle[] {
    const sorted = [...titleSeeds].sort((a, b) => b.weight - a.weight);
    const out: RecommendedDirectorTitle[] = [];
    const seen = new Set<string>();
    for (const seed of sorted) {
      const key = `${seed.mediaType}:${seed.tmdbId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ref = titleRefByKey.get(key);
      if (ref && ref.title.length > 0) out.push(ref);
      if (out.length >= TITLES_PER_DIRECTOR) break;
    }
    return out;
  }
}

export default new DirectorRecommendationService();
