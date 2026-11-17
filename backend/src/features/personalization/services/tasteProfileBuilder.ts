// Presentation-ready taste breakdown for the Taste Profile page.
// Distinct from tasteVectorService (which produces a compact ranking vector)
// because it surfaces named entities (titles, people, decades) consumers
// need to render, not just weighted ids.

import axios from 'axios';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import pLimit from 'p-limit';
import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import movieCacheService from '../../movies/services/movieCacheService';
import tvShowCacheService from '../../tv-shows/services/tvShowCacheService';
import personCacheService from '../../movies/services/personCacheService';
import configHelper from '../../../shared/utils/configHelper';
import {
  MediaType,
  TasteSignalKind,
  TASTE_HALF_LIFE_DAYS,
  recencyDecay,
} from '../types';
import type { TMDBMovieCredits } from '../../movies/services/movieCacheService';

const logger = createServiceLogger('Personalization-ProfileBuilder');

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Increment this when new fields are added to StructuredTasteProfile.
 * A cached row whose schemaVersion is lower than this constant will be
 * treated as a cache miss and rebuilt immediately — no need to wait 24h.
 *
 * v6: TV credits now feed topPeople; eager credit fetch fills cache gaps.
 * v7: topPeople filtered to Acting/Directing/Production departments only.
 * v8: topPeople further narrowed to Acting/Directing only (producers excluded).
 */
export const STRUCTURED_PROFILE_SCHEMA_VERSION = 8;

const SIGNAL_RECENCY_DAYS = TASTE_HALF_LIFE_DAYS * 4;
const SIGNAL_HARD_LIMIT = 5000;
const inFlightStructuredProfileBuilds = new Map<number, Promise<StructuredTasteProfile>>();

const TOP_PEOPLE_ALLOWED_DEPARTMENTS = new Set<string>(['Acting', 'Directing']);

const TOP_GENRES_COUNT = 5;
const TOP_PEOPLE_COUNT = 8;
const RECENT_LOVES_COUNT = 10;
const TOP_SKIPS_COUNT = 5;
const TOP_LIKES_COUNT = 50;
const DECADE_TITLES_COUNT = 5;
const GENRE_TITLES_COUNT = 5;
const PERSON_TITLES_COUNT = 5;
/**
 * Maximum number of positive titles to fetch metadata for beyond the
 * recent-loves and skip candidates. Capped to avoid very large batch
 * fetches for power users with hundreds of signals.
 */
const BROAD_TITLE_RESOLUTION_LIMIT = 200;

export interface TitleReference {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  year: number | null;
  posterPath: string | null;
  genreIds: number[];
  // Signal kinds that contributed to net weight, so the LLM can weight
  // commitment ("watched") differently from intent ("like" alone).
  kinds: TasteSignalKind[];
}

export interface PersonReference {
  tmdbId: number;
  name: string;
  profilePath: string | null;
  knownForDepartment: string | null;
  score: number;
  /**
   * Number of the user's positive-signal titles that feature this person
   * (intersected via their movie/TV credits). 0 when credits are unavailable.
   */
  signalCount: number;
  /**
   * Up to 5 representative titles from the user's positive signals that
   * feature this person, sorted by signal weight desc.
   * Drawn from the broad titleRefMap pool (BROAD_TITLE_RESOLUTION_LIMIT).
   */
  titles: TitleReference[];
}

export interface GenreScore {
  genreId: number;
  genreName: string | null; // null if not resolvable from cached metadata
  score: number;
  mediaType: 'movie' | 'tv';
  /**
   * Number of distinct positive titles (from the windowed 360-day sample)
   * that contributed at least one signal to this genre.
   */
  signalCount: number;
  /**
   * Up to 5 representative titles from this genre, sorted by weight desc.
   * Drawn from the broad titleRefMap pool (BROAD_TITLE_RESOLUTION_LIMIT).
   */
  titles: TitleReference[];
}

export interface DecadeBucket {
  decade: number; // e.g. 1990, 2000, 2010, 2020
  count: number;
  /**
   * Up to 5 representative positive-signal titles from this decade,
   * sorted by weight desc then recency desc.
   * Drawn from the broad titleRefMap pool (BROAD_TITLE_RESOLUTION_LIMIT).
   */
  titles: TitleReference[];
}

