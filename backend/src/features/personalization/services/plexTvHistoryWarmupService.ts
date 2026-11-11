// One-shot per-user PMS TV watch-history warm-up. Parallel to
// plexHistoryWarmupService (movies-only); this service aggregates the user's
// per-episode PMS watch state into a single `watched` signal per show.
//
// Episode sampling: we check ONE episode per show (the lowest-numbered one
// by season/episode). Checking every episode would blow up into thousands
// of PMS round-trips per warmup; sampling keeps the budget in the same
// ballpark as movies (~200 calls) and catches the common case ("user tried
// the show" ≈ "user watched the pilot"). Users who only watched mid-season
// episodes without hitting the pilot are missed — rare, acceptable for a
// one-shot backfill.
//
// Marked one-shot via `user_taste_preferences.tv_watch_history_warmed_at`.
// Concurrent calls are de-duped via an in-process inflight set.

import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import plexSearchService from '../../plex/services/plexSearchService';
import { MediaType } from '../types';
import { deriveSignal, DerivedSignal } from './plexWatchSignal';

const logger = createServiceLogger('Personalization-TvWarmup');

// Match the movies budget: ~N PMS calls per warmup.
const WARMUP_TV_SHOW_LIMIT = 200;
const WARMUP_FETCH_CONCURRENCY = 5;
const MEDIA_TYPE: MediaType = 'tv';

interface TvWarmupCandidate {
  tmdb_id: number;
  show_rating_key: string;
  episode_rating_key: string;
}

class PlexTvHistoryWarmupService {
  private inflight = new Set<number>();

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
      'SELECT tv_watch_history_warmed_at FROM user_taste_preferences WHERE user_id = $1',
      [userId]
    );
    return result.rows[0]?.tv_watch_history_warmed_at != null;
  }

  private async runWarmup(userId: number): Promise<void> {
    logger.info(`PMS TV warm-up start for user ${userId}`);

    const plexToken = await this.getUserPlexToken(userId);
    if (!plexToken) {
      logger.info(`User ${userId} has no Plex token; stamping tv_warmed_at and skipping`);
      await this.stampWarmedAt(userId);
      return;
    }

    const candidates = await this.getCandidates();
    if (candidates.length === 0) {
      logger.info(`No plex_tv_shows/episodes rows to scan; stamping tv_warmed_at`);
      await this.stampWarmedAt(userId);
      return;
    }

    const signals = await this.fetchAndDeriveSignals(candidates, plexToken);
    // Drop `abandoned` for TV — 5-20% of a single-episode runtime doesn't map
    // cleanly onto a TV series, where a user may legitimately bail on one
    // episode and come back months later. Keep only positive signals.
    const positives = signals.filter(s => s.kind === 'watched');
    if (positives.length > 0) {
      await this.insertSignals(userId, positives);
    }
    await this.stampWarmedAt(userId);

    logger.info(`PMS TV warm-up complete for user ${userId}: scanned ${candidates.length}, wrote ${positives.length} signals`);
  }

  private async getUserPlexToken(userId: number): Promise<string | null> {
    const result = await pool.query(
      'SELECT plex_token FROM users WHERE id = $1',
      [userId]
    );
    return result.rows[0]?.plex_token ?? null;
  }

  /**
   * For the N most-recently-synced shows that have a TMDB id, pick ONE
   * episode each (lowest season/episode, skipping season 0 "specials").
   * A single query joins shows to their sampled episode so the per-show
   * SELECT doesn't turn into N round-trips.
   */
  private async getCandidates(): Promise<TvWarmupCandidate[]> {
    const result = await pool.query(
      `WITH candidate_shows AS (
         SELECT tmdb_id, plex_rating_key
         FROM plex_tv_shows
         WHERE tmdb_id IS NOT NULL
           AND is_active = true
         ORDER BY synced_at DESC
         LIMIT $1
       ),
       sampled_episodes AS (
         SELECT DISTINCT ON (e.show_rating_key)
                e.show_rating_key,
                e.plex_rating_key AS episode_rating_key
         FROM plex_tv_episodes e
         WHERE e.is_active = true
           AND e.season_number > 0
           AND e.show_rating_key IN (SELECT plex_rating_key FROM candidate_shows)
         ORDER BY e.show_rating_key, e.season_number, e.episode_number
       )
       SELECT cs.tmdb_id, cs.plex_rating_key AS show_rating_key, se.episode_rating_key
       FROM candidate_shows cs
       JOIN sampled_episodes se ON se.show_rating_key = cs.plex_rating_key`,
      [WARMUP_TV_SHOW_LIMIT]
    );
    return result.rows as TvWarmupCandidate[];
  }

  private async fetchAndDeriveSignals(
    candidates: TvWarmupCandidate[],
    plexToken: string,
  ): Promise<DerivedSignal[]> {
    const queue = [...candidates];
    const out: DerivedSignal[] = [];

    const worker = async () => {
      while (queue.length > 0) {
        const c = queue.shift();
        if (!c) break;
        try {
          const status = await plexSearchService.getUserEpisodeWatchStatus(
            c.episode_rating_key,
            plexToken,
          );
          // Signals are show-scoped (keyed by the show's tmdb_id), not
          // episode-scoped — so we reuse deriveSignal purely for the
          // watched/abandoned thresholding, passing in the show tmdb id.
          const signal = deriveSignal(c.tmdb_id, status);
          if (signal) out.push(signal);
        } catch (err) {
          logger.warn(`Episode watch-status fetch failed for rating key ${c.episode_rating_key}:`, err);
        }
      }
    };

    const workers = Array.from(
      { length: Math.min(WARMUP_FETCH_CONCURRENCY, candidates.length) },
      () => worker(),
    );
    await Promise.all(workers);
    return out;
  }

  private async insertSignals(userId: number, signals: DerivedSignal[]): Promise<void> {
    const valueClauses: string[] = [];
    const params: unknown[] = [userId, MEDIA_TYPE];
    let p = 3;
    for (const s of signals) {
      valueClauses.push(
        `($1, $${p}, $2, $${p + 1}, 'implicit', $${p + 2}, $${p + 3})`,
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
      `INSERT INTO user_taste_preferences (user_id, tv_watch_history_warmed_at)
       VALUES ($1, NOW())
       ON CONFLICT (user_id) DO UPDATE
         SET tv_watch_history_warmed_at = NOW(),
             updated_at = NOW()
       WHERE user_taste_preferences.tv_watch_history_warmed_at IS NULL`,
      [userId],
    );
  }
}

export default new PlexTvHistoryWarmupService();
