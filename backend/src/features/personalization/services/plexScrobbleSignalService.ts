// Live `watched` signals from the Plex webhook (PLX-342).
//
// A `media.scrobble` event means a Plex account just finished a movie or an
// episode. Until PLX-342 it only updated the library's watch state, so
// nothing after a user's one-shot history warm-up ever reached their taste
// profile. This records the watch as an implicit `watched` signal on the
// title (the show, for an episode).
//
// Best effort by design: webhook accounts don't always map cleanly onto a
// Drovie user (for the server owner Plex can report a local account id
// rather than the plex.tv one), and the library row may not be synced yet.
// Anything that doesn't resolve is skipped; the nightly re-scan
// (plexWatchHistoryRefreshJob) picks it up from the user's own PMS state.

import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import { IMPLICIT_WEIGHTS } from '../types';
import tasteSignalService from './tasteSignalService';

const logger = createServiceLogger('Personalization-Scrobble');

export interface PlexWebhookAccount {
  id?: number | string;
  title?: string;
}

export interface PlexWebhookMetadata {
  type?: string;
  ratingKey?: string;
  grandparentRatingKey?: string;
  lastViewedAt?: number;
}

class PlexScrobbleSignalService {
  /** Returns true when a signal was written. Never throws. */
  async record(account: PlexWebhookAccount | undefined, metadata: PlexWebhookMetadata | undefined): Promise<boolean> {
    try {
      if (!account || !metadata) return false;
      const target = await this.resolveTitle(metadata);
      if (!target) return false;
      const userId = await this.resolveUser(account);
      if (userId == null) {
        logger.debug(`Scrobble from Plex account "${account.title ?? account.id}" matches no single user; skipping`);
        return false;
      }
      const occurredAt = metadata.lastViewedAt
        ? new Date(metadata.lastViewedAt * 1000).toISOString()
        : new Date().toISOString();
      await tasteSignalService.writeBatch(userId, [{
        tmdbId: target.tmdbId,
        mediaType: target.mediaType,
        kind: 'watched',
        source: 'implicit',
        weight: IMPLICIT_WEIGHTS.watched,
        occurredAt,
      }]);
      logger.info(`Recorded watched ${target.mediaType}:${target.tmdbId} for user ${userId} from scrobble`);
      return true;
    } catch (err) {
      logger.warn('Failed to record scrobble as a taste signal:', err);
      return false;
    }
  }

  /** A movie maps by its own rating key; an episode by its show's. */
  private async resolveTitle(metadata: PlexWebhookMetadata): Promise<{ tmdbId: number; mediaType: 'movie' | 'tv' } | null> {
    if (metadata.type === 'movie' && metadata.ratingKey) {
      const r = await pool.query(
        'SELECT tmdb_id FROM plex_movies WHERE plex_rating_key = $1 AND tmdb_id IS NOT NULL LIMIT 1',
        [String(metadata.ratingKey)],
      );
      return r.rows[0] ? { tmdbId: Number(r.rows[0].tmdb_id), mediaType: 'movie' } : null;
    }
    if (metadata.type === 'episode' && metadata.grandparentRatingKey) {
      const r = await pool.query(
        'SELECT tmdb_id FROM plex_tv_shows WHERE plex_rating_key = $1 AND tmdb_id IS NOT NULL LIMIT 1',
        [String(metadata.grandparentRatingKey)],
      );
      return r.rows[0] ? { tmdbId: Number(r.rows[0].tmdb_id), mediaType: 'tv' } : null;
    }
    return null;
  }

  /**
   * The plex.tv account id first, then the account name against username
   * or display title. Ambiguous names resolve to nobody rather than to the
   * wrong person's profile.
   */
  private async resolveUser(account: PlexWebhookAccount): Promise<number | null> {
    if (account.id != null && String(account.id) !== '') {
      const byId = await pool.query('SELECT id FROM users WHERE plex_id = $1', [String(account.id)]);
      if (byId.rows.length === 1) return Number(byId.rows[0].id);
    }
    const name = account.title?.trim();
    if (!name) return null;
    const byName = await pool.query(
      'SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(title) = LOWER($1)',
      [name],
    );
    return byName.rows.length === 1 ? Number(byName.rows[0].id) : null;
  }
}

export default new PlexScrobbleSignalService();
