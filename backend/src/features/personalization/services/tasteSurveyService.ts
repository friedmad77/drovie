// "This or That" survey — cold-start onboarding for the For-You shelves.
//
// Two strategies live here:
//
//   - coverage (cold-start, < COVERAGE_TO_GAP_FILL_SIGNAL_THRESHOLD signals):
//     pair titles spanning maximally-different primary genres so each tap
//     resolves the user's stance on a distinct corner of the taste space.
//
//   - gap-fill (warm, ≥ threshold): pair titles from genres where the user's
//     vector still has the least signal. We close uncertainty instead of
//     re-asking what we already know.
//
// Both strategies share one TMDB popular pool (10 pages, ~200 titles) cached
// in-process. The pool isn't user-specific so it's safe to share across all
// callers; per-user filtering happens after the pool fetch.
//
// `getNextPair(userId)` is kept for backward compatibility with the old
// single-pair endpoint; new clients call `getPairBatch(userId, count)`.

import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { pool } from '../../../shared/database/db';
import configHelper from '../../../shared/utils/configHelper';
import { createServiceLogger } from '../../../utils/logger';
import tasteSignalService from './tasteSignalService';
import tasteVectorService from './tasteVectorService';
import {
  COVERAGE_TO_GAP_FILL_SIGNAL_THRESHOLD,
  IMPLICIT_WEIGHTS,
  MediaType,
  SurveyStrategy,
  TasteSignal,
} from '../types';

const logger = createServiceLogger('Personalization-Survey');


// 10 pages × 20 results = ~200 popular movies. Coverage strategy needs broad
// genre representation; the old 60-title pool routinely missed niche
// buckets (Western, War, Music) entirely.
const POPULAR_POOL_PAGES = 10;
const MIN_VOTE_COUNT = 200;
const POOL_TTL_MS = 6 * 60 * 60 * 1000;

export interface SurveyCard {
  tmdbId: number;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  overview: string;
  popularity: number;
  // genreIds preserved so clients can render a small genre chip on the card.
  // Used internally by the coverage / gap-fill strategies too.
  genreIds: number[];
}

export interface SurveyPair {
  a: SurveyCard;
  b: SurveyCard;
}

export interface SurveyPairBatch {
  pairs: SurveyPair[];
  strategy: SurveyStrategy;
  poolExhausted: boolean;
}

interface TmdbPopularItem {
  id: number;
  title: string;
  poster_path: string | null;
  release_date: string;
  overview: string;
  popularity: number;
  vote_count: number;
  adult: boolean;
  genre_ids?: number[];
}

// Curated "opposite genre" pairings. Each row is a list of TMDB movie genre
// IDs that are stylistically distinct from each other; the coverage walker
// picks one title per row so adjacent pairs feel different. Order matters:
// earlier rows are sampled before later rows so a 5-pair batch covers the
// strongest contrasts first.
const COVERAGE_GENRE_OPPOSITES: number[][] = [
  [28, 10749],     // Action ↔ Romance
  [27, 10751],     // Horror ↔ Family
  [878, 99],       // Sci-Fi ↔ Documentary
  [35, 18],        // Comedy ↔ Drama
  [53, 10402],     // Thriller ↔ Music
  [14, 80],        // Fantasy ↔ Crime
  [10752, 16],     // War ↔ Animation
  [9648, 36],      // Mystery ↔ History
  [12, 37],        // Adventure ↔ Western
];

class TasteSurveyService {
  private cachedPool: { items: TmdbPopularItem[]; fetchedAt: number } | null = null;

  // ===== Single-pair API (legacy, kept for backward compatibility) =====

  async getNextPair(userId: number): Promise<SurveyPair | null> {
    const apiKey = await configHelper.getTmdbApiKey();
    if (!apiKey) {
      logger.warn('TMDB API key missing; cannot build survey pair');
      return null;
    }

    const [popularPool, signaled] = await Promise.all([
      this.fetchPopularPool(apiKey),
      this.fetchSignaledTmdbIds(userId),
    ]);

    const candidates = popularPool.filter(item => !signaled.has(item.id));
    if (candidates.length < 2) {
      logger.debug(`survey pool too small for user ${userId}: ${candidates.length} candidates`);
      return null;
    }

    const [a, b] = pickTwoDistinct(candidates);
    await this.touchLastSeen(userId);

    return { a: toCard(a), b: toCard(b) };
  }

  // ===== Batched API (preferred — used by iOS onboarding) =====

