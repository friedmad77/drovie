/**
 * Newsletter Service
 *
 * Generates and sends periodic newsletter emails to Plex users featuring
 * recently added content, discover highlights, and app promotion.
 */

import { pool } from '../../../shared/database/db';
import { isSafePlexThumbPath } from '../../plex/services/plexProxySafety';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import settingsService from './settingsService';
import newsletterRecipientService, { NewsletterRecipient } from './newsletterRecipientService';
import plexSearchService from '../../plex/services/plexSearchService';
import plexLibraryService from '../../plex/services/plexLibraryService';
import type { PlexTVShow } from '../../plex/services/plexUtils';
import { createServiceLogger } from '../../../utils/logger';
import { getActiveProvider } from './emailProviders';
import * as React from 'react';
import { render } from '@react-email/render';
import { NewsletterEmail, NewsletterEmailProps } from '../emails/NewsletterEmail';
import { posterUrl as tmdbPosterUrl } from '../../../shared/tmdb/imageUrls';
import rottenTomatoesService from '../../movies/services/rottenTomatoesService';
import { getServerName } from './serverNameService';
import { defaultAppUrl } from '../../../shared/utils/basePath';
import { PROXIED_IMAGE_HOSTS, stripTrailingSlashes, urlHostMatches } from '../../../shared/utils/safeText';

const logger = createServiceLogger('Newsletter');

// RT ratings are read through rottenTomatoesService, which owns the cache
// format (a failed lookup is stored distinguishably from a genuine absence).

// ============================================
// Types
// ============================================

export interface NewsletterMovie {
  id: number;
  title: string;
  year: number;
  posterUrl: string | null;
  plexUrl: string | null;
  addedAt: Date;
  // Rating information (prioritizes RT critics score > RT audience > TMDB)
  rating?: number;
  ratingType?: 'rt_critics' | 'rt_audience' | 'tmdb';
  // Content rating (e.g., PG-13, R, TV-MA)
  contentRating?: string;
}

export interface NewsletterTVShow {
  id: string;
  title: string;           // Show title
  year: number;            // Show year
  posterUrl: string | null;
  plexUrl: string | null;
  addedAt: Date;
  seasonNumber: number;    // Season number (e.g., 1, 2, 3)
  episodeRange: string;    // e.g., "E1-5" or "E1, E3, E7" or "Complete"
  summary: string;         // e.g., "S1 E1-5" or "S2 Complete"
  // Rating information (TMDB vote_average for TV shows)
  rating?: number;
  ratingType?: 'tmdb';
  // Content rating (e.g., TV-MA, TV-14, TV-PG)
  contentRating?: string;
}

export interface NewsletterHighlight {
  id: number;
  title: string;
  year: number | null;
  posterUrl: string | null;
  rating: number;
  ratingType?: 'rt_critics' | 'rt_audience' | 'tmdb';
  mediaType: 'movie' | 'tv';
  contentRating?: string;  // e.g., PG-13, R, TV-MA
}

export interface NewsletterContent {
  dateRange: string;
  recentMovies: NewsletterMovie[];
  recentTVShows: NewsletterTVShow[];
  discoverHighlights: NewsletterHighlight[];
}

export interface NewsletterSend {
  id: number;
  sent_at: Date;
  recipient_count: number;
  success_count: number;
  failure_count: number;
  status: 'pending' | 'sending' | 'completed' | 'failed';
  error_message: string | null;
  movies_included: number;
  tv_shows_included: number;
  highlights_included: number;
  created_at: Date;
  updated_at: Date;
}

export interface NewsletterSendResult {
  sendId: number;
  recipientCount: number;
  successCount: number;
  failureCount: number;
  status: 'completed' | 'failed';
}

// ============================================
// Helper Functions
// ============================================

/**
 * Format date range string for newsletter subject
 */
function formatDateRange(startDate: Date, endDate: Date): string {
  const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  const start = startDate.toLocaleDateString('en-US', options);
  const end = endDate.toLocaleDateString('en-US', options);
  return `${start} - ${end}`;
}

/**
 * Generate a dynamic subject line with content preview
 * Examples:
 *   "New: Inception, The Matrix + 3 more"
 *   "5 movies, 2 TV shows added this week"
 *   "Landman S2, The Secret Agent + more"
 */
function generateDynamicSubject(
  movies: { title: string }[],
  tvShows: { title: string; summary: string }[],
  serverName: string
): string {
  const movieCount = movies.length;
  const tvCount = tvShows.length;
  const totalCount = movieCount + tvCount;

  // No content - fall back to generic
  if (totalCount === 0) {
    return `What's New on ${serverName}`;
  }

  // Build a preview with up to 2 titles
  const previews: string[] = [];

  // Add first movie title if available
  if (movieCount > 0) {
    previews.push(movies[0].title);
  }

  // Add first TV show if available (use just show name, not full summary)
  if (tvCount > 0 && previews.length < 2) {
    previews.push(tvShows[0].title);
  }

  // Add second movie if we only have one preview and more movies
  if (previews.length < 2 && movieCount > 1) {
    previews.push(movies[1].title);
  }

  // Calculate how many more items beyond the previews
  const remainingCount = totalCount - previews.length;

  // Build the subject
  if (remainingCount > 0) {
    return `New: ${previews.join(', ')} + ${remainingCount} more`;
  } else if (previews.length === 2) {
    return `New: ${previews.join(' & ')}`;
  } else {
    return `New: ${previews[0]}`;
  }
}

/**
 * Format an array of episode numbers into a readable range string
 * e.g., [1, 2, 3, 5, 7, 8, 9] -> "E1-3, E5, E7-9"
 */
