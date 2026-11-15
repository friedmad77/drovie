import { pool } from '../../shared/database/db';
import { sseManager } from '../../shared/services/sseManager';
import { createServiceLogger } from '../../utils/logger';
import settingsService from '../admin/services/settingsService';
import { ArrError } from './arr/arrClient';
import { episodeKey, sendEpisodesToSonarr, type SonarrDeps } from './sonarrProvider';

const logger = createServiceLogger('TvApproval');

/**
 * How new episode requests start. Same rule as movies: with put.io (or
 * nothing) they start `wanted` as before; with Sonarr they start `pending`
 * and wait for an admin, unless the requester is an admin or has auto-approve
 * for TV, in which case they go to Sonarr straight away.
 */
export interface EpisodeAdmission {
  status: 'pending' | 'wanted';
  /** Call `approveEpisodeRequests` right after the insert. */
  autoApprove: boolean;
}

export async function episodeRequestAdmission(userId: number | string): Promise<EpisodeAdmission> {
  const provider = await settingsService.getDownloadProvider('episode');
  if (provider !== 'sonarr') return { status: 'wanted', autoApprove: false };

  const { rows } = await pool.query(
    'SELECT is_admin, auto_approve_tv FROM users WHERE id = $1',
    [userId],
  );
  const user = rows[0];
  return { status: 'pending', autoApprove: user?.is_admin === true || user?.auto_approve_tv === true };
}

export type EpisodeApprovalErrorCode = 'not_found' | 'not_pending' | 'not_sonarr';

export class EpisodeApprovalError extends Error {
  constructor(public readonly code: EpisodeApprovalErrorCode, message: string) {
    super(message);
    this.name = 'EpisodeApprovalError';
  }

  get httpStatus(): number {
    return this.code === 'not_found' ? 404 : 409;
  }
}

export interface ShowApprovalResult {
  showTitle: string;
  tmdbId: number;
  requestIds: string[];
  /** Set when Sonarr refused the show; its requests stay pending. */
  error?: string;
  errorKind?: string;
  /** Seasons Sonarr monitors whole because episodes couldn't be matched one to one. */
  wholeSeasons?: number[];
}

interface PendingEpisodeRow {
  id: number;
  tmdb_id: number;
  title: string;
  status: string;
  content_type: string;
  season_number: number;
  episode_number: number;
  episode_air_date: string | null;
  episode_title: string | null;
  show_title: string | null;
}

/**
 * Approve pending episode requests: send each show's episodes to Sonarr, then
 * mark them `wanted` and owned by Sonarr. A show Sonarr refuses keeps its
 * requests `pending` and reports why, so the admin can fix the setting and
 * approve again; other shows in the same call still go through.
 */
export async function approveEpisodeRequests(
  requestIds: Array<string | number>,
  options: { source?: string } & SonarrDeps = {},
): Promise<ShowApprovalResult[]> {
  const ids = [...new Set(requestIds.map(id => Number.parseInt(String(id), 10)).filter(Number.isFinite))];
  if (ids.length === 0) throw new EpisodeApprovalError('not_found', 'No requests to approve.');

  const { rows } = await pool.query<PendingEpisodeRow>(
    // Rows from the GraphQL path have no tmdb_id of their own; the show has it.
    `SELECT r.id, COALESCE(r.tmdb_id, ts.tmdb_id) AS tmdb_id, COALESCE(r.title, '') AS title, r.status, r.content_type, r.season_number, r.episode_number,
            to_char(r.episode_air_date, 'YYYY-MM-DD') AS episode_air_date, r.episode_title, ts.show_title
       FROM requests r
       LEFT JOIN tv_shows ts ON ts.id = r.show_id
      WHERE r.id = ANY($1::int[])`,
    [ids],
  );
  const episodes = rows.filter(r => r.content_type === 'episode');
  if (episodes.length === 0) throw new EpisodeApprovalError('not_found', 'Request not found');
  const pending = episodes.filter(r => r.status === 'pending');
  if (pending.length === 0) {
    throw new EpisodeApprovalError('not_pending', 'These requests are not waiting for approval.');
  }
  if (await settingsService.getDownloadProvider('episode') !== 'sonarr') {
    throw new EpisodeApprovalError('not_sonarr', 'TV doesn\'t download with Sonarr. Set "Download with" for TV to Sonarr in Settings first.');
  }

  const byShow = new Map<number, PendingEpisodeRow[]>();
  for (const row of pending) {
    const list = byShow.get(Number(row.tmdb_id)) ?? [];
    list.push(row);
    byShow.set(Number(row.tmdb_id), list);
  }

  const results: ShowApprovalResult[] = [];
  for (const [tmdbId, showRows] of byShow) {
    const showTitle = showRows[0].show_title ?? showRows[0].title.replace(/ - S\d+E\d+$/, '');
    const result: ShowApprovalResult = { showTitle, tmdbId, requestIds: [] };
    try {
      const sent = await sendEpisodesToSonarr(
        tmdbId,
        showRows.map(r => ({
          seasonNumber: r.season_number,
          episodeNumber: r.episode_number,
          airDate: r.episode_air_date,
          title: r.episode_title,
        })),
        options,
      );
      for (const row of showRows) {
        const episodeId = sent.episodeIds.get(episodeKey(row.season_number, row.episode_number));
        // Guarded on pending so a concurrent approval or decline wins cleanly.
        const updated = await pool.query(
          `UPDATE requests
              SET status = 'wanted',
                  acquisition_provider = 'sonarr',
                  provider_item_id = $2,
                  rejection_reason = NULL
            WHERE id = $1 AND status = 'pending'
            RETURNING id`,
          [row.id, episodeId === undefined ? null : String(episodeId)],
        );
        if (updated.rows.length > 0) result.requestIds.push(String(row.id));
      }
      if (sent.wholeSeasons.length > 0) result.wholeSeasons = sent.wholeSeasons;
      logger.info(`Sent ${result.requestIds.length} episode(s) of "${showTitle}" to Sonarr (series ${sent.seriesId}${sent.alreadyInSonarr ? ', already in Sonarr' : ''})`);
      for (const requestId of result.requestIds) {
        sseManager.broadcast('request:changed', {
          changeType: 'update',
          requestId,
          contentType: 'episode',
          title: showTitle,
          status: 'wanted',
          source: options.source ?? 'Approval',
          timestamp: Date.now(),
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sonarr could not add the show.';
      logger.warn(`Sonarr refused "${showTitle}" (TMDB ${tmdbId}): ${message}`);
      result.error = message;
      if (error instanceof ArrError) result.errorKind = error.kind;
    }
    results.push(result);
  }
  return results;
}
