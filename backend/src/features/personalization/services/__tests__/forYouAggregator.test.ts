/// <reference types="jest" />

jest.mock('../tasteVectorService', () => ({
  __esModule: true,
  default: { computeUserTasteVector: jest.fn(), topGenreIds: jest.fn(() => []) },
}));
jest.mock('../shelfGenerators/becauseYou', () => ({
  becauseYouWatched: jest.fn(),
  becauseYouLiked: jest.fn(),
  becauseYouRequested: jest.fn(),
  becauseYouWatchedTv: jest.fn(),
  pickWatchedSeed: jest.fn(),
  pickLikedSeed: jest.fn(),
  pickRequestedSeed: jest.fn(),
  pickWatchedTvSeed: jest.fn(),
  currentDayIndex: jest.fn(() => 0),
}));
jest.mock('../shelfGenerators/becauseYouLikeActor', () => ({
  becauseYouLikeActor: jest.fn(),
}));
jest.mock('../shelfGenerators/becauseYouLikeDirector', () => ({
  becauseYouLikeDirector: jest.fn(),
}));
jest.mock('../shelfGenerators/topGenres', () => ({
  topGenresShelf: jest.fn(),
}));
jest.mock('../shelfGenerators/comingSoon', () => ({
  comingSoonShelf: jest.fn(),
}));
jest.mock('../shelfGenerators/inferredPerson', () => ({
  inferredPersonShelf: jest.fn(),
}));
jest.mock('../shelfGenerators/recentlyAvailable', () => ({
  recentlyAvailableShelf: jest.fn(),
}));
jest.mock('../shelfGenerators/trendingInTopGenre', () => ({
  trendingInTopGenreShelf: jest.fn(),
}));
// Mock as jest.fn so individual tests can override it (e.g. to simulate
// enrichment failure). The default implementation is re-established in
// beforeEach because jest's `resetMocks: true` wipes implementations between
// tests. Default tags every section with `_enrichedSentinel` so tests can
// assert the aggregator surfaces the enricher's RETURN VALUE (not the raw
// `sections` array).
jest.mock('../forYouAvailabilityEnricher', () => ({
  enrichSectionsWithAvailability: jest.fn(),
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(),
    debug: jest.fn(), status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  })),
}));

import tasteVectorService from '../tasteVectorService';
import {
  becauseYouWatched,
  becauseYouLiked,
  becauseYouRequested,
  becauseYouWatchedTv,
  pickWatchedSeed,
  pickLikedSeed,
  pickRequestedSeed,
  pickWatchedTvSeed,
} from '../shelfGenerators/becauseYou';
import { becauseYouLikeActor } from '../shelfGenerators/becauseYouLikeActor';
import { becauseYouLikeDirector } from '../shelfGenerators/becauseYouLikeDirector';
import { topGenresShelf } from '../shelfGenerators/topGenres';
import { comingSoonShelf } from '../shelfGenerators/comingSoon';
import { inferredPersonShelf } from '../shelfGenerators/inferredPerson';
import { recentlyAvailableShelf } from '../shelfGenerators/recentlyAvailable';
import { trendingInTopGenreShelf } from '../shelfGenerators/trendingInTopGenre';
import { enrichSectionsWithAvailability } from '../forYouAvailabilityEnricher';
import forYouAggregator from '../forYouAggregator';
import { MediaType, PersonalizedSection, MIN_SHELF_SIZE, SURVEY_PROMPT_SIGNAL_THRESHOLD } from '../../types';

