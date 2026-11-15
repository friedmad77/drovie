import { pool } from '../../shared/database/db';
import { tmdbGet } from '../../shared/tmdb/tmdbClient';
import configHelper from '../../shared/utils/configHelper';
import { createServiceLogger } from '../../utils/logger';
import settingsService from '../admin/services/settingsService';
import { ArrClient, ArrError, type SonarrEpisode, type SonarrQueueItem, type SonarrSeries } from './arr/arrClient';
import type { DeletedRequestRow } from './types';

const logger = createServiceLogger('SonarrProvider');

/** Builds the client from saved settings. Replaceable in tests. */
export type SonarrClientFactory = (url: string, apiKey: string) => ArrClient;

export const defaultSonarrFactory: SonarrClientFactory = (url, apiKey) => new ArrClient('sonarr', { url, apiKey });

/** What Drovie needs to know about a show before adding it to Sonarr. */
export interface ShowInfo {
  tvdbId: number | null;
  /** TMDB thinks it's anime: Animation, originally in Japanese. */
  anime: boolean;
}

/** Resolves a show's TVDB id and anime-ness from its TMDB id. Replaceable in tests. */
export type ShowResolver = (tmdbShowId: number) => Promise<ShowInfo>;

const TMDB_ANIMATION_GENRE = 16;

/** TMDB has no anime genre; Animation plus Japanese original language is the usual stand-in. */
export function isAnimeOnTmdb(show: { genres?: Array<{ id: number }>; genre_ids?: number[]; original_language?: string | null }): boolean {
  const genreIds = show.genre_ids ?? show.genres?.map(g => g.id) ?? [];
  return show.original_language === 'ja' && genreIds.includes(TMDB_ANIMATION_GENRE);
}

export const showInfoFromTmdb: ShowResolver = async (tmdbShowId) => {
  const apiKey = await configHelper.getTmdbApiKey();
  if (!apiKey) return { tvdbId: null, anime: false };
  const response = await tmdbGet<{
    genres?: Array<{ id: number }>;
    original_language?: string | null;
    external_ids?: { tvdb_id?: number | null };
  }>(`/tv/${tmdbShowId}`, { params: { api_key: apiKey, append_to_response: 'external_ids' } });
  const id = response.data?.external_ids?.tvdb_id;
  return { tvdbId: typeof id === 'number' && id > 0 ? id : null, anime: isAnimeOnTmdb(response.data ?? {}) };
};

export interface SonarrDeps {
  factory?: SonarrClientFactory;
  resolveShow?: ShowResolver;
  /** Waits between checks for a just-added series' episode list. */
  sleep?: (ms: number) => Promise<void>;
}

export interface RequestedEpisode {
  /** TMDB numbering, as the request has it. */
  seasonNumber: number;
  episodeNumber: number;
  /** TMDB air date, "YYYY-MM-DD", when known. */
  airDate?: string | null;
  /** TMDB episode title, when known. */
  title?: string | null;
}

export interface SentToSonarr {
  seriesId: number;
  alreadyInSonarr: boolean;
  /** "season:episode" → Sonarr episode id, for each requested episode Sonarr has under that number. */
  episodeIds: Map<string, number>;
  /**
   * Seasons monitored whole because their episodes couldn't be matched one to
   * one: anime, specials, or numbering that differs between TMDB and TVDB.
   */
  wholeSeasons: number[];
}

export const episodeKey = (seasonNumber: number, episodeNumber: number) => `${seasonNumber}:${episodeNumber}`;

const DAY_MS = 24 * 60 * 60 * 1000;
const dayNumber = (date: string) => Math.round(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / DAY_MS);
const normalizeTitle = (title: string | null | undefined) =>
  (title ?? '').toLowerCase().replace(/\(\d+\)$/, '').replace(/[^a-z0-9]+/g, '');

/**
 * Find Sonarr's episode for one requested (TMDB-numbered) episode.
 *
 * Air dates come first, because they don't depend on numbering: TMDB and TVDB
 * often split anime and renumbered shows into seasons differently, but agree
 * on when an episode aired. The exact date is tried, then a day either side
 * (the two sites sometimes record a late-night premiere on different days).
 * When several episodes share the date (a double bill, a whole season dropped
 * at once), the one with the same number wins, then the one with the same
 * title. Without a date match, the same season and episode number is used,
 * except for anime and specials, where numbers can't be trusted.
 * Returns null when nothing matches safely.
 */
