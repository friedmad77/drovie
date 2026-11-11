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

  private async getCandidateMovies(): Promise<PlexMovieRow[]> {
    const result = await pool.query(
      `SELECT tmdb_id, plex_rating_key
       FROM plex_movies
       WHERE tmdb_id IS NOT NULL
         AND plex_rating_key IS NOT NULL
         AND is_active = true
       ORDER BY synced_at DESC
       LIMIT $1`,
      [WARMUP_MOVIE_LIMIT]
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

  private async insertSignals(userId: number, signals: DerivedSignal[]): Promise<void> {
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

    await pool.query(
      `INSERT INTO taste_signals
         (user_id, tmdb_id, media_type, kind, source, weight, occurred_at)
       VALUES ${valueClauses.join(', ')}
       ON CONFLICT DO NOTHING`,
      params,
    );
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
