/**
 * Plex Library Service
 *
 * Handles library enumeration, recently-added content, and season/episode
 * access against a Plex Media Server. Extracted from the monolithic
 * plexService to keep each service focused on a single responsibility.
 */

import configHelper from '../../../shared/utils/configHelper';
import {
  PlexLibraryResponse,
  PlexMoviesResponse,
  PlexMovieMetadata,
  PlexLibrary
} from '../../../shared/types/index';
import { createServiceLogger } from '../../../utils/logger';
import { plexFetch } from './plexHttpClient';
import {
  PlexMovie,
  PlexTVShow,
  PlexSeason,
  PlexEpisode,
  PlexAPIResponse,
  PlexApiResponse,
  extractIdFromGuid,
  parsePlexTVShows,
  parsePlexSeasons,
  parsePlexEpisodes
} from './plexUtils';

/** Bounded listings (recently-added, a single page) answer fast. */
const SECTION_LISTING_TIMEOUT_MS = 30000;

/** A whole-section listing has no such bound: it enumerates every item in the
 * library, and includeGuids=1 makes Plex resolve and serialize an external-id
 * array for each one. On a large section that is a materially heavier response
 * than the 30s bounded case was sized for, and the cost of guessing low is not
 * a slow scan but a stuck one — the throw propagates to syncLibraries, which
 * records an error, skips deactivation, and never stamps
 * plex_sync_last_full_run, so every subsequent tick retries the same timeout. */
const FULL_SECTION_LISTING_TIMEOUT_MS = 120000;

class PlexLibraryService {
  private baseUrl: string | null = null;
  private token: string | null = null;
  private logger = createServiceLogger('PlexLibrary');

  // Libraries change rarely (admin adds/removes a section). The cache key folds
  // in baseUrl+token so a config change auto-busts on the next call.
  private librariesCache: { key: string; libraries: PlexLibrary[]; fetchedAt: number } | null = null;
  private readonly LIBRARIES_CACHE_TTL = 5 * 60 * 1000;

  async initialize(): Promise<boolean> {
    try {
      this.baseUrl = await configHelper.getPlexServerUrl();
      this.token = await configHelper.getPlexToken();
      return !!(this.baseUrl && this.token);
    } catch (error) {
      this.logger.error('Failed to initialize PlexLibraryService:', error);
      return false;
    }
  }

  // ─── Library enumeration ──────────────────────────────────────────

  async getLibraries(): Promise<PlexLibrary[]> {
    if (!await this.initialize()) {
      throw new Error('Plex service not configured');
    }

    const cacheKey = `${this.baseUrl}|${this.token}`;
    if (
      this.librariesCache &&
      this.librariesCache.key === cacheKey &&
      Date.now() - this.librariesCache.fetchedAt < this.LIBRARIES_CACHE_TTL
    ) {
      return this.librariesCache.libraries;
    }

    try {
      const response = await plexFetch(`${this.baseUrl}/library/sections?X-Plex-Token=${this.token}`, {
        headers: {
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(30000)
      });

      if (!response.ok) {
        throw new Error(`Plex API error: ${response.status}`);
      }

      const data = await response.json() as PlexLibraryResponse;
      const libraries = data.MediaContainer?.Directory || [];
      this.librariesCache = { key: cacheKey, libraries, fetchedAt: Date.now() };
      return libraries;
    } catch (error) {
      // Simplify timeout errors to reduce console noise
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        this.logger.error('Plex library fetch timeout (30s) - server may be slow or under load');
      } else if (error instanceof TypeError && error.message === 'fetch failed') {
        // Network-level failure — logged by caller
      } else {
        this.logger.error('Failed to get Plex libraries:', error);
      }
      throw error;
    }
  }

  // ─── Movie library access ─────────────────────────────────────────