export interface StructuredTasteProfile {
  /** Incremented whenever new fields are added so stale cache rows are
   * rebuilt immediately rather than waiting for the 24h TTL to expire. */
  schemaVersion: number;
  signalCount: number;
  firstSignalAt: string | null;
  lastSignalAt: string | null;
  topGenres: GenreScore[];
  topPeople: PersonReference[];
  recentLoves: TitleReference[];
  /**
   * Positive-signal titles sorted by weight desc (strongest signals first),
   * capped at 50. Distinct from recentLoves (which is sorted by recency).
   * Used for the Closing composite poster and the Recent Loves wall where
   * signal strength matters more than recency.
   */
  topLikes: TitleReference[];
  skips: TitleReference[];
  decadeHistogram: DecadeBucket[];
  // Total positive vs negative signal counts so the prose layer can talk
  // about ratio (e.g. "you're a hard grader — 30% of your taps are skips").
  positiveSignalCount: number;
  negativeSignalCount: number;
  /** Per-kind breakdown of the windowed signal sample (same 360-day / 5000-row
   * window as the rest of the aggregates). Lets the iOS Opener card show
   * "412 likes, 142 skips, 140 plays" instead of an opaque total. */
  kindCounts: Partial<Record<TasteSignalKind, number>>;
}

interface SignalRow {
  tmdb_id: number;
  media_type: MediaType;
  kind: TasteSignalKind;
  source: string;
  weight: string;
  occurred_at: Date;
}

interface TitleAccumulator {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  weight: number;
  mostRecent: Date;
  kinds: Set<TasteSignalKind>;
}

type TitleKey = Pick<TitleAccumulator, 'tmdbId' | 'mediaType'>;

interface PersonAccumulator {
  tmdbId: number;
  weight: number;
}

interface CreditFetchTelemetry {
  movieCreditsCacheHits: number;
  movieCreditsCacheMisses: number;
  movieCreditsFetched: number;
  movieCreditsFetchFailed: number;
  tvCreditsCacheHits: number;
  tvCreditsCacheMisses: number;
  tvCreditsFetched: number;
  tvCreditsFetchFailed: number;
}

const POSITIVE_KINDS = new Set<TasteSignalKind>([
  'like', 'watched', 'requested', 'watchlist_add', 'this_or_that_pick',
]);
const NEGATIVE_KINDS = new Set<TasteSignalKind>([
  'dislike', 'abandoned', 'request_cancelled', 'watchlist_remove', 'this_or_that_drop',
]);

class TasteProfileBuilder {
  async getDailyStructuredProfile(userId: number): Promise<StructuredTasteProfile> {
    const cached = await this.getCachedStructuredProfile(userId);
    if (cached) return cached;
    return this.getFreshStructuredProfile(userId);
  }

  /**
   * Rebuild from the live signals, bypassing the 1-day cache, and persist the
   * result. The taste summary regenerates from this: generating from the
   * cached row both ignored the signals that triggered the regen and stamped
   * a stale `signalCount`, which kept the regen delta permanently "due" and
   * sent a push on nearly every rating (PLX-358).
   */
  async getFreshStructuredProfile(userId: number): Promise<StructuredTasteProfile> {
    const inFlight = inFlightStructuredProfileBuilds.get(userId);
    if (inFlight) return inFlight;

    const buildPromise = (async () => {
      const profile = await this.buildStructuredProfile(userId);
      await this.persistStructuredProfile(userId, profile);
      return profile;
    })();
    inFlightStructuredProfileBuilds.set(userId, buildPromise);

    try {
      return await buildPromise;
    } finally {
      if (inFlightStructuredProfileBuilds.get(userId) === buildPromise) {
        inFlightStructuredProfileBuilds.delete(userId);
      }
    }
  }

