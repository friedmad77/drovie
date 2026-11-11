/**
 * Plex Search Service
 *
 * Handles content search, availability checking, URL generation,
 * watch status, and continue-watching against a Plex Media Server.
 * Extracted from the monolithic plexService to keep each service
 * focused on a single responsibility.
 */

import settingsService from '../../admin/services/settingsService';
import configHelper from '../../../shared/utils/configHelper';
import { createServiceLogger } from '../../../utils/logger';
import { isMovieMatch } from '../../../shared/utils/torrentMatching';
import { pool } from '../../../shared/database/db';
import plexAuthService from './plexAuthService';
import plexLibraryService from './plexLibraryService';
import {
  PlexApiResponse,
  PlexAPIResponse,
  parsePlexTVShows
} from './plexUtils';

import type {
  PlexMovie,
  PlexTVShow,
  TVShowAvailability,
  ContinueWatchingItem
} from './plexUtils';

import type { PlexLibrary } from '../../../shared/types/index';
import { plexFetch, CircuitBreakerOpenError } from './plexHttpClient';

interface WatchStatusCacheEntry {
  data: { isWatched: boolean; lastViewedAt?: number; viewCount?: number; viewOffset?: number; duration?: number };
  timestamp: number;
}

class PlexSearchService {
  private baseUrl: string | null = null;
  private token: string | null = null;
  private logger = createServiceLogger('PlexSearch');

  // In-memory cache for watch status (5-minute TTL)
  private watchStatusCache: Map<string, WatchStatusCacheEntry> = new Map();
  private readonly WATCH_STATUS_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  // Circuit breaker: skip Plex calls for a cooldown period after connection failures
  private lastConnectionFailure: number = 0;
  private readonly CONNECTION_COOLDOWN_MS = 60 * 1000; // 1 minute

  private isConnectionCoolingDown(): boolean {
    if (this.lastConnectionFailure === 0) return false;
    const elapsed = Date.now() - this.lastConnectionFailure;
    return elapsed < this.CONNECTION_COOLDOWN_MS;
  }

  private recordConnectionFailure(error: unknown): void {
    this.lastConnectionFailure = Date.now();
    const cause = error instanceof Error && 'cause' in error ? (error.cause as Error)?.message || (error.cause as any)?.code : undefined;
    this.logger.warn(`Plex server unreachable${cause ? ` (${cause})` : ''}, skipping Plex calls for ${this.CONNECTION_COOLDOWN_MS / 1000}s`);
  }

  async initialize(): Promise<boolean> {
    try {
      this.baseUrl = await configHelper.getPlexServerUrl();
      this.token = await configHelper.getPlexToken();
      return !!(this.baseUrl && this.token);
    } catch (error) {
      this.logger.error('Failed to initialize PlexSearchService:', error);
      return false;
    }
  }

  /**
   * True when a live Plex query can actually be attempted right now — the server
   * is configured and we're not inside the post-failure cooldown.
   *
   * Prefer `getMovieAvailabilityWithRatingKey`'s `probeFailed` flag where it is
   * available: it reports what the probe actually experienced, whereas this is
   * a before-the-fact guess that can race the call it guards. This remains
   * useful for callers deciding *whether* to attempt a live query at all (e.g.
   * falling back to the synced DB up front).
   */
  async canQueryLive(): Promise<boolean> {
    if (!(await this.initialize())) return false;
    return !this.isConnectionCoolingDown();
  }

  // ============================================
  // Movie Search & Availability
  // ============================================

  private lastSuccessfulApproach?: string;

  async searchMovieInLibrary(libraryKey: string, title: string, year?: number, tmdbId?: number, timeoutMs: number = 15000): Promise<PlexMovie[]> {
    if (!await this.initialize()) {
      throw new Error('Plex service not configured');
    }

    return (await this.searchMovieInLibraryProbe(libraryKey, title, year, tmdbId, timeoutMs)).movies;
  }