  /**
   * Build a batch of survey pairs for the user. Strategy is auto-selected
   * from signal count; a thin pool may return fewer than `count` pairs and
   * set `poolExhausted: true` so the client hides the survey UI.
   *
   * Pairs are guaranteed pairwise-disjoint within the batch (no title
   * appears in two pairs) and exclude any title the user already has a
   * signal on.
   */
  async getPairBatch(userId: number, count: number): Promise<SurveyPairBatch | null> {
    const apiKey = await configHelper.getTmdbApiKey();
    if (!apiKey) {
      logger.warn('TMDB API key missing; cannot build survey batch');
      return null;
    }

    const safeCount = Math.max(1, Math.floor(count));

    const [popularPool, signaled, signalCount] = await Promise.all([
      this.fetchPopularPool(apiKey),
      this.fetchSignaledTmdbIds(userId),
      tasteSignalService.countForUser(userId),
    ]);

    const candidates = popularPool.filter(item => !signaled.has(item.id));
    if (candidates.length < 2) {
      return { pairs: [], strategy: 'coverage', poolExhausted: true };
    }

    const strategy: SurveyStrategy = signalCount < COVERAGE_TO_GAP_FILL_SIGNAL_THRESHOLD
      ? 'coverage'
      : 'gap-fill';

    const pairs = strategy === 'coverage'
      ? this.buildCoveragePairs(candidates, safeCount)
      : await this.buildGapFillPairs(userId, candidates, safeCount);

    if (pairs.length > 0) await this.touchLastSeen(userId);

    const poolExhausted = pairs.length < safeCount;
    return { pairs, strategy, poolExhausted };
  }

  /**
   * Coverage strategy: walk COVERAGE_GENRE_OPPOSITES, pull one candidate per
   * genre bucket per row. Falls back to random pair when a row has no
   * candidates in either bucket. We use a Set of consumed tmdbIds so a
   * title can't appear twice in the same batch.
   */
  private buildCoveragePairs(candidates: TmdbPopularItem[], count: number): SurveyPair[] {
    const buckets = bucketByPrimaryGenre(candidates);
    const consumed = new Set<number>();
    const pairs: SurveyPair[] = [];

    // Walk COVERAGE_GENRE_OPPOSITES round-robin until we hit `count` or run
    // out of candidates. Multi-pass means a 9-row table can fill a 15-pair
    // batch by revisiting rows that still have candidates.
    let row = 0;
    let passesSinceProgress = 0;
    while (pairs.length < count && passesSinceProgress < COVERAGE_GENRE_OPPOSITES.length) {
      const [genreA, genreB] = COVERAGE_GENRE_OPPOSITES[row];
      const pair = this.takePairFromBuckets(buckets, consumed, genreA, genreB);
      if (pair) {
        pairs.push(pair);
        passesSinceProgress = 0;
      } else {
        passesSinceProgress++;
      }
      row = (row + 1) % COVERAGE_GENRE_OPPOSITES.length;
    }

    // Top up with random pairs from whatever's left if coverage ran dry.
    // Better an extra pair than a short batch the client has to refill.
    const remaining = candidates.filter(c => !consumed.has(c.id));
    while (pairs.length < count && remaining.length >= 2) {
      const [a, b] = pickTwoDistinct(remaining);
      consumed.add(a.id);
      consumed.add(b.id);
      pairs.push({ a: toCard(a), b: toCard(b) });
      // Filter in place — easier than re-running pickTwoDistinct against the
      // mutable set, and the list is small enough that O(n) per step is fine.
      const idxA = remaining.findIndex(r => r.id === a.id);
      if (idxA >= 0) remaining.splice(idxA, 1);
      const idxB = remaining.findIndex(r => r.id === b.id);
      if (idxB >= 0) remaining.splice(idxB, 1);
    }

    return pairs;
  }

  private takePairFromBuckets(
    buckets: Map<number, TmdbPopularItem[]>,
    consumed: Set<number>,
    genreA: number,
    genreB: number,
  ): SurveyPair | null {
    const a = takeFirstUnconsumed(buckets.get(genreA), consumed);
    const b = takeFirstUnconsumed(buckets.get(genreB), consumed);
    if (!a || !b) return null;
    consumed.add(a.id);
    consumed.add(b.id);
    return { a: toCard(a), b: toCard(b) };
  }