  async buildStructuredProfile(userId: number): Promise<StructuredTasteProfile> {
    const buildStart = Date.now();
    // Unwindowed total — using the recency-filtered count would let users
    // with old backfilled signals trigger the regen delta on every write.
    const [signals, totalCount] = await Promise.all([
      this.loadSignals(userId),
      this.countAllSignals(userId),
    ]);

    const titleWeights = new Map<string, TitleAccumulator>();
    const personWeights = new Map<number, PersonAccumulator>();
    let positiveCount = 0;
    let negativeCount = 0;
    let firstSignal: Date | null = null;
    let lastSignal: Date | null = null;
    const kindCounts: Partial<Record<TasteSignalKind, number>> = {};

    const now = Date.now();
    for (const row of signals) {
      const weight = parseFloat(row.weight);
      if (!Number.isFinite(weight) || weight === 0) continue;

      kindCounts[row.kind] = (kindCounts[row.kind] ?? 0) + 1;

      if (POSITIVE_KINDS.has(row.kind)) positiveCount++;
      else if (NEGATIVE_KINDS.has(row.kind)) negativeCount++;

      if (!firstSignal || row.occurred_at < firstSignal) firstSignal = row.occurred_at;
      if (!lastSignal || row.occurred_at > lastSignal) lastSignal = row.occurred_at;

      if (row.media_type === 'person') {
        if (row.source !== 'explicit') continue; // we only surface user-tapped person signals
        const decayed = weight * recencyDecay(row.occurred_at, now);
        const existing = personWeights.get(row.tmdb_id);
        if (existing) {
          existing.weight += decayed;
        } else {
          personWeights.set(row.tmdb_id, { tmdbId: row.tmdb_id, weight: decayed });
        }
        continue;
      }

      const decayed = weight * recencyDecay(row.occurred_at, now);
      const key = `${row.media_type}:${row.tmdb_id}`;
      const existing = titleWeights.get(key);
      if (existing) {
        existing.weight += decayed;
        existing.kinds.add(row.kind);
        if (row.occurred_at > existing.mostRecent) existing.mostRecent = row.occurred_at;
      } else {
        titleWeights.set(key, {
          tmdbId: row.tmdb_id,
          mediaType: row.media_type as 'movie' | 'tv',
          weight: decayed,
          mostRecent: row.occurred_at,
          kinds: new Set([row.kind]),
        });
      }
    }

    const positiveTitles = Array.from(titleWeights.values()).filter(t => t.weight > 0);
    const negativeTitles = Array.from(titleWeights.values()).filter(t => t.weight < 0);

    const recentLoveCandidates = positiveTitles
      .slice() // don't mutate; will sort separately
      .sort((a, b) => b.mostRecent.getTime() - a.mostRecent.getTime())
      .slice(0, RECENT_LOVES_COUNT * 2); // overfetch; some may fail cache lookup
    const skipCandidates = negativeTitles
      .sort((a, b) => a.weight - b.weight)
      .slice(0, TOP_SKIPS_COUNT * 2);

    // Broad pool for per-decade/genre representative titles and topLikes:
    // positiveTitles sorted by weight desc, capped to avoid huge batches.
    const broadPositiveCandidates = positiveTitles
      .slice()
      .sort((a, b) => b.weight - a.weight)
      .slice(0, BROAD_TITLE_RESOLUTION_LIMIT);

    // Deduplicate: fetchMetadataCaches only needs each tmdbId once per media type.
    const metadataNeeds = [
      ...recentLoveCandidates,
      ...skipCandidates,
      ...broadPositiveCandidates,
    ];
    const { movieCache, tvCache } = await this.fetchMetadataCaches(metadataNeeds);

    // Resolve the full broad pool so downstream helpers (decade histogram,
    // top genres, topLikes) can draw representative titles from a real sample
    // rather than only the recent-loves window.
    const titleRefMap = this.resolveTitleReferences(
      [...recentLoveCandidates, ...skipCandidates, ...broadPositiveCandidates],
      movieCache,
      tvCache,
    );

    const enrichRef = (acc: TitleAccumulator): TitleReference | undefined => {
      const ref = titleRefMap.get(`${acc.mediaType}:${acc.tmdbId}`);
      if (!ref) return undefined;
      return { ...ref, kinds: Array.from(acc.kinds) };
    };

    const recentLoves = recentLoveCandidates
      .map(enrichRef)
      .filter((r): r is TitleReference => r !== undefined)
      .slice(0, RECENT_LOVES_COUNT);

    // topLikes: positive titles sorted by weight desc (strongest signals first).
    // Distinct from recentLoves which is sorted by recency. Drawn from the
    // broad pool so it isn't artificially limited to the recent window.
    const topLikes = broadPositiveCandidates
      .map(enrichRef)
      .filter((r): r is TitleReference => r !== undefined)
      .slice(0, TOP_LIKES_COUNT);

    const skips = skipCandidates
      .map(enrichRef)
      .filter((r): r is TitleReference => r !== undefined)
      .slice(0, TOP_SKIPS_COUNT);

    const topGenres = this.computeTopGenres(positiveTitles, movieCache, tvCache, titleRefMap);
    const { topPeople, telemetry } = await this.resolveTopPeople(
      personWeights, positiveTitles, titleRefMap,
    );
    const decadeHistogram = this.buildDecadeHistogram(positiveTitles, titleRefMap);

    logger.info('taste_profile_build', {
      userId,
      positiveTitleCount: positiveTitles.length,
      positiveMovieTitleCount: positiveTitles.filter(t => t.mediaType === 'movie').length,
      positiveTvTitleCount: positiveTitles.filter(t => t.mediaType === 'tv').length,
      ...telemetry,
      topPeopleCount: topPeople.length,
      buildDurationMs: Date.now() - buildStart,
    });

    return {
      schemaVersion: STRUCTURED_PROFILE_SCHEMA_VERSION,
      signalCount: totalCount,
      firstSignalAt: firstSignal ? firstSignal.toISOString() : null,
      lastSignalAt: lastSignal ? lastSignal.toISOString() : null,
      topGenres,
      topPeople,
      recentLoves,
      topLikes,
      skips,
      decadeHistogram,
      positiveSignalCount: positiveCount,
      negativeSignalCount: negativeCount,
      kindCounts,
    };
  }

