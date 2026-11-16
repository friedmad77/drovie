// Nightly Plex watch-history re-scan (PLX-342).
//
// The history warm-up runs once per user, so without this nothing watched
// after it ever became a taste signal (prod, Nov 2026: newest `watched`
// signals were from April). Once a day, for every user with a Plex token
// whose one-shot warm-up has already run, re-scan movies and TV. Users who
// were never warmed are left to the warm-up, which fires on their first
// taste action. The scrobble webhook covers the same ground live; this is
// the catch-all for scrobbles it couldn't attribute or never received.
//
// Users run one at a time, each with the warm-up's bounded PMS fan-out, so
// the job is a slow trickle of PMS calls rather than a burst.

import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import plexHistoryWarmupService from './plexHistoryWarmupService';
import plexTvHistoryWarmupService from './plexTvHistoryWarmupService';

const logger = createServiceLogger('Personalization-WatchRefresh');

export const WATCH_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
// Well after boot, so a deploy never adds PMS load to startup.
export const WATCH_REFRESH_FIRST_DELAY_MS = 15 * 60 * 1000;

class PlexWatchHistoryRefreshJob {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  start(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      void this.runNow();
      this.timer = setInterval(() => void this.runNow(), WATCH_REFRESH_INTERVAL_MS);
      this.timer.unref?.();
    }, WATCH_REFRESH_FIRST_DELAY_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** One pass over every eligible user. Overlapping calls are dropped. */
  async runNow(): Promise<{ users: number; signals: number }> {
    if (this.running) return { users: 0, signals: 0 };
    this.running = true;
    let signals = 0;
    let users = 0;
    try {
      const result = await pool.query(
        `SELECT u.id,
                p.watch_history_warmed_at IS NOT NULL AS movies_warmed,
                p.tv_watch_history_warmed_at IS NOT NULL AS tv_warmed
         FROM users u
         JOIN user_taste_preferences p ON p.user_id = u.id
         WHERE u.plex_token IS NOT NULL
           AND (p.watch_history_warmed_at IS NOT NULL OR p.tv_watch_history_warmed_at IS NOT NULL)
         ORDER BY u.id`,
      );
      for (const row of result.rows as { id: number; movies_warmed: boolean; tv_warmed: boolean }[]) {
        users += 1;
        try {
          if (row.movies_warmed) signals += await plexHistoryWarmupService.refresh(row.id);
          if (row.tv_warmed) signals += await plexTvHistoryWarmupService.refresh(row.id);
        } catch (err) {
          logger.warn(`Watch-history refresh failed for user ${row.id}:`, err);
        }
      }
      logger.info(`Watch-history refresh: ${users} user(s), ${signals} signal(s) written or refreshed`);
    } catch (err) {
      logger.error('Watch-history refresh failed:', err);
    } finally {
      this.running = false;
    }
    return { users, signals };
  }
}

export default new PlexWatchHistoryRefreshJob();
