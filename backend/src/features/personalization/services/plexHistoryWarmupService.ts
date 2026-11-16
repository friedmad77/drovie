// One-shot per-user PMS view-history warm-up (PlexDrop Phase 3).
//
// The migration backfills `requested` / `request_cancelled` signals from the
// local `requests` table, but Plex view state lives on each user's PMS and
// requires their token. So the first time a user touches any /api/taste/*
// endpoint, we kick off this service to fan out `watched` / `abandoned`
// implicit signals from their PMS history.
//
// Marked one-shot via `user_taste_preferences.watch_history_warmed_at`.
// Concurrent calls are de-duped via an in-process inflight set.
//
// PLX-342: the one-shot left everything watched after the first warm-up
// invisible to personalization. `refresh` re-runs the same scan without the
// stamp, plus anything viewed on the server in the last few days, and is
// called nightly by plexWatchHistoryRefreshJob. Live scrobbles arrive
// through plexScrobbleSignalService.

import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import plexSearchService from '../../plex/services/plexSearchService';
import { deriveSignal, DerivedSignal } from './plexWatchSignal';

const logger = createServiceLogger('Personalization-Warmup');

// Bound the per-user fan-out: the most-recently-synced N movies from the
// user's library. Avoids unbounded N×HTTP-calls on huge libraries; tradeoff
// is older watch state isn't backfilled. Tunable via env if needed later.
const WARMUP_MOVIE_LIMIT = 200;
// 5 simultaneous /library/metadata fetches keeps the PMS happy and bounds
// total wall-clock to (limit/concurrency) × per-call latency.
const WARMUP_FETCH_CONCURRENCY = 5;
// Nightly refresh also scans titles viewed by anyone on the server this
// recently (`plex_movies.last_viewed_at`, set by the scrobble webhook), so a
// long-synced film watched yesterday is not missed by the synced_at cap.
export const REFRESH_RECENT_VIEW_DAYS = 7;

interface PlexMovieRow {
  tmdb_id: number;
  plex_rating_key: string;
}

class PlexHistoryWarmupService {
  // Process-local guard so multiple signal writes within the same window
  // don't kick off concurrent warm-up jobs for the same user.
  private inflight = new Set<number>();

  /**
   * Warm a user once. Returns immediately if already warmed or in flight.
   * Caller does not await this (it's fire-and-forget from tasteSignalService).
   */
  async warm(userId: number): Promise<void> {
    if (this.inflight.has(userId)) return;

    const alreadyWarmed = await this.isWarmed(userId);
    if (alreadyWarmed) return;

    this.inflight.add(userId);
    try {
      await this.runWarmup(userId);
    } finally {
      this.inflight.delete(userId);
    }
  }

  /**
   * Nightly re-scan (PLX-342). Ignores the one-shot stamp, never sets it,
   * and on a repeat watch moves the signal's occurred_at forward. Returns
   * the number of signals written or refreshed.
   */
  async refresh(userId: number): Promise<number> {
    if (this.inflight.has(userId)) return 0;
    this.inflight.add(userId);
    try {
      const plexToken = await this.getUserPlexToken(userId);
      if (!plexToken) return 0;
      const movies = await this.getCandidateMovies({ includeRecentlyViewed: true });
      if (movies.length === 0) return 0;
      const signals = await this.fetchAndDeriveSignals(movies, plexToken);
      if (signals.length === 0) return 0;
      return await this.insertSignals(userId, signals, { refreshOccurredAt: true });
    } finally {
      this.inflight.delete(userId);
    }
  }

  private async isWarmed(userId: number): Promise<boolean> {
    const result = await pool.query(
      'SELECT watch_history_warmed_at FROM user_taste_preferences WHERE user_id = $1',
      [userId]
    );
    return result.rows[0]?.watch_history_warmed_at != null;
  }

  /**
   * Pulls the user's PMS view state for the most-recently-synced
   * WARMUP_MOVIE_LIMIT movies and inserts `watched` / `abandoned` signals.
   *
   * Implementation notes:
   * - Source is `plex_movies` (local sync table) — has both tmdb_id and
   *   plex_rating_key, so we don't need to round-trip TMDB to map titles.
   * - Per-key fetch via `plexSearchService.getUserMovieWatchStatus`, which
   *   already has caching, retries, and a circuit breaker.
   * - Concurrency-limited fan-out (WARMUP_FETCH_CONCURRENCY) so we don't
   *   hammer the PMS or hold the inflight slot for too long.
   * - Inserts use ON CONFLICT DO NOTHING so they're idempotent with the
   *   migration-time `requests` backfill.
   * - Direct pool.query (not tasteSignalService.writeBatch) so we avoid
   *   re-triggering maybeWarmWatchHistory while we're inside a warmup.
   */
  private async runWarmup(userId: number): Promise<void> {
    logger.info(`PMS warm-up start for user ${userId}`);

    const plexToken = await this.getUserPlexToken(userId);
    if (!plexToken) {
      // No token = no way to query their PMS. Stamp anyway so we don't loop;
      // when the user re-auths via Plex PIN the token will land but a manual
      // re-warm is out of scope.
      logger.info(`User ${userId} has no Plex token; stamping warmed_at and skipping`);
      await this.stampWarmedAt(userId);
      return;
    }

    const movies = await this.getCandidateMovies();
    if (movies.length === 0) {
      logger.info(`No plex_movies rows to scan; stamping warmed_at`);
      await this.stampWarmedAt(userId);
      return;
    }

    const signals = await this.fetchAndDeriveSignals(movies, plexToken);
    if (signals.length > 0) {
      await this.insertSignals(userId, signals);
    }
    await this.stampWarmedAt(userId);

    logger.info(`PMS warm-up complete for user ${userId}: scanned ${movies.length}, wrote ${signals.length} signals`);
  }