  private async getCachedStructuredProfile(userId: number): Promise<StructuredTasteProfile | null> {
    const result = await pool.query<{ profile_json: StructuredTasteProfile }>(
      `SELECT profile_json
       FROM user_taste_profiles
       WHERE user_id = $1
         AND generated_at > NOW() - INTERVAL '1 day'`,
      [userId],
    );
    const cached = result.rows[0]?.profile_json ?? null;
    if (!cached) return null;
    // Force a rebuild when the cached row was produced by an older builder.
    // This ensures new fields added in subsequent phases are populated
    // immediately rather than waiting up to 24h for the TTL to expire.
    if (cached.schemaVersion !== STRUCTURED_PROFILE_SCHEMA_VERSION) {
      logger.debug(
        `Cache schema mismatch for user ${userId}: ` +
        `cached=${cached.schemaVersion ?? 'undefined'}, current=${STRUCTURED_PROFILE_SCHEMA_VERSION} — rebuilding`,
      );
      return null;
    }
    return cached;
  }

  private async persistStructuredProfile(
    userId: number,
    profile: StructuredTasteProfile,
  ): Promise<void> {
    await pool.query(
      `INSERT INTO user_taste_profiles (user_id, profile_json, generated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         profile_json = EXCLUDED.profile_json,
         generated_at = EXCLUDED.generated_at`,
      [userId, JSON.stringify(profile)],
    );
  }

  private async loadSignals(userId: number): Promise<SignalRow[]> {
    const result = await pool.query<SignalRow>(
      `SELECT tmdb_id, media_type, kind, source, weight, occurred_at
       FROM taste_signals
       WHERE user_id = $1
         AND occurred_at > NOW() - ($2 || ' days')::interval
       ORDER BY occurred_at DESC
       LIMIT $3`,
      [userId, SIGNAL_RECENCY_DAYS, SIGNAL_HARD_LIMIT],
    );
    return result.rows;
  }