function formatEpisodeRange(episodes: number[]): string {
  if (episodes.length === 0) return '';

  const sorted = [...episodes].sort((a, b) => a - b);
  const ranges: string[] = [];
  let rangeStart = sorted[0];
  let rangeEnd = sorted[0];

  for (let i = 1; i <= sorted.length; i++) {
    if (i < sorted.length && sorted[i] === rangeEnd + 1) {
      // Continue the range
      rangeEnd = sorted[i];
    } else {
      // End current range and start new one
      if (rangeStart === rangeEnd) {
        ranges.push(`E${rangeStart}`);
      } else if (rangeEnd === rangeStart + 1) {
        // Two consecutive: E1, E2 instead of E1-2
        ranges.push(`E${rangeStart}`, `E${rangeEnd}`);
      } else {
        ranges.push(`E${rangeStart}-${rangeEnd}`);
      }
      if (i < sorted.length) {
        rangeStart = sorted[i];
        rangeEnd = sorted[i];
      }
    }
  }

  return ranges.join(', ');
}

// Internal type for grouped TV show data (includes thumb for processing)
interface GroupedTVShowData extends NewsletterTVShow {
  _plexThumb?: string;      // Internal: Best poster thumb path (season > show > episode)
  /**
   * Internal: SHOW-scoped TMDB id, and only set when Plex handed us a whole
   * show. Episode and season items carry ids scoped to themselves, which
   * `plexLibraryService` deliberately no longer surfaces — for those, resolve
   * the show id from `_showKey` instead.
   */
  _tmdbId?: string;
  _showKey?: string;        // Internal: Plex key/ratingKey of the parent show
  _contentRating?: string;  // Internal: Content rating (e.g., TV-MA)
}

/**
 * Plex hands back either a bare rating key ("500") or a metadata path
 * ("/library/metadata/500"); `plex_tv_shows.plex_rating_key` stores the bare
 * form. Returns undefined when there's no numeric key to extract.
 */
function ratingKeyFromPlexKey(key: string | undefined): string | undefined {
  if (!key) return undefined;
  const match = key.match(/(\d+)\/?$/);
  return match ? match[1] : undefined;
}

/**
 * Group TV show items by show AND season, extracting episode information
 * Returns one entry per show+season combination with episode range info
 */
function groupTVShowEpisodes(items: PlexTVShow[]): GroupedTVShowData[] {
  // Group by show title + season number
  // Key format: "ShowTitle|SeasonNumber"
  const seasonMap = new Map<string, {
    showTitle: string;
    showYear: number;
    seasonNumber: number;
    episodes: number[];
    latestAddedAt: number;
    tmdbId?: string;
    parentThumb?: string;      // Season poster (preferred)
    grandparentThumb?: string; // Show poster (fallback)
    thumb?: string;            // Episode screenshot (last resort)
    showKey?: string;
    contentRating?: string;    // Content rating (e.g., TV-MA, TV-14)
  }>();

  for (const item of items) {
    // Determine show title and season number based on item type
    const showTitle = item.showTitle || item.title;
    const seasonNumber = item.seasonIndex || 1;
    const episodeNumber = item.episodeIndex;

    // Create a unique key for this show+season combination
    const key = `${showTitle}|${seasonNumber}`;

    const existing = seasonMap.get(key);

    if (existing) {
      // Add episode to existing season group
      if (episodeNumber && !existing.episodes.includes(episodeNumber)) {
        existing.episodes.push(episodeNumber);
      }
      // Track the most recent addedAt
      if (item.addedAt > existing.latestAddedAt) {
        existing.latestAddedAt = item.addedAt;
      }
      // Capture poster thumbs if not already set (prioritize season > show > episode)
      if (!existing.parentThumb && item.parentThumb) {
        existing.parentThumb = item.parentThumb;
      }
      if (!existing.grandparentThumb && item.grandparentThumb) {
        existing.grandparentThumb = item.grandparentThumb;
      }
      if (!existing.thumb && item.thumb) {
        existing.thumb = item.thumb;
      }
      // Always try to capture tmdbId if not already set
      if (!existing.tmdbId && item.tmdbId) {
        existing.tmdbId = item.tmdbId;
      }
      // Capture content rating if not already set
      if (!existing.contentRating && item.contentRating) {
        existing.contentRating = item.contentRating;
      }
    } else {
      // Create new season group
      seasonMap.set(key, {
        showTitle,
        showYear: item.year || new Date().getFullYear(),
        seasonNumber,
        episodes: episodeNumber ? [episodeNumber] : [],
        latestAddedAt: item.addedAt,
        tmdbId: item.tmdbId,
        parentThumb: item.parentThumb,       // Season poster (preferred)
        grandparentThumb: item.grandparentThumb, // Show poster (fallback)
        thumb: item.thumb,                   // Episode screenshot (last resort)
        showKey: item.showKey || item.ratingKey,
        contentRating: item.contentRating,   // Content rating (e.g., TV-MA)
      });
    }
  }

  // Convert to GroupedTVShowData format (extends NewsletterTVShow with internal fields)
  const groupedShows: GroupedTVShowData[] = [];

  for (const [key, data] of seasonMap) {
    const episodeRange = data.episodes.length > 0
      ? formatEpisodeRange(data.episodes)
      : 'Complete';

    // Format summary as "S1 E1-5" or "S2 Complete"
    const summary = data.episodes.length > 0
      ? `S${data.seasonNumber} ${episodeRange}`
      : `S${data.seasonNumber} Complete`;

    // Choose best poster: season poster > show poster > episode screenshot
    const bestThumb = data.parentThumb || data.grandparentThumb || data.thumb;

    groupedShows.push({
      id: key,
      title: data.showTitle,
      year: data.showYear,
      posterUrl: null,   // Will be populated in the URL enrichment step
      plexUrl: null,     // Will be populated later
      addedAt: new Date(data.latestAddedAt * 1000),
      seasonNumber: data.seasonNumber,
      episodeRange,
      summary,
      _plexThumb: bestThumb,  // Internal: best available poster (season > show > episode)
      _tmdbId: data.tmdbId,   // Internal: pass through for fallback lookup
      _showKey: data.showKey, // Internal: resolves to the show's TMDB id below
      _contentRating: data.contentRating,  // Internal: content rating (e.g., TV-MA)
    });
  }

  // Sort by most recently added
  return groupedShows.sort(
    (a, b) => b.addedAt.getTime() - a.addedAt.getTime()
  );
}