  private async getUserPlexToken(userId: number): Promise<string | null> {
    const result = await pool.query(
      'SELECT plex_token FROM users WHERE id = $1',
      [userId]
    );
    return result.rows[0]?.plex_token ?? null;
  }

  private async getCandidateMovies(
    { includeRecentlyViewed = false }: { includeRecentlyViewed?: boolean } = {},
  ): Promise<PlexMovieRow[]> {
    const recent = includeRecentlyViewed
      ? `UNION
         SELECT tmdb_id, plex_rating_key
         FROM plex_movies
         WHERE tmdb_id IS NOT NULL
           AND plex_rating_key IS NOT NULL
           AND is_active = true
           AND last_viewed_at > NOW() - make_interval(days => $2)`
      : '';
    const result = await pool.query(
      `(SELECT tmdb_id, plex_rating_key
        FROM plex_movies
        WHERE tmdb_id IS NOT NULL
          AND plex_rating_key IS NOT NULL
          AND is_active = true
        ORDER BY synced_at DESC
        LIMIT $1)
       ${recent}`,
      includeRecentlyViewed ? [WARMUP_MOVIE_LIMIT, REFRESH_RECENT_VIEW_DAYS] : [WARMUP_MOVIE_LIMIT]
    );
    return result.rows as PlexMovieRow[];
  }

  /**
   * Fan out per-key watch-status fetches with bounded concurrency. Returns
   * only the items that produced a `watched` or `abandoned` signal.
   */
  private async fetchAndDeriveSignals(
    movies: PlexMovieRow[],
    plexToken: string,
  ): Promise<DerivedSignal[]> {
    const queue = [...movies];
    const out: DerivedSignal[] = [];

    const worker = async () => {
      while (queue.length > 0) {
        const movie = queue.shift();
        if (!movie) break;
        try {
          const status = await plexSearchService.getUserMovieWatchStatus(
            movie.plex_rating_key,
            plexToken,
          );
          const signal = deriveSignal(movie.tmdb_id, status);
          if (signal) out.push(signal);
        } catch (err) {
          // Per-item failure shouldn't kill the warm-up — log and continue.
          logger.warn(`Watch-status fetch failed for rating key ${movie.plex_rating_key}:`, err);
        }
      }
    };

    const workers = Array.from(
      { length: Math.min(WARMUP_FETCH_CONCURRENCY, movies.length) },
      () => worker(),
    );
    await Promise.all(workers);
    return out;
  }

  private async insertSignals(
    userId: number,
    signals: DerivedSignal[],
    { refreshOccurredAt = false }: { refreshOccurredAt?: boolean } = {},
  ): Promise<number> {
    // Single multi-row INSERT mirrors tasteSignalService.writeBatch but uses
    // ON CONFLICT DO NOTHING (warmup is opportunistic — never overwrite a
    // signal the user has already provided explicitly).
    const valueClauses: string[] = [];
    const params: unknown[] = [userId];
    let p = 2;
    for (const s of signals) {
      valueClauses.push(
        `($1, $${p}, 'movie', $${p + 1}, 'implicit', $${p + 2}, $${p + 3})`,
      );
      params.push(s.tmdbId, s.kind, s.weight, s.occurredAt);
      p += 4;
    }

    // A refresh moves a rewatch's occurred_at forward (never back), so
    // recency-ordered readers like the rate queue see it as recent. The
    // conflict target is the primary key; weight and kind stay as they were.
    const onConflict = refreshOccurredAt
      ? `ON CONFLICT (user_id, tmdb_id, media_type, kind, source) DO UPDATE
           SET occurred_at = GREATEST(taste_signals.occurred_at, EXCLUDED.occurred_at)
           WHERE EXCLUDED.occurred_at > taste_signals.occurred_at`
      : 'ON CONFLICT DO NOTHING';
    const result = await pool.query(
      `INSERT INTO taste_signals
         (user_id, tmdb_id, media_type, kind, source, weight, occurred_at)
       VALUES ${valueClauses.join(', ')}
       ${onConflict}`,
      params,
    );
    return result.rowCount ?? 0;
  }

  private async stampWarmedAt(userId: number): Promise<void> {
    await pool.query(
      `INSERT INTO user_taste_preferences (user_id, watch_history_warmed_at)
       VALUES ($1, NOW())
       ON CONFLICT (user_id) DO UPDATE
         SET watch_history_warmed_at = NOW(),
             updated_at = NOW()
       WHERE user_taste_preferences.watch_history_warmed_at IS NULL`,
      [userId],
    );
  }
}

export default new PlexHistoryWarmupService();