  private async countAllSignals(userId: number): Promise<number> {
    const result = await pool.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM taste_signals WHERE user_id = $1',
      [userId],
    );
    return result.rows[0]?.n ?? 0;
  }

  /**
   * Title, year and poster for each title, read from the movie and TV caches
   * (expired entries allowed). Keyed `${mediaType}:${tmdbId}`; titles with no
   * cached metadata are absent. Used by the rate queue (PLX-337).
   */
  async resolveTitles(titles: TitleKey[]): Promise<Map<string, TitleReference>> {
    if (titles.length === 0) return new Map();
    const { movieCache, tvCache } = await this.fetchMetadataCaches(titles);
    return this.resolveTitleReferences(titles, movieCache, tvCache);
  }

  private async fetchMetadataCaches(
    titles: TitleKey[],
  ): Promise<{
    movieCache: Map<string, unknown>;
    tvCache: Map<number, { name?: string; first_air_date?: string; enriched_data?: unknown }>;
  }> {
    const movieIds = Array.from(new Set(
      titles.filter(t => t.mediaType === 'movie').map(t => t.tmdbId),
    ));
    const tvIds = Array.from(new Set(
      titles.filter(t => t.mediaType === 'tv').map(t => t.tmdbId),
    ));

    // Allow expired cache entries here. Title metadata (name, year,
    // poster_path, genres) is effectively immutable on TMDB's side, so
    // serving slightly stale enrichment is preferable to silently dropping
    // the user's loves from their own taste profile.
    const [movieCache, tvCache] = await Promise.all([
      movieIds.length > 0
        ? movieCacheService.apiCacheService.getCachedResponsesBatch(
            'tmdb_movie_details', movieIds, { allowExpired: true }
          )
        : Promise.resolve(new Map<string, unknown>()),
      tvIds.length > 0
        ? tvShowCacheService.getCachedTVShowsBatch(tvIds, { allowExpired: true })
        : Promise.resolve(new Map<number, unknown>()),
    ]);

    return {
      movieCache: movieCache as Map<string, unknown>,
      tvCache: tvCache as Map<number, { name?: string; first_air_date?: string; enriched_data?: unknown }>,
    };
  }

  // Titles without cached metadata are dropped silently — the panel
  // tolerates fewer rows better than "Untitled" placeholders.
  private resolveTitleReferences(
    titles: TitleKey[],
    movieCache: Map<string, unknown>,
    tvCache: Map<number, { name?: string; first_air_date?: string; enriched_data?: unknown }>,
  ): Map<string, TitleReference> {
    const map = new Map<string, TitleReference>();
    for (const t of titles) {
      const key = `${t.mediaType}:${t.tmdbId}`;
      if (map.has(key)) continue;
      if (t.mediaType === 'movie') {
        const payload = movieCache.get(String(t.tmdbId));
        if (!payload) continue;
        const ref = this.movieReferenceFrom(t.tmdbId, payload);
        if (ref) map.set(key, ref);
      } else {
        const entry = tvCache.get(t.tmdbId);
        if (!entry) continue;
        const ref = this.tvReferenceFrom(t.tmdbId, entry);
        if (ref) map.set(key, ref);
      }
    }
    return map;
  }

  private movieReferenceFrom(tmdbId: number, payload: unknown): TitleReference | null {
    const shaped = payload as
      | { title?: string; release_date?: string; poster_path?: string; genres?: { id: number }[];
          movieDetails?: { title?: string; release_date?: string; poster_path?: string; genres?: { id: number }[] } }
      | null;
    if (!shaped) return null;
    const details = shaped.movieDetails ?? shaped;
    const title = details.title;
    if (!title) return null;
    const year = details.release_date ? parseInt(details.release_date.slice(0, 4), 10) : null;
    return {
      tmdbId,
      mediaType: 'movie',
      title,
      year: Number.isFinite(year) ? year : null,
      posterPath: details.poster_path ?? null,
      genreIds: (details.genres ?? []).map(g => g.id),
      kinds: [],
    };
  }

  private tvReferenceFrom(
    tmdbId: number,
    entry: { name?: string; first_air_date?: string | Date; enriched_data?: unknown },
  ): TitleReference | null {
    const enriched = entry.enriched_data as
      | { name?: string; first_air_date?: string; poster_path?: string; genres?: { id: number }[] }
      | null;
    const name = entry.name ?? enriched?.name;
    if (!name) return null;
    // pg returns DATE columns as Date objects, not strings — normalize before slicing.
    const airDateRaw = entry.first_air_date ?? enriched?.first_air_date;
    const airDateStr = airDateRaw instanceof Date
      ? airDateRaw.toISOString()
      : (typeof airDateRaw === 'string' ? airDateRaw : null);
    const year = airDateStr ? parseInt(airDateStr.slice(0, 4), 10) : null;
    return {
      tmdbId,
      mediaType: 'tv',
      title: name,
      year: Number.isFinite(year) ? year : null,
      posterPath: enriched?.poster_path ?? null,
      genreIds: (enriched?.genres ?? []).map(g => g.id),
      kinds: [],
    };
  }

  // Genres are accumulated per media type because TMDB uses separate id
  // namespaces for movie vs TV (e.g. movie 28 Action vs TV 10759 Action & Adventure).
  private computeTopGenres(
    positiveTitles: TitleAccumulator[],
    movieCache: Map<string, unknown>,
    tvCache: Map<number, { enriched_data?: unknown }>,
    titleRefMap: Map<string, TitleReference>,
  ): GenreScore[] {
    if (positiveTitles.length === 0) return [];

    type GenreAcc = {
      id: number;
      name: string | null;
      score: number;
      mediaType: 'movie' | 'tv';
      /** Distinct tmdbIds of positive titles that contributed to this genre.
       * signalCount = contributingTmdbIds.size after the accumulation loop. */
      contributingTmdbIds: Set<number>;
      /** TitleAccumulators ordered by the loop — sorted by weight after. */
      titleCandidates: TitleAccumulator[];
    };
    const genreAcc = new Map<string, GenreAcc>();

    const accumulate = (
      t: TitleAccumulator,
      mediaType: 'movie' | 'tv',
      genres: { id: number; name?: string }[],
    ) => {
      for (const g of genres) {
        const key = `${mediaType}:${g.id}`;
        const existing = genreAcc.get(key);
        const inRefMap = titleRefMap.has(`${mediaType}:${t.tmdbId}`);
        if (existing) {
          existing.score += t.weight;
          if (g.name && !existing.name) existing.name = g.name;
          existing.contributingTmdbIds.add(t.tmdbId);
          if (inRefMap) existing.titleCandidates.push(t);
        } else {
          genreAcc.set(key, {
            id: g.id,
            name: g.name ?? null,
            score: t.weight,
            mediaType,
            contributingTmdbIds: new Set([t.tmdbId]),
            titleCandidates: inRefMap ? [t] : [],
          });
        }
      }
    };

    for (const t of positiveTitles) {
      if (t.mediaType === 'movie') {
        const payload = movieCache.get(String(t.tmdbId));
        if (!payload) continue;
        const shaped = payload as { genres?: { id: number; name?: string }[]; movieDetails?: { genres?: { id: number; name?: string }[] } };
        const genres = shaped.genres ?? shaped.movieDetails?.genres ?? [];
        accumulate(t, 'movie', genres);
      } else {
        const entry = tvCache.get(t.tmdbId);
        if (!entry) continue;
        const enriched = entry.enriched_data as { genres?: { id: number; name?: string }[] } | null;
        const genres = enriched?.genres ?? [];
        accumulate(t, 'tv', genres);
      }
    }

    return Array.from(genreAcc.values())
      .filter(g => g.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, TOP_GENRES_COUNT)
      .map(g => {
        // Representative titles: sort candidates by weight desc, resolve via
        // titleRefMap, skip unresolved, cap at GENRE_TITLES_COUNT.
        const titles = this.resolveTopTitles(g.titleCandidates, titleRefMap, GENRE_TITLES_COUNT);

        return {
          genreId: g.id,
          genreName: g.name,
          score: g.score,
          mediaType: g.mediaType,
          /** Count of distinct positive titles in the windowed sample that
           * contributed at least one signal to this genre. */
          signalCount: g.contributingTmdbIds.size,
          titles,
        };
      });
  }

  /**
   * Build topPeople[] by intersecting the cast/crew of liked titles, ranked by a
   * recency-weighted credit score. Person taps become modifiers (boost/exclude),
   * not the primary ranking signal.
   *
   * Algorithm:
   *  0. Eager-fetch missing credit rows from TMDB (concurrency 5 each for
   *     movie and TV, run in parallel — peak 10 total).
   *  1. Walk cached movie AND tv credits for every positive title.
   *  2. Accumulate a per-person credit score (sum of title.weight, already decayed).
   *  3. Apply person-tap modifiers: dislike → exclude, like → +0.5 boost.
   *  4. Rank by creditScore desc, slice to TOP_PEOPLE_COUNT.
   *  5. Hydrate bio from personCacheService if credit-row data is insufficient.
   */
  private async resolveTopPeople(
    personWeights: Map<number, PersonAccumulator>,
    positiveTitles: TitleAccumulator[],
    titleRefMap: Map<string, TitleReference>,
  ): Promise<{ topPeople: PersonReference[]; telemetry: CreditFetchTelemetry }> {
    const emptyTelemetry: CreditFetchTelemetry = {
      movieCreditsCacheHits: 0, movieCreditsCacheMisses: 0,
      movieCreditsFetched: 0, movieCreditsFetchFailed: 0,
      tvCreditsCacheHits: 0, tvCreditsCacheMisses: 0,
      tvCreditsFetched: 0, tvCreditsFetchFailed: 0,
    };

    if (positiveTitles.length === 0) return { topPeople: [], telemetry: emptyTelemetry };

    const movieTitleIds = positiveTitles
      .filter(t => t.mediaType === 'movie')
      .map(t => t.tmdbId);
    const tvTitleIds = positiveTitles
      .filter(t => t.mediaType === 'tv')
      .map(t => t.tmdbId);

    // Step 0 — eager-fetch missing credits in parallel batches.
    const [
      { creditsMap: creditsByMovieId, telemetry: movieTelemetry },
      { creditsMap: creditsByTvId, telemetry: tvTelemetry },
    ] = await Promise.all([
      this.eagerFetchCredits(movieTitleIds, 'movie'),
      this.eagerFetchCredits(tvTitleIds, 'tv'),
    ]);

    const telemetry: CreditFetchTelemetry = { ...movieTelemetry, ...tvTelemetry };

    // Step 1 & 2 — accumulate per-person credit score across positive titles.
    type PersonCreditAcc = {
      tmdbId: number;
      name: string;
      knownForDepartment?: string;
      profilePath?: string;
      creditScore: number;
      titleAccs: TitleAccumulator[];
    };
    const personScores = new Map<number, PersonCreditAcc>();

    const accumulateCredits = (
      title: TitleAccumulator,
      creditsMap: Map<string, TMDBMovieCredits>,
    ) => {
      const credits = creditsMap.get(String(title.tmdbId));
      if (!credits) return;

      const seenInThisTitle = new Set<number>();
      const allCredits = [...(credits.cast ?? []), ...(credits.crew ?? [])];

      for (const c of allCredits) {
        if (!c.id || seenInThisTitle.has(c.id)) continue;
        seenInThisTitle.add(c.id);

        const existing = personScores.get(c.id);
        if (existing) {
          existing.creditScore += title.weight;
          existing.titleAccs.push(title);
        } else {
          personScores.set(c.id, {
            tmdbId: c.id,
            name: c.name ?? '',
            knownForDepartment: c.known_for_department as string | undefined,
            profilePath: c.profile_path as string | undefined,
            creditScore: title.weight,
            titleAccs: [title],
          });
        }
      }
    };

    for (const title of positiveTitles) {
      if (title.mediaType === 'movie') {
        accumulateCredits(title, creditsByMovieId);
      } else {
        accumulateCredits(title, creditsByTvId);
      }
    }

    if (personScores.size === 0) return { topPeople: [], telemetry };

    // Step 3 — apply person-tap modifiers from explicit person signals.
    const LIKE_BOOST = 0.5;
    for (const [id, acc] of personScores) {
      const tapAcc = personWeights.get(id);
      if (!tapAcc) continue;
      if (tapAcc.weight < 0) {
        personScores.delete(id);
      } else {
        acc.creditScore += LIKE_BOOST;
      }
    }

    // Step 4 — rank by creditScore desc, slice to TOP_PEOPLE_COUNT.
    // Only surface above-the-line creative leads. People whose department is
    // missing or not in the allowed set are excluded conservatively.
    const ranked = Array.from(personScores.values())
      .filter(p => p.creditScore > 0)
      .filter(p => p.knownForDepartment != null && TOP_PEOPLE_ALLOWED_DEPARTMENTS.has(p.knownForDepartment))
      .sort((a, b) => b.creditScore - a.creditScore)
      .slice(0, TOP_PEOPLE_COUNT);

    if (ranked.length === 0) return { topPeople: [], telemetry };

    // Step 5 — hydrate bio.
    const out: PersonReference[] = [];
    await Promise.allSettled(
      ranked.map(async p => {
        try {
          let name = p.name;
          let profilePath: string | null = p.profilePath ?? null;
          let knownForDepartment = p.knownForDepartment ?? null;

          if (!name) {
            const person = await personCacheService.getOrFetchPerson(
              p.tmdbId, { include: ['bio'] },
            );
            if (person) {
              name = person.name;
              if (profilePath === null) profilePath = person.profile_path ?? null;
              if (!knownForDepartment) knownForDepartment = person.known_for_department ?? null;
            }
          }

          const titles = this.resolveTopTitles(p.titleAccs, titleRefMap, PERSON_TITLES_COUNT);

          out.push({
            tmdbId: p.tmdbId,
            name,
            profilePath,
            knownForDepartment,
            score: p.creditScore,
            signalCount: p.titleAccs.length,
            titles,
          });
        } catch (err) {
          logger.debug(`Failed to resolve person ${p.tmdbId}:`, err);
        }
      }),
    );

    out.sort((a, b) => b.score - a.score);
    return { topPeople: out, telemetry };
  }

  /**
   * Fetch credits for a batch of title IDs from the appropriate TMDB endpoint,
   * filling gaps in api_response_cache. Returns a merged Map of all credits
   * (cache hits + newly fetched) and telemetry counters.
   *
   * Concurrency: 5 in-flight TMDB requests at a time per media type.
   * Retry on 429: exponential backoff 500ms → 1s → 2s, then give up.
   * On 404 or other 4xx: skip silently (no retry).
   * On network error: retry once after 500ms.
   */
  private async eagerFetchCredits(
    ids: number[],
    mediaType: 'movie' | 'tv',
  ): Promise<{
    creditsMap: Map<string, TMDBMovieCredits>;
    telemetry: Pick<CreditFetchTelemetry,
      'movieCreditsCacheHits' | 'movieCreditsCacheMisses' | 'movieCreditsFetched' | 'movieCreditsFetchFailed' |
      'tvCreditsCacheHits' | 'tvCreditsCacheMisses' | 'tvCreditsFetched' | 'tvCreditsFetchFailed'>;
  }> {
    const prefix = mediaType === 'movie' ? 'movie' : 'tv';
    const telemetryKeys = {
      cacheHits: `${prefix}CreditsCacheHits` as keyof CreditFetchTelemetry,
      cacheMisses: `${prefix}CreditsCacheMisses` as keyof CreditFetchTelemetry,
      fetched: `${prefix}CreditsFetched` as keyof CreditFetchTelemetry,
      fetchFailed: `${prefix}CreditsFetchFailed` as keyof CreditFetchTelemetry,
    };
    const tel: CreditFetchTelemetry = {
      movieCreditsCacheHits: 0, movieCreditsCacheMisses: 0,
      movieCreditsFetched: 0, movieCreditsFetchFailed: 0,
      tvCreditsCacheHits: 0, tvCreditsCacheMisses: 0,
      tvCreditsFetched: 0, tvCreditsFetchFailed: 0,
    };

    if (ids.length === 0) return { creditsMap: new Map(), telemetry: tel };

    // Read what's already cached.
    const existingCache = mediaType === 'movie'
      ? await movieCacheService.getCachedTMDBMovieCreditsBatch(ids)
      : await movieCacheService.getCachedTMDBTVCreditsBatch(ids);

    const missing: number[] = [];
    for (const id of ids) {
      if (existingCache.has(String(id))) {
        tel[telemetryKeys.cacheHits]++;
      } else {
        tel[telemetryKeys.cacheMisses]++;
        missing.push(id);
      }
    }

    if (missing.length === 0) return { creditsMap: existingCache, telemetry: tel };

    // Fetch missing credits from TMDB with concurrency cap.
    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      logger.warn(`taste_profile_build: TMDB API key not configured — skipping eager ${mediaType} credit fetch for ${missing.length} titles`);
      return { creditsMap: existingCache, telemetry: tel };
    }

    const limit = pLimit(5);
    const fetched = new Map<string, TMDBMovieCredits>();
    // Credits are effectively immutable post-release on TMDB; a long TTL avoids
    // re-fetching them and skips the per-write getCacheDuration DB round-trip.
    const CREDIT_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

    await Promise.allSettled(
      missing.map(id => limit(async () => {
        const credits = await this.fetchCreditsWithRetry(id, mediaType, TMDB_API_KEY);
        if (credits) {
          tel[telemetryKeys.fetched]++;
          fetched.set(String(id), credits);
          // Write to cache asynchronously — don't block the build.
          if (mediaType === 'movie') {
            movieCacheService.cacheTMDBMovieCredits(id, credits, CREDIT_CACHE_TTL_SECONDS).catch(() => undefined);
          } else {
            movieCacheService.cacheTMDBTVCredits(id, credits, CREDIT_CACHE_TTL_SECONDS).catch(() => undefined);
          }
        } else {
          tel[telemetryKeys.fetchFailed]++;
        }
      })),
    );

    // Merge: cache hits + freshly fetched.
    const creditsMap = new Map([...existingCache, ...fetched]);
    return { creditsMap, telemetry: tel };
  }

  /**
   * Fetch credits from TMDB for a single title.
   * - Network error: retry once after 500ms.
   * - 404 or other 4xx: skip silently (return null, no retry).
   * - Other errors: log and return null.
   *
   * 429s are handled by `tmdbGet` (global limiter + backoff), so there is
   * deliberately no local rate-limit retry here — stacking the two would
   * multiply attempts (4 x 4) and make a TMDB throttle worse, not better.
   */
  private async fetchCreditsWithRetry(
    id: number,
    mediaType: 'movie' | 'tv',
    apiKey: string,
  ): Promise<TMDBMovieCredits | null> {
    const path = mediaType === 'movie'
      ? `/movie/${id}/credits`
      : `/tv/${id}/credits`;
    const attemptFetch = async (attempt: number): Promise<TMDBMovieCredits | null> => {
      try {
        const response = await tmdbGet(path, {
          params: { api_key: apiKey, language: 'en-US' },
        });
        return {
          cast: response.data.cast ?? [],
          crew: response.data.crew ?? [],
        };
      } catch (err) {
        if (!axios.isAxiosError(err)) {
          // Non-axios error (network etc.) — retry once.
          if (attempt === 0) {
            await sleep(500);
            return attemptFetch(1);
          }
          logger.debug(`eagerFetch: non-axios error for ${mediaType} ${id}:`, err);
          return null;
        }

        const status = err.response?.status;

        if (status === 429) {
          // tmdbGet already retried this with backoff and still got a 429.
          logger.debug(`eagerFetch: giving up on ${mediaType} ${id} after repeated 429s`);
          return null;
        }

        if (status != null && status >= 400 && status < 500) {
          // 4xx (other than 429): skip silently, no retry.
          return null;
        }

        // 5xx or unexpected: log and skip.
        logger.debug(`eagerFetch: HTTP ${status ?? 'unknown'} for ${mediaType} ${id}`);
        return null;
      }
    };

    return attemptFetch(0);
  }

  private resolveTopTitles(
    candidates: TitleAccumulator[],
    titleRefMap: Map<string, TitleReference>,
    cap: number,
    comparator: (a: TitleAccumulator, b: TitleAccumulator) => number = (a, b) => b.weight - a.weight,
  ): TitleReference[] {
    return [...candidates]
      .sort(comparator)
      .reduce<TitleReference[]>((acc, t) => {
        if (acc.length >= cap) return acc;
        const ref = titleRefMap.get(`${t.mediaType}:${t.tmdbId}`);
        if (ref) acc.push({ ...ref, kinds: Array.from(t.kinds) });
        return acc;
      }, []);
  }

  private buildDecadeHistogram(
    positiveTitles: TitleAccumulator[],
    titleRefMap: Map<string, TitleReference>,
  ): DecadeBucket[] {
    type DecadeAcc = { count: number; candidates: TitleAccumulator[] };
    const buckets = new Map<number, DecadeAcc>();

    for (const t of positiveTitles) {
      const ref = titleRefMap.get(`${t.mediaType}:${t.tmdbId}`);
      if (!ref?.year) continue;
      const decade = Math.floor(ref.year / 10) * 10;
      const existing = buckets.get(decade);
      if (existing) {
        existing.count++;
        existing.candidates.push(t);
      } else {
        buckets.set(decade, { count: 1, candidates: [t] });
      }
    }

    return Array.from(buckets.entries())
      .map(([decade, acc]) => {
        // Representative titles: weight desc then recency desc, resolved via
        // titleRefMap (titles outside the broad pool are silently skipped).
        const titles = this.resolveTopTitles(
          acc.candidates,
          titleRefMap,
          DECADE_TITLES_COUNT,
          (a, b) => b.weight - a.weight || b.mostRecent.getTime() - a.mostRecent.getTime(),
        );

        return { decade, count: acc.count, titles };
      })
      .sort((a, b) => a.decade - b.decade);
  }
}

export default new TasteProfileBuilder();
