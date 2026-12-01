import { createServiceLogger } from '../../../utils/logger';
import { stripTrailingSlashes } from '../../../shared/utils/safeText';

const logger = createServiceLogger('ArrClient');

export type ArrApp = 'radarr' | 'sonarr';

export const ARR_APPS: readonly ArrApp[] = ['radarr', 'sonarr'];

export function isArrApp(value: unknown): value is ArrApp {
  return value === 'radarr' || value === 'sonarr';
}

/** Display name for messages. */
export const ARR_APP_NAMES: Record<ArrApp, string> = { radarr: 'Radarr', sonarr: 'Sonarr' };

/**
 * Oldest major version Drovie talks to. Both speak `/api/v3`; Sonarr v3 is end
 * of life, and Radarr before v5 predates the endpoints we rely on.
 */
export const MIN_MAJOR_VERSION: Record<ArrApp, number> = { radarr: 5, sonarr: 4 };

/** Usual port, used only to make the "can't reach" hint concrete. */
const DEFAULT_PORT: Record<ArrApp, number> = { radarr: 7878, sonarr: 8989 };

export type ArrErrorKind = 'not_configured' | 'invalid_url' | 'unreachable' | 'timeout' | 'unauthorized' | 'not_found' | 'wrong_app' | 'unsupported_version' | 'bad_response';

/** An error whose message is written for the admin who pressed Test. */
export class ArrError extends Error {
  constructor(public readonly kind: ArrErrorKind, message: string, public readonly status?: number) {
    super(message);
    this.name = 'ArrError';
  }
}

export interface ArrSystemStatus {
  appName: string;
  version: string;
}

export interface ArrQualityProfile {
  id: number;
  name: string;
}

export interface ArrRootFolder {
  id: number;
  path: string;
  freeSpace?: number;
  accessible?: boolean;
}

export interface ArrTag {
  id: number;
  label: string;
}

export interface ArrConnection {
  url: string;
  apiKey: string;
}

/**
 * Normalise what an admin typed: trim, drop a trailing slash and a pasted
 * `/api/v3` suffix, keep any URL base (`http://host:7878/radarr`).
 */
export function normalizeArrUrl(raw: string): string {
  let url = raw.trim();
  url = stripTrailingSlashes(url);
  url = url.replace(/\/api(\/v3)?$/i, '');
  return url;
}

function parseMajor(version: string): number | null {
  const major = Number.parseInt(version.split('.')[0] ?? '', 10);
  return Number.isFinite(major) ? major : null;
}

const DEFAULT_TIMEOUT_MS = 10000;

/**
 * Radarr and Sonarr explain a 400 in the body: a list of validation failures
 * (`[{ errorMessage }]`) or `{ message }`. Returns the first readable line.
 */
async function readErrorDetail(response: globalThis.Response): Promise<string | null> {
  try {
    const text = await response.text();
    if (!text) return null;
    const body = JSON.parse(text) as unknown;
    const first = Array.isArray(body) ? body[0] : body;
    const message = (first as { errorMessage?: unknown; message?: unknown } | null)?.errorMessage
      ?? (first as { message?: unknown } | null)?.message;
    return typeof message === 'string' && message.trim() ? message.trim().slice(0, 300) : null;
  } catch {
    return null;
  }
}

/** The fields Drovie reads from a Radarr movie. Writes send the whole object back. */
export interface RadarrMovie {
  id?: number;
  tmdbId: number;
  title: string;
  year?: number;
  monitored?: boolean;
  hasFile?: boolean;
  [key: string]: unknown;
}

/** One download in Radarr's queue. Sizes are bytes. */
export interface RadarrQueueItem {
  id: number;
  movieId?: number;
  title?: string;
  size?: number;
  sizeleft?: number;
  /** Radarr's own estimate, an ISO timestamp. */
  estimatedCompletionTime?: string | null;
  /** downloading, paused, queued, completed, delay, failed, warning, ... */
  status?: string;
  /** ok, warning, error */
  trackedDownloadStatus?: string;
  /** downloading, importPending, importing, imported, failedPending, failed, ignored */
  trackedDownloadState?: string;
  errorMessage?: string;
  [key: string]: unknown;
}

/** The fields Drovie reads from a Sonarr series. Writes send the whole object back. */
export interface SonarrSeries {
  id?: number;
  tvdbId: number;
  title: string;
  monitored?: boolean;
  seriesType?: string;
  genres?: string[];
  seasons?: Array<{ seasonNumber: number; monitored: boolean; [key: string]: unknown }>;
  [key: string]: unknown;
}