  /**
   * Gap-fill strategy: read the user's current taste vector, find the
   * genres with the lowest absolute score (highest uncertainty), and pair
   * candidates from those buckets. Pairs are *within* the gap set so each
   * tap actively resolves a near-zero score rather than padding a
   * already-confident genre.
   *
   * Falls back to coverage pairs when the user has too few gap genres to
   * fill the batch — e.g. an extremely warm user whose vector has signal
   * everywhere will get coverage-style pairs instead of nothing.
   */
  private async buildGapFillPairs(
    userId: number,
    candidates: TmdbPopularItem[],
    count: number,
  ): Promise<SurveyPair[]> {
    const vector = await tasteVectorService.computeUserTasteVector(userId);
    const gapGenres = findGapGenres(vector.genreScores, COVERAGE_GENRE_OPPOSITES.flat());

    if (gapGenres.length < 2) {
      // Not enough gaps to do meaningful gap-fill — coverage is a fine fallback.
      return this.buildCoveragePairs(candidates, count);
    }

    const buckets = bucketByPrimaryGenre(candidates);
    const consumed = new Set<number>();
    const pairs: SurveyPair[] = [];

    // Walk gap-genre pairs round-robin; each step takes one candidate from
    // two distinct gap buckets so every pair lights up two uncertain genres
    // at once.
    let i = 0;
    let stalled = 0;
    while (pairs.length < count && stalled < gapGenres.length) {
      const genreA = gapGenres[i % gapGenres.length];
      const genreB = gapGenres[(i + 1) % gapGenres.length];
      const pair = this.takePairFromBuckets(buckets, consumed, genreA, genreB);
      if (pair) {
        pairs.push(pair);
        stalled = 0;
      } else {
        stalled++;
      }
      i += 1;
    }

    // Top up with coverage if gap pool ran dry — same rationale as above.
    if (pairs.length < count) {
      const remaining = candidates.filter(c => !consumed.has(c.id));
      const filler = this.buildCoveragePairs(remaining, count - pairs.length);
      pairs.push(...filler);
    }

    return pairs;
  }

  // ===== Write paths =====

  async recordResponse(
    userId: number,
    pickedTmdbId: number,
    droppedTmdbId: number,
    mediaType: MediaType,
  ): Promise<void> {
    if (pickedTmdbId === droppedTmdbId) {
      throw new Error('pickedTmdbId and droppedTmdbId must differ');
    }

    const signals = this.buildResponseSignals(pickedTmdbId, droppedTmdbId, mediaType);
    await tasteSignalService.writeBatch(userId, signals);
  }

  /**
   * Batched variant: one DB round-trip + one cache invalidation regardless
   * of how many cards the user just swiped. iOS sends the whole onboarding
   * session in one POST.
   */
  async recordResponseBatch(
    userId: number,
    responses: Array<{ pickedTmdbId: number; droppedTmdbId: number; mediaType: MediaType }>,
  ): Promise<number> {
    if (responses.length === 0) return 0;

    const signals: TasteSignal[] = [];
    for (const r of responses) {
      if (r.pickedTmdbId === r.droppedTmdbId) {
        throw new Error('pickedTmdbId and droppedTmdbId must differ');
      }
      signals.push(...this.buildResponseSignals(r.pickedTmdbId, r.droppedTmdbId, r.mediaType));
    }

    await tasteSignalService.writeBatch(userId, signals);
    return responses.length;
  }

  private buildResponseSignals(
    pickedTmdbId: number,
    droppedTmdbId: number,
    mediaType: MediaType,
  ): TasteSignal[] {
    const occurredAt = new Date().toISOString();
    return [
      {
        tmdbId: pickedTmdbId,
        mediaType,
        kind: 'this_or_that_pick',
        source: 'survey',
        weight: IMPLICIT_WEIGHTS.this_or_that_pick,
        occurredAt,
      },
      {
        tmdbId: droppedTmdbId,
        mediaType,
        kind: 'this_or_that_drop',
        source: 'survey',
        weight: IMPLICIT_WEIGHTS.this_or_that_drop,
        occurredAt,
      },
    ];
  }

  async getStatus(userId: number): Promise<{ lastPairSeenAt: string | null }> {
    const result = await pool.query<{ last_pair_seen_at: Date | null }>(
      'SELECT last_pair_seen_at FROM taste_survey_state WHERE user_id = $1',
      [userId],
    );
    const lastSeen = result.rows[0]?.last_pair_seen_at;
    return {
      lastPairSeenAt: lastSeen ? new Date(lastSeen).toISOString() : null,
    };
  }

  // ===== Pool fetch =====