export function matchSonarrEpisode(
  ep: RequestedEpisode,
  episodes: SonarrEpisode[],
  anime: boolean,
): SonarrEpisode | null {
  const sameNumber = (e: SonarrEpisode) => e.seasonNumber === ep.seasonNumber && e.episodeNumber === ep.episodeNumber;

  if (ep.airDate && !Number.isNaN(dayNumber(ep.airDate))) {
    const wanted = dayNumber(ep.airDate);
    const dated = episodes.filter(e => e.airDate && !Number.isNaN(dayNumber(e.airDate)));
    for (const tolerance of [0, 1]) {
      const candidates = dated.filter(e => Math.abs(dayNumber(e.airDate!) - wanted) <= tolerance);
      if (candidates.length === 1) return candidates[0];
      if (candidates.length > 1) {
        const byNumber = candidates.find(sameNumber);
        if (byNumber) return byNumber;
        const title = normalizeTitle(ep.title);
        const byTitle = title ? candidates.filter(e => normalizeTitle(e.title) === title) : [];
        if (byTitle.length === 1) return byTitle[0];
        // Several episodes that day and nothing to tell them apart.
        break;
      }
    }
  }

  if (anime || ep.seasonNumber === 0) return null;
  return episodes.find(sameNumber) ?? null;
}

/**
 * Which of Sonarr's seasons to monitor whole when an episode can't be matched.
 * Usually the requested season number. For anime, where TMDB and TVDB split
 * seasons differently, the Sonarr season whose air dates span the requested
 * episode's date is used instead, so the fallback lands on the right episodes.
 */
export function fallbackSeason(ep: RequestedEpisode, episodes: SonarrEpisode[], anime: boolean): number {
  if (!anime || ep.seasonNumber === 0 || !ep.airDate || Number.isNaN(dayNumber(ep.airDate))) return ep.seasonNumber;
  const wanted = dayNumber(ep.airDate);
  const spans = new Map<number, { first: number; last: number }>();
  for (const e of episodes) {
    if (e.seasonNumber === 0 || !e.airDate || Number.isNaN(dayNumber(e.airDate))) continue;
    const day = dayNumber(e.airDate);
    const span = spans.get(e.seasonNumber);
    spans.set(e.seasonNumber, span ? { first: Math.min(span.first, day), last: Math.max(span.last, day) } : { first: day, last: day });
  }
  const containing = [...spans].filter(([, span]) => span.first <= wanted && wanted <= span.last).map(([season]) => season);
  return containing.length === 1 ? containing[0] : ep.seasonNumber;
}

const defaultSleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export async function sonarrClient(factory: SonarrClientFactory) {
  const config = await settingsService.getArrConfig('sonarr');
  const client = factory(config.url ?? '', config.apiKey ?? '');
  return { client, config };
}

/**
 * Sonarr fills in a new series' episodes in the background after the add, so
 * the list can be empty for a few seconds. Wait up to about 15 seconds.
 */
async function episodesOf(client: ArrClient, seriesId: number, justAdded: boolean, sleep: (ms: number) => Promise<void>): Promise<SonarrEpisode[]> {
  const attempts = justAdded ? 8 : 1;
  for (let i = 0; i < attempts; i++) {
    const episodes = await client.getEpisodes(seriesId);
    if (episodes.length > 0 || i === attempts - 1) return episodes;
    await sleep(2000);
  }
  return [];
}

/**
 * Hand requested episodes of one show to Sonarr: add the series with nothing
 * monitored (or reuse it if Sonarr already has it), monitor just the requested
 * episodes and search for them.
 *
 * Episodes are matched by air date, then by number (see `matchSonarrEpisode`).
 * A requested episode that can't be matched safely gets its whole season
 * monitored instead.
 * Throws `ArrError` with an admin-readable message.
 */