/** One Sonarr episode. */
export interface SonarrEpisode {
  id: number;
  seriesId: number;
  seasonNumber: number;
  episodeNumber: number;
  absoluteEpisodeNumber?: number;
  monitored?: boolean;
  hasFile?: boolean;
  title?: string;
  /** Local air date, "YYYY-MM-DD" (TVDB's). */
  airDate?: string;
}

export interface SonarrAddOptions {
  qualityProfileId: number;
  rootFolderPath: string;
  seriesType: string;
  seasonFolder: boolean;
  tags: number[];
}

/** One download in Sonarr's queue: Radarr's fields, keyed by episode instead of movie. */
export interface SonarrQueueItem {
  id: number;
  seriesId?: number;
  episodeId?: number;
  title?: string;
  size?: number;
  sizeleft?: number;
  estimatedCompletionTime?: string | null;
  status?: string;
  trackedDownloadStatus?: string;
  trackedDownloadState?: string;
  errorMessage?: string;
  [key: string]: unknown;
}

export interface RadarrAddOptions {
  qualityProfileId: number;
  rootFolderPath: string;
  minimumAvailability: string;
  tags: number[];
}

/** A minimal typed client for the Radarr / Sonarr v3 API. */
export class ArrClient {
  private readonly baseUrl: string;

