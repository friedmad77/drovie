// Taste signal write/read primitives (PlexDrop Phase 3).
//
// Owns the `taste_signals` table. Routes call into here; the aggregator
// (PR #2) will too. Also fires the per-user PMS warm-up on first access.

import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import { TasteSignal, MediaType, TasteSignalKind } from '../types';
import plexHistoryWarmupService from './plexHistoryWarmupService';
import plexTvHistoryWarmupService from './plexTvHistoryWarmupService';
import movieCacheService from '../../movies/services/movieCacheService';
import { internalGet } from '../../../shared/utils/internalApi';
import tasteSummaryService from './tasteSummaryService';

const logger = createServiceLogger('Personalization-Signals');

const clampWeight = (w: number): number => Math.max(-1, Math.min(1, w));

export class TasteSignalService {
  /**
   * Hook called after every successful signal write/delete. Wired by the
   * for-you aggregator so cached recommendations are invalidated as soon
   * as a user expresses new taste — instead of waiting on the cache TTL.
   * Default no-op so unit tests don't have to wire it.
   */
  onSignalWritten: (userId: number) => void = () => {};

  /**
   * Upsert a batch of signals. Returns the count of rows actually inserted
   * (ON CONFLICT DO UPDATE refreshes occurred_at + weight on existing rows
   * but those still count as "accepted" from the caller's perspective).
   *
   * Enforces the like/dislike mutual-exclusion invariant for explicit marks:
   * writing an explicit `like` for (user, tmdb, mediaType) atomically clears
   * any explicit `dislike` for the same triple, and vice versa. Previously
   * this was the iOS client's responsibility via a fire-and-forget DELETE,
   * which raced the POST and left both rows in the DB on any failure.
   */
  async writeBatch(userId: number, signals: TasteSignal[]): Promise<number> {
    if (signals.length === 0) return 0;

    // Defense in depth: collapse duplicates sharing the conflict key
    // (tmdb_id, media_type, kind, source) — user_id is constant for the
    // batch. Postgres rejects an INSERT whose VALUES list hits the same
    // ON CONFLICT row twice, so a misbehaving client (or retry path) that
    // submits dups would otherwise crash the whole write.
    const dedupedByConflict = TasteSignalService.dedupeByConflictKey(signals);

    // Collapse in-batch like/dislike collisions before applying the cascade.
    // If a client submitted both `like` and `dislike` for the same
    // (tmdb, mediaType, explicit) in one batch — possible during a fast
    // Like → Dislike → Like toggle since the iOS outbox dedupes per
    // conflict-key, not per (tmdb, mediaType) — we keep only the later one.
    const deduped = TasteSignalService.resolveExplicitMarkCollisions(dedupedByConflict);

    // Single multi-row INSERT for batch efficiency. Each signal becomes one
    // ($n1, $n2, ...) tuple. ON CONFLICT refreshes the row so a re-tap of
    // "Like" updates occurred_at instead of leaving a stale timestamp.
    const valueClauses: string[] = [];
    const params: unknown[] = [userId];
    let paramIdx = 2;

    for (const s of deduped) {
      valueClauses.push(
        `($1, $${paramIdx}, $${paramIdx + 1}, $${paramIdx + 2}, $${paramIdx + 3}, $${paramIdx + 4}, $${paramIdx + 5})`
      );
      params.push(
        s.tmdbId,
        s.mediaType,
        s.kind,
        s.source,
        clampWeight(s.weight),
        s.occurredAt ?? new Date().toISOString()
      );
      paramIdx += 6;
    }

    // The DO UPDATE WHERE clause skips the row when neither weight nor
    // occurred_at would actually change — so re-tapping Like with the same
    // payload is a true no-op (no row written, no rowCount bump). This
    // prevents the for-you cache from being invalidated on duplicate writes.
    const insertSql = `
      INSERT INTO taste_signals
        (user_id, tmdb_id, media_type, kind, source, weight, occurred_at)
      VALUES ${valueClauses.join(', ')}
      ON CONFLICT (user_id, tmdb_id, media_type, kind, source)
      DO UPDATE SET
        weight = EXCLUDED.weight,
        occurred_at = EXCLUDED.occurred_at
      WHERE taste_signals.weight IS DISTINCT FROM EXCLUDED.weight
         OR taste_signals.occurred_at < EXCLUDED.occurred_at
    `;

    // Build the opposing-mark cascade once and run it inside the same
    // transaction as the INSERT so a single client tap is atomic from the
    // user's perspective. Implicit signals (requested, watched, …) never
    // cascade — only explicit like/dislike participate in the invariant.
    const oppositeClears = deduped
      .filter(s => s.source === 'explicit' && (s.kind === 'like' || s.kind === 'dislike'))
      .map(s => ({
        tmdbId: s.tmdbId,
        mediaType: s.mediaType,
        oppositeKind: s.kind === 'like' ? 'dislike' : 'like',
      }));

    const client = await pool.connect();
    let rowsAffected = 0;
    try {
      await client.query('BEGIN');

      if (oppositeClears.length > 0) {
        const tuples: string[] = [];
        const delParams: unknown[] = [userId];
        let dIdx = 2;
        for (const c of oppositeClears) {
          tuples.push(`($${dIdx}, $${dIdx + 1}, $${dIdx + 2})`);
          delParams.push(c.tmdbId, c.mediaType, c.oppositeKind);
          dIdx += 3;
        }
        await client.query(
          `DELETE FROM taste_signals
           WHERE user_id = $1
             AND source = 'explicit'
             AND (tmdb_id, media_type, kind) IN (${tuples.join(', ')})`,
          delParams,
        );
      }

      const result = await client.query(insertSql, params);
      rowsAffected = result.rowCount ?? 0;

      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* nothing to do */ }
      throw err;
    } finally {
      client.release();
    }