const mockedComputeVector = tasteVectorService.computeUserTasteVector as jest.Mock;
const mockedBecauseWatched = becauseYouWatched as jest.Mock;
const mockedBecauseLiked = becauseYouLiked as jest.Mock;
const mockedBecauseRequested = becauseYouRequested as jest.Mock;
const mockedBecauseWatchedTv = becauseYouWatchedTv as jest.Mock;
const mockedPickWatched = pickWatchedSeed as jest.Mock;
const mockedPickLiked = pickLikedSeed as jest.Mock;
const mockedPickRequested = pickRequestedSeed as jest.Mock;
const mockedPickWatchedTv = pickWatchedTvSeed as jest.Mock;
const mockedTopGenres = topGenresShelf as jest.Mock;
const mockedComingSoon = comingSoonShelf as jest.Mock;
const mockedInferredPersonShelf = inferredPersonShelf as jest.Mock;
const mockedRecentlyAvailableShelf = recentlyAvailableShelf as jest.Mock;
const mockedBecauseYouLikeActor = becauseYouLikeActor as jest.Mock;
const mockedBecauseYouLikeDirector = becauseYouLikeDirector as jest.Mock;
const mockedTrendingInTopGenre = trendingInTopGenreShelf as jest.Mock;
const mockedEnrichAvailability = enrichSectionsWithAvailability as jest.Mock;

function makeShelf(id: string, n: number, startId = 1, mediaType: MediaType = 'movie'): PersonalizedSection {
  return {
    id,
    title: id,
    type: 'media',
    source: id,
    mediaType,
    items: Array.from({ length: n }, (_, i) => ({ id: startId + i })),
  };
}

const watchedSeed = { tmdbId: 100, mediaType: 'movie' as const, weight: 1.0, kinds: ['watched' as const] };
const likedSeed = { tmdbId: 150, mediaType: 'movie' as const, weight: 0.8, kinds: ['like' as const] };
const requestedSeed = { tmdbId: 200, mediaType: 'movie' as const, weight: 0.6, kinds: ['requested' as const] };

const fullVector = {
  genreScores: new Map([[28, 5]]),
  positiveTitles: [watchedSeed, likedSeed, requestedSeed],
  negativeTitles: [],
  totalSignals: 20,
  mutedGenreIds: new Set<number>(),
  boostedGenreIds: new Set<number>(),
  personalizationEnabled: true,
};

