// Orchestrates shelf generators into a single ForYouResponse.
// Per-user in-memory cache (6h TTL, LRU-bounded).
// Single-instance assumption — when we go multi-worker, migrate to
// apiCacheService (needs a new cache_type).

import { createServiceLogger } from '../../../utils/logger';
import { passesLanguageNotability, getNotabilityThreshold } from '../../../shared/utils/notabilityFilter';
import tasteVectorService from './tasteVectorService';
import tasteSignalService from './tasteSignalService';
import {
  becauseYouWatched,
  becauseYouLiked,
  becauseYouRequested,
  becauseYouWatchedTv,
  pickWatchedSeed,
  pickLikedSeed,
  pickRequestedSeed,
  pickWatchedTvSeed,
  currentDayIndex,
} from './shelfGenerators/becauseYou';
import { becauseYouLikeActor } from './shelfGenerators/becauseYouLikeActor';
import { becauseYouLikeDirector } from './shelfGenerators/becauseYouLikeDirector';
import { inferredPersonShelf } from './shelfGenerators/inferredPerson';
import { topGenresShelf } from './shelfGenerators/topGenres';
import { comingSoonShelf } from './shelfGenerators/comingSoon';
import { recentlyAvailableShelf } from './shelfGenerators/recentlyAvailable';
import { trendingInTopGenreShelf } from './shelfGenerators/trendingInTopGenre';
import { enrichSectionsWithAvailability } from './forYouAvailabilityEnricher';
import tasteDriverService from './tasteDriverService';
import {
  COLD_START_FALLBACK_MIN_SIGNALS,
  ForYouResponse,
  MediaType,
  PersonalizedSection,
  SeedTitle,
  SURVEY_PROMPT_SIGNAL_THRESHOLD,
  MIN_SHELF_SIZE,
  DEFAULT_FOR_YOU_LIMIT,
} from '../types';

const logger = createServiceLogger('Personalization-Aggregator');

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
// Bounds the in-memory user cache. Map preserves insertion order, so we
// evict the oldest entry on overflow — cheap LRU substitute.
const CACHE_MAX_USERS = 1000;

const makeMediaTypeSetMap = (): Record<MediaType, Set<number>> => ({
  movie: new Set<number>(),
  tv: new Set<number>(),
  person: new Set<number>(),
});

interface CacheEntry {
  response: ForYouResponse;
  fetchedAt: number;
  // Day-of-epoch when this entry was computed. Cache is invalidated when
  // the day rolls over so the seed-rotation in pickSeed() takes effect
  // even if the 6h TTL hasn't elapsed.
  dayIndex: number;
}

class ForYouAggregator {
  private cache = new Map<number, CacheEntry>();

  async getForYou(
    userId: number,
    limit: number,
    authHeader: string | undefined,
    options: { forceRefresh?: boolean } = {},
  ): Promise<ForYouResponse> {
    if (options.forceRefresh) {
      this.cache.delete(userId);
    } else {
      const cached = this.cache.get(userId);
      const today = currentDayIndex();
      if (cached
          && Date.now() - cached.fetchedAt < CACHE_TTL_MS
          && cached.dayIndex === today) {
        // LRU touch: re-insert moves the entry to the most-recent position.
        this.cache.delete(userId);
        this.cache.set(userId, cached);
        return this.slice(cached.response, limit);
      }
    }

    const { response, cacheable } = await this.compute(userId, authHeader);
    // Only cache when enrichment succeeded — otherwise a transient DB blip
    // during enrichment would pin missing earmarks for 6h. On the unenriched
    // path the next request recomputes and tries again.
    if (cacheable) this.set(userId, response);
    return this.slice(response, limit);
  }

  /**
   * Invalidate a user's cache. Called from the signal-write path so a fresh
   * Like influences the next /for-you fetch instead of waiting 6 hours.
   */
  invalidate(userId: number): void {
    this.cache.delete(userId);
  }

  /**
   * Drop every user's cached response. Called when a global setting that
   * affects all shelves changes (e.g. the foreign-language filter) so the
   * next fetch recomputes under the new config instead of waiting out the
   * 6h TTL.
   */
  invalidateAll(): void {
    this.cache.clear();
  }