  async getMoviesFromLibrary(libraryKey: string, recentOnly: boolean = true): Promise<PlexMovie[]> {
    if (!await this.initialize()) {
      throw new Error('Plex service not configured');
    }

    try {
      // includeGuids=1 is required: without it a section listing omits the nested
      // Guid array entirely, so every item comes back with imdbId/tmdbId undefined.
      let url = `${this.baseUrl}/library/sections/${libraryKey}/all?includeGuids=1&X-Plex-Token=${this.token}`;

      if (recentOnly) {
        const oneDayAgo = Math.floor((Date.now() - 24 * 60 * 60 * 1000) / 1000);
        url += `&addedAt>=${oneDayAgo}`;
      }

      const response = await plexFetch(url, {
        headers: {
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(recentOnly ? SECTION_LISTING_TIMEOUT_MS : FULL_SECTION_LISTING_TIMEOUT_MS)
      });

      if (!response.ok) {
        throw new Error(`Plex API error: ${response.status}`);
      }

      const data = await response.json() as PlexMoviesResponse;
      const movies = data.MediaContainer?.Metadata || [];

      return movies.map((movie: PlexMovieMetadata) => ({
        key: movie.key,
        ratingKey: movie.ratingKey,
        title: movie.title,
        year: movie.year,
        originalTitle: movie.originalTitle,
        guid: movie.guid,
        imdbId: extractIdFromGuid(movie.Guid, 'imdb'),
        tmdbId: extractIdFromGuid(movie.Guid, 'tmdb'),
        addedAt: movie.addedAt,
        updatedAt: movie.updatedAt,
        summary: movie.summary,
        rating: movie.rating,
        contentRating: movie.contentRating,
        duration: movie.duration
      }));
    } catch (error) {
      this.logger.error(`Failed to get movies from library ${libraryKey}:`, error);
      throw error;
    }
  }

  async getRecentlyAddedMovies(limit?: number): Promise<PlexMovie[]> {
    try {
      if (!await this.initialize()) {
        this.logger.serviceDebug('plex', 'Plex service not configured, returning empty array for recently added movies');
        return [];
      }

      const libraries = await this.getLibraries();
      const movieLibraries = libraries.filter(lib => lib.type === 'movie');

      if (movieLibraries.length === 0) {
        this.logger.serviceDebug('plex', 'No movie libraries found in Plex');
        return [];
      }

      const allRecentMovies: PlexMovie[] = [];
      const requestedLimit = limit || 12;

      // Get recent movies from all movie libraries using Plex's built-in recent sorting
      for (const library of movieLibraries) {
        try {
          // Use Plex's recentlyAdded endpoint which gets the most recently added movies
          // Include X-Plex-Container-Size to ensure we get enough items (Plex defaults vary).
          // includeGuids=1 is REQUIRED: section listings omit the nested `Guid`
          // array without it, so `tmdbId` below comes back undefined for every
          // item and consumers silently fall back to fuzzy TMDB title search —
          // which mis-identifies collided titles ("Zombies" → the wrong film).
          const url = `${this.baseUrl}/library/sections/${library.key}/recentlyAdded?includeGuids=1&X-Plex-Token=${this.token}&X-Plex-Container-Size=${requestedLimit}`;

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
          const movies = data.MediaContainer?.Metadata || [];


          const mappedMovies = movies.map((movie: any) => ({
            key: movie.key,
            ratingKey: movie.ratingKey,
            title: movie.title,
            year: movie.year,
            originalTitle: movie.originalTitle,
            imdbId: extractIdFromGuid(movie.Guid, 'imdb'),
            tmdbId: extractIdFromGuid(movie.Guid, 'tmdb'),
            addedAt: movie.addedAt,
            updatedAt: movie.updatedAt,
            summary: movie.summary,
            rating: movie.rating,
            contentRating: movie.contentRating,
            duration: movie.duration,
            thumb: movie.thumb // Plex poster URL path
          }));

          allRecentMovies.push(...mappedMovies);
        } catch (error) {
          this.logger.error(`Error getting recent movies from library ${library.title}:`, error);
        }
      }

      // Sort by addedAt timestamp (most recent first) and limit results
      const sortedMovies = allRecentMovies
        .sort((a, b) => b.addedAt - a.addedAt)
        .slice(0, requestedLimit);

      this.logger.info(`Retrieved ${sortedMovies.length} recently added movies from Plex`);
      return sortedMovies;
    } catch (error) {
      this.logger.error('Error fetching recently added movies:', error);
      return [];
    }
  }

  // ─── TV Show library access ───────────────────────────────────────

  /**
   * Get all TV shows from a specific library (for sync service)
   */
  async getTVShowsFromLibrary(libraryKey: string, recentOnly: boolean = false): Promise<PlexTVShow[]> {
    if (!await this.initialize()) {
      return [];
    }

    try {
      // See getMoviesFromLibrary: includeGuids=1 is what makes the nested Guid
      // array (and therefore tmdbId/imdbId/tvdbId) present on listed shows. Both
      // branches carry it — the method's return type is the same either way, so
      // ID fidelity must not depend on which one ran.
      let url: string;
      if (recentOnly) {
        url = `${this.baseUrl}/library/sections/${libraryKey}/recentlyAdded?includeGuids=1&X-Plex-Token=${this.token}`;
      } else {
        url = `${this.baseUrl}/library/sections/${libraryKey}/all?type=2&includeGuids=1&X-Plex-Token=${this.token}`;
      }

      const response = await plexFetch(url, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(recentOnly ? SECTION_LISTING_TIMEOUT_MS : FULL_SECTION_LISTING_TIMEOUT_MS)
      });

      if (!response.ok) {
        throw new Error(`Plex API error: ${response.status}`);
      }

      const data = await response.json() as PlexAPIResponse;
      const shows = parsePlexTVShows(data);

      this.logger.serviceDebug('plex', `Retrieved ${shows.length} TV show(s) from library ${libraryKey} (recent: ${recentOnly})`);
      return shows;
    } catch (error) {
      this.logger.error(`Error fetching TV shows from library ${libraryKey}:`, error);
      return [];
    }
  }