  private async fetchPopularPool(apiKey: string): Promise<TmdbPopularItem[]> {
    if (this.cachedPool && Date.now() - this.cachedPool.fetchedAt < POOL_TTL_MS) {
      return this.cachedPool.items;
    }
    const responses = await Promise.allSettled(
      Array.from({ length: POPULAR_POOL_PAGES }, (_, i) =>
        tmdbGet<{ results: TmdbPopularItem[] }>(`/movie/popular`,
          { params: { api_key: apiKey, language: 'en-US', page: i + 1 }, timeout: 5000 },
        ),
      ),
    );

    const merged: TmdbPopularItem[] = [];
    const seen = new Set<number>();
    for (const r of responses) {
      if (r.status !== 'fulfilled') {
        logger.warn('TMDB popular page fetch failed:', (r.reason as Error)?.message);
        continue;
      }
      // Defensive against mocked / partial responses where r.value or
      // r.value.data may be missing — single missing page shouldn't crash
      // the whole pool build.
      const items = r.value?.data?.results;
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (seen.has(item.id)) continue;
        if (item.adult) continue;
        if ((item.vote_count ?? 0) < MIN_VOTE_COUNT) continue;
        if (!item.poster_path) continue;
        seen.add(item.id);
        merged.push(item);
      }
    }
    if (merged.length > 0) {
      this.cachedPool = { items: merged, fetchedAt: Date.now() };
    }
    return merged;
  }

  private async fetchSignaledTmdbIds(userId: number): Promise<Set<number>> {
    const result = await pool.query<{ tmdb_id: number }>(
      `SELECT DISTINCT tmdb_id FROM taste_signals
       WHERE user_id = $1 AND media_type = 'movie'`,
      [userId],
    );
    return new Set(result.rows.map(r => r.tmdb_id));
  }

  private async touchLastSeen(userId: number): Promise<void> {
    await pool.query(
      `INSERT INTO taste_survey_state (user_id, week_start, last_pair_seen_at)
       VALUES ($1, CURRENT_DATE, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id) DO UPDATE
         SET last_pair_seen_at = CURRENT_TIMESTAMP`,
      [userId],
    );
  }
}

function toCard(item: TmdbPopularItem): SurveyCard {
  return {
    tmdbId: item.id,
    title: item.title,
    posterPath: item.poster_path,
    releaseDate: item.release_date || null,
    overview: item.overview,
    popularity: item.popularity,
    genreIds: item.genre_ids ?? [],
  };
}

function pickTwoDistinct<T>(items: T[]): [T, T] {
  const i = Math.floor(Math.random() * items.length);
  const a = items[i];
  let j = Math.floor(Math.random() * (items.length - 1));
  if (j >= i) j++;
  const b = items[j];
  return [a, b];
}

/**
 * Bucket the pool by *primary* (first) genre. We intentionally don't
 * multi-bucket on every genre_id because a Sci-Fi/Action film would land in
 * both buckets and the coverage pairing would feel less distinct.
 */
function bucketByPrimaryGenre(candidates: TmdbPopularItem[]): Map<number, TmdbPopularItem[]> {
  const map = new Map<number, TmdbPopularItem[]>();
  for (const item of candidates) {
    const primary = item.genre_ids?.[0];
    if (primary === undefined) continue;
    const bucket = map.get(primary);
    if (bucket) bucket.push(item);
    else map.set(primary, [item]);
  }
  return map;
}

function takeFirstUnconsumed(
  bucket: TmdbPopularItem[] | undefined,
  consumed: Set<number>,
): TmdbPopularItem | null {
  if (!bucket) return null;
  for (const item of bucket) {
    if (!consumed.has(item.id)) return item;
  }
  return null;
}

/**
 * Identify genre IDs where the user's vector has the least signal. "Gap"
 * means score close to zero — both untouched genres (no signals) and genres
 * with equal positive and negative pull. Restricted to `candidateGenreIds`
 * so we don't return ids we can't actually sample from.
 *
 * Returned in ascending order of |score| so the most uncertain genres come
 * first.
 */
function findGapGenres(
  genreScores: Map<number, number>,
  candidateGenreIds: number[],
): number[] {
  const scored: { id: number; absScore: number }[] = [];
  for (const id of new Set(candidateGenreIds)) {
    const score = genreScores.get(id) ?? 0;
    scored.push({ id, absScore: Math.abs(score) });
  }
  scored.sort((a, b) => a.absScore - b.absScore);
  return scored.map(s => s.id);
}

export default new TasteSurveyService();