describe('forYouAggregator', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Default: only movie seeds are available. TV seed defaults to null so
    // existing movie-shelf-count assertions stay meaningful; TV-specific
    // tests override to supply a seed.
    mockedPickWatched.mockReturnValue(watchedSeed);
    mockedPickLiked.mockReturnValue(likedSeed);
    mockedPickRequested.mockReturnValue(requestedSeed);
    mockedPickWatchedTv.mockReturnValue(null);
    // The aggregator caches per-user; new userId per test isolates state.
    // Disjoint item-id ranges so cross-shelf dedup doesn't unintentionally
    // collapse shelves in tests that aren't about dedup.
    mockedBecauseWatched.mockResolvedValue(makeShelf('w', MIN_SHELF_SIZE, 100));
    mockedBecauseLiked.mockResolvedValue(makeShelf('l', MIN_SHELF_SIZE, 150));
    mockedBecauseRequested.mockResolvedValue(makeShelf('r', MIN_SHELF_SIZE, 200));
    mockedBecauseWatchedTv.mockResolvedValue(makeShelf('tv', MIN_SHELF_SIZE, 100, 'tv'));
    mockedTopGenres.mockResolvedValue(makeShelf('g', MIN_SHELF_SIZE, 300));
    mockedComingSoon.mockResolvedValue(makeShelf('c', MIN_SHELF_SIZE, 400));
    mockedInferredPersonShelf.mockResolvedValue(null);
    mockedRecentlyAvailableShelf.mockResolvedValue(null);
    // Actor shelf defaults to null so existing shelf-count assertions stay
    // valid; actor-specific tests override.
    mockedBecauseYouLikeActor.mockResolvedValue(null);
    // Director shelf defaults to null too — mirrors the actor default so
    // shelf-count assertions stay valid; director-specific tests override.
    mockedBecauseYouLikeDirector.mockResolvedValue(null);
    // Trending fallback defaults to null — it only fires when sections is
    // empty, which most tests don't exercise. Cold-start tests override.
    mockedTrendingInTopGenre.mockResolvedValue(null);
    // Default enricher: tag every section with `_enrichedSentinel` so the
    // 'substitutes the enricher output' test can verify the response surfaces
    // the enricher's return value rather than the raw `sections` array.
    // Re-set every test because jest's `resetMocks: true` wipes implementations.
    mockedEnrichAvailability.mockImplementation(async (sections: unknown[]) => {
      return (sections as Array<Record<string, unknown>>).map(s => ({
        ...s,
        _enrichedSentinel: true,
      }));
    });
  });

  it('returns all 5 shelves for a healthy vector', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    const r = await forYouAggregator.getForYou(101, 10, 'Bearer x');
    expect(r.sections).toHaveLength(5);
    expect(r.promptSurvey).toBe(false);
  });

  it('substitutes the enricher output into the response (not the raw generator sections)', async () => {
    // Regression guard: if compute() ever returns `{ sections, ... }` instead
    // of the enricher's output, this test fails. The mock tags every section
    // with `_enrichedSentinel: true` so we can assert it round-tripped through
    // the response.
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    const r = await forYouAggregator.getForYou(901, 10, 'Bearer x');
    expect(r.sections.length).toBeGreaterThan(0);
    for (const section of r.sections) {
      expect((section as unknown as { _enrichedSentinel?: boolean })._enrichedSentinel).toBe(true);
    }
  });

  it('drops shelves below MIN_SHELF_SIZE', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    mockedTopGenres.mockResolvedValueOnce(makeShelf('g', MIN_SHELF_SIZE - 1));
    const r = await forYouAggregator.getForYou(102, 10, 'Bearer x');
    expect(r.sections.map(s => s.id)).not.toContain('g');
    expect(r.sections).toHaveLength(4);
  });

  it('survives one generator throwing', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    mockedComingSoon.mockRejectedValueOnce(new Error('boom'));
    const r = await forYouAggregator.getForYou(103, 10, 'Bearer x');
    expect(r.sections).toHaveLength(4);
  });

  it('promptSurvey=true when totalSignals < threshold', async () => {
    mockedComputeVector.mockResolvedValueOnce({
      ...fullVector, totalSignals: SURVEY_PROMPT_SIGNAL_THRESHOLD - 1,
    });
    const r = await forYouAggregator.getForYou(104, 10, 'Bearer x');
    expect(r.promptSurvey).toBe(true);
    // Still produces shelves if generators returned them.
    expect(r.sections.length).toBeGreaterThan(0);
  });

  it('returns empty sections + promptSurvey when totalSignals=0', async () => {
    mockedComputeVector.mockResolvedValueOnce({ ...fullVector, totalSignals: 0 });
    const r = await forYouAggregator.getForYou(105, 10, 'Bearer x');
    expect(r.sections).toEqual([]);
    expect(r.promptSurvey).toBe(true);
    // Generators not called.
    expect(mockedBecauseWatched).not.toHaveBeenCalled();
  });

  it('returns empty when personalization disabled, regardless of signal count', async () => {
    mockedComputeVector.mockResolvedValueOnce({
      ...fullVector, personalizationEnabled: false,
    });
    const r = await forYouAggregator.getForYou(106, 10, 'Bearer x');
    expect(r.sections).toEqual([]);
    expect(r.promptSurvey).toBe(true);
    expect(mockedBecauseWatched).not.toHaveBeenCalled();
  });

  it('respects the limit parameter', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    const r = await forYouAggregator.getForYou(107, 2, 'Bearer x');
    expect(r.sections).toHaveLength(2);
  });

  it('caches per-user — second call does not recompute', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    await forYouAggregator.getForYou(108, 10, 'Bearer x');
    await forYouAggregator.getForYou(108, 10, 'Bearer x');
    expect(mockedComputeVector).toHaveBeenCalledTimes(1);
    expect(mockedBecauseWatched).toHaveBeenCalledTimes(1);
    expect(mockedBecauseLiked).toHaveBeenCalledTimes(1);
  });

  it('does NOT cache when enrichment fails — serves unenriched, retries on next call', async () => {
    mockedComputeVector.mockResolvedValue(fullVector);
    // First call: enricher throws (simulating a transient DB outage).
    // Aggregator should serve the unenriched sections and skip caching, so
    // the second call recomputes (and this time succeeds with the default).
    mockedEnrichAvailability.mockRejectedValueOnce(new Error('connection refused'));

    const first = await forYouAggregator.getForYou(910, 10, 'Bearer x');
    // First response served unenriched: sections are the RAW generator output,
    // so no sentinel tag.
    expect(first.sections.length).toBeGreaterThan(0);
    expect((first.sections[0] as unknown as { _enrichedSentinel?: boolean })._enrichedSentinel).toBeUndefined();

    const second = await forYouAggregator.getForYou(910, 10, 'Bearer x');
    // Cache miss → recompute → enricher succeeds → response carries sentinel.
    expect((second.sections[0] as unknown as { _enrichedSentinel?: boolean })._enrichedSentinel).toBe(true);
    expect(mockedComputeVector).toHaveBeenCalledTimes(2);
  });

  it('invalidate() forces a recompute on the next call', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector).mockResolvedValueOnce(fullVector);
    await forYouAggregator.getForYou(109, 10, 'Bearer x');
    forYouAggregator.invalidate(109);
    await forYouAggregator.getForYou(109, 10, 'Bearer x');
    expect(mockedComputeVector).toHaveBeenCalledTimes(2);
  });

  it('forceRefresh bypasses the cache on the next call', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector).mockResolvedValueOnce(fullVector);
    await forYouAggregator.getForYou(111, 10, 'Bearer x');
    await forYouAggregator.getForYou(111, 10, 'Bearer x', { forceRefresh: true });
    expect(mockedComputeVector).toHaveBeenCalledTimes(2);
  });

  it('excludes positive seeds and dislikes from shelves', async () => {
    mockedComputeVector.mockResolvedValueOnce({
      ...fullVector,
      positiveTitles: [{ tmdbId: 100, mediaType: 'movie' as const, weight: 1.0, kinds: ['watched' as const] }],
      negativeTitles: [{ tmdbId: 999, mediaType: 'movie' as const, weight: -1.0, kinds: ['dislike' as const] }],
    });
    await forYouAggregator.getForYou(200, 10, 'Bearer x');

    // Generator signature: (seed, vector, excludeTmdbIds, authHeader). Exclude set is 3rd arg.
    const excludePassedToWatched = mockedBecauseWatched.mock.calls[0][2] as Set<number>;
    expect(excludePassedToWatched.has(100)).toBe(true);   // positive seed
    expect(excludePassedToWatched.has(999)).toBe(true);   // disliked
  });

  it('scopes the exclude set by media type — TV positives do not leak into the movie exclude set', async () => {
    const tvSeed = { tmdbId: 777, mediaType: 'tv' as const, weight: 1.0, kinds: ['watched' as const] };
    mockedComputeVector.mockResolvedValueOnce({
      ...fullVector,
      positiveTitles: [watchedSeed, tvSeed],
    });
    mockedPickWatchedTv.mockReturnValueOnce(tvSeed);
    await forYouAggregator.getForYou(220, 10, 'Bearer x');

    const movieExclude = mockedBecauseWatched.mock.calls[0][2] as Set<number>;
    const tvExclude = mockedBecauseWatchedTv.mock.calls[0][2] as Set<number>;
    expect(movieExclude.has(watchedSeed.tmdbId)).toBe(true); // movie positive
    expect(movieExclude.has(777)).toBe(false);               // TV positive must not leak
    expect(tvExclude.has(777)).toBe(true);                   // TV positive
    expect(tvExclude.has(watchedSeed.tmdbId)).toBe(false);   // movie positive must not leak
  });

  it('skips becauseYouWatched when the vector has no watched/like seed', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    mockedPickWatched.mockReturnValueOnce(null);
    const r = await forYouAggregator.getForYou(210, 10, 'Bearer x');
    expect(mockedBecauseWatched).not.toHaveBeenCalled();
    // Liked + requested + topGenres + comingSoon still contribute.
    expect(r.sections).toHaveLength(4);
  });

  it('skips becauseYouLiked when the vector has no like seed', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    mockedPickLiked.mockReturnValueOnce(null);
    const r = await forYouAggregator.getForYou(209, 10, 'Bearer x');
    expect(mockedBecauseLiked).not.toHaveBeenCalled();
    expect(r.sections).toHaveLength(4);
  });

  it('skips becauseYouRequested when the vector has no requested/watchlist seed', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    mockedPickRequested.mockReturnValueOnce(null);
    const r = await forYouAggregator.getForYou(211, 10, 'Bearer x');
    expect(mockedBecauseRequested).not.toHaveBeenCalled();
    expect(r.sections).toHaveLength(4);
  });

  it('passes watched+liked seed tmdbIds into pickRequestedSeed to avoid collision', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    await forYouAggregator.getForYou(212, 10, 'Bearer x');
    const avoidSet = mockedPickRequested.mock.calls[0][1] as Set<number>;
    expect(avoidSet.has(watchedSeed.tmdbId)).toBe(true);
    expect(avoidSet.has(likedSeed.tmdbId)).toBe(true);
  });

  it('passes the coordinated seed as the first arg to each becauseYou builder', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    await forYouAggregator.getForYou(213, 10, 'Bearer x');
    expect(mockedBecauseWatched.mock.calls[0][0]).toEqual(watchedSeed);
    expect(mockedBecauseLiked.mock.calls[0][0]).toEqual(likedSeed);
    expect(mockedBecauseRequested.mock.calls[0][0]).toEqual(requestedSeed);
  });

  it('passes the vector to the becauseYou builders for genre re-ranking', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    await forYouAggregator.getForYou(214, 10, 'Bearer x');
    expect(mockedBecauseWatched.mock.calls[0][1]).toEqual(fullVector);
    expect(mockedBecauseLiked.mock.calls[0][1]).toEqual(fullVector);
    expect(mockedBecauseRequested.mock.calls[0][1]).toEqual(fullVector);
  });

  it('filters later-shelf items that already appeared in an earlier shelf', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    // topGenres shares its 6 items entirely with becauseYouWatched. After
    // cross-shelf dedup, topGenres has 0 items and is dropped. The remaining
    // shelves (watched, liked, requested, comingSoon) still have disjoint items.
    mockedBecauseWatched.mockResolvedValueOnce(makeShelf('w', MIN_SHELF_SIZE, 100));
    mockedTopGenres.mockResolvedValueOnce(makeShelf('g', MIN_SHELF_SIZE, 100));
    const r = await forYouAggregator.getForYou(215, 10, 'Bearer x');
    expect(r.sections.map(s => s.id)).not.toContain('g');
    expect(r.sections.map(s => s.id)).toEqual(expect.arrayContaining(['w', 'l', 'r', 'c']));
  });

  it('keeps later shelves whose surviving item count still meets MIN_SHELF_SIZE', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    // topGenres has 10 items, 4 overlapping with becauseYouWatched (ids 100–103).
    // After dedup, 6 items remain — exactly MIN_SHELF_SIZE.
    mockedBecauseWatched.mockResolvedValueOnce(makeShelf('w', MIN_SHELF_SIZE, 100));
    mockedTopGenres.mockResolvedValueOnce({
      id: 'g',
      title: 'g',
      type: 'media',
      source: 'g',
      mediaType: 'movie',
      items: [100, 101, 102, 103, 500, 501, 502, 503, 504, 505].map(id => ({ id })),
    });
    const r = await forYouAggregator.getForYou(216, 10, 'Bearer x');
    const genres = r.sections.find(s => s.id === 'g');
    expect(genres).toBeDefined();
    expect(genres!.items).toHaveLength(MIN_SHELF_SIZE);
    // Surviving items are the non-overlapping ones in their original order.
    const ids = genres!.items.map(i => (i as { id: number }).id);
    expect(ids).toEqual([500, 501, 502, 503, 504, 505]);
  });

  it('runs the TV shelf when the vector has a TV watched seed', async () => {
    const tvSeed = { tmdbId: 777, mediaType: 'tv' as const, weight: 1.0, kinds: ['watched' as const] };
    mockedComputeVector.mockResolvedValueOnce({ ...fullVector, positiveTitles: [watchedSeed, tvSeed] });
    mockedPickWatchedTv.mockReturnValueOnce(tvSeed);
    const r = await forYouAggregator.getForYou(230, 10, 'Bearer x');
    expect(mockedBecauseWatchedTv).toHaveBeenCalledTimes(1);
    expect(mockedBecauseWatchedTv.mock.calls[0][0]).toEqual(tvSeed);
    expect(r.sections.map(s => s.id)).toContain('tv');
  });

  it('skips the TV shelf when no TV seed is available', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    // Default beforeEach sets pickWatchedTvSeed → null.
    const r = await forYouAggregator.getForYou(231, 10, 'Bearer x');
    expect(mockedBecauseWatchedTv).not.toHaveBeenCalled();
    expect(r.sections.map(s => s.id)).not.toContain('tv');
  });

  it('does not cross-dedup between movie and TV shelves (independent TMDB id namespaces)', async () => {
    const tvSeed = { tmdbId: 777, mediaType: 'tv' as const, weight: 1.0, kinds: ['watched' as const] };
    mockedComputeVector.mockResolvedValueOnce({ ...fullVector, positiveTitles: [watchedSeed, tvSeed] });
    mockedPickWatchedTv.mockReturnValueOnce(tvSeed);
    // Movie and TV shelves share the same numeric ids. Without per-media-type
    // dedup, the TV shelf would lose all its items and drop.
    mockedBecauseWatched.mockResolvedValueOnce(makeShelf('w', MIN_SHELF_SIZE, 100));
    mockedBecauseWatchedTv.mockResolvedValueOnce(makeShelf('tv', MIN_SHELF_SIZE, 100, 'tv'));
    const r = await forYouAggregator.getForYou(232, 10, 'Bearer x');
    expect(r.sections.map(s => s.id)).toEqual(expect.arrayContaining(['w', 'tv']));
    const tvSection = r.sections.find(s => s.id === 'tv');
    expect(tvSection!.items).toHaveLength(MIN_SHELF_SIZE);
  });

  it('dedupes shelves whose ids collide', async () => {
    mockedComputeVector.mockResolvedValueOnce(fullVector);
    // Both becauseYou shelves return same id (e.g. only one positive seed).
    const dup = makeShelf('for-you:because-watched:100', MIN_SHELF_SIZE);
    mockedBecauseWatched.mockResolvedValueOnce(dup);
    mockedBecauseRequested.mockResolvedValueOnce(dup);
    const r = await forYouAggregator.getForYou(110, 10, 'Bearer x');
    const ids = r.sections.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  describe('becauseYouLikeActor', () => {
    it('invokes the generator with userId, vector, movie-scoped excludes, authHeader', async () => {
      mockedComputeVector.mockResolvedValueOnce(fullVector);
      await forYouAggregator.getForYou(240, 10, 'Bearer x');

      expect(mockedBecauseYouLikeActor).toHaveBeenCalledTimes(1);
      const [userId, vector, excludeSet, authHeader] = mockedBecauseYouLikeActor.mock.calls[0];
      expect(userId).toBe(240);
      expect(vector).toEqual(fullVector);
      expect(excludeSet).toBeInstanceOf(Set);
      expect(authHeader).toBe('Bearer x');
    });

    it('places the shelf between becauseYouWatched and becauseYouRequested', async () => {
      mockedComputeVector.mockResolvedValueOnce(fullVector);
      const actorShelf = makeShelf('for-you:because-you-like:500', MIN_SHELF_SIZE, 900);
      mockedBecauseYouLikeActor.mockResolvedValueOnce(actorShelf);

      const r = await forYouAggregator.getForYou(241, 10, 'Bearer x');
      const ids = r.sections.map(s => s.id);
      const watchedIdx = ids.indexOf('w');
      const actorIdx = ids.indexOf('for-you:because-you-like:500');
      const requestedIdx = ids.indexOf('r');

      expect(watchedIdx).toBeGreaterThanOrEqual(0);
      expect(actorIdx).toBeGreaterThan(watchedIdx);
      expect(requestedIdx).toBeGreaterThan(actorIdx);
    });

    it('drops the shelf silently when the generator returns null (sparsity / kill-switch)', async () => {
      mockedComputeVector.mockResolvedValueOnce(fullVector);
      mockedBecauseYouLikeActor.mockResolvedValueOnce(null);
      const r = await forYouAggregator.getForYou(242, 10, 'Bearer x');
      // Only the 5 non-actor shelves remain.
      expect(r.sections).toHaveLength(5);
    });
  });

  describe('cold-start fallback (trending in top genre)', () => {
    const thinVector = {
      genreScores: new Map<number, number>([[28, 0.7]]),
      positiveTitles: [{ tmdbId: 100, mediaType: 'movie' as const, weight: 0.7, kinds: ['like' as const] }],
      negativeTitles: [],
      totalSignals: 2,
      mutedGenreIds: new Set<number>(),
      boostedGenreIds: new Set<number>(),
      personalizationEnabled: true,
    };

    it('injects the trending shelf when totalSignals>=1 but no real shelves render', async () => {
      mockedComputeVector.mockResolvedValueOnce(thinVector);
      // Force all real generators to produce nothing — simulates the cold-start
      // gap where the vector has a single like but TMDB similar/discover returned
      // empty or below-threshold shelves.
      mockedBecauseWatched.mockResolvedValueOnce(null);
      mockedBecauseLiked.mockResolvedValueOnce(null);
      mockedBecauseRequested.mockResolvedValueOnce(null);
      mockedTopGenres.mockResolvedValueOnce(null);
      mockedComingSoon.mockResolvedValueOnce(null);
      mockedTrendingInTopGenre.mockResolvedValueOnce(
        makeShelf('for-you:trending-in-top-genre:28', MIN_SHELF_SIZE, 700),
      );

      const r = await forYouAggregator.getForYou(300, 10, 'Bearer x');
      expect(r.sections).toHaveLength(1);
      expect(r.sections[0].id).toBe('for-you:trending-in-top-genre:28');
      expect(r.promptSurvey).toBe(true); // totalSignals=2 < threshold
      expect(mockedTrendingInTopGenre).toHaveBeenCalledTimes(1);
    });

    it('does not call the trending fallback when real shelves render', async () => {
      mockedComputeVector.mockResolvedValueOnce(thinVector);
      // Default beforeEach has real shelves resolving with MIN_SHELF_SIZE items.
      await forYouAggregator.getForYou(301, 10, 'Bearer x');
      expect(mockedTrendingInTopGenre).not.toHaveBeenCalled();
    });

    it('does not inject the trending fallback when totalSignals=0', async () => {
      mockedComputeVector.mockResolvedValueOnce({ ...thinVector, totalSignals: 0 });
      const r = await forYouAggregator.getForYou(302, 10, 'Bearer x');
      expect(r.sections).toEqual([]);
      expect(mockedTrendingInTopGenre).not.toHaveBeenCalled();
    });

    it('drops the trending fallback when it returns below MIN_SHELF_SIZE', async () => {
      mockedComputeVector.mockResolvedValueOnce(thinVector);
      mockedBecauseWatched.mockResolvedValueOnce(null);
      mockedBecauseLiked.mockResolvedValueOnce(null);
      mockedBecauseRequested.mockResolvedValueOnce(null);
      mockedTopGenres.mockResolvedValueOnce(null);
      mockedComingSoon.mockResolvedValueOnce(null);
      // Fallback returned too few items — better empty than embarrassing.
      mockedTrendingInTopGenre.mockResolvedValueOnce(
        makeShelf('for-you:trending-in-top-genre:28', MIN_SHELF_SIZE - 1),
      );

      const r = await forYouAggregator.getForYou(303, 10, 'Bearer x');
      expect(r.sections).toEqual([]);
    });

    it('does not inject the trending fallback when the vector has no genre scores', async () => {
      mockedComputeVector.mockResolvedValueOnce({
        ...thinVector,
        genreScores: new Map<number, number>(),
      });
      // Even though everything else is null, no genre means no fallback genre to pick.
      mockedBecauseWatched.mockResolvedValueOnce(null);
      mockedBecauseLiked.mockResolvedValueOnce(null);
      mockedBecauseRequested.mockResolvedValueOnce(null);
      mockedTopGenres.mockResolvedValueOnce(null);
      mockedComingSoon.mockResolvedValueOnce(null);

      await forYouAggregator.getForYou(304, 10, 'Bearer x');
      expect(mockedTrendingInTopGenre).not.toHaveBeenCalled();
    });
  });
});