  /** The search itself, reporting whether it actually got an answer.
   *
   * `probeFailed: true` means the lookup never completed (timeout, breaker
   * open, network error, database unreachable) — as opposed to completing and
   * finding nothing. `searchMovieInLibrary` collapses the two for its existing
   * callers; availability probes must not, because a swallowed failure reads
   * downstream as "removed from Plex". */
  private async searchMovieInLibraryProbe(
    libraryKey: string,
    title: string,
    year?: number,
    tmdbId?: number,
    timeoutMs: number = 15000
  ): Promise<{ movies: PlexMovie[]; probeFailed: boolean }> {
    try {
      // Definitive TMDB-id match via DB lookup + client-side library scan
      // (Plex's ?guid= server filter is a no-op for external ids). When a
      // tmdbId is provided this is authoritative: the synced plex_movies
      // table covers the steady state and the fresh includeGuids=1 scan
      // covers anything just added. If both miss, the movie isn't in this
      // Plex library — short-circuit and skip the title-search ladder
      // below. Falling through fires up to 4 small search requests per
      // movie, and on a discover-page fan-out that's enough to overwhelm
      // Plex and trip the circuit breaker. Edge case: a Plex item with a
      // missing/wrong TMDB GUID won't be found by title — that's a Plex
      // metadata issue to fix in Plex.
      if (tmdbId) {
        const match = await this.findMovieByTmdbId(libraryKey, tmdbId, timeoutMs);
        if (match) {
          this.lastSuccessfulApproach = 'tmdb-id-scan';
          this.logger.info(`searchMovieInLibrary: TMDB id match — Plex "${match.title}" (${match.year}) is tmdb://${tmdbId} for requested "${title}"`);
          return { movies: [match], probeFailed: false };
        }
        this.logger.serviceDebug('plex', `searchMovieInLibrary: tmdb://${tmdbId} ("${title}") not in library ${libraryKey} — skipping title-search fallback`);
        return { movies: [], probeFailed: false };
      }

      // Try multiple search approaches for better matching
      // includeGuids=1 ensures Plex returns TMDB/IMDB IDs for GUID-based matching
      const searchApproaches = [
        // Approach 1: Full title with year
        {
          name: 'full-title-with-year',
          url: `${this.baseUrl}/library/sections/${libraryKey}/search?type=1&includeGuids=1&title=${encodeURIComponent(title)}&year=${year}&X-Plex-Token=${this.token}`
        },
        // Approach 2: Full title without year filter
        {
          name: 'full-title-only',
          url: `${this.baseUrl}/library/sections/${libraryKey}/search?type=1&includeGuids=1&title=${encodeURIComponent(title)}&X-Plex-Token=${this.token}`
        },
        // Approach 3: Simplified title (remove special chars including periods/ellipsis)
        {
          name: 'simplified-title',
          url: `${this.baseUrl}/library/sections/${libraryKey}/search?type=1&includeGuids=1&title=${encodeURIComponent(title.replace(/[:\-–—.]/g, ' ').replace(/\s+/g, ' ').trim())}&X-Plex-Token=${this.token}`
        },
        // Approach 4: Just the main title part (before any colon)
        {
          name: 'main-title-only',
          url: `${this.baseUrl}/library/sections/${libraryKey}/search?type=1&includeGuids=1&title=${encodeURIComponent(title.split(':')[0].trim())}&X-Plex-Token=${this.token}`
        }
      ];

      for (const approach of searchApproaches) {
        if (!year && approach.name === 'full-title-with-year') continue; // Skip if no year provided

        this.logger.serviceDebug('plex', `searchMovieInLibrary: trying approach "${approach.name}" for "${title}" (year=${year || 'none'})`);

        const response = await plexFetch(approach.url, {
          headers: {
            'Accept': 'application/json'
          },
          signal: AbortSignal.timeout(timeoutMs)
        });

        if (!response.ok) {
          this.logger.serviceDebug('plex', `searchMovieInLibrary: approach "${approach.name}" returned HTTP ${response.status}`);
          continue; // Silently continue to next approach
        }


        const data = await response.json() as PlexApiResponse;
        const movies = data.MediaContainer?.Metadata || [];
        this.logger.serviceDebug('plex', `searchMovieInLibrary: approach "${approach.name}" returned ${movies.length} raw results from Plex`);

        if (movies.length > 0) {
          this.logger.serviceDebug('plex', `searchMovieInLibrary: Plex returned titles: ${movies.map((m: any) => `"${m.title}" (${m.year})`).join(', ')}`);

          const mappedMovies = movies.map((movie: any) => ({
            key: movie.key,
            ratingKey: movie.ratingKey,
            title: movie.title,
            year: movie.year,
            originalTitle: movie.originalTitle,

            imdbId: Array.isArray(movie.guid) ? movie.guid.find((g: any) => g.id?.startsWith('imdb://'))?.id?.replace('imdb://', '') : undefined,

            tmdbId: Array.isArray(movie.guid) ? movie.guid.find((g: any) => g.id?.startsWith('tmdb://'))?.id?.replace('tmdb://', '') : undefined,
            addedAt: movie.addedAt,
            updatedAt: movie.updatedAt,
            summary: movie.summary,
            rating: movie.rating,
            contentRating: movie.contentRating,
            duration: movie.duration
          }));

          // Filter results to match the requested title and year
          // Use isMovieMatch to ensure correct title matching (handles subtitles like "Predator: Badlands" vs "Predator: Killer of Killers")
          // Also match by TMDB ID when available (handles title mismatches between TMDB and Plex metadata)
          const filteredMovies = mappedMovies.filter((movie: PlexMovie) => {
            // TMDB ID match is definitive - same movie regardless of title differences
            if (tmdbId && movie.tmdbId && String(movie.tmdbId) === String(tmdbId)) {
              this.logger.info(`searchMovieInLibrary: TMDB ID match! Plex "${movie.title}" (${movie.year}) matches TMDB ID ${tmdbId} for requested "${title}"`);
              return true;
            }

            // Fall back to title matching
            // NOTE: Don't pass year to isMovieMatch for Plex - Plex titles don't contain years in the title field
            // The year is in a separate metadata field that we check explicitly below
            const titleMatches = isMovieMatch(movie.title, title);

            // Explicit year validation using Plex's year field
            const yearMatches = !year || movie.year === year;

            // Debug logging for failed matches
            if (!titleMatches || !yearMatches) {
              this.logger.serviceDebug('plex', `Filtered out: "${movie.title}" (${movie.year}, tmdbId=${movie.tmdbId || 'none'}) - titleMatches: ${titleMatches}, yearMatches: ${yearMatches}, requested: "${title}" (${year || 'no year'})`);
            }

            return titleMatches && yearMatches;
          });

          if (filteredMovies.length > 0) {
            this.lastSuccessfulApproach = approach.name;
            this.logger.serviceDebug('plex', `Matched ${filteredMovies.length} movie(s) for "${title}" using ${approach.name}`);
            return { movies: filteredMovies, probeFailed: false };
          } else if (mappedMovies.length > 0) {
            this.logger.serviceDebug('plex', `No movies matched after filtering for "${title}" (${year || 'no year'}). Had ${mappedMovies.length} results from Plex before filtering.`);
          }
        }
      }

      this.logger.serviceDebug('plex', `searchMovieInLibrary: No matches found for "${title}" after all approaches`);
      return { movies: [], probeFailed: false };
    } catch (error) {
      // Simplify timeout errors to reduce console noise
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        this.logger.error(`Search timeout for "${title}" in library ${libraryKey}`);
        this.recordConnectionFailure(error);
      } else if (error instanceof CircuitBreakerOpenError) {
        // Expected when Plex is unreachable — the breaker has already told
        // us so. Log a single line without the stack trace.
        this.logger.serviceDebug('plex', `Skipped search for "${title}" in library ${libraryKey}: circuit breaker open`);
      } else if (error instanceof TypeError && error.message === 'fetch failed') {
        // Network-level failure (connection refused, DNS, etc.)
        this.recordConnectionFailure(error);
      } else {
        this.logger.error(`Failed to search for "${title}" in library ${libraryKey}:`, error);
      }
      // Every branch above is an infrastructure failure, not a miss.
      return { movies: [], probeFailed: true };
    }
  }

  async searchMovieInLibraryWithDetails(libraryKey: string, title: string, year?: number, tmdbId?: number, timeoutMs: number = 15000): Promise<{found: boolean, movies: PlexMovie[], approach?: string, probeFailed: boolean}> {
    if (!await this.initialize()) {
      throw new Error('Plex service not configured');
    }

    const { movies, probeFailed } = await this.searchMovieInLibraryProbe(libraryKey, title, year, tmdbId, timeoutMs);
    return {
      found: movies.length > 0,
      movies,
      approach: movies.length > 0 ? this.lastSuccessfulApproach : undefined,
      probeFailed
    };
  }

  /** Fast TMDB→Plex lookup against our synced `plex_movies` table. PlexSync
   * keeps this in step with the Plex library (hourly + on startup), so the
   * vast majority of availability checks resolve here without ever calling
   * Plex. Returns null if the movie isn't in the synced table — caller falls
   * back to the live client-side library scan. */
  private async findMovieByTmdbIdInDb(libraryKey: string, tmdbId: number): Promise<PlexMovie | null> {
    // Throws on infrastructure failure so callers can tell "not in the synced
    // table" (null) from "the lookup didn't run" — swallowing the latter into
    // null makes an unreachable database look exactly like a movie that isn't
    // on Plex, which downstream is read as "removed from Plex".
    const result = await pool.query(
        `SELECT plex_rating_key, title, year, imdb_id, added_at, updated_at,
                summary, content_rating, duration
         FROM plex_movies
         WHERE tmdb_id = $1 AND plex_library_key = $2 AND is_active = true
         LIMIT 1`,
      [tmdbId, libraryKey]
    );
    if (result.rows.length === 0) return null;
    const row = result.rows[0];
    return {
      key: `/library/metadata/${row.plex_rating_key}`,
      ratingKey: row.plex_rating_key,
      title: row.title,
      year: row.year ?? 0,
      imdbId: row.imdb_id ?? undefined,
      tmdbId: String(tmdbId),
      addedAt: row.added_at ? Math.floor(new Date(row.added_at).getTime() / 1000) : 0,
      updatedAt: row.updated_at ? Math.floor(new Date(row.updated_at).getTime() / 1000) : 0,
      summary: row.summary ?? undefined,
      contentRating: row.content_rating ?? undefined,
      duration: row.duration != null ? Number(row.duration) : undefined
    } as PlexMovie;
  }

  /** TV equivalent of findMovieByTmdbIdInDb. Hits `plex_tv_shows`. */
  private async findShowByTmdbIdInDb(libraryKey: string, tmdbId: number): Promise<PlexTVShow | null> {
    try {
      const result = await pool.query(
        `SELECT plex_rating_key, title, year, imdb_id, added_at, updated_at,
                summary, content_rating, season_count, episode_count
         FROM plex_tv_shows
         WHERE tmdb_id = $1 AND plex_library_key = $2 AND is_active = true
         LIMIT 1`,
        [tmdbId, libraryKey]
      );
      if (result.rows.length === 0) return null;
      const row = result.rows[0];
      return {
        // Plex emits show items in section listings with key=/library/metadata/<id>/children
        // (the URL to drill into their seasons). Downstream getTVShowSeasons(show.key)
        // concatenates this verbatim, so the /children suffix is load-bearing — without
        // it the call fetches the show's own metadata, parsePlexSeasons returns a single
        // fake season indexed at 1, and per-season availability collapses (S22 episodes
        // disappear, S1E22 falsely shows as available).
        key: `/library/metadata/${row.plex_rating_key}/children`,
        ratingKey: row.plex_rating_key,
        title: row.title,
        year: row.year ?? 0,
        imdbId: row.imdb_id ?? undefined,
        tmdbId: String(tmdbId),
        addedAt: row.added_at ? Math.floor(new Date(row.added_at).getTime() / 1000) : 0,
        updatedAt: row.updated_at ? Math.floor(new Date(row.updated_at).getTime() / 1000) : 0,
        summary: row.summary ?? undefined,
        contentRating: row.content_rating ?? undefined,
        childCount: row.season_count ?? undefined,
        leafCount: row.episode_count ?? undefined
      } as PlexTVShow;
    } catch (error) {
      this.logger.serviceDebug('plex', `findShowByTmdbIdInDb failed for tmdb=${tmdbId}, lib=${libraryKey}: ${(error as Error).message}`);
      return null;
    }
  }

  /** Resolves a TMDB id to a Plex movie via the synced `plex_movies` table.
   * `PlexSync` keeps the table current (hourly + on startup + via the Plex
   * webhook), so this is authoritative for TMDB-id availability without
   * any live Plex call. A DB miss means the movie isn't on the server —
   * we used to fall back to a live `/library/sections/<key>/all` scan, but
   * that scan was the last remaining Plex-load fan-out point on
   * discover-page loads: one 4MB fetch served all coalesced callers, and
   * when Plex was even briefly slow that single fetch timed out and tripped
   * the circuit breaker for everyone. Trade-off for the fallback removal:
   * content added between PlexSync runs (worst case ~1 hour) won't show
   * as available until the next sync. The webhook closes most of that gap. */
  private async findMovieByTmdbId(libraryKey: string, tmdbId: number, _timeoutMs: number = 15000): Promise<PlexMovie | null> {
    return this.findMovieByTmdbIdInDb(libraryKey, tmdbId);
  }

  /** TV equivalent of findMovieByTmdbId. Same DB-only strategy. */
  private async findShowByTmdbId(libraryKey: string, tmdbId: number): Promise<PlexTVShow | null> {
    return this.findShowByTmdbIdInDb(libraryKey, tmdbId);
  }

  // Availability checks fan out in parallel from homepage shelves; a long
  // per-request timeout cascades into a ~minute hang when Plex is
  // unreachable. 3s is well above local-network Plex response times
  // (<500ms typical) but tight enough that two failures (the breaker
  // threshold in plexHttpClient) open the breaker in ~6s.
  async isMovieAvailable(title: string, year?: number | string, tmdbId?: number, timeoutMs: number = 3000): Promise<boolean> {
    try {
      if (!await this.initialize()) {
        this.logger.warn(`isMovieAvailable("${title}"): Plex service not configured`);
        return false;
      }

      if (this.isConnectionCoolingDown()) {
        this.logger.warn(`isMovieAvailable("${title}"): Plex connection cooling down, skipping`);
        return false;
      }

      const libraries = await plexLibraryService.getLibraries();
      const movieLibraries = libraries.filter((lib: PlexLibrary) => lib.type === 'movie');

      if (movieLibraries.length === 0) {
        this.logger.warn(`isMovieAvailable("${title}"): No movie libraries found in Plex`);
        return false;
      }

      const yearNum = typeof year === 'string' ? parseInt(year) : year;

      // Search in all movie libraries
      for (const library of movieLibraries) {
        try {
          const result = await this.searchMovieInLibraryWithDetails(library.key, title, yearNum, tmdbId, timeoutMs);
          if (result.found) {
            this.logger.info(`isMovieAvailable("${title}"): Found in library "${library.title}" using ${result.approach}`);
            return true;
          }
        } catch (error) {
          this.logger.warn(`isMovieAvailable("${title}"): Error searching library ${library.title}:`, error);
        }
      }

      this.logger.info(`isMovieAvailable("${title}", ${year || 'no year'}): Not found in ${movieLibraries.length} movie libraries`);
      return false;
    } catch (error) {
      this.logger.error(`Error checking if movie "${title}" is available:`, error);
      return false;
    }
  }

  /** Availability probe that also resolves the Plex rating/library keys.
   *
   * `tmdbId` is load-bearing wherever the caller has one: without it this falls
   * through to the title-search ladder only, which is a *different* definition
   * of "on Plex" than `isMovieAvailable(title, year, tmdbId)` uses. Two
   * detectors disagreeing is what produced the hourly duplicate-notification
   * loop — a Plex item indexed under its original title (功夫 for "Kung Fu
   * Hustle") matches by TMDB GUID but never by title. Pass the id.
   *
   * `probeFailed` distinguishes "Plex says it isn't there" from "we never got
   * to ask" — not configured, breaker open, library list unreachable, no movie
   * libraries, or every library search erroring. When it is true the result
   * carries NO information and `isAvailable: false` must not be persisted:
   * `plexAvailabilityService`'s reverse check reads a negative as "removed from
   * Plex" and demotes the row, so treating an outage as an answer would demote
   * (and later re-notify) every available movie in the batch. */
  async getMovieAvailabilityWithRatingKey(title: string, year?: number | string, tmdbId?: number): Promise<{isAvailable: boolean; ratingKey?: string; libraryKey?: string; probeFailed: boolean}> {
    try {
      if (!await this.initialize()) {
        this.logger.serviceDebug('plex', 'Plex service not configured, cannot answer availability check');
        return { isAvailable: false, probeFailed: true };
      }

      if (this.isConnectionCoolingDown()) {
        return { isAvailable: false, probeFailed: true };
      }

      const libraries = await plexLibraryService.getLibraries();
      const movieLibraries = libraries.filter((lib: PlexLibrary) => lib.type === 'movie');

      if (movieLibraries.length === 0) {
        this.logger.serviceDebug('plex', 'No movie libraries found in Plex');
        return { isAvailable: false, probeFailed: true };
      }

      const yearNum = typeof year === 'string' ? parseInt(year) : year;

      // Search in all movie libraries. A negative is only authoritative when
      // EVERY library answered: with e.g. "Movies" + "4K Movies", the one
      // holding the film erroring while the other cleanly reports "not found"
      // would otherwise read as a removal. A positive needs only one library.
      let allLibrariesAnswered = true;

      for (const library of movieLibraries) {
        try {
          const result = await this.searchMovieInLibraryWithDetails(library.key, title, yearNum, tmdbId);
          if (result.probeFailed) {
            allLibrariesAnswered = false;
          }
          if (result.found && result.movies.length > 0) {
            const movie = result.movies[0]; // Take the first match
            this.logger.serviceDebug('plex', `Found "${title}" (${year}) in Plex library "${library.title}" using ${result.approach}, rating key: ${movie.ratingKey}`);
            return {
              isAvailable: true,
              ratingKey: movie.ratingKey,
              libraryKey: library.key,
              probeFailed: false
            };
          }
        } catch (error) {
          allLibrariesAnswered = false;
          this.logger.serviceDebug('plex', `Error searching library ${library.title}:`, error);
        }
      }

      // Movie not found - silently return false to reduce log noise. This is
      // an authoritative negative only if no library was left unsearched.
      return { isAvailable: false, probeFailed: !allLibrariesAnswered };
    } catch (error) {
      this.logger.error(`Error checking if movie "${title}" is available:`, error);
      return { isAvailable: false, probeFailed: true };
    }
  }

  // ============================================
  // TV Show Search & Availability
  // ============================================

  async searchTVShowInLibrary(libraryKey: string, title: string, year?: number | string, tmdbId?: number): Promise<PlexTVShow[]> {
    if (!await this.initialize()) {
      return [];
    }

    // Definitive TMDB-id match via DB lookup + client-side library scan.
    // Plex's ?guid= server filter is a no-op for external ids. When a
    // tmdbId is provided this is authoritative: the synced plex_tv_shows
    // table covers the steady state and the fresh includeGuids=1 scan
    // covers anything just added. This is what lets us match a localized
    // library title (e.g. "Vitrerie Joyal" for "The Glass House") via
    // the shared TMDB id. If both miss, short-circuit and skip the
    // title-search ladder below — falling through fires several search
    // requests per show, and on a discover-page fan-out that's enough
    // to overwhelm Plex.
    if (tmdbId) {
      const match = await this.findShowByTmdbId(libraryKey, tmdbId);
      if (match) {
        this.logger.info(`searchTVShowInLibrary: TMDB id match — Plex "${match.title}" (${match.year}) is tmdb://${tmdbId} for requested "${title}"`);
        return [match];
      }
      this.logger.serviceDebug('plex', `searchTVShowInLibrary: tmdb://${tmdbId} ("${title}") not in library ${libraryKey} — skipping title-search fallback`);
      return [];
    }

    // includeGuids=1 surfaces tmdb://… on returned shows so the validator
    // can also pick up a TMDB match in the title-search fallback path.
    const searchAttempts = [
      // Primary search with year if available
      ...(year ? [{
        url: `${this.baseUrl}/library/sections/${libraryKey}/search?type=2&includeGuids=1&title=${encodeURIComponent(title)}&year=${year}&X-Plex-Token=${this.token}`
      }] : []),
      // Search by title only
      {
        url: `${this.baseUrl}/library/sections/${libraryKey}/search?type=2&includeGuids=1&title=${encodeURIComponent(title)}&X-Plex-Token=${this.token}`
      },
      // Search with normalized title (remove special characters)
      {
        url: `${this.baseUrl}/library/sections/${libraryKey}/search?type=2&includeGuids=1&title=${encodeURIComponent(title.replace(/[:\-–—]/g, ' ').replace(/\s+/g, ' ').trim())}&X-Plex-Token=${this.token}`
      },
      // Search for title before colon (for shows like "Title: Subtitle")
      ...(title.includes(':') ? [{
        url: `${this.baseUrl}/library/sections/${libraryKey}/search?type=2&includeGuids=1&title=${encodeURIComponent(title.split(':')[0].trim())}&X-Plex-Token=${this.token}`
      }] : [])
    ];

    for (const attempt of searchAttempts) {
      try {
        const response = await plexFetch(attempt.url, {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(10000)
        });

        if (response.ok) {
          const data = await response.json() as PlexAPIResponse;
          const shows = parsePlexTVShows(data);

          if (shows.length > 0) {
            this.logger.serviceDebug('plex', `Found ${shows.length} TV show(s) matching "${title}" in library ${libraryKey}`);
            // Validate and rank the matches
            const validatedShows = this.validateAndRankTVShowMatches(shows, title, year, tmdbId);
            if (validatedShows.length > 0) {
              return validatedShows;
            }
          }
        }
      } catch (error) {
        this.logger.serviceDebug('plex', `TV show search attempt failed:`, error);
        continue;
      }
    }

    return [];
  }

  /**
   * Validate and rank TV show matches based on title similarity and year match
   */
  private validateAndRankTVShowMatches(shows: PlexTVShow[], searchTitle: string, searchYear?: number | string, searchTmdbId?: number): PlexTVShow[] {
    if (!shows.length) return [];

    const yearNum = searchYear ? (typeof searchYear === 'string' ? parseInt(searchYear) : searchYear) : null;

    const scoredShows = shows.map(show => {
      // TMDB id match is definitive — same show regardless of localized title.
      // 200 sits above the max title+year score (150) so it always wins the sort.
      if (searchTmdbId && show.tmdbId && String(show.tmdbId) === String(searchTmdbId)) {
        return { show, score: 200 };
      }

      let score = 0;
      const showTitle = show.title.toLowerCase();
      const targetTitle = searchTitle.toLowerCase();

      // Exact title match gets highest score
      if (showTitle === targetTitle) {
        score += 100;
      } else if (showTitle.includes(targetTitle) || targetTitle.includes(showTitle)) {
        // Partial match gets lower score
        score += 50;
      } else {
        // No real match, very low score
        score += 10;
      }

      // Year match bonus
      if (yearNum && show.year === yearNum) {
        score += 50;
      } else if (yearNum && Math.abs(show.year - yearNum) <= 1) {
        // Close year match (+-1 year) gets smaller bonus
        score += 25;
      }

      return { show, score };
    });

    // Sort by score (highest first) and filter out very low scores
    const validShows = scoredShows
      .filter(item => item.score >= 60) // Only accept reasonably good matches
      .sort((a, b) => b.score - a.score)
      .map(item => item.show);

    this.logger.serviceDebug('plex', `Validation results for "${searchTitle}" (${searchYear}):`);
    scoredShows.forEach(item => {
      this.logger.serviceDebug('plex', `"${item.show.title}" (${item.show.year}) - Score: ${item.score} ${item.score >= 60 ? '✓' : '✗'}`);
    });

    return validShows;
  }

  async isTVShowAvailable(title: string, year?: number | string, tmdbId?: number): Promise<boolean> {
    const availability = await this.getTVShowAvailability(title, year, tmdbId);
    return availability.isAvailable;
  }

  async getTVShowAvailability(title: string, year?: number | string, tmdbId?: number): Promise<TVShowAvailability> {
    if (!await this.initialize()) {
      return this.createEmptyTVShowAvailability();
    }

    if (this.isConnectionCoolingDown()) {
      return this.createEmptyTVShowAvailability();
    }

    try {
      this.logger.serviceDebug('plex', `Searching for TV show "${title}" (${year}, tmdb=${tmdbId ?? 'none'}) on Plex...`);
      const libraries = await plexLibraryService.getLibraries();
      const tvLibraries = libraries.filter((lib: PlexLibrary) => lib.type === 'show');
      this.logger.serviceDebug('plex', `Found ${tvLibraries.length} TV libraries`);

      for (const library of tvLibraries) {
        const shows = await this.searchTVShowInLibrary(library.key, title, year, tmdbId);
        this.logger.serviceDebug('plex', `Library "${library.title}" found ${shows.length} matching shows`);

        if (shows.length > 0) {
          // Found the show, now check season/episode availability
          const show = shows[0];
          this.logger.serviceDebug('plex', `Using first match: "${show.title}" (${show.year})`);
          const detailedAvailability = await this.getDetailedTVShowAvailability(show);
          return detailedAvailability;
        }
      }

      this.logger.serviceDebug('plex', `No matching shows found for "${title}"`);
      return this.createEmptyTVShowAvailability();
    } catch (error) {
      this.logger.error('Error checking TV show availability:', error);
      return this.createEmptyTVShowAvailability();
    }
  }

  async getDetailedTVShowAvailability(show: PlexTVShow): Promise<TVShowAvailability> {
    const availability: TVShowAvailability = {
      isAvailable: true,
      showKey: show.key,
      availableSeasons: {}
    };

    try {
      // Get seasons for this show
      const seasons = await plexLibraryService.getTVShowSeasons(show.key);
      this.logger.serviceDebug('plex', `Found ${seasons.length} seasons on Plex for "${show.title}" (Key: ${show.key})`);

      for (const season of seasons) {
        const seasonNumber = season.index;
        availability.availableSeasons[seasonNumber] = {
          isAvailable: true,
          seasonKey: season.key,
          availableEpisodes: {}
        };

        // Get episodes for this season
        const episodes = await plexLibraryService.getSeasonEpisodes(season.key);
        this.logger.serviceDebug('plex', `Season ${seasonNumber} has ${episodes.length} episodes on Plex`);

        for (const episode of episodes) {
          const episodeNumber = episode.index;
          this.logger.serviceDebug('plex', `Found episode S${seasonNumber}E${episodeNumber} on Plex`);
          availability.availableSeasons[seasonNumber].availableEpisodes[episodeNumber] = {
            isAvailable: true,
            episodeKey: episode.key
          };
        }
      }

      this.logger.serviceDebug('plex', `Retrieved detailed availability for "${show.title}": ${seasons.length} seasons`);
      return availability;
    } catch (error) {
      this.logger.error('Error getting detailed TV show availability:', error);
      return this.createEmptyTVShowAvailability();
    }
  }

  // Check availability for specific season/episode combinations
  async checkSpecificEpisodeAvailability(
    title: string,
    year: number | string | undefined,
    requestedSeasons: { [seasonNumber: number]: number[] }
  ): Promise<{ [seasonNumber: number]: { [episodeNumber: number]: boolean } }> {
    const availability = await this.getTVShowAvailability(title, year);
    const result: { [seasonNumber: number]: { [episodeNumber: number]: boolean } } = {};

    for (const [seasonStr, episodeNumbers] of Object.entries(requestedSeasons)) {
      const seasonNumber = parseInt(seasonStr);
      result[seasonNumber] = {};

      const seasonAvailability = availability.availableSeasons[seasonNumber];

      for (const episodeNumber of episodeNumbers) {
        result[seasonNumber][episodeNumber] = seasonAvailability?.availableEpisodes?.[episodeNumber]?.isAvailable || false;
      }
    }

    return result;
  }

  /**
   * Check if a specific TV episode is available on Plex
   * Returns availability result similar to movie checking for compatibility with PlexAvailabilityService
   */
  async getEpisodeAvailabilityWithRatingKey(
    showTitle: string,
    seasonNumber: number,
    episodeNumber: number,
    year?: number | string
  ): Promise<{isAvailable: boolean; ratingKey?: string; libraryKey?: string}> {
    try {
      if (!await this.initialize()) {
        this.logger.serviceDebug('plex', 'Plex service not configured, returning false for episode availability check');
        return { isAvailable: false };
      }

      this.logger.serviceDebug('plex', `Checking episode availability: "${showTitle}" S${seasonNumber}E${episodeNumber} (${year})`);

      // First, find the show using existing TV show search
      const showAvailability = await this.getTVShowAvailability(showTitle, year);

      if (!showAvailability.isAvailable || !showAvailability.showKey) {
        this.logger.serviceDebug('plex', `Show "${showTitle}" not found on Plex`);
        return { isAvailable: false };
      }

      // Check if the specific season and episode are available
      const seasonData = showAvailability.availableSeasons[seasonNumber];
      if (!seasonData) {
        this.logger.serviceDebug('plex', `Season ${seasonNumber} of "${showTitle}" not found on Plex`);
        return { isAvailable: false };
      }

      const episodeData = seasonData.availableEpisodes?.[episodeNumber];
      if (!episodeData || !episodeData.isAvailable) {
        this.logger.serviceDebug('plex', `Episode S${seasonNumber}E${episodeNumber} of "${showTitle}" not found on Plex`);
        return { isAvailable: false };
      }

      this.logger.serviceDebug('plex', `Found "${showTitle}" S${seasonNumber}E${episodeNumber} on Plex, rating key: ${episodeData.episodeKey}`);

      return {
        isAvailable: true,
        ratingKey: episodeData.episodeKey,
        libraryKey: showAvailability.showKey // Use show key as library reference
      };

    } catch (error) {
      this.logger.error(`Error checking episode availability for "${showTitle}" S${seasonNumber}E${episodeNumber}:`, error);
      return { isAvailable: false };
    }
  }

  private createEmptyTVShowAvailability(): TVShowAvailability {
    return {
      isAvailable: false,
      availableSeasons: {}
    };
  }

  // ============================================
  // URL Generation
  // ============================================

  async getMovieDirectUrl(title: string, year?: number | string): Promise<string | null> {
    try {
      if (!await this.initialize()) {
        this.logger.serviceDebug('plex', 'Plex service not configured, cannot get movie URL');
        return null;
      }

      const libraries = await plexLibraryService.getLibraries();
      const movieLibraries = libraries.filter((lib: PlexLibrary) => lib.type === 'movie');

      if (movieLibraries.length === 0) {
        this.logger.serviceDebug('plex', 'No movie libraries found in Plex');
        return null;
      }

      const yearNum = typeof year === 'string' ? parseInt(year) : year;

      // Search in all movie libraries
      for (const library of movieLibraries) {
        try {
          const movies = await this.searchMovieInLibrary(library.key, title, yearNum);
          if (movies.length > 0) {
            const movie = movies[0]; // Take the first match

            // Get the public Plex URL from settings (this should be the externally accessible URL)
            const plexPublicUrl = await settingsService.getSetting('plex_public_url');
            const publicUrl = plexPublicUrl?.value || 'https://app.plex.tv';

            // Get the server machine identifier from Plex server
            const machineId = await plexAuthService.getServerMachineId();
            if (!machineId) {
              this.logger.serviceDebug('plex', 'Could not get Plex server machine ID');
              return null;
            }

            // Construct the direct movie URL using the modern Plex web format
            // Try the most reliable format: using ratingKey with the web app
            const directUrl = `${publicUrl}/web/index.html#!/server/${machineId}/details?key=%2Flibrary%2Fmetadata%2F${movie.ratingKey}`;

            this.logger.serviceDebug('plex', `Generated direct Plex URL for "${title}" (ratingKey: ${movie.ratingKey}, key: ${movie.key}): ${directUrl}`);
            return directUrl;
          }
        } catch (error) {
          this.logger.serviceDebug('plex', `Error searching library ${library.title}:`, error);
        }
      }

      // Movie not found - silently return false to reduce log noise
      return null;
    } catch (error) {
      this.logger.error(`Error getting direct URL for movie "${title}":`, error);
      return null;
    }
  }

  async getTVShowDirectUrl(title: string, year?: number | string): Promise<string | null> {
    try {
      if (!await this.initialize()) {
        this.logger.serviceDebug('plex', 'Plex service not configured, cannot get TV show URL');
        return null;
      }

      const libraries = await plexLibraryService.getLibraries();
      const tvLibraries = libraries.filter((lib: PlexLibrary) => lib.type === 'show');

      if (tvLibraries.length === 0) {
        this.logger.serviceDebug('plex', 'No TV show libraries found in Plex');
        return null;
      }

      const yearNum = typeof year === 'string' ? parseInt(year) : year;

      // Search in all TV show libraries
      for (const library of tvLibraries) {
        try {
          const shows = await this.searchTVShowInLibrary(library.key, title, yearNum);
          if (shows.length > 0) {
            const show = shows[0]; // Take the first match

            // Get the public Plex URL from settings (this should be the externally accessible URL)
            const plexPublicUrl = await settingsService.getSetting('plex_public_url');
            const publicUrl = plexPublicUrl?.value || 'https://app.plex.tv';

            // Get the server machine identifier from Plex server
            const machineId = await plexAuthService.getServerMachineId();
            if (!machineId) {
              this.logger.serviceDebug('plex', 'Could not get Plex server machine ID');
              return null;
            }

            // Construct the direct TV show URL using the modern Plex web format
            // Use ratingKey for TV shows just like movies
            const directUrl = `${publicUrl}/web/index.html#!/server/${machineId}/details?key=%2Flibrary%2Fmetadata%2F${show.ratingKey}`;

            this.logger.serviceDebug('plex', `Generated direct Plex URL for TV show "${title}" (ratingKey: ${show.ratingKey}, key: ${show.key}): ${directUrl}`);
            return directUrl;
          }
        } catch (error) {
          this.logger.serviceDebug('plex', `Error searching TV library ${library.title}:`, error);
        }
      }

      // TV show not found - silently return null to reduce log noise
      return null;
    } catch (error) {
      this.logger.error(`Error getting direct URL for TV show "${title}":`, error);
      return null;
    }
  }

  async getTVSeasonDirectUrl(title: string, seasonNumber: number, year?: number | string): Promise<string | null> {
    try {
      if (!await this.initialize()) {
        this.logger.serviceDebug('plex', 'Plex service not configured, cannot get TV season URL');
        return null;
      }

      const libraries = await plexLibraryService.getLibraries();
      const tvLibraries = libraries.filter((lib: PlexLibrary) => lib.type === 'show');

      if (tvLibraries.length === 0) {
        this.logger.serviceDebug('plex', 'No TV show libraries found in Plex');
        return null;
      }

      const yearNum = typeof year === 'string' ? parseInt(year) : year;

      // Search in all TV show libraries
      for (const library of tvLibraries) {
        try {
          const shows = await this.searchTVShowInLibrary(library.key, title, yearNum);
          if (shows.length > 0) {
            const show = shows[0]; // Take the first match

            // Get seasons for this show
            const seasons = await plexLibraryService.getTVShowSeasons(show.key);
            const targetSeason = seasons.find(season => season.index === seasonNumber);

            if (!targetSeason) {
              this.logger.serviceDebug('plex', `Season ${seasonNumber} not found for "${title}"`);
              return null;
            }

            // Get the public Plex URL from settings
            const plexPublicUrl = await settingsService.getSetting('plex_public_url');
            const publicUrl = plexPublicUrl?.value || 'https://app.plex.tv';

            // Get the server machine identifier from Plex server
            const machineId = await plexAuthService.getServerMachineId();
            if (!machineId) {
              this.logger.serviceDebug('plex', 'Could not get Plex server machine ID');
              return null;
            }

            // Construct the direct season URL using the season's ratingKey
            const directUrl = `${publicUrl}/web/index.html#!/server/${machineId}/details?key=%2Flibrary%2Fmetadata%2F${targetSeason.ratingKey}`;

            this.logger.serviceDebug('plex', `Generated direct Plex URL for season ${seasonNumber} of "${title}" (ratingKey: ${targetSeason.ratingKey}): ${directUrl}`);
            return directUrl;
          }
        } catch (error) {
          this.logger.serviceDebug('plex', `Error searching TV library ${library.title}:`, error);
        }
      }

      // Season not found - silently return null to reduce log noise
      return null;
    } catch (error) {
      this.logger.error(`Error getting TV season URL for "${title}" season ${seasonNumber}:`, error);
      return null;
    }
  }

  async getTVEpisodeDirectUrl(
    title: string,
    seasonNumber: number,
    episodeNumber: number,
    year?: number | string
  ): Promise<{ url: string; episodeTitle?: string; episodeSummary?: string; episodeDuration?: number; episodeAirDate?: string } | null> {
    try {
      if (!await this.initialize()) {
        this.logger.serviceDebug('plex', 'Plex service not configured, cannot get TV episode URL');
        return null;
      }

      const libraries = await plexLibraryService.getLibraries();
      const tvLibraries = libraries.filter((lib: PlexLibrary) => lib.type === 'show');

      if (tvLibraries.length === 0) {
        this.logger.serviceDebug('plex', 'No TV show libraries found in Plex');
        return null;
      }

      const yearNum = typeof year === 'string' ? parseInt(year) : year;

      // Search in all TV show libraries
      for (const library of tvLibraries) {
        try {
          const shows = await this.searchTVShowInLibrary(library.key, title, yearNum);
          if (shows.length > 0) {
            const show = shows[0]; // Take the first match

            // Get seasons for this show
            const seasons = await plexLibraryService.getTVShowSeasons(show.key);
            const targetSeason = seasons.find(season => season.index === seasonNumber);

            if (!targetSeason) {
              this.logger.serviceDebug('plex', `Season ${seasonNumber} not found for "${title}"`);
              continue;
            }

            // Get episodes for this season
            const episodes = await plexLibraryService.getSeasonEpisodes(targetSeason.key);
            const targetEpisode = episodes.find(ep => ep.index === episodeNumber);

            if (!targetEpisode) {
              this.logger.serviceDebug('plex', `Episode ${episodeNumber} not found in season ${seasonNumber} of "${title}"`);
              continue;
            }

            // Get the public Plex URL from settings
            const plexPublicUrl = await settingsService.getSetting('plex_public_url');
            const publicUrl = plexPublicUrl?.value || 'https://app.plex.tv';

            // Get the server machine identifier from Plex server
            const machineId = await plexAuthService.getServerMachineId();
            if (!machineId) {
              this.logger.serviceDebug('plex', 'Could not get Plex server machine ID');
              return null;
            }

            // Construct the direct episode URL using the episode's ratingKey
            const directUrl = `${publicUrl}/web/index.html#!/server/${machineId}/details?key=%2Flibrary%2Fmetadata%2F${targetEpisode.ratingKey}`;

            this.logger.serviceDebug('plex', `Generated direct Plex URL for S${seasonNumber}E${episodeNumber} of "${title}" (ratingKey: ${targetEpisode.ratingKey})`);

            return {
              url: directUrl,
              episodeTitle: targetEpisode.title,
              episodeSummary: targetEpisode.summary,
              episodeDuration: targetEpisode.duration,
              episodeAirDate: targetEpisode.originallyAvailableAt
            };
          }
        } catch (error) {
          this.logger.serviceDebug('plex', `Error searching TV library ${library.title}:`, error);
        }
      }

      // Episode not found - silently return null to reduce log noise
      return null;
    } catch (error) {
      this.logger.error(`Error getting TV episode URL for "${title}" S${seasonNumber}E${episodeNumber}:`, error);
      return null;
    }
  }

  // ============================================
  // Watch Status
  // ============================================

  /**
   * Get user's watch status for a specific movie by rating key
   * Includes caching and retry logic for better reliability
   * @param skipCache - If true, bypasses the cache and fetches fresh data from Plex
   */
  async getUserMovieWatchStatus(ratingKey: string, userToken: string, skipCache = false): Promise<{ isWatched: boolean; lastViewedAt?: number; viewCount?: number; viewOffset?: number; duration?: number }> {
    if (!await this.initialize()) {
      return { isWatched: false };
    }

    // Check cache first (unless skipCache is true)
    const cacheKey = `${ratingKey}:${userToken}`;
    if (!skipCache) {
      const cached = this.watchStatusCache.get(cacheKey);
      if (cached && (Date.now() - cached.timestamp) < this.WATCH_STATUS_CACHE_TTL) {
        this.logger.serviceDebug('plex', `Watch status cache hit for rating key ${ratingKey}`);
        return cached.data;
      }
    } else {
      this.logger.serviceDebug('plex', `Skipping cache for rating key ${ratingKey} (refresh requested)`);
    }

    // Retry logic with exponential backoff
    const maxRetries = 2;
    const baseDelay = 1000; // 1 second

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const url = `${this.baseUrl}/library/metadata/${ratingKey}?X-Plex-Token=${userToken}`;
        const timeoutMs = 30000; // Increased from 10s to 30s

        this.logger.serviceDebug('plex', `Fetching watch status for rating key ${ratingKey} (attempt ${attempt + 1}/${maxRetries + 1})`);

        const response = await plexFetch(url, {
          headers: {
            'Accept': 'application/json'
          },
          signal: AbortSignal.timeout(timeoutMs)
        });

        if (!response.ok) {
          this.logger.serviceDebug('plex', `Failed to get movie watch status for rating key ${ratingKey}: ${response.status}`);

          // Don't retry on client errors (4xx), only server errors (5xx) and timeouts
          if (response.status < 500) {
            return { isWatched: false };
          }

          throw new Error(`Server error: ${response.status}`);
        }

        const data = await response.json() as PlexApiResponse;
        const metadata = data?.MediaContainer?.Metadata?.[0];

        if (!metadata) {
          return { isWatched: false };
        }

        const viewCount = metadata.viewCount || 0;
        const lastViewedAt = metadata.lastViewedAt;
        const viewOffset = (metadata as Record<string, unknown>).viewOffset as number | undefined;
        const duration = metadata.duration as number | undefined;

        const result = {
          isWatched: viewCount > 0,
          lastViewedAt: typeof lastViewedAt === 'string' ? parseInt(lastViewedAt, 10) : lastViewedAt,
          viewCount,
          viewOffset,
          duration
        };

        // Cache the successful result
        this.watchStatusCache.set(cacheKey, {
          data: result,
          timestamp: Date.now()
        });

        return result;
      } catch (error) {
        const isLastAttempt = attempt === maxRetries;
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        const isTimeout = error instanceof Error && error.name === 'TimeoutError';

        // Retrying a breaker-open error is wasted work — every attempt will
        // hit the same fail-fast path. Log it once at debug and bail.
        if (error instanceof CircuitBreakerOpenError) {
          this.logger.serviceDebug('plex', `Watch status skipped for movie ${ratingKey}: circuit breaker open`);
          return { isWatched: false };
        }

        if (isLastAttempt) {
          this.logger.error(
            `Error fetching user watch status for movie ${ratingKey} after ${maxRetries + 1} attempts:`,
            error,
            {
              isTimeout,
              errorMessage,
              userTokenPrefix: userToken.substring(0, 8) + '...'
            }
          );
          return { isWatched: false };
        }

        // Wait before retrying (exponential backoff)
        const delay = baseDelay * Math.pow(2, attempt);
        this.logger.serviceDebug('plex', `Retrying watch status fetch for ${ratingKey} after ${delay}ms (${errorMessage})`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }

    return { isWatched: false };
  }

  /**
   * Invalidate the watch status cache for a specific rating key
   * Call this when playback ends to ensure fresh data is fetched
   */
  invalidateWatchStatusCache(ratingKey: string): void {
    // Remove all cache entries that start with this ratingKey
    // (they're keyed as `${ratingKey}:${userToken}`)
    const keysToDelete: string[] = [];
    this.watchStatusCache.forEach((_, key) => {
      if (key.startsWith(`${ratingKey}:`)) {
        keysToDelete.push(key);
      }
    });
    keysToDelete.forEach(key => this.watchStatusCache.delete(key));
    this.logger.serviceDebug('plex', `Invalidated watch status cache for rating key ${ratingKey} (${keysToDelete.length} entries)`);
  }

  /**
   * Get user's watch status for a specific TV show episode by rating key
   */
  async getUserEpisodeWatchStatus(ratingKey: string, userToken: string): Promise<{ isWatched: boolean; lastViewedAt?: number; viewCount?: number; viewOffset?: number; duration?: number }> {
    if (!await this.initialize()) {
      return { isWatched: false };
    }

    try {
      const url = `${this.baseUrl}/library/metadata/${ratingKey}?X-Plex-Token=${userToken}`;
      const response = await plexFetch(url, {
        headers: {
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        this.logger.serviceDebug('plex', `Failed to get episode watch status for rating key ${ratingKey}: ${response.status}`);
        return { isWatched: false };
      }

      const data = await response.json() as PlexApiResponse;
      const metadata = data?.MediaContainer?.Metadata?.[0];

      if (!metadata) {
        return { isWatched: false };
      }

      const viewCount = metadata.viewCount || 0;
      const lastViewedAt = metadata.lastViewedAt;
      const viewOffset = (metadata as Record<string, unknown>).viewOffset as number | undefined;
      const duration = metadata.duration as number | undefined;

      return {
        isWatched: viewCount > 0,
        lastViewedAt: typeof lastViewedAt === 'string' ? parseInt(lastViewedAt, 10) : lastViewedAt,
        viewCount,
        viewOffset,
        duration
      };
    } catch (error) {
      if (error instanceof CircuitBreakerOpenError) {
        this.logger.serviceDebug('plex', `Watch status skipped for episode ${ratingKey}: circuit breaker open`);
        return { isWatched: false };
      }
      this.logger.error(`Error fetching user watch status for episode ${ratingKey}:`, error);
      return { isWatched: false };
    }
  }

  // ============================================
  // Continue Watching
  // ============================================

  /**
   * Get user's continue watching items (in-progress movies and episodes)
   * This requires a user-specific Plex token to get personalized data
   */
  async getContinueWatching(userToken: string, limit?: number): Promise<ContinueWatchingItem[]> {
    try {
      if (!await this.initialize()) {
        this.logger.serviceDebug('plex', 'Plex service not configured, returning empty array for continue watching');
        return [];
      }

      if (!userToken) {
        this.logger.warn('No user token provided for continue watching');
        return [];
      }

      const requestedLimit = limit || 12;

      // Try the /library/onDeck endpoint first - this shows items in progress
      // The /hubs/continueWatching may not work on all Plex server versions
      const onDeckUrl = `${this.baseUrl}/library/onDeck?X-Plex-Token=${userToken}&X-Plex-Container-Size=${requestedLimit}`;

      this.logger.serviceDebug('plex', 'Fetching on-deck items for user');

      const url = onDeckUrl;

      const response = await plexFetch(url, {
        headers: {
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(30000)
      });

      if (!response.ok) {
        throw new Error(`Plex API error: ${response.status}`);
      }

      const data = await response.json() as PlexApiResponse;
      const items = data.MediaContainer?.Metadata || [];

      this.logger.info(`Received ${items.length} on-deck items from Plex`);

      const mappedItems: ContinueWatchingItem[] = items.map((item: any) => {
        const isEpisode = item.type === 'episode';

        // Parse GUID for external IDs
        const imdbId = Array.isArray(item.Guid)
          ? item.Guid.find((g: any) => g.id?.startsWith('imdb://'))?.id?.replace('imdb://', '')
          : undefined;
        const tmdbId = Array.isArray(item.Guid)
          ? item.Guid.find((g: any) => g.id?.startsWith('tmdb://'))?.id?.replace('tmdb://', '')
          : undefined;

        const baseItem: ContinueWatchingItem = {
          key: item.key,
          ratingKey: item.ratingKey,
          title: isEpisode ? item.grandparentTitle : item.title, // For episodes, use show title
          type: isEpisode ? 'episode' : 'movie',
          year: item.year,
          tmdbId,
          imdbId,
          viewOffset: item.viewOffset || 0,
          duration: item.duration || 0,
          lastViewedAt: item.lastViewedAt || 0,
          thumb: item.thumb,
          art: item.art,
          summary: item.summary,
          contentRating: item.contentRating
        };

        // Add episode-specific fields
        if (isEpisode) {
          baseItem.showTitle = item.grandparentTitle;
          baseItem.showRatingKey = item.grandparentRatingKey;
          baseItem.seasonNumber = item.parentIndex;
          baseItem.episodeNumber = item.index;
          baseItem.episodeTitle = item.title; // The actual episode name
          baseItem.episodeAirDate = item.originallyAvailableAt; // Episode air date (YYYY-MM-DD)
          // For episodes, use the show's poster (grandparentThumb) as thumb if available
          baseItem.thumb = item.grandparentThumb || item.thumb;
        }

        return baseItem;
      });

      // Filter to only show items watched in the last two weeks
      const twoWeeksAgo = Math.floor(Date.now() / 1000) - (14 * 24 * 60 * 60); // Plex uses seconds
      const recentItems = mappedItems.filter(item => item.lastViewedAt > twoWeeksAgo);

      this.logger.debug(`Filtered continue watching: ${mappedItems.length} total -> ${recentItems.length} within last 2 weeks`);

      // Sort by lastViewedAt (most recent first) and limit
      const sortedItems = recentItems
        .sort((a, b) => b.lastViewedAt - a.lastViewedAt)
        .slice(0, requestedLimit);

      this.logger.info(`Retrieved ${sortedItems.length} continue watching items from Plex`);
      return sortedItems;
    } catch (error) {
      this.logger.error('Error fetching continue watching items:', error);
      return [];
    }
  }
}

export default new PlexSearchService();