/**
 * Proxy external image URLs through our server for email compatibility
 * @param imageUrl - The external image URL to proxy
 * @param baseUrl - The base URL for the proxy endpoint (from email_app_url setting)
 */
function getProxiedImageUrl(imageUrl: string | null | undefined, baseUrl: string): string | null {
  if (!imageUrl) return null;

  const needsProxy =
    urlHostMatches(imageUrl, PROXIED_IMAGE_HOSTS);

  if (!needsProxy) {
    return imageUrl;
  }

  return `${baseUrl}/api/plex/proxy-image?url=${encodeURIComponent(imageUrl)}`;
}

/**
 * Get proxied URL for Plex thumbnail images
 * Plex thumb paths look like: /library/metadata/12345/thumb/1234567890
 * @param thumbPath - The Plex thumb path
 * @param baseUrl - The base URL for the proxy endpoint (from email_app_url setting)
 */
function getProxiedPlexThumbUrl(thumbPath: string | null | undefined, baseUrl: string): string | null {
  if (!thumbPath) return null;

  // Validate it looks like a Plex thumb path
  if (!isSafePlexThumbPath(thumbPath)) {
    return null;
  }

  return `${baseUrl}/api/plex/proxy-thumb?path=${encodeURIComponent(thumbPath)}`;
}

// ============================================
// Newsletter Service Class
// ============================================

class NewsletterService {
  /**
   * Generate newsletter content from Plex and discover sources
   */
  async generateNewsletterContent(): Promise<NewsletterContent> {
    logger.info('Generating newsletter content');

    // Get settings
    const lookbackDays = parseInt(
      (await settingsService.getSetting('newsletter_lookback_days'))?.value || '7'
    );
    const maxMovies = parseInt(
      (await settingsService.getSetting('newsletter_max_movies'))?.value || '8'
    );
    const maxTVShows = parseInt(
      (await settingsService.getSetting('newsletter_max_tv_shows'))?.value || '6'
    );
    const maxHighlights = parseInt(
      (await settingsService.getSetting('newsletter_max_highlights'))?.value || '5'
    );

    // Get the base URL for image proxying (used in email templates)
    const appUrlSetting = await settingsService.getSetting('email_app_url');
    const rawBaseUrl = appUrlSetting?.value || process.env.APP_URL || defaultAppUrl();
    const baseUrl = stripTrailingSlashes(rawBaseUrl); // Remove trailing slashes

    logger.info(`Newsletter settings: lookbackDays=${lookbackDays}, maxMovies=${maxMovies}, maxTVShows=${maxTVShows}, maxHighlights=${maxHighlights}, baseUrl=${baseUrl}`);

    // Calculate date range
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - lookbackDays);

    // Fetch recently added content from Plex
    const [plexMovies, plexTVShows] = await Promise.all([
      this.getRecentlyAddedMovies(lookbackDays, maxMovies, baseUrl),
      this.getRecentlyAddedTVShows(lookbackDays, maxTVShows, baseUrl),
    ]);

    // Fetch discover highlights
    const highlights = await this.getDiscoverHighlights(maxHighlights, baseUrl);

    const content: NewsletterContent = {
      dateRange: formatDateRange(startDate, endDate),
      recentMovies: plexMovies,
      recentTVShows: plexTVShows,
      discoverHighlights: highlights,
    };

    logger.info(
      `Generated newsletter content: ${plexMovies.length} movies, ${plexTVShows.length} TV shows, ${highlights.length} highlights`
    );