  constructor(
    public readonly app: ArrApp,
    connection: ArrConnection,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    const name = ARR_APP_NAMES[app];
    if (!connection.url?.trim() || !connection.apiKey?.trim()) {
      throw new ArrError('not_configured', `Add the ${name} address and API key first.`);
    }
    this.baseUrl = normalizeArrUrl(connection.url);
    const invalid = () => new ArrError('invalid_url', `"${connection.url.trim()}" isn't a full address. Include http://, for example http://${app}:${DEFAULT_PORT[app]}.`);
    // "radarr:7878" parses as a URL with the scheme "radarr:", so check for
    // "://" before asking URL; a missing scheme is the usual typo.
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(this.baseUrl)) throw invalid();
    let parsed: URL;
    try {
      parsed = new URL(this.baseUrl);
    } catch {
      throw invalid();
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new ArrError('invalid_url', `The ${name} address must start with http:// or https://.`);
    }
    this.apiKey = connection.apiKey.trim();
  }

  private readonly apiKey: string;

  private get name(): string {
    return ARR_APP_NAMES[this.app];
  }

  async request<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
    const url = `${this.baseUrl}/api/v3${path}`;
    let response: globalThis.Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: {
          'X-Api-Key': this.apiKey,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const err = error as { name?: string; message?: string; cause?: { code?: string } };
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new ArrError('timeout', `${this.name} at ${this.baseUrl} didn't answer within ${Math.round(this.timeoutMs / 1000)} seconds.`);
      }
      logger.debug(`${this.name} request failed: ${method} ${path} (${err?.cause?.code ?? err?.message ?? 'unknown'})`);
      const host = (() => { try { return new URL(this.baseUrl).hostname; } catch { return ''; } })();
      const localhostHint = host === 'localhost' || host === '127.0.0.1'
        ? ` If Drovie runs in Docker, localhost is the Drovie container itself: use ${this.name}'s container name or your server's address instead.`
        : '';
      throw new ArrError('unreachable', `Drovie couldn't reach ${this.name} at ${this.baseUrl}.${localhostHint}`);
    }

    if (response.status === 401 || response.status === 403) {
      throw new ArrError('unauthorized', `${this.name} rejected the API key. Copy it from ${this.name} → Settings → General → Security.`, response.status);
    }
    if (response.status === 404) {
      throw new ArrError('not_found', `${this.baseUrl} answered, but not like ${this.name}. Check the address, including any URL base set in ${this.name} → Settings → General.`, 404);
    }
    if (!response.ok) {
      const detail = await readErrorDetail(response);
      throw new ArrError('bad_response', `${this.name} answered with HTTP ${response.status}${detail ? `: ${detail}` : '.'}`, response.status);
    }

    if (response.status === 204) return undefined as T;
    const text = await response.text();
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ArrError('bad_response', `${this.baseUrl} answered, but not with ${this.name}'s API. Check the address, including any URL base set in ${this.name} → Settings → General.`);
    }
  }

  /** Reads `/system/status` and checks it is the right app at a supported version. */
  async getSystemStatus(): Promise<ArrSystemStatus> {
    const status = await this.request<Partial<ArrSystemStatus>>('GET', '/system/status');
    const appName = typeof status?.appName === 'string' ? status.appName : '';
    const version = typeof status?.version === 'string' ? status.version : '';
    if (!appName || !version) {
      throw new ArrError('bad_response', `${this.baseUrl} answered, but not like ${this.name}. Check the address.`);
    }
    if (appName.toLowerCase() !== this.app) {
      throw new ArrError('wrong_app', `That address is ${appName}, not ${this.name}.`);
    }
    const major = parseMajor(version);
    if (major === null || major < MIN_MAJOR_VERSION[this.app]) {
      throw new ArrError('unsupported_version', `${this.name} ${version} is too old. Drovie needs ${this.name} ${MIN_MAJOR_VERSION[this.app]} or newer.`);
    }
    return { appName, version };
  }

  async getQualityProfiles(): Promise<ArrQualityProfile[]> {
    const rows = await this.request<Array<Partial<ArrQualityProfile>>>('GET', '/qualityprofile');
    return (rows ?? [])
      .filter((r): r is ArrQualityProfile => typeof r?.id === 'number' && typeof r?.name === 'string')
      .map(({ id, name }) => ({ id, name }));
  }

  async getRootFolders(): Promise<ArrRootFolder[]> {
    const rows = await this.request<Array<Partial<ArrRootFolder>>>('GET', '/rootfolder');
    return (rows ?? [])
      .filter((r): r is ArrRootFolder => typeof r?.id === 'number' && typeof r?.path === 'string')
      .map(({ id, path, freeSpace, accessible }) => ({ id, path, freeSpace, accessible }));
  }

  /** Radarr: the movie in the library with this TMDB id, if any. */
  async findMovieByTmdbId(tmdbId: number): Promise<RadarrMovie | null> {
    const rows = await this.request<RadarrMovie[]>('GET', `/movie?tmdbId=${encodeURIComponent(String(tmdbId))}`);
    return (rows ?? []).find(m => m?.tmdbId === tmdbId && typeof m.id === 'number') ?? null;
  }

  /** Radarr: TMDB metadata for a movie that isn't in the library yet. */
  async lookupMovieByTmdbId(tmdbId: number): Promise<RadarrMovie> {
    const movie = await this.request<RadarrMovie>('GET', `/movie/lookup/tmdb?tmdbId=${encodeURIComponent(String(tmdbId))}`);
    if (!movie || typeof movie.tmdbId !== 'number' || typeof movie.title !== 'string') {
      throw new ArrError('bad_response', `${this.name} couldn't find TMDB movie ${tmdbId}.`);
    }
    return movie;
  }

  /** Radarr: add a looked-up movie, monitored, and start searching for it. */
  async addMovie(lookup: RadarrMovie, options: RadarrAddOptions): Promise<RadarrMovie> {
    return this.request<RadarrMovie>('POST', '/movie', {
      ...lookup,
      qualityProfileId: options.qualityProfileId,
      rootFolderPath: options.rootFolderPath,
      minimumAvailability: options.minimumAvailability,
      tags: options.tags,
      monitored: true,
      addOptions: { searchForMovie: true },
    });
  }

  async getMovie(id: number): Promise<RadarrMovie> {
    return this.request<RadarrMovie>('GET', `/movie/${id}`);
  }

  /** Radarr: write a movie back, for example to change `monitored`. */
  async updateMovie(movie: RadarrMovie): Promise<RadarrMovie> {
    return this.request<RadarrMovie>('PUT', `/movie/${movie.id}`, movie);
  }

  /** Radarr: search now for movies already in the library. */
  async searchMovies(movieIds: number[]): Promise<void> {
    await this.request('POST', '/command', { name: 'MoviesSearch', movieIds });
  }

  /** Radarr: everything in the download queue that belongs to a library movie. */
  async getQueue(): Promise<RadarrQueueItem[]> {
    const page = await this.request<{ records?: RadarrQueueItem[] }>(
      'GET',
      '/queue?page=1&pageSize=1000&includeUnknownMovieItems=false',
    );
    return (page?.records ?? []).filter((r): r is RadarrQueueItem => typeof r?.id === 'number');
  }

  /** Radarr or Sonarr: drop a queue item and remove it from the download client. Never blocklists. */
  async removeQueueItem(id: number): Promise<void> {
    await this.request('DELETE', `/queue/${id}?removeFromClient=true&blocklist=false`);
  }

  /** Sonarr: the series in the library with this TVDB id, if any. */
  async findSeriesByTvdbId(tvdbId: number): Promise<SonarrSeries | null> {
    const rows = await this.request<SonarrSeries[]>('GET', `/series?tvdbId=${encodeURIComponent(String(tvdbId))}`);
    return (rows ?? []).find(s => s?.tvdbId === tvdbId && typeof s.id === 'number') ?? null;
  }

  /** Sonarr: TVDB metadata for a series that isn't in the library yet. */
  async lookupSeriesByTvdbId(tvdbId: number): Promise<SonarrSeries> {
    const rows = await this.request<SonarrSeries[]>('GET', `/series/lookup?term=${encodeURIComponent(`tvdb:${tvdbId}`)}`);
    const series = (rows ?? []).find(s => s?.tvdbId === tvdbId && typeof s.title === 'string');
    if (!series) {
      throw new ArrError('bad_response', `${this.name} couldn't find TVDB series ${tvdbId}.`);
    }
    return series;
  }

  /**
   * Sonarr: add a looked-up series, monitored but with every season and
   * episode unmonitored and no search, so only the requested episodes are
   * monitored afterwards.
   */
  async addSeries(lookup: SonarrSeries, options: SonarrAddOptions): Promise<SonarrSeries> {
    return this.request<SonarrSeries>('POST', '/series', {
      ...lookup,
      qualityProfileId: options.qualityProfileId,
      rootFolderPath: options.rootFolderPath,
      seriesType: options.seriesType,
      seasonFolder: options.seasonFolder,
      tags: options.tags,
      monitored: true,
      seasons: (lookup.seasons ?? []).map(season => ({ ...season, monitored: false })),
      // 'skip', not 'none': Sonarr v4 saves a series added with 'none' as
      // unmonitored (and applies it again on its first refresh), and RSS sync
      // never grabs episodes of an unmonitored series. With 'skip' episodes
      // follow the unmonitored season flags above, so none start monitored.
      addOptions: { monitor: 'skip', searchForMissingEpisodes: false, searchForCutoffUnmetEpisodes: false },
    });
  }

  async getSeries(id: number): Promise<SonarrSeries> {
    return this.request<SonarrSeries>('GET', `/series/${id}`);
  }

  /** Sonarr: write a series back, for example to change `monitored`. */
  async updateSeries(series: SonarrSeries): Promise<SonarrSeries> {
    return this.request<SonarrSeries>('PUT', `/series/${series.id}`, series);
  }

  /** Sonarr: every episode of a series. */
  async getEpisodes(seriesId: number): Promise<SonarrEpisode[]> {
    const rows = await this.request<SonarrEpisode[]>('GET', `/episode?seriesId=${encodeURIComponent(String(seriesId))}`);
    return (rows ?? []).filter((e): e is SonarrEpisode => typeof e?.id === 'number');
  }

  /**
   * Sonarr: these episodes, wherever they are. Used to see which have a file.
   * Ids missing from Sonarr (a deleted series, a TVDB merge) are left out.
   *
   * Sonarr takes `episodeIds` as a repeated parameter only (a comma list is a
   * 400) and fails the whole call with a 500 when any id is unknown or
   * repeated, so ids are de-duplicated, sent in chunks, and a failed chunk is
   * read one episode at a time, where an unknown id is a plain 404.
   */
  async getEpisodesByIds(episodeIds: number[]): Promise<SonarrEpisode[]> {
    const ids = [...new Set(episodeIds)];
    const found: SonarrEpisode[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      try {
        const query = chunk.map(id => `episodeIds=${encodeURIComponent(String(id))}`).join('&');
        found.push(...(await this.request<SonarrEpisode[]>('GET', `/episode?${query}`) ?? []));
      } catch (error) {
        if (!(error instanceof ArrError) || error.kind !== 'bad_response') throw error;
        for (const id of chunk) {
          try {
            found.push(await this.request<SonarrEpisode>('GET', `/episode/${id}`));
          } catch (inner) {
            if (!(inner instanceof ArrError) || inner.kind !== 'not_found') throw inner;
          }
        }
      }
    }
    return found.filter((e): e is SonarrEpisode => typeof e?.id === 'number');
  }

  /** Sonarr: turn monitoring on or off for these episodes. */
  async setEpisodesMonitored(episodeIds: number[], monitored: boolean): Promise<void> {
    if (episodeIds.length === 0) return;
    await this.request('PUT', '/episode/monitor', { episodeIds, monitored });
  }

  /** Sonarr: search now for these episodes. */
  async searchEpisodes(episodeIds: number[]): Promise<void> {
    if (episodeIds.length === 0) return;
    await this.request('POST', '/command', { name: 'EpisodeSearch', episodeIds });
  }

  /** Sonarr: everything in the download queue that belongs to a library series. */
  async getEpisodeQueue(): Promise<SonarrQueueItem[]> {
    const page = await this.request<{ records?: SonarrQueueItem[] }>(
      'GET',
      '/queue?page=1&pageSize=1000&includeUnknownSeriesItems=false',
    );
    return (page?.records ?? []).filter((r): r is SonarrQueueItem => typeof r?.id === 'number');
  }

  async getTags(): Promise<ArrTag[]> {
    const rows = await this.request<Array<Partial<ArrTag>>>('GET', '/tag');
    return (rows ?? [])
      .filter((r): r is ArrTag => typeof r?.id === 'number' && typeof r?.label === 'string')
      .map(({ id, label }) => ({ id, label }));
  }
}
