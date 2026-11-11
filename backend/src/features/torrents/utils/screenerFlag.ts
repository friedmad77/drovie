/**
 * Screener flag sync
 *
 * Shared helper used by every download path (single-request download, bulk
 * Put.io execute, and the Put.io add-to-request route) to keep a request's
 * `is_screener` flag in step with the chosen torrent's release title.
 *
 * Two-way: sets `is_screener = true` when the title looks like a screener and
 * clears it otherwise, so a later re-download with a higher-quality (non-
 * screener) release corrects a stale flag. A no-op when no usable title is
 * available, so a manual admin flag is preserved.
 *
 * Never throws — a DB failure here is logged and swallowed so a screener-sync
 * problem can't break the surrounding download flow.
 */
import type { Pool } from 'pg';
import { isScreenerTitle } from './screenerDetection';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Screener');

export async function syncScreenerFlag(
  pool: Pool,
  requestId: number | string,
  title?: string | null
): Promise<void> {
  if (typeof title !== 'string' || title.trim().length === 0) return;

  const isScreener = isScreenerTitle(title);
  try {
    await pool.query('UPDATE requests SET is_screener = $2 WHERE id = $1', [requestId, isScreener]);
    if (isScreener) {
      logger.info(`Auto-flagged request ${requestId} as screener from torrent title: "${title}"`);
    } else {
      logger.debug(`Cleared screener flag for request ${requestId} (non-screener torrent: "${title}")`);
    }
  } catch (error) {
    logger.error(`Failed to sync screener flag for request ${requestId}:`, error);
  }
}
