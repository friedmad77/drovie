import type { Pool } from 'pg';
import { pool as defaultPool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import pushNotificationService from './pushNotificationService';
import { plexMismatchJoinSql, toPlexMismatch, PlexMismatch } from './plexMismatch';

const logger = createServiceLogger('PlexMismatchSweep');

const INTERVAL_MS = 5 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 60 * 1000;

/**
 * Claims every not-yet-notified mismatched request in ONE guarded UPDATE, so
 * two overlapping sweeps (or one after a restart) can never both claim a row:
 * the second UPDATE re-checks `plex_mismatch_notified_at IS NULL` against the
 * row the first one already stamped. Stamped before sending, so a failed send
 * is not retried: one alert per request, by design.
 */
const CLAIM_SQL = `
  UPDATE requests r
     SET plex_mismatch_notified_at = NOW()
    FROM (
      SELECT r2.id, pmm.mismatch_title, pmm.mismatch_year, pmm.mismatch_tmdb_id
        FROM requests r2
        ${plexMismatchJoinSql('r2', 'pmm')}
       WHERE r2.plex_mismatch_notified_at IS NULL
         AND pmm.mismatch_title IS NOT NULL
    ) m
   WHERE r.id = m.id
     AND r.plex_mismatch_notified_at IS NULL
  RETURNING r.id, r.title, r.tmdb_id, m.mismatch_title, m.mismatch_year, m.mismatch_tmdb_id
`;

let timer: NodeJS.Timeout | null = null;
let firstRun: NodeJS.Timeout | null = null;
let running = false;

async function runOnce(pool: Pool = defaultPool as unknown as Pool): Promise<number> {
  const { rows } = await pool.query(CLAIM_SQL);
  for (const row of rows) {
    try {
      await pushNotificationService.sendAdminPlexMismatchNotification({
        requestId: String(row.id),
        requestTitle: row.title,
        requestTmdbId: row.tmdb_id,
        match: toPlexMismatch(row) as PlexMismatch,
      });
    } catch (error) {
      logger.error(`Failed to send Plex mismatch alert for request ${row.id}:`, error);
    }
  }
  if (rows.length > 0) logger.info(`Plex mismatch alerts sent for ${rows.length} request(s)`);
  return rows.length;
}

/** One tick of the timer; skips if the previous tick is still running. */
async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await runOnce();
  } catch (error) {
    logger.error('Plex mismatch sweep failed:', error);
  } finally {
    running = false;
  }
}

export const plexMismatchSweep = {
  runOnce,
  /** Every 5 minutes, first run a minute after boot. Never awaited at boot. */
  start(): void {
    if (timer || firstRun) return;
    firstRun = setTimeout(() => {
      firstRun = null;
      void tick();
      timer = setInterval(() => void tick(), INTERVAL_MS);
    }, FIRST_RUN_DELAY_MS);
  },
  stop(): void {
    if (firstRun) clearTimeout(firstRun);
    if (timer) clearInterval(timer);
    firstRun = null;
    timer = null;
  },
};
