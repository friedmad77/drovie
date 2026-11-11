import { createServiceLogger } from '../../../utils/logger';
import settingsService from '../../admin/services/settingsService';
import torrentFilteringService, { FilteringStats, TorrentFilterDecision } from './torrentFilteringService';
import torrentScoringService, { MediaType } from './torrentScoringService';
import { pool } from '../../../shared/database/db';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { showQueryVariants } from '../../../shared/utils/torrentMatching';

const logger = createServiceLogger('TorrentSearch');

/**
 * Torrent result from Jackett
 */
export interface TorrentResult {
  title: string;
  size: number; // in bytes
  seeders: number;
  leechers: number;
  downloadUrl: string;
  detailsUrl?: string;
  tracker: string;
  quality?: string;
  resolution?: string;
  source?: string;
}

/**
 * Selected torrent with scoring information
 */
export interface SelectedTorrent extends TorrentResult {
  score: {
    total: number;
    breakdown: {
      quality: number;
      seeders: number;
      size: number;
      source: number;
    };
  };
  confidence: 'high' | 'medium' | 'low';
  warnings?: string[];
  index: number; // Index in the torrents array for reference
}

/**
 * Jackett API response structure
 */
interface JackettResponse {
  Results: Array<{
    Title: string;
    Size: number;
    Seeders: number;
    Peers: number;
    Link: string;
    Tracker: string;
    CategoryDesc: string;
    Comments?: string;
    Guid?: string;
    Details?: string;
  }>;
}

/**
 * Request item for torrent search
 */
export interface RequestItem {
  id: number;
  type: 'movie' | 'episode';
  tmdb_id: number;
  title: string;
  year?: number;
  imdb_id?: string;
  show_name?: string;
  season_number?: number;
  episode_number?: number;
  episode_title?: string;
}

/**
 * Torrent Search Service
 *
 * Handles all torrent searching via Jackett API, including:
 * - Individual movie/episode searches
 * - Season pack searches
 * - Torrent filtering and scoring
 * - Best torrent selection
 */
class TorrentSearchService {
  private static readonly JACKETT_SEARCH_PATH = '/api/v2.0/indexers/all/results';
  private searchDelayMs = 500;