  async getRecentlyAddedTVShows(limit?: number): Promise<PlexTVShow[]> {
    try {
      if (!await this.initialize()) {
        this.logger.serviceDebug('plex', 'Plex service not configured, returning empty array for recently added TV shows');
        return [];
      }

      const libraries = await this.getLibraries();
      const tvLibraries = libraries.filter(lib => lib.type === 'show');

      if (tvLibraries.length === 0) {
        this.logger.serviceDebug('plex', 'No TV show libraries found in Plex');
        return [];
      }

      const allRecentTVShows: PlexTVShow[] = [];
      const requestedLimit = limit || 12;

      // Get recent TV shows from all TV libraries using Plex's built-in recent sorting
      for (const library of tvLibraries) {
        try {
          // Use Plex's recentlyAdded endpoint which gets the most recently added TV shows
          // Include X-Plex-Container-Size to ensure we get enough items (Plex defaults vary).
          // includeGuids=1 is REQUIRED — see getRecentlyAddedMovies above.
          const url = `${this.baseUrl}/library/sections/${library.key}/recentlyAdded?includeGuids=1&X-Plex-Token=${this.token}&X-Plex-Container-Size=${requestedLimit}`;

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

          // Debug logging for "Only Murders in the Building" to check what Plex returns

          const onlyMurdersItems = items.filter((item: any) =>
            item.title?.includes('Only Murders') ||
            item.grandparentTitle?.includes('Only Murders') ||
            item.parentTitle?.includes('Only Murders')
          );
          if (onlyMurdersItems.length > 0) {
            this.logger.debug(`Found ${onlyMurdersItems.length} "Only Murders" items from Plex`);

            onlyMurdersItems.forEach((item: any, index: number) => {
              this.logger.debug(`Item ${index + 1}: "${item.title}" - Type: ${item.type}`);
              this.logger.debug(`- grandparentTitle: ${item.grandparentTitle}`);
              this.logger.debug(`- parentTitle: ${item.parentTitle}`);
              if (item.type === 'show') {
                this.logger.debug('- This is a SHOW-level result!');
              }
            });
          }


          const mappedItems = items.map((item: any) => {
            // Handle different content types: episodes, seasons, and shows
            if (item.type === 'episode') {
              // Episode-specific mapping
              return {
                key: item.key,
                ratingKey: item.ratingKey,
                title: item.title,
                year: item.year,
                originalTitle: item.title,
                // Episode-specific metadata
                originallyAvailableAt: item.originallyAvailableAt,
                episodeSummary: item.summary,
                // Show information for context
                showTitle: item.grandparentTitle,
                showKey: item.grandparentKey,
                seasonTitle: item.parentTitle,
                episodeIndex: item.index,
                seasonIndex: item.parentIndex,
                // Deliberately no imdbId/tmdbId: an episode's Guid points at the
                // EPISODE's TMDB entry, not the show's, and consumers here treat
                // this field as a show id. See the warning on PlexTVShow.
                type: 'episode' as const,
                addedAt: item.addedAt,
                updatedAt: item.updatedAt,
                summary: item.summary,
                rating: item.rating,
                contentRating: item.contentRating,
                duration: item.duration,
                thumb: item.thumb,
                parentThumb: item.parentThumb,       // Season poster
                grandparentThumb: item.grandparentThumb  // Show poster
              };
            } else if (item.type === 'season') {
              // Season-specific mapping
              return {
                key: item.key,
                ratingKey: item.ratingKey,
                title: item.title,
                year: item.year,
                originalTitle: item.title,
                // Show information for context
                showTitle: item.parentTitle,
                showKey: item.parentKey,
                seasonTitle: item.title,
                seasonIndex: item.index,
                // Deliberately no imdbId/tmdbId — season-scoped, same trap as
                // the episode branch above.
                type: 'season' as const,
                addedAt: item.addedAt,
                updatedAt: item.updatedAt,
                summary: item.summary,
                rating: item.rating,
                contentRating: item.contentRating,
                duration: item.duration,
                thumb: item.thumb
              };
            } else {
              // Show-specific mapping (type === 'show' or other)
              return {
                key: item.key,
                ratingKey: item.ratingKey,
                title: item.title,
                year: item.year,
                originalTitle: item.title,
                // For shows, title is the show title
                showTitle: item.title,
                // NOT item.key — Plex emits show items in section listings with
                // key=/library/metadata/<rk>/children, i.e. the SEASONS list.
                // Fetching that as "show metadata" returns the first season, and
                // resolving a rating key out of it yields nothing. Point at the
                // show's own metadata endpoint instead.
                showKey: `/library/metadata/${item.ratingKey}`,
                // Show-scoped Guid — safe to expose as tmdbId/imdbId.
                type: 'show' as const,
                imdbId: extractIdFromGuid(item.Guid, 'imdb'),
                tmdbId: extractIdFromGuid(item.Guid, 'tmdb'),
                addedAt: item.addedAt,
                updatedAt: item.updatedAt,
                summary: item.summary,
                rating: item.rating,
                contentRating: item.contentRating,
                duration: item.duration,
                thumb: item.thumb
              };
            }
          });

          allRecentTVShows.push(...mappedItems);
        } catch (error) {
          this.logger.error(`Error getting recent TV shows from library ${library.title}:`, error);
        }
      }

      // Sort by addedAt timestamp (most recent first) and limit results
      const sortedTVShows = allRecentTVShows
        .sort((a, b) => b.addedAt - a.addedAt)
        .slice(0, requestedLimit);

      this.logger.info(`Retrieved ${sortedTVShows.length} recently added TV episodes from Plex`);
      return sortedTVShows;
    } catch (error) {
      this.logger.error('Error fetching recently added TV shows:', error);
      return [];
    }
  }