    this.maybeWarmWatchHistory(userId);
    if (rowsAffected > 0) {
      this.onSignalWritten(userId);
      // Populate tmdb_movie_details cache for new movie signals so the
      // for-you aggregator's topGenres generator has genres to score.
      // Fire-and-forget — the aggregator tolerates a cold cache (returns
      // null), so an unwarmed title just means "no topGenres this tick."
      this.warmMovieDetailsCache(deduped);
      this.maybeRegenerateTasteSummary(userId);
    }
    return rowsAffected;
  }

  /**
   * Within a single write batch, a `(tmdbId, mediaType)` cannot legally hold
   * both an explicit `like` and an explicit `dislike` — those rows would
   * violate the mutual-exclusion invariant the moment the batch landed. If
   * both are present in the input, keep only the one with the later
   * occurredAt; ties keep the later-listed entry. All non-explicit signals
   * and any signal that isn't a like/dislike pass through unchanged.
   */
  static resolveExplicitMarkCollisions(signals: TasteSignal[]): TasteSignal[] {
    const isExplicitMark = (s: TasteSignal) =>
      s.source === 'explicit' && (s.kind === 'like' || s.kind === 'dislike');

    // Group explicit marks by (tmdb, mediaType); leave everything else alone.
    const explicitByKey = new Map<string, TasteSignal>();
    const out: TasteSignal[] = [];
    const explicitSlot = new Map<string, number>();

    for (const s of signals) {
      if (!isExplicitMark(s)) {
        out.push(s);
        continue;
      }
      const key = `${s.tmdbId}|${s.mediaType}`;
      const existing = explicitByKey.get(key);
      if (existing === undefined) {
        explicitByKey.set(key, s);
        explicitSlot.set(key, out.length);
        out.push(s);
        continue;
      }
      const incomingTs = s.occurredAt ?? '';
      const existingTs = existing.occurredAt ?? '';
      if (incomingTs >= existingTs) {
        explicitByKey.set(key, s);
        out[explicitSlot.get(key)!] = s;
      }
    }
    return out;
  }

  /**
   * Collapse signals sharing (tmdbId, mediaType, kind, source) — the
   * non-user portion of the unique conflict key. The latest occurredAt
   * wins (ISO 8601 sorts lexicographically); first-appearance order is
   * otherwise preserved so debugging output stays predictable. Exposed
   * as static for unit tests.
   */
  static dedupeByConflictKey(signals: TasteSignal[]): TasteSignal[] {
    const indexByKey = new Map<string, number>();
    const out: TasteSignal[] = [];
    for (const s of signals) {
      const key = `${s.tmdbId}|${s.mediaType}|${s.kind}|${s.source}`;
      const existingIdx = indexByKey.get(key);
      if (existingIdx === undefined) {
        indexByKey.set(key, out.length);
        out.push(s);
        continue;
      }
      const existing = out[existingIdx];
      const existingTs = existing.occurredAt ?? '';
      const incomingTs = s.occurredAt ?? '';
      if (incomingTs > existingTs) {
        out[existingIdx] = s;
      }
    }
    return out;
  }

  private maybeRegenerateTasteSummary(userId: number): void {
    try {
      tasteSummaryService.scheduleBackgroundRegeneration(userId);
    } catch (err) {
      logger.warn(`Failed to schedule taste-summary regen for user ${userId}:`, err);
    }
  }

  /**
   * Warm the `tmdb_movie_details` cache for any movie tmdbId referenced by
   * the given signals that isn't cached yet. The /api/movies/:id route is
   * unauthenticated and performs the cache write as a side effect, so a
   * simple internal GET is enough — no TMDB-API-key plumbing here.
   */
  private warmMovieDetailsCache(signals: TasteSignal[]): void {
    const uniqueIds = Array.from(
      new Set(signals.filter(s => s.mediaType === 'movie').map(s => s.tmdbId)),
    );
    if (uniqueIds.length === 0) return;

    // Run in the background so the write response isn't blocked on TMDB.
    void (async () => {
      try {
        const cached = await movieCacheService.apiCacheService.getCachedResponsesBatch(
          'tmdb_movie_details',
          uniqueIds,
        );
        const cachedIds = new Set(
          Array.from(cached.keys()).map(k => parseInt(k, 10)),
        );
        const toFetch = uniqueIds.filter(id => !cachedIds.has(id));
        // Bounded concurrency to be polite to TMDB + the internal server.
        const CONCURRENCY = 4;
        for (let i = 0; i < toFetch.length; i += CONCURRENCY) {
          await Promise.allSettled(
            toFetch
              .slice(i, i + CONCURRENCY)
              .map(id => internalGet(`/api/movies/${id}`, {}, undefined)),
          );
        }
      } catch (err) {
        logger.warn('warmMovieDetailsCache failed:', err);
      }
    })();
  }

  /**
   * Remove signals for a (user, tmdbId, mediaType). When `kind` is provided,
   * only signals of that kind are removed — used when liking a title to
   * clear an opposing dislike without touching unrelated signals
   * (watchlist_add, watched, etc.). Without `kind`, the original full-clear
   * behavior is preserved.
   */
  async deleteForTitle(
    userId: number,
    tmdbId: number,
    mediaType: MediaType,
    kind?: TasteSignalKind,
  ): Promise<number> {
    const baseSql =
      `DELETE FROM taste_signals
       WHERE user_id = $1 AND tmdb_id = $2 AND media_type = $3`;
    const result = kind
      ? await pool.query(`${baseSql} AND kind = $4`, [userId, tmdbId, mediaType, kind])
      : await pool.query(baseSql, [userId, tmdbId, mediaType]);
    this.onSignalWritten(userId);
    return result.rowCount ?? 0;
  }

  /**
   * The user's explicit (user-tapped) like + dislike marks for the requested
   * media type. Used by GET /api/taste/explicit-marks so the iOS client can
   * hydrate per-title icon state on a fresh launch — without this, a returning
   * user who previously liked a movie sees an unfilled thumb on the next
   * detail-view open.
   */
  async getExplicitMarks(userId: number, mediaType: MediaType): Promise<{ likedTmdbIds: number[]; dislikedTmdbIds: number[] }> {
    const result = await pool.query<{ tmdb_id: number; kind: 'like' | 'dislike'; occurred_at: Date | string }>(
      `SELECT tmdb_id, kind, occurred_at
       FROM taste_signals
       WHERE user_id = $1
         AND media_type = $2
         AND source = 'explicit'
         AND kind IN ('like', 'dislike')`,
      [userId, mediaType],
    );

    // Detect ids that exist in BOTH `like` and `dislike` for this user —
    // legacy bad data from before the writeBatch cascade landed. Heal lazily
    // by deleting the older row from the DB and serving only the newer kind.
    // Login/refresh hits this endpoint on every launch, so users self-heal
    // without needing a migration.
    type Row = { tmdb_id: number; kind: 'like' | 'dislike'; occurred_at: Date | string };
    const byId = new Map<number, Row[]>();
    for (const row of result.rows) {
      const existing = byId.get(row.tmdb_id);
      if (existing) existing.push(row);
      else byId.set(row.tmdb_id, [row]);
    }

    const overlapDeletes: Array<{ tmdbId: number; kind: 'like' | 'dislike' }> = [];
    const winningKindById = new Map<number, 'like' | 'dislike'>();
    for (const [tmdbId, rows] of byId) {
      if (rows.length === 1) {
        winningKindById.set(tmdbId, rows[0].kind);
        continue;
      }
      // Both kinds present — pick the newer occurred_at. Tie → keep `like`
      // (matches the iOS PersonTasteState collapse: liked wins).
      const sorted = [...rows].sort((a, b) => {
        const at = new Date(a.occurred_at).getTime();
        const bt = new Date(b.occurred_at).getTime();
        if (at !== bt) return bt - at;
        return a.kind === 'like' ? -1 : 1;
      });
      const winner = sorted[0];
      const loser = sorted[1];
      winningKindById.set(tmdbId, winner.kind);
      overlapDeletes.push({ tmdbId, kind: loser.kind });
    }

    if (overlapDeletes.length > 0) {
      const tuples: string[] = [];
      const delParams: unknown[] = [userId, mediaType];
      let pIdx = 3;
      for (const d of overlapDeletes) {
        tuples.push(`($${pIdx}, $${pIdx + 1})`);
        delParams.push(d.tmdbId, d.kind);
        pIdx += 2;
      }
      try {
        await pool.query(
          `DELETE FROM taste_signals
           WHERE user_id = $1
             AND media_type = $2
             AND source = 'explicit'
             AND (tmdb_id, kind) IN (${tuples.join(', ')})`,
          delParams,
        );
      } catch (err) {
        // Healing is best-effort. If the DELETE fails, we still return the
        // deduplicated partition below so the client behaves correctly; the
        // next call will retry the heal.
        logger.warn(`getExplicitMarks heal-delete failed for user ${userId} (${mediaType}):`, err);
      }
    }

    const likedTmdbIds: number[] = [];
    const dislikedTmdbIds: number[] = [];
    for (const [tmdbId, kind] of winningKindById) {
      if (kind === 'like') likedTmdbIds.push(tmdbId);
      else dislikedTmdbIds.push(tmdbId);
    }
    return { likedTmdbIds, dislikedTmdbIds };
  }

  /**
   * Count of signals for a user — drives the `promptSurvey` flag in
   * /discover/for-you.
   */
  async countForUser(userId: number): Promise<number> {
    const result = await pool.query(
      'SELECT COUNT(*)::int AS n FROM taste_signals WHERE user_id = $1',
      [userId]
    );
    return result.rows[0]?.n ?? 0;
  }

  /**
   * Fire-and-forget PMS warm-up trigger. Called on every signal write and on
   * preferences fetch. Each warmup service short-circuits if the user has
   * already been warmed for that media type — the movies and TV passes are
   * gated independently via watch_history_warmed_at and
   * tv_watch_history_warmed_at.
   */
  private maybeWarmWatchHistory(userId: number): void {
    plexHistoryWarmupService.warm(userId).catch(err => {
      logger.warn(`PMS warm-up trigger failed for user ${userId}:`, err);
    });
    plexTvHistoryWarmupService.warm(userId).catch(err => {
      logger.warn(`PMS TV warm-up trigger failed for user ${userId}:`, err);
    });
  }
}

export default new TasteSignalService();