export async function sendEpisodesToSonarr(
  tmdbShowId: number,
  requested: RequestedEpisode[],
  deps: SonarrDeps = {},
): Promise<SentToSonarr> {
  const factory = deps.factory ?? defaultSonarrFactory;
  const resolveShow = deps.resolveShow ?? showInfoFromTmdb;
  const sleep = deps.sleep ?? defaultSleep;

  const { client, config } = await sonarrClient(factory);
  if (config.qualityProfileId === null || !config.rootFolder) {
    throw new ArrError('not_configured', 'Choose a quality profile and root folder for Sonarr in Settings → Download client first.');
  }

  const show = await resolveShow(tmdbShowId);
  const tvdbId = show.tvdbId;
  if (!tvdbId) {
    throw new ArrError('not_found', `TMDB has no TVDB id for this show (TMDB ${tmdbShowId}), so Sonarr can't add it.`);
  }

  let series: SonarrSeries | null = await client.findSeriesByTvdbId(tvdbId);
  const alreadyInSonarr = series !== null;
  if (series && !series.monitored) {
    // Monitored episodes of an unmonitored series are never searched.
    series = await client.updateSeries({ ...series, monitored: true });
  }
  if (!series) {
    const lookup = await client.lookupSeriesByTvdbId(tvdbId);
    const anime = config.anime.enabled && (show.anime || hasAnimeGenre(lookup));
    series = await client.addSeries(lookup, {
      qualityProfileId: anime ? config.anime.qualityProfileId ?? config.qualityProfileId : config.qualityProfileId,
      rootFolderPath: anime ? config.anime.rootFolder ?? config.rootFolder : config.rootFolder,
      seriesType: anime ? 'anime' : config.seriesType,
      seasonFolder: config.seasonFolder,
      tags: config.tags,
    });
    if (anime) logger.info(`Adding "${lookup.title}" to Sonarr as anime`);
  }
  const seriesId = series?.id;
  if (typeof seriesId !== 'number') {
    throw new ArrError('bad_response', 'Sonarr accepted the series but did not return its id.');
  }

  const episodes = await episodesOf(client, seriesId, !alreadyInSonarr, sleep);
  const anime = (series.seriesType ?? config.seriesType) === 'anime';

  const episodeIds = new Map<string, number>();
  const wholeSeasons = new Set<number>();
  for (const ep of requested) {
    const match = matchSonarrEpisode(ep, episodes, anime);
    if (match) episodeIds.set(episodeKey(ep.seasonNumber, ep.episodeNumber), match.id);
    else wholeSeasons.add(fallbackSeason(ep, episodes, anime));
  }

  const toMonitor = new Set<number>(episodeIds.values());
  for (const e of episodes) {
    if (wholeSeasons.has(e.seasonNumber)) toMonitor.add(e.id);
  }
  if (toMonitor.size === 0) {
    throw new ArrError('not_found', `Sonarr has no episodes for the requested seasons of "${series.title}" yet.`);
  }

  const monitorIds = [...toMonitor];
  await client.setEpisodesMonitored(monitorIds, true);
  const missing = monitorIds.filter(id => !episodes.find(e => e.id === id)?.hasFile);
  await client.searchEpisodes(missing);

  if (wholeSeasons.size > 0) {
    logger.info(`Monitored whole season(s) ${[...wholeSeasons].join(', ')} of "${series.title}" in Sonarr (no safe match by air date or number)`);
  }
  return { seriesId, alreadyInSonarr, episodeIds, wholeSeasons: [...wholeSeasons].sort((a, b) => a - b) };
}

/** TVDB tags anime with an "Anime" genre, which Sonarr's lookup passes on. */
function hasAnimeGenre(series: SonarrSeries): boolean {
  return Array.isArray(series.genres) && series.genres.some(g => typeof g === 'string' && g.toLowerCase() === 'anime');
}

/**
 * Stop Sonarr looking for episodes whose requests were deleted, and cancel any
 * download of them still in Sonarr's queue. Only episodes Drovie monitored are
 * touched (rows whose `provider_item_id` is a Sonarr episode id), files are
 * never deleted, and the series itself stays. Never throws.
 */
export async function unmonitorDeletedSonarrRequests(rows: DeletedRequestRow[], factory: SonarrClientFactory = defaultSonarrFactory): Promise<void> {
  const ids = rows
    .filter(row => row.acquisition_provider === 'sonarr' && row.status !== 'available')
    .map(row => Number.parseInt(String(row.provider_item_id ?? ''), 10))
    .filter(id => Number.isFinite(id));
  if (ids.length === 0) return;

  let client: ArrClient;
  try {
    ({ client } = await sonarrClient(factory));
  } catch (error) {
    logger.warn(`Couldn't unmonitor ${ids.length} deleted request(s) in Sonarr: ${(error as Error).message}`);
    return;
  }

  // Another live request for the same episode (another user's) keeps it monitored.
  const { rows: stillWanted } = await pool.query(
    `SELECT DISTINCT provider_item_id FROM requests
      WHERE acquisition_provider = 'sonarr' AND provider_item_id = ANY($1::text[])`,
    [ids.map(String)],
  ).catch(() => ({ rows: [] as Array<{ provider_item_id: string }> }));
  const keep = new Set(stillWanted.map(r => String(r.provider_item_id)));
  const toUnmonitor = [...new Set(ids)].filter(id => !keep.has(String(id)));
  if (toUnmonitor.length === 0) return;

  try {
    await client.setEpisodesMonitored(toUnmonitor, false);
    logger.info(`Unmonitored ${toUnmonitor.length} episode(s) in Sonarr after their requests were deleted`);
  } catch (error) {
    logger.warn(`Couldn't unmonitor episodes in Sonarr: ${(error as Error).message}`);
  }

  let queue: SonarrQueueItem[] = [];
  try {
    queue = await client.getEpisodeQueue();
  } catch (error) {
    logger.warn(`Couldn't read Sonarr's queue to cancel downloads: ${(error as Error).message}`);
  }
  const wanted = new Set(toUnmonitor);
  for (const item of queue.filter(q => typeof q.episodeId === 'number' && wanted.has(q.episodeId))) {
    try {
      await client.removeQueueItem(item.id);
      logger.info(`Removed "${item.title ?? `episode ${item.episodeId}`}" from Sonarr's queue after its request was deleted`);
    } catch (error) {
      logger.warn(`Couldn't remove Sonarr queue item ${item.id}: ${(error as Error).message}`);
    }
  }
}