  // ─── Season / episode access ──────────────────────────────────────

  async getTVShowSeasons(showKey: string): Promise<PlexSeason[]> {
    if (!await this.initialize()) {
      return [];
    }

    try {
      const response = await plexFetch(`${this.baseUrl}${showKey}?X-Plex-Token=${this.token}`, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        throw new Error(`Plex API error: ${response.status}`);
      }

      const data = await response.json() as PlexAPIResponse;
      return parsePlexSeasons(data);
    } catch (error) {
      this.logger.error('Error fetching TV show seasons:', error);
      return [];
    }
  }

  async getSeasonEpisodes(seasonKey: string): Promise<PlexEpisode[]> {
    if (!await this.initialize()) {
      return [];
    }

    try {
      const response = await plexFetch(`${this.baseUrl}${seasonKey}?X-Plex-Token=${this.token}`, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        throw new Error(`Plex API error: ${response.status}`);
      }

      const data = await response.json() as PlexAPIResponse;
      return parsePlexEpisodes(data);
    } catch (error) {
      this.logger.error('Error fetching season episodes:', error);
      return [];
    }
  }

  /**
   * Get TV show metadata by Plex key
   * This is used to get the parent show's TMDB ID when we have episodes
   */
  async getShowMetadata(showKey: string): Promise<PlexTVShow | null> {
    if (!await this.initialize()) {
      return null;
    }

    try {
      this.logger.serviceDebug('plex', `Fetching show metadata for key: ${showKey}`);

      const response = await plexFetch(`${this.baseUrl}${showKey}?X-Plex-Token=${this.token}`, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        this.logger.warn(`Failed to fetch show metadata for key ${showKey}: ${response.status}`);
        return null;
      }

      const data = await response.json() as PlexAPIResponse;
      const shows = parsePlexTVShows(data);

      if (shows.length > 0) {
        this.logger.serviceDebug('plex', `Retrieved show metadata: "${shows[0].title}" (TMDB ID: ${shows[0].tmdbId || 'none'})`);
        return shows[0];
      }

      return null;
    } catch (error) {
      this.logger.error(`Error fetching show metadata for key ${showKey}:`, error);
      return null;
    }
  }