    return content;
  }

  /**
   * Get recently added movies from Plex
   */
  private async getRecentlyAddedMovies(
    lookbackDays: number,
    maxMovies: number,
    baseUrl: string
  ): Promise<NewsletterMovie[]> {
    try {
      logger.debug(`Fetching up to ${maxMovies * 2} movies from Plex for newsletter`);
      const plexMovies = await plexLibraryService.getRecentlyAddedMovies(maxMovies * 2);
      logger.debug(`Plex returned ${plexMovies.length} movies`);

      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - lookbackDays);
      const cutoffTimestamp = Math.floor(cutoffDate.getTime() / 1000);

      // Filter to only include movies added within lookback period, sorted DESC by addedAt
      const filteredMovies = plexMovies.filter((movie) => movie.addedAt >= cutoffTimestamp);
      logger.debug(`After lookback filter (${lookbackDays} days): ${filteredMovies.length} movies`);

      const recentMovies = filteredMovies
        .sort((a, b) => b.addedAt - a.addedAt)  // Most recent first
        .slice(0, maxMovies);
      logger.info(`Newsletter movies: returning ${recentMovies.length} of ${filteredMovies.length} available (max: ${maxMovies})`);

      // Get Plex URLs, poster paths, and ratings for each movie
      const moviesWithUrls: NewsletterMovie[] = await Promise.all(
        recentMovies.map(async (movie) => {
          let plexUrl: string | null = null;
          let posterUrl: string | null = null;
          let rating: number | undefined;
          let ratingType: 'rt_critics' | 'rt_audience' | 'tmdb' | undefined;

          try {
            plexUrl = await plexSearchService.getMovieDirectUrl(movie.title, movie.year);
          } catch {
            logger.debug(`Could not get Plex URL for movie: ${movie.title}`);
          }

          // PRIMARY: Use Plex's own thumb image (most reliable for recently added content)
          if (movie.thumb) {
            posterUrl = getProxiedPlexThumbUrl(movie.thumb, baseUrl);
            if (posterUrl) {
              logger.debug(`Using Plex thumb for movie: ${movie.title}`);
            }
          }

          // FALLBACK 1: Try TMDB cache if no Plex thumb
          if (!posterUrl && movie.tmdbId) {
            try {
              const posterResult = await pool.query(
                `SELECT poster_path FROM tmdb_cache
                 WHERE tmdb_id = $1 AND media_type = 'movie' LIMIT 1`,
                [Number(movie.tmdbId)]
              );
              if (posterResult.rows[0]?.poster_path) {
                posterUrl = getProxiedImageUrl(
                  tmdbPosterUrl(posterResult.rows[0].poster_path)!,
                  baseUrl
                );
              }
            } catch (error) {
              // warn, not debug: these queries silently referenced non-existent
              // columns for a long time precisely because the failure was swallowed.
              logger.warn(`Could not get poster from TMDB cache for: ${movie.title}`, error);
            }
          }

          // FALLBACK 2: Try requests table if not in cache
          if (!posterUrl && movie.tmdbId) {
            try {
              const requestResult = await pool.query(
                `SELECT poster_path FROM requests WHERE tmdb_id = $1 LIMIT 1`,
                [parseInt(movie.tmdbId)]
              );
              if (requestResult.rows[0]?.poster_path) {
                posterUrl = getProxiedImageUrl(
                  tmdbPosterUrl(requestResult.rows[0].poster_path)!,
                  baseUrl
                );
              }
            } catch {
              logger.debug(`Could not get poster from requests for: ${movie.title}`);
            }
          }

          // Fetch ratings - prioritize RT critics > RT audience > TMDB
          // First try RT rating from cache using IMDB ID
          if (movie.imdbId) {
            try {
              // Via the service, not a raw cache read: the cache now stores a
              // failure marker distinct from a genuine "no rating", and only
              // the service knows how to tell them apart. Cache-only, so this
              // still makes no OMDb call.
              const rtData = await rottenTomatoesService.fetchRatingsCacheOnly(movie.imdbId);
              if (rtData) {
                if (typeof rtData.critics_score === 'number') {
                  rating = rtData.critics_score;
                  ratingType = 'rt_critics';
                  logger.debug(`Using RT critics score (${rating}%) for ${movie.title}`);
                } else if (typeof rtData.audience_score === 'number') {
                  rating = rtData.audience_score;
                  ratingType = 'rt_audience';
                  logger.debug(`Using RT audience score (${rating}%) for ${movie.title}`);
                }
              }
            } catch {
              logger.debug(`Could not get RT rating from cache for: ${movie.title}`);
            }
          }

          // Fallback to TMDB rating from Plex or cache
          if (rating === undefined) {
            // Try to get TMDB vote_average from cache
            if (movie.tmdbId) {
              try {
                const tmdbResult = await pool.query(
                  `SELECT vote_average FROM tmdb_cache
                   WHERE tmdb_id = $1 AND media_type = 'movie' LIMIT 1`,
                  [Number(movie.tmdbId)]
                );
                if (tmdbResult.rows[0]?.vote_average) {
                  const voteAverage = parseFloat(tmdbResult.rows[0].vote_average);
                  if (!isNaN(voteAverage) && voteAverage > 0) {
                    // Convert TMDB 0-10 scale to percentage (0-100)
                    rating = Math.round(voteAverage * 10);
                    ratingType = 'tmdb';
                    logger.debug(`Using TMDB rating (${rating}%) for ${movie.title}`);
                  }
                }
              } catch (error) {
                logger.warn(`Could not get TMDB rating from cache for: ${movie.title}`, error);
              }
            }
            // Use Plex's own rating if available (already 0-10 scale)
            if (rating === undefined && movie.rating) {
              rating = Math.round(movie.rating * 10);
              ratingType = 'tmdb'; // Plex uses TMDB ratings
              logger.debug(`Using Plex rating (${rating}%) for ${movie.title}`);
            }
          }

          return {
            id: movie.tmdbId ? parseInt(movie.tmdbId) : 0,
            title: movie.title,
            year: movie.year,
            posterUrl,
            plexUrl,
            addedAt: new Date(movie.addedAt * 1000),
            rating,
            ratingType,
            contentRating: movie.contentRating,
          };
        })
      );

      return moviesWithUrls;
    } catch (error) {
      logger.error('Error getting recently added movies:', error);
      return [];
    }
  }

  /**
   * Get recently added TV shows from Plex
   * Groups by show+season and includes season/episode information
   */
  private async getRecentlyAddedTVShows(
    lookbackDays: number,
    maxShows: number,
    baseUrl: string
  ): Promise<NewsletterTVShow[]> {
    try {
      // Fetch more items to ensure we have enough after grouping by season
      logger.debug(`Fetching up to ${maxShows * 4} TV episodes from Plex for newsletter`);
      const plexShows = await plexLibraryService.getRecentlyAddedTVShows(maxShows * 4);
      logger.debug(`Plex returned ${plexShows.length} TV episodes`);

      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - lookbackDays);
      const cutoffTimestamp = Math.floor(cutoffDate.getTime() / 1000);

      // Filter to only include items added within lookback period
      const recentShows = plexShows.filter((show) => show.addedAt >= cutoffTimestamp);
      logger.debug(`After lookback filter (${lookbackDays} days): ${recentShows.length} TV episodes`);

      // Group by show+season and extract episode info
      const groupedShows = groupTVShowEpisodes(recentShows);
      logger.debug(`After grouping by show+season: ${groupedShows.length} show/season combos`);

      // Limit to maxShows after grouping (each group = one show+season combo)
      const limitedShows = groupedShows.slice(0, maxShows);
      logger.info(`Newsletter TV shows: returning ${limitedShows.length} of ${groupedShows.length} available (max: ${maxShows})`);

      // Resolve each group's SHOW-level TMDB id from plex_tv_shows, keyed by the
      // parent show's rating key. A recently-added TV listing is mostly episodes,
      // and an episode's own Plex GUID points at the episode's TMDB entry — using
      // that as a show id silently resolves to an unrelated show (TMDB's episode
      // and show id spaces overlap). Same pattern as /plex/continue-watching.
      const showRatingKeys = Array.from(new Set(
        limitedShows
          .map(s => ratingKeyFromPlexKey(s._showKey))
          .filter((rk): rk is string => !!rk)
      ));
      const showTmdbIdByRk = new Map<string, number>();
      if (showRatingKeys.length > 0) {
        try {
          const result = await pool.query(
            'SELECT plex_rating_key, tmdb_id FROM plex_tv_shows WHERE plex_rating_key = ANY($1::text[]) AND tmdb_id IS NOT NULL',
            [showRatingKeys]
          );
          for (const row of result.rows) {
            showTmdbIdByRk.set(String(row.plex_rating_key), Number(row.tmdb_id));
          }
        } catch (error) {
          logger.warn('Failed to look up TV show TMDB IDs for newsletter enrichment:', error);
        }
      }

      // Get Plex URLs, posters, and ratings for each show+season
      const showsWithUrls: NewsletterTVShow[] = await Promise.all(
        limitedShows.map(async (show) => {
          let plexUrl: string | null = null;
          let posterUrl: string | null = null;
          let rating: number | undefined;
          let ratingType: 'tmdb' | undefined;

          // Use internal fields passed through from grouping function
          const plexThumb = show._plexThumb;
          // Prefer a show-item's own id; otherwise the id resolved from the
          // parent show above. Both are show-scoped — never an episode's.
          const showRk = ratingKeyFromPlexKey(show._showKey);
          const tmdbId = show._tmdbId
            ? Number(show._tmdbId)
            : (showRk ? showTmdbIdByRk.get(showRk) : undefined);

          try {
            plexUrl = await plexSearchService.getTVShowDirectUrl(show.title, show.year);
          } catch {
            logger.debug(`Could not get Plex URL for TV show: ${show.title}`);
          }

          // PRIMARY: Use Plex's own thumb image (season/episode poster)
          if (plexThumb) {
            posterUrl = getProxiedPlexThumbUrl(plexThumb, baseUrl);
            if (posterUrl) {
              logger.debug(`Using Plex thumb for TV show: ${show.title} ${show.summary}`);
            }
          }

          // FALLBACK 1: Try TMDB cache if no Plex thumb
          if (!posterUrl && tmdbId) {
            try {
              const posterResult = await pool.query(
                `SELECT poster_path FROM tmdb_cache
                 WHERE tmdb_id = $1 AND media_type = 'tv' LIMIT 1`,
                [tmdbId]
              );
              if (posterResult.rows[0]?.poster_path) {
                posterUrl = getProxiedImageUrl(
                  tmdbPosterUrl(posterResult.rows[0].poster_path)!,
                  baseUrl
                );
              }
            } catch (error) {
              logger.warn(`Could not get poster from TMDB cache for: ${show.title}`, error);
            }
          }

          // FALLBACK 2: Try tv_shows metadata table if not in cache
          if (!posterUrl && tmdbId) {
            try {
              const showResult = await pool.query(
                `SELECT poster_path FROM tv_shows WHERE tmdb_id = $1 LIMIT 1`,
                [tmdbId]
              );
              if (showResult.rows[0]?.poster_path) {
                posterUrl = getProxiedImageUrl(
                  tmdbPosterUrl(showResult.rows[0].poster_path)!,
                  baseUrl
                );
              }
            } catch (error) {
              logger.warn(`Could not get poster from tv_shows for: ${show.title}`, error);
            }
          }

          // Fetch TMDB rating from cache
          if (tmdbId) {
            try {
              const tmdbResult = await pool.query(
                `SELECT vote_average FROM tmdb_cache
                 WHERE tmdb_id = $1 AND media_type = 'tv' LIMIT 1`,
                [tmdbId]
              );
              if (tmdbResult.rows[0]?.vote_average) {
                const voteAverage = parseFloat(tmdbResult.rows[0].vote_average);
                if (!isNaN(voteAverage) && voteAverage > 0) {
                  // Convert TMDB 0-10 scale to percentage (0-100)
                  rating = Math.round(voteAverage * 10);
                  ratingType = 'tmdb';
                  logger.debug(`Using TMDB rating (${rating}%) for ${show.title}`);
                }
              }
            } catch (error) {
              logger.warn(`Could not get TMDB rating from cache for: ${show.title}`, error);
            }
          }

          // Return clean NewsletterTVShow without internal fields
          return {
            id: show.id,
            title: show.title,
            year: show.year,
            posterUrl,
            plexUrl,
            addedAt: show.addedAt,
            seasonNumber: show.seasonNumber,
            episodeRange: show.episodeRange,
            rating,
            ratingType,
            summary: show.summary,
            contentRating: show._contentRating,
          };
        })
      );

      return showsWithUrls;
    } catch (error) {
      logger.error('Error getting recently added TV shows:', error);
      return [];
    }
  }

  /**
   * Get discover highlights from configured sources
   */
  private async getDiscoverHighlights(
    maxHighlights: number,
    baseUrl: string
  ): Promise<NewsletterHighlight[]> {
    try {
      const sourcesJson =
        (await settingsService.getSetting('newsletter_highlight_sources'))?.value ||
        '["streaming","trending"]';
      const sources: string[] = JSON.parse(sourcesJson);

      const highlights: NewsletterHighlight[] = [];

      // Fetch from configured sources
      for (const source of sources) {
        if (highlights.length >= maxHighlights) break;

        try {
          const sourceHighlights = await this.getHighlightsFromSource(source, baseUrl);
          for (const highlight of sourceHighlights) {
            if (highlights.length >= maxHighlights) break;
            // Avoid duplicates
            if (!highlights.find((h) => h.id === highlight.id)) {
              highlights.push(highlight);
            }
          }
        } catch (error) {
          logger.warn(`Error fetching highlights from source ${source}:`, error);
        }
      }

      return highlights;
    } catch (error) {
      logger.error('Error getting discover highlights:', error);
      return [];
    }
  }

  /**
   * Get highlights from a specific source
   * Prioritizes Rotten Tomatoes critics score over TMDB ratings when available
   */
  private async getHighlightsFromSource(
    source: string,
    baseUrl: string
  ): Promise<NewsletterHighlight[]> {
    const tmdbApiKey = (await settingsService.getSetting('tmdb_api_key'))?.value;

    if (!tmdbApiKey) {
      logger.warn('TMDB API key not configured, skipping highlights');
      return [];
    }


    try {
      let endpoint = '';

      switch (source) {
        case 'trending':
          endpoint = '/trending/movie/week';
          break;
        case 'streaming':
        case 'now_playing':
        case 'in_theaters':
          endpoint = '/movie/now_playing';
          break;
        case 'popular':
          endpoint = '/movie/popular';
          break;
        case 'top_rated':
          endpoint = '/movie/top_rated';
          break;
        default:
          logger.debug(`Unknown highlight source: ${source}`);
          return [];
      }

      const response = await tmdbGet(`${endpoint}`, {
        params: {
          api_key: tmdbApiKey,
          language: 'en-US',
          page: 1,
        },
      });

      const results = response.data.results || [];
      const topResults = results.slice(0, 10);

      // Fetch IMDB IDs and RT ratings for each movie
      const highlights: NewsletterHighlight[] = await Promise.all(
        topResults.map(
          async (item: {
            id: number;
            title?: string;
            name?: string;
            release_date?: string;
            first_air_date?: string;
            poster_path?: string;
            vote_average: number;
          }) => {
            // Convert TMDB 0-10 scale to percentage (0-100) for consistent display
            let rating = Math.round(item.vote_average * 10);
            let ratingSource = 'tmdb';

            let contentRating: string | undefined;

            // Try to get RT rating (prioritize critics score) and content rating
            try {
              // Get movie details including IMDB ID and release dates (for content rating)
              const detailsResponse = await tmdbGet(`/movie/${item.id}`,
                {
                  params: {
                    api_key: tmdbApiKey,
                    language: 'en-US',
                    append_to_response: 'release_dates',
                  },
                }
              );

              // Extract US content rating from release_dates
              const releaseDates = detailsResponse.data.release_dates?.results;
              if (releaseDates) {
                const usRelease = releaseDates.find(
                  (r: { iso_3166_1: string }) => r.iso_3166_1 === 'US'
                );
                if (usRelease?.release_dates) {
                  // Find theatrical or digital release with certification
                  const certifiedRelease = usRelease.release_dates.find(
                    (rd: { certification: string }) => rd.certification
                  );
                  if (certifiedRelease?.certification) {
                    contentRating = certifiedRelease.certification;
                  }
                }
              }

              const imdbId = detailsResponse.data.imdb_id;
              if (imdbId) {
                // Look up RT rating from cache (cache-only, no API calls). Via the
                // service so the failure marker is not mistaken for a rating.
                const rtData = await rottenTomatoesService.fetchRatingsCacheOnly(imdbId);

                if (rtData) {
                  // Prioritize critics score, then audience score
                  if (typeof rtData.critics_score === 'number') {
                    rating = rtData.critics_score;
                    ratingSource = 'rt_critics';
                    logger.debug(
                      `Using RT critics score (${rating}%) for ${item.title}`
                    );
                  } else if (typeof rtData.audience_score === 'number') {
                    rating = rtData.audience_score;
                    ratingSource = 'rt_audience';
                    logger.debug(
                      `Using RT audience score (${rating}%) for ${item.title}`
                    );
                  }
                }
              }
            } catch (error) {
              // Non-critical: fall back to TMDB rating
              logger.debug(
                `Could not fetch details for ${item.title}, using TMDB: ${error}`
              );
            }

            return {
              id: item.id,
              title: item.title || item.name || 'Unknown',
              year: item.release_date
                ? parseInt(item.release_date.split('-')[0])
                : item.first_air_date
                ? parseInt(item.first_air_date.split('-')[0])
                : null,
              posterUrl: item.poster_path
                ? getProxiedImageUrl(tmdbPosterUrl(item.poster_path)!, baseUrl)
                : null,
              rating,
              ratingType: ratingSource as 'rt_critics' | 'rt_audience' | 'tmdb',
              mediaType: 'movie' as const,
              contentRating,
            };
          }
        )
      );

      return highlights;
    } catch (error) {
      logger.error(`Error fetching from TMDB ${source}:`, error);
      return [];
    }
  }

  /**
   * Send newsletter to all subscribed recipients
   * @param preview - Whether this is a preview send
   * @param previewEmail - Email address for preview
   * @param previewIsAppUser - For previews, whether to show app user or non-app user version
   */
  async sendNewsletter(
    preview: boolean = false,
    previewEmail?: string,
    previewIsAppUser: boolean = true
  ): Promise<NewsletterSendResult> {
    logger.info(preview ? `Sending newsletter preview (isAppUser: ${previewIsAppUser})` : 'Starting newsletter send');

    // Create send record
    const sendRecord = await this.createSendRecord();

    try {
      // Generate content
      const content = await this.generateNewsletterContent();

      // Update record with content counts
      await this.updateSendRecord(sendRecord.id, {
        movies_included: content.recentMovies.length,
        tv_shows_included: content.recentTVShows.length,
        highlights_included: content.discoverHighlights.length,
        status: 'sending',
      });

      // Get recipients
      let recipients: NewsletterRecipient[];
      if (preview && previewEmail) {
        // For preview, create a mock recipient with the specified isAppUser setting
        recipients = [
          {
            id: 0,
            plex_user_id: 'preview',
            email: previewEmail,
            username: 'Preview User',
            display_name: 'Preview User',
            thumb: null,
            is_subscribed: true,
            unsubscribed_at: null,
            unsubscribe_token: 'preview-token',
            is_app_user: previewIsAppUser,
            is_owner: false,
            app_user_id: previewIsAppUser ? 1 : null, // Mock app user ID if app user
            last_seen_at: new Date(),
            last_synced_at: new Date(),
            created_at: new Date(),
            updated_at: new Date(),
          },
        ];
      } else {
        recipients = await newsletterRecipientService.getSubscribedRecipients();
      }

      if (recipients.length === 0) {
        logger.warn('No recipients found for newsletter');
        await this.updateSendRecord(sendRecord.id, {
          status: 'completed',
          recipient_count: 0,
        });
        return {
          sendId: sendRecord.id,
          recipientCount: 0,
          successCount: 0,
          failureCount: 0,
          status: 'completed',
        };
      }

      // Update recipient count
      await this.updateSendRecord(sendRecord.id, {
        recipient_count: recipients.length,
      });

      // Get app URL for links (without trailing slash for consistent URL construction)
      const appUrlSetting = await settingsService.getSetting('email_app_url');
      const rawAppUrl = appUrlSetting?.value || process.env.APP_URL || defaultAppUrl();
      const appUrl = stripTrailingSlashes(rawAppUrl); // Remove trailing slashes

      // Send to each recipient
      let successCount = 0;
      let failureCount = 0;
      let skippedCount = 0;

      for (const recipient of recipients) {
        try {
          // Check app user's newsletter preference before sending
          if (recipient.is_app_user && recipient.app_user_id) {
            const isEnabled = await this.isAppUserNewsletterEnabled(recipient.app_user_id);
            if (!isEnabled) {
              logger.debug(`Skipping ${recipient.email} - newsletter disabled in user preferences`);
              skippedCount++;
              continue;
            }
          }

          await this.sendToRecipient(recipient, content, appUrl);
          successCount++;
          logger.debug(`Newsletter sent to ${recipient.email}`);
        } catch (error) {
          failureCount++;
          logger.error(`Failed to send newsletter to ${recipient.email}:`, error);
        }
      }

      if (skippedCount > 0) {
        logger.info(`Skipped ${skippedCount} recipients who disabled newsletter in preferences`);
      }

      // Update final status
      const finalStatus = failureCount === recipients.length ? 'failed' : 'completed';
      await this.updateSendRecord(sendRecord.id, {
        success_count: successCount,
        failure_count: failureCount,
        status: finalStatus,
      });

      // Update last sent timestamp (only for real sends, not previews)
      if (!preview) {
        await settingsService.updateSetting(
          'newsletter_last_sent_at',
          new Date().toISOString()
        );
      }

      logger.info(
        `Newsletter ${preview ? 'preview ' : ''}send complete: ${successCount} success, ${failureCount} failed`
      );

      return {
        sendId: sendRecord.id,
        recipientCount: recipients.length,
        successCount,
        failureCount,
        status: finalStatus,
      };
    } catch (error) {
      logger.error('Newsletter send failed:', error);
      await this.updateSendRecord(sendRecord.id, {
        status: 'failed',
        error_message: error instanceof Error ? error.message : 'Unknown error',
      });
      throw error;
    }
  }

  /**
   * Check if an app user has newsletter enabled in their preferences
   */
  private async isAppUserNewsletterEnabled(appUserId: number): Promise<boolean> {
    try {
      const result = await pool.query(
        `SELECT COALESCE(email_newsletter, true) as email_newsletter
         FROM user_notification_preferences
         WHERE user_id = $1
         LIMIT 1`,
        [appUserId]
      );
      // Default to true if no preference record exists
      return result.rows.length === 0 || result.rows[0].email_newsletter === true;
    } catch (error) {
      logger.error('Error checking app user newsletter preference:', error);
      // Default to true on error to not block sending
      return true;
    }
  }

  /**
   * Send newsletter to a single recipient
   */
  private async sendToRecipient(
    recipient: NewsletterRecipient,
    content: NewsletterContent,
    appUrl: string
  ): Promise<void> {
    // Get pending request count for app users
    let pendingRequestCount = 0;
    if (recipient.is_app_user && recipient.app_user_id) {
      pendingRequestCount = await newsletterRecipientService.getPendingRequestCount(
        recipient.app_user_id
      );
    }

    // Build unsubscribe URL using the recipient's token
    // For preview recipients (id=0), generate a placeholder token
    const unsubscribeToken = recipient.id !== 0 ? recipient.unsubscribe_token : 'preview-token';
    const unsubscribeUrl = `${appUrl}/api/newsletter/unsubscribe/${unsubscribeToken}`;

    // Build email props
    const props: NewsletterEmailProps = {
      recipientName: recipient.display_name || recipient.username || 'Friend',
      dateRange: content.dateRange,
      recentMovies: content.recentMovies,
      recentTVShows: content.recentTVShows,
      discoverHighlights: content.discoverHighlights,
      isAppUser: recipient.is_app_user,
      pendingRequestCount,
      appUrl,
      unsubscribeUrl,
    };

    // Generate dynamic subject line with content preview
    const serverName = await getServerName();
    const subject = generateDynamicSubject(content.recentMovies, content.recentTVShows, serverName);

    // Render React Email to HTML
    const html = await render(React.createElement(NewsletterEmail, props));

    // Send via email provider
    const provider = await getActiveProvider();
    const result = await provider.sendEmail({
      to: recipient.email,
      toName: recipient.display_name || recipient.username || undefined,
      subject,
      bodyHtml: html,
      bodyText: this.generatePlainTextVersion(content, serverName, unsubscribeUrl),
    });

    if (!result.success) {
      throw new Error(result.error?.message || 'Email send failed');
    }
  }

  /**
   * Generate plain text version of newsletter
   */
  private generatePlainTextVersion(content: NewsletterContent, serverName: string, unsubscribeUrl?: string): string {
    const lines: string[] = [
      `What's New on ${serverName} - ${content.dateRange}`,
      '',
    ];

    if (content.recentMovies.length > 0) {
      lines.push('RECENTLY ADDED MOVIES');
      lines.push('-'.repeat(30));
      for (const movie of content.recentMovies) {
        lines.push(`• ${movie.title} (${movie.year})`);
      }
      lines.push('');
    }

    if (content.recentTVShows.length > 0) {
      lines.push('RECENTLY ADDED TV SHOWS');
      lines.push('-'.repeat(30));
      for (const show of content.recentTVShows) {
        lines.push(`• ${show.title} (${show.year}) - ${show.summary}`);
      }
      lines.push('');
    }

    if (content.discoverHighlights.length > 0) {
      lines.push('DISCOVER HIGHLIGHTS');
      lines.push('-'.repeat(30));
      for (const highlight of content.discoverHighlights) {
        lines.push(`• ${highlight.title} (${highlight.year || 'N/A'}) - ⭐ ${highlight.rating}`);
      }
      lines.push('');
    }

    lines.push(`Visit ${serverName} to explore and request more content!`);
    lines.push('');
    lines.push('-'.repeat(30));
    if (unsubscribeUrl) {
      lines.push(`Unsubscribe from this newsletter: ${unsubscribeUrl}`);
    }

    return lines.join('\n');
  }

  /**
   * Create a new send record
   */
  private async createSendRecord(): Promise<NewsletterSend> {
    const result = await pool.query(
      `INSERT INTO newsletter_sends (status)
       VALUES ('pending')
       RETURNING *`
    );
    return result.rows[0];
  }

  /**
   * Update send record
   */
  private async updateSendRecord(
    id: number,
    updates: Partial<Omit<NewsletterSend, 'id' | 'created_at' | 'updated_at'>>
  ): Promise<void> {
    const setClauses: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    for (const [key, value] of Object.entries(updates)) {
      setClauses.push(`${key} = $${paramIndex}`);
      values.push(value);
      paramIndex++;
    }

    if (setClauses.length === 0) return;

    values.push(id);

    await pool.query(
      `UPDATE newsletter_sends
       SET ${setClauses.join(', ')}
       WHERE id = $${paramIndex}`,
      values
    );
  }

  /**
   * Get newsletter send history
   */
  async getNewsletterHistory(limit: number = 10): Promise<NewsletterSend[]> {
    const result = await pool.query(
      `SELECT * FROM newsletter_sends
       ORDER BY sent_at DESC
       LIMIT $1`,
      [limit]
    );
    return result.rows;
  }

  /**
   * Check if newsletter should be sent based on schedule
   */
  async shouldSendNewsletter(): Promise<boolean> {
    try {
      const enabled =
        (await settingsService.getSetting('newsletter_enabled'))?.value === 'true';
      if (!enabled) return false;

      const frequencyDays = parseInt(
        (await settingsService.getSetting('newsletter_frequency_days'))?.value || '7'
      );
      const lastSentAt =
        (await settingsService.getSetting('newsletter_last_sent_at'))?.value;

      if (!lastSentAt) {
        return true; // Never sent
      }

      const lastSent = new Date(lastSentAt);
      const daysSinceLastSend =
        (Date.now() - lastSent.getTime()) / (1000 * 60 * 60 * 24);

      return daysSinceLastSend >= frequencyDays;
    } catch (error) {
      logger.error('Error checking if newsletter should send:', error);
      return false;
    }
  }

  /**
   * Send preview email to admin
   * @param email - Email address to send preview to
   * @param isAppUser - Whether to preview as an app user (default: true)
   */
  async sendPreviewEmail(email: string, isAppUser: boolean = true): Promise<void> {
    await this.sendNewsletter(true, email, isAppUser);
  }
}

export default new NewsletterService();