  /**
   * Cache the full pre-sliced response so a later request with a larger
   * `?limit` than the original caller gets the full set, not the previously-
   * truncated slice.
   */
  private set(userId: number, response: ForYouResponse): void {
    if (this.cache.size >= CACHE_MAX_USERS && !this.cache.has(userId)) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(userId, { response, fetchedAt: Date.now(), dayIndex: currentDayIndex() });
  }

  private slice(response: ForYouResponse, limit: number): ForYouResponse {
    return { ...response, sections: response.sections.slice(0, limit) };
  }

  private async compute(
    userId: number,
    authHeader: string | undefined,
  ): Promise<{ response: ForYouResponse; cacheable: boolean }> {
    const vector = await tasteVectorService.computeUserTasteVector(userId);
    const generatedAt = new Date().toISOString();

    // Single signal for "Band 2 empty by design" so the iOS UI shows the
    // right messaging whether personalization is off OR signal is too thin.
    const promptSurvey = !vector.personalizationEnabled
      || vector.totalSignals < SURVEY_PROMPT_SIGNAL_THRESHOLD;

    // Personalization off → empty Band 2; client renders nothing. A truly
    // cold user (zero signals) also gets empty sections — there's no genre
    // to fall back to yet, and the survey CTA carries the UI.
    if (!vector.personalizationEnabled || vector.totalSignals === 0) {
      return {
        response: { sections: [], promptSurvey, generatedAt },
        cacheable: true,
      };
    }

    // Exclude positive seeds and dislikes so we don't loop back content the
    // user has already reacted to. Kept per-media-type because TMDB movie
    // and TV share TMDB ids across independent namespaces.
    const excludeByMediaType = makeMediaTypeSetMap();
    for (const t of vector.positiveTitles) excludeByMediaType[t.mediaType].add(t.tmdbId);
    for (const t of vector.negativeTitles) excludeByMediaType[t.mediaType].add(t.tmdbId);

    // Kind-aware seeds keep each shelf's label truthful. Picking liked and
    // requested after watched (and excluding earlier picks) avoids the
    // shelves collapsing onto the same title for power users whose top
    // engagement has multiple positive signal kinds. A single dayIndex is
    // captured up front so all four shelves rotate together.
    const dayIndex = currentDayIndex();
    const watchedSeed = pickWatchedSeed(vector, new Set(), dayIndex);
    const likedAvoid = new Set<number>();
    if (watchedSeed) likedAvoid.add(watchedSeed.tmdbId);
    const likedSeed = pickLikedSeed(vector, likedAvoid, dayIndex);
    const requestedAvoid = new Set<number>(likedAvoid);
    if (likedSeed) requestedAvoid.add(likedSeed.tmdbId);
    const requestedSeed = pickRequestedSeed(vector, requestedAvoid, dayIndex);
    const watchedTvSeed = pickWatchedTvSeed(vector, new Set(), dayIndex);

    const runShelf = (
      seed: SeedTitle | null,
      fn: (s: SeedTitle) => Promise<PersonalizedSection | null>,
    ) => (seed ? fn(seed) : Promise.resolve(null));

    const generatorResults = await Promise.allSettled([
      runShelf(watchedSeed, s => becauseYouWatched(s, vector, excludeByMediaType.movie, authHeader)),
      runShelf(likedSeed, s => becauseYouLiked(s, vector, excludeByMediaType.movie, authHeader)),
      becauseYouLikeActor(userId, vector, excludeByMediaType.movie, authHeader),
      becauseYouLikeDirector(userId, vector, excludeByMediaType.movie, authHeader),
      inferredPersonShelf(vector, excludeByMediaType.movie, authHeader),
      recentlyAvailableShelf(vector, excludeByMediaType.movie, authHeader),
      runShelf(requestedSeed, s => becauseYouRequested(s, vector, excludeByMediaType.movie, authHeader)),
      runShelf(watchedTvSeed, s => becauseYouWatchedTv(s, vector, excludeByMediaType.tv, authHeader)),
      topGenresShelf(vector, excludeByMediaType.movie, authHeader),
      comingSoonShelf(vector, excludeByMediaType.movie, authHeader),
    ]);

    // Cross-shelf item dedup: walk shelves in priority order and drop any
    // item already surfaced by an earlier shelf. Preserves the higher-
    // specificity shelf's claim on a given title (because-you > top-genre >
    // coming-soon). Scoped per media type so a movie shelf can't shadow a
    // TV shelf (same TMDB id, different namespaces). A shelf that falls
    // below MIN_SHELF_SIZE after dedup is dropped entirely.
    const sections: PersonalizedSection[] = [];
    const seenIds = new Set<string>();
    const seenByMediaType = makeMediaTypeSetMap();
    const itemId = (item: unknown): number | undefined => {
      const obj = item as { id?: number; tmdb_id?: number };
      return obj.id ?? obj.tmdb_id;
    };

    // Notability filter, honoring the same thresholds as the discovery shelves.
    // Applied here (rather than in each generator) because the dedup loop
    // already touches every item. English / unclassifiable items are kept —
    // notably Plex-sourced "recently available" titles that never carried a
    // TMDB language code; non-English items must clear the per-kind vote floor.
    const [movieThreshold, tvThreshold] = await Promise.all([
      getNotabilityThreshold('movie'),
      getNotabilityThreshold('tv'),
    ]);
    const passesNotability = (item: unknown, mediaType: string): boolean =>
      passesLanguageNotability(
        item as { original_language?: string; vote_count?: number },
        mediaType === 'tv' ? tvThreshold : movieThreshold,
      );

    for (const result of generatorResults) {
      if (result.status !== 'fulfilled' || result.value == null) continue;
      const section = result.value;
      if (seenIds.has(section.id)) continue;

      const seen = seenByMediaType[section.mediaType];
      const filteredItems = section.items.filter(item => {
        if (!passesNotability(item, section.mediaType)) return false;
        const id = itemId(item);
        if (typeof id !== 'number') return true; // defensive: keep un-idable items
        return !seen.has(id);
      });
      if (filteredItems.length < MIN_SHELF_SIZE) continue;

      for (const item of filteredItems) {
        const id = itemId(item);
        if (typeof id === 'number') seen.add(id);
      }
      seenIds.add(section.id);
      sections.push({ ...section, items: filteredItems });
    }

    // Cold-start fallback: a user with ≥1 positive signal but a thin vector
    // can hit zero real shelves (every "Because you watched X" generator
    // needs a kind-matching seed plus a successful TMDB similar-fetch). When
    // that happens, inject a single "Trending in [top genre]" shelf so iOS
    // always has something to render below its survey CTA.
    if (sections.length === 0
        && vector.totalSignals >= COLD_START_FALLBACK_MIN_SIGNALS
        && vector.genreScores.size > 0) {
      const fallback = await trendingInTopGenreShelf(vector, excludeByMediaType.movie, authHeader);
      if (fallback && fallback.items.length >= MIN_SHELF_SIZE) {
        sections.push(fallback);
      }
    }

    logger.debug(`for-you compute MISS for user ${userId}: ${sections.length} sections, totalSignals=${vector.totalSignals}`);

    // Backfill `isAvailableOnPlex` for any items whose upstream generator
    // didn't enrich it (notably /credits/fast → becauseYouLikeActor +
    // inferredPerson, and the TMDB-fallback path on /tv/:id/recommendations).
    // Wrapped in try/catch so a DB blip (or any other unexpected throw from
    // the enricher) degrades to serving the unenriched response THIS request
    // and re-trying enrichment on the NEXT request, rather than pinning bad
    // availability into the 6h cache.
    let enrichedSections = sections;
    let cacheable = true;
    try {
      enrichedSections = await enrichSectionsWithAvailability(sections);
    } catch (err) {
      logger.warn(`availability enrichment failed for user ${userId}; serving unenriched, skipping cache: ${(err as Error).message}`);
      cacheable = false;
    }

    const tasteDriver = tasteDriverService.build(vector);
    const tasteGenres = tasteDriverService.topGenreLabels(vector);
    return {
      response: { sections: enrichedSections, tasteDriver, tasteGenres, promptSurvey, generatedAt },
      cacheable,
    };
  }
}

const forYouAggregator = new ForYouAggregator();
export default forYouAggregator;

// Aggregator subscribes to signal-write events. Module-load wiring is fine
// because aggregator is the only consumer; if a second consumer ever shows
// up, promote this to a proper emitter on tasteSignalService.
tasteSignalService.onSignalWritten = (userId: number) => {
  forYouAggregator.invalidate(userId);
};

export { DEFAULT_FOR_YOU_LIMIT };