  /**
   * Search torrents for a single request (movie or episode)
   */
  async searchForRequest(request: RequestItem): Promise<{
    torrents: TorrentResult[];
    filteringStats?: FilteringStats;
    filteringDecisions?: TorrentFilterDecision[];
    searchQuery: string;
    error?: string;
  }> {
    const jackettConfig = await settingsService.getJackettConfig();

    if (!jackettConfig.enabled || !jackettConfig.url || !jackettConfig.apiKey) {
      logger.warn('Jackett not configured for search');
      return {
        torrents: [],
        searchQuery: '',
        error: 'Jackett not configured'
      };
    }

    // Fetch missing IMDB ID from TMDB for movies (enables Jackett's more effective t=movie search)
    if (request.type === 'movie' && !request.imdb_id && request.tmdb_id) {
      const imdbId = await this.fetchAndStoreImdbId(request.tmdb_id, request.id);
      if (imdbId) {
        request.imdb_id = imdbId;
      }
    }

    // Build search query
    let searchQuery: string;
    let searchCategories: string[];
    // Episodes may need several spellings of the show name; see showQueryVariants.
    let episodeQueries: string[] = [];

    if (request.type === 'episode') {
      const seasonPadded = String(request.season_number).padStart(2, '0');
      const episodePadded = String(request.episode_number).padStart(2, '0');

      // Use show_name from tv_shows table (already clean, no trailing dash)
      episodeQueries = showQueryVariants(request.show_name ?? request.title)
        .map(name => `${name} S${seasonPadded}E${episodePadded}`);
      searchQuery = episodeQueries.join(' | ');
      searchCategories = ['5000', '5030', '5040']; // TV categories

      logger.debug(`TV search: Query="${searchQuery}"`);
    } else {
      searchQuery = `${request.title} ${request.year || ''}`.trim();
      searchCategories = jackettConfig.categories;
    }

    try {
      if (request.type === 'episode') {
        const rawResults = await this.fetchMergedResults(
          episodeQueries,
          searchCategories,
          jackettConfig,
          request.imdb_id ? { imdbid: request.imdb_id } : undefined
        );
        logger.debug(`Jackett returned ${rawResults.length} raw results for "${searchQuery}"`);

        const { results, stats, decisions } = await torrentFilteringService.filterTorrents(rawResults, {
          contentType: 'episode',
          showName: request.show_name,
          seasonNumber: request.season_number,
          episodeNumber: request.episode_number,
          showYear: request.year,
          episodeTitle: request.episode_title
        });

        logger.info(`Found ${results.length} torrents for "${request.title}" (filtered from ${stats.totalResults})`);

        return {
          torrents: results,
          filteringStats: stats,
          filteringDecisions: decisions,
          searchQuery
        };
      }

      const searchUrl = `${jackettConfig.url}${TorrentSearchService.JACKETT_SEARCH_PATH}`;
      const searchParams = new URLSearchParams({
        apikey: jackettConfig.apiKey,
        Category: searchCategories.join(',')
      });

      if (request.type === 'movie' && request.imdb_id) {
        // Torznab t=movie mode uses 'q' param and enables IMDB-based lookup on indexers
        searchParams.append('t', 'movie');
        searchParams.append('imdbid', request.imdb_id);
        searchParams.append('q', searchQuery);
      } else {
        // Torznab t=search mode uses 'Query' param
        searchParams.append('t', 'search');
        searchParams.append('Query', searchQuery);
        if (request.imdb_id) {
          searchParams.append('imdbid', request.imdb_id);
        }
      }

      const response = await fetch(`${searchUrl}?${searchParams}`, {
        signal: AbortSignal.timeout(jackettConfig.timeout ?? 10000)
      });

      if (!response.ok) {
        throw new Error(`Jackett API error: ${response.status}`);
      }

      const data = await response.json() as JackettResponse;

      logger.debug(`Jackett returned ${data.Results.length} raw results for "${searchQuery}"`);
      if (data.Results.length > 0) {
        logger.debug(`Sample titles: ${data.Results.slice(0, 3).map(r => r.Title).join(' | ')}`);
      }

      // Use shared filtering service to filter and transform results
      // (episodes returned above, so only movies reach this point)
      const { results, stats, decisions } = await torrentFilteringService.filterTorrents(data.Results, {
        contentType: 'movie',
        movieTitle: request.title,
        movieYear: request.year
      });

      logger.info(`Found ${results.length} torrents for "${request.title}" (filtered from ${stats.totalResults})`);

      return {
        torrents: results,
        filteringStats: stats,
        filteringDecisions: decisions,
        searchQuery
      };

    } catch (error) {
      logger.error(`Search failed for "${request.title}":`, error);

      return {
        torrents: [],
        filteringStats: {
          totalResults: 0,
          filteredBySeeders: 0,
          filteredByContentMatch: 0,
          filteredByExcludedTerms: 0,
          finalResults: 0
        },
        filteringDecisions: [],
        searchQuery,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Run one Jackett t=search query per spelling and merge the results,
   * dropping duplicates (the same torrent usually matches every spelling).
   * A failed spelling is logged and skipped; only when every query fails does
   * this throw, so callers keep their existing all-failed error handling.
   */
  private async fetchMergedResults(
    queries: string[],
    categories: string[],
    jackettConfig: { url: string | null; apiKey: string | null; timeout?: number },
    extraParams?: Record<string, string>
  ): Promise<JackettResponse['Results']> {
    const searchUrl = `${jackettConfig.url}${TorrentSearchService.JACKETT_SEARCH_PATH}`;

    const settled = await Promise.allSettled(queries.map(async query => {
      const searchParams = new URLSearchParams({
        apikey: jackettConfig.apiKey ?? '',
        t: 'search',
        Query: query,
        Category: categories.join(',')
      });
      for (const [key, value] of Object.entries(extraParams ?? {})) {
        searchParams.append(key, value);
      }

      const response = await fetch(`${searchUrl}?${searchParams}`, {
        signal: AbortSignal.timeout(jackettConfig.timeout ?? 10000)
      });
      if (!response.ok) {
        throw new Error(`Jackett API error: ${response.status}`);
      }
      return (await response.json() as JackettResponse).Results;
    }));

    const failures = settled.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failures.length === settled.length) {
      throw failures[0].reason;
    }
    failures.forEach((failure, i) => logger.warn(`Jackett query failed (${i + 1}/${queries.length}), continuing with the rest:`, failure.reason));

    const seen = new Set<string>();
    const merged: JackettResponse['Results'] = [];
    for (const result of settled) {
      if (result.status !== 'fulfilled') continue;
      for (const item of result.value) {
        const key = item.Link || item.Guid || `${item.Tracker}|${item.Title}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(item);
      }
    }
    return merged;
  }

  /**
   * Search for season pack torrents via Jackett
   *
   * Returns the filtering pipeline details (stats + per-torrent decisions)
   * alongside the results so the bulk search UI can surface the same
   * filtering/scoring transparency available for individual requests.
   */
  async searchForSeasonPack(
    showName: string,
    seasonNumber: number,
    showYear?: number
  ): Promise<{
    torrents: TorrentResult[];
    filteringStats?: FilteringStats;
    filteringDecisions?: TorrentFilterDecision[];
    searchQuery: string;
    error?: string;
  }> {
    const jackettConfig = await settingsService.getJackettConfig();

    if (!jackettConfig.enabled || !jackettConfig.url || !jackettConfig.apiKey) {
      logger.warn('Jackett not configured for season pack search');
      return { torrents: [], searchQuery: '', error: 'Jackett not configured' };
    }

    // Build season pack search queries (e.g., "Devil in Disguise John Wayne Gacy S01"),
    // one per spelling of the show name — see showQueryVariants.
    const seasonPadded = String(seasonNumber).padStart(2, '0');
    const queries = showQueryVariants(showName).map(name => `${name} S${seasonPadded}`);
    const searchQuery = queries.join(' | ');

    logger.debug(`Season pack search: "${searchQuery}"`);

    try {
      const rawResults = await this.fetchMergedResults(queries, ['5000', '5030', '5040'], jackettConfig);

      logger.debug(`Season pack: Jackett returned ${rawResults.length} raw results`);

      // Use shared filtering service for season packs
      const { results, stats, decisions } = await torrentFilteringService.filterTorrents(rawResults, {
        contentType: 'season',
        showName: showName,
        seasonNumber: seasonNumber,
        // Rejects packs whose title carries a different year (e.g. "Magnum P.I. 2018"
        // for the 1980 show). Kept out of the query so year-less titles still match.
        showYear
      });

      logger.info(`Found ${results.length} season pack torrents for "${searchQuery}" (filtered from ${stats.totalResults})`);

      return {
        torrents: results,
        filteringStats: stats,
        filteringDecisions: decisions,
        searchQuery
      };
    } catch (error) {
      logger.error(`Error searching season pack for "${showName} S${seasonPadded}":`, error);
      return {
        torrents: [],
        filteringStats: {
          totalResults: 0,
          filteredBySeeders: 0,
          filteredByContentMatch: 0,
          filteredByExcludedTerms: 0,
          finalResults: 0
        },
        filteringDecisions: [],
        searchQuery,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Select the best torrent using scoring service
   * Returns both the best torrent and all scored torrents for selection UI
   */
  async selectBestTorrent(
    torrents: TorrentResult[],
    request: RequestItem
  ): Promise<{ selected: SelectedTorrent | null; allScored: SelectedTorrent[] }> {
    if (torrents.length === 0) {
      return { selected: null, allScored: [] };
    }

    const mediaType: MediaType = request.type === 'episode' ? 'episode' : 'movie';

    // Score all torrents with original index preserved
    const scoredTorrents = await torrentScoringService.scoreTorrents(
      torrents.map((t, originalIndex) => ({
        title: t.title,
        size: t.size,
        seeders: t.seeders,
        quality: t.quality,
        resolution: t.resolution,
        source: t.source,
        tracker: t.tracker,
        originalIndex // Preserve index before sorting
      })),
      mediaType
    );

    // Map all scored torrents to SelectedTorrent format
    // Use originalIndex to match back to source data instead of title matching
    const allScored: SelectedTorrent[] = scoredTorrents.map((scored, index) => {
      const originalIndex = (scored.torrent as typeof scored.torrent & { originalIndex: number }).originalIndex;
      const originalTorrent = torrents[originalIndex];
      if (!originalTorrent) {
        throw new Error(`Failed to find original torrent at index ${originalIndex}`);
      }

      return {
        ...originalTorrent,
        score: scored.score, // Full score object with breakdown
        confidence: scored.score.confidence,
        warnings: scored.score.warnings,
        index
      };
    });

    // Get the best one (first in sorted array)
    const best = scoredTorrents[0];
    if (!best || best.score.total < 30) { // Minimum acceptable score
      return { selected: null, allScored };
    }

    // Find the original torrent data using preserved index
    const bestOriginalIndex = (best.torrent as typeof best.torrent & { originalIndex: number }).originalIndex;
    const originalTorrent = torrents[bestOriginalIndex];
    if (!originalTorrent) {
      throw new Error(`Failed to find original torrent at index ${bestOriginalIndex}`);
    }

    const selected: SelectedTorrent = {
      ...originalTorrent,
      score: best.score, // Full score object with breakdown
      confidence: best.score.confidence,
      warnings: best.score.warnings,
      index: 0 // Best torrent is always first in the sorted array
    };

    return { selected, allScored };
  }

  /**
   * Fetch IMDB ID from TMDB and persist it to the requests table for future searches
   */
  private async fetchAndStoreImdbId(tmdbId: number, requestId: number): Promise<string | null> {
    try {
      const tmdbApiKey = await settingsService.getSetting('tmdb_api_key');
      if (!tmdbApiKey?.value) return null;

      // Routed through the shared client so this shares the process-wide
      // TMDB concurrency budget with the request-serving paths.
      const response = await tmdbGet<{ imdb_id?: string }>(`/movie/${tmdbId}`, {
        params: { api_key: tmdbApiKey.value },
        timeout: 5000
      });

      const data = response.data;
      const imdbId = data.imdb_id;

      if (imdbId) {
        await pool.query('UPDATE requests SET imdb_id = $1 WHERE id = $2 AND imdb_id IS NULL', [imdbId, requestId]);
        logger.info(`Backfilled IMDB ID ${imdbId} for request ${requestId} (TMDB ${tmdbId})`);
      }

      return imdbId || null;
    } catch (error) {
      logger.debug(`Failed to fetch IMDB ID for TMDB ${tmdbId}:`, error);
      return null;
    }
  }

  /**
   * Helper function to add delay between searches
   */
  async delay(ms?: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms || this.searchDelayMs));
  }
}

// Export singleton instance
export const torrentSearchService = new TorrentSearchService();
export default torrentSearchService;