  /**
   * Get all episodes for a specific TV show (for sync service)
   */
  async getEpisodesForShow(showRatingKey: string): Promise<PlexEpisode[]> {
    if (!await this.initialize()) {
      return [];
    }

    try {
      // First, get all seasons for the show
      const seasonsUrl = `${this.baseUrl}/library/metadata/${showRatingKey}/children?X-Plex-Token=${this.token}`;
      const seasonsResponse = await plexFetch(seasonsUrl, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(30000)
      });

      if (!seasonsResponse.ok) {
        this.logger.serviceDebug('plex', `Failed to get seasons for show ${showRatingKey}: ${seasonsResponse.status}`);
        return [];
      }

      const seasonsData = await seasonsResponse.json() as PlexApiResponse;
      const seasons = seasonsData?.MediaContainer?.Metadata || [];

      const episodes: PlexEpisode[] = [];

      // Get episodes for each season
      for (const season of seasons) {
        try {
          const episodesUrl = `${this.baseUrl}/library/metadata/${season.ratingKey}/children?X-Plex-Token=${this.token}`;
          const episodesResponse = await plexFetch(episodesUrl, {
            headers: { 'Accept': 'application/json' },
            signal: AbortSignal.timeout(30000)
          });

          if (!episodesResponse.ok) {
            this.logger.serviceDebug('plex', `Failed to get episodes for season ${season.ratingKey}: ${episodesResponse.status}`);
            continue;
          }

          const episodesData = await episodesResponse.json() as PlexApiResponse;
          const seasonEpisodes = episodesData?.MediaContainer?.Metadata || [];

          for (const episode of seasonEpisodes) {
            episodes.push({
              key: episode.key || '',
              ratingKey: episode.ratingKey || '',
              parentRatingKey: episode.parentRatingKey || '',
              grandparentRatingKey: episode.grandparentRatingKey || '',
              title: episode.title || '',
              index: episode.index || 0,
              parentIndex: episode.parentIndex || 0,
              duration: episode.duration,
              addedAt: episode.addedAt || 0,
              updatedAt: episode.updatedAt || 0,
              viewCount: episode.viewCount || 0,
              lastViewedAt: episode.lastViewedAt,
              summary: episode.summary,
              thumb: episode.thumb,
              art: episode.art,
              guid: episode.guid,
              originallyAvailableAt: typeof episode.originallyAvailableAt === 'string' ? episode.originallyAvailableAt : undefined
            });
          }
        } catch (error) {
          this.logger.error(`Error fetching episodes for season ${season.ratingKey}:`, error);
        }
      }

      return episodes;
    } catch (error) {
      this.logger.error(`Error fetching episodes for show ${showRatingKey}:`, error);
      return [];
    }
  }
}

export default new PlexLibraryService();
