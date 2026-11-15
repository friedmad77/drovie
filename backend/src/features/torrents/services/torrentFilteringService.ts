import * as fs from 'fs';
import * as path from 'path';
import { createServiceLogger } from '../../../utils/logger';
import {
  isEpisodeMatchDetailed,
  isSeasonMatchDetailed,
  isMovieMatchDetailed,
  MatchResult
} from '../../../shared/utils/torrentMatching';
import settingsService from '../../admin/services/settingsService';
import { isScreenerTitle } from '../utils/screenerDetection';

const logger = createServiceLogger('TorrentFiltering');

/**
 * Release tags (codecs, resolutions, common sources) that scene release names
 * frequently glue directly onto a source/quality term with no separator, e.g.
 * "TELESYNCx264". Plain word-boundary matching can't see the boundary between a
 * term and a glued tag (both sides are letters/digits), so an excluded term is
 * also matched when immediately followed by one of these tags.
 *
 * This is a regex lookahead fragment (no capture, no anchors). It must NOT be
 * used to rewrite the title: a tag substring can appear inside a legitimate term
 * (e.g. "dts" inside "hdts"), so splitting on it would break that term's match.
 */
const RELEASE_TAG_LOOKAHEAD = '(?:x26[45]|h26[45]|hevc|avc|aac|ac3|dts|ddp?5?1?|web-?dl|webrip|bluray|bdrip|brrip|hdrip|dvdrip|hdtv|xvid|divx|2160p|\\d{3,4}p|4k)';

// Helper function to write debug logs (works in both dev and production)
function writeDebugLog(data: Record<string, unknown>): void {
  try {
    // Use environment variable if set, otherwise default to .cursor/debug.log in current working directory
    // In production, set DEBUG_LOG_PATH=/path/to/plex-request-prod/.cursor/debug.log or similar
    const logPath = process.env.DEBUG_LOG_PATH || path.join(process.cwd(), '.cursor', 'debug.log');
    const logDir = path.dirname(logPath);
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }
    fs.appendFileSync(logPath, JSON.stringify(data) + '\n');
  } catch {
    // Silently fail - don't break production if logging fails
  }
}

/**
 * Raw torrent result from Jackett API
 */
export interface RawJackettResult {
  Title: string;
  Size: number;
  Seeders: number;
  Peers: number;
  Link: string;
  Tracker: string;
  CategoryDesc?: string;
  Comments?: string;
  Guid?: string;
  Details?: string;
}

/**
 * Processed torrent result after filtering and scoring
 */
export interface ProcessedTorrentResult {
  title: string;
  size: number;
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
 * Content type for filtering
 */
export type ContentType = 'movie' | 'episode' | 'season';

/**
 * Filter criteria for torrent results
 */
export interface TorrentFilterCriteria {
  contentType: ContentType;

  // Movie-specific
  movieTitle?: string;
  movieYear?: number;
  imdbId?: string;

  // TV Episode-specific
  showName?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  showYear?: number;
  episodeTitle?: string;

  // Optional overrides for Jackett config
  minSeeders?: number;
  excludeTerms?: string[];
}

/**
 * Filtering statistics for logging/debugging
 */
export interface FilteringStats {
  totalResults: number;
  filteredBySeeders: number;
  filteredByContentMatch: number;
  filteredByExcludedTerms: number;
  finalResults: number;
}

/**
 * Detailed per-torrent filter decision
 */
export interface TorrentFilterDecision {
  torrentTitle: string;
  tracker: string;
  seeders: number;
  size: number;
  passed: boolean;
  filters: {
    seeders: {
      passed: boolean;
      actual: number;
      minimum: number;
    };
    contentMatch: {
      passed: boolean;
      matchResult?: MatchResult;
      reason?: string;
    };
    excludedTerms: {
      passed: boolean;
      configuredTerms?: string[];
      matchedTerm?: string;
    };
  };
}

/**
 * Torrent Filtering Service
 *
 * Centralized service for filtering and validating torrent search results
 * across all search methods (bulk search, availability checks, manual search)
 */
class TorrentFilteringService {
  /**
   * Filter raw Jackett results based on criteria
   */
  async filterTorrents(
    rawResults: RawJackettResult[],
    criteria: TorrentFilterCriteria
  ): Promise<{ results: ProcessedTorrentResult[]; stats: FilteringStats; decisions: TorrentFilterDecision[] }> {

    // Get Jackett configuration (with defaults)
    const jackettConfig = await settingsService.getJackettConfig();

    // Use criteria overrides or fall back to config
    const minSeeders = criteria.minSeeders ?? jackettConfig.minSeeders;
    const excludeTerms = criteria.excludeTerms ?? jackettConfig.excludeTerms;
    // Release rules › Screeners: 'skip' drops them here, for search and auto-pick alike.
    const skipScreeners = (await settingsService.getSetting('torrent_screeners'))?.value === 'skip';

    const stats: FilteringStats = {
      totalResults: rawResults.length,
      filteredBySeeders: 0,
      filteredByContentMatch: 0,
      filteredByExcludedTerms: 0,
      finalResults: 0
    };

    const decisions: TorrentFilterDecision[] = [];

    logger.debug(`Starting filter: ${rawResults.length} raw results, type: ${criteria.contentType}, excludeTerms: [${excludeTerms.join(', ')}]`);

    const filteredResults = rawResults.filter(result => {
      const decision: TorrentFilterDecision = {
        torrentTitle: result.Title,
        tracker: result.Tracker,
        seeders: result.Seeders,
        size: result.Size,
        passed: false,
        filters: {
          seeders: {
            passed: false,
            actual: result.Seeders,
            minimum: minSeeders
          },
          contentMatch: {
            passed: false
          },
          excludedTerms: {
            passed: false,
            configuredTerms: excludeTerms
          }
        }
      };

      // Filter 1: Minimum seeders
      if (result.Seeders < minSeeders) {
        stats.filteredBySeeders++;
        decision.filters.seeders.passed = false;
        decisions.push(decision);
        return false;
      }
      decision.filters.seeders.passed = true;

      // Filter 2: Content-specific matching
      const contentMatch = this.matchesContentDetailed(result.Title, criteria);
      decision.filters.contentMatch.matchResult = contentMatch.matchResult;
      decision.filters.contentMatch.reason = contentMatch.reason;

      if (!contentMatch.matches) {
        stats.filteredByContentMatch++;
        decision.filters.contentMatch.passed = false;
        decisions.push(decision);
        return false;
      }
      decision.filters.contentMatch.passed = true;

      // Filter 3: Excluded terms (consolidated keywords and types)
      const titleLower = result.Title.toLowerCase();
      let matchedTerm: string | undefined;
      const hasExcludedTerm = excludeTerms.some(term => {
        // Require a word boundary on the left (so "cam" matches "CAM" but not
        // "camera"), and on the right allow either a word boundary OR a glued
        // release tag (so "TELESYNCx264" / "HDTSx264" are still caught).
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const termRegex = new RegExp(`\\b${escaped}(?:\\b|(?=${RELEASE_TAG_LOOKAHEAD}))`, 'i');
        const matches = termRegex.test(titleLower);
        if (matches) {
          matchedTerm = term;
        }
        return matches;
      });

      if (!hasExcludedTerm && skipScreeners && isScreenerTitle(result.Title)) {
        matchedTerm = 'screener';
      }

      if (matchedTerm) {
        stats.filteredByExcludedTerms++;
        decision.filters.excludedTerms.passed = false;
        decision.filters.excludedTerms.matchedTerm = matchedTerm;
        logger.debug(`Excluded "${result.Title}" - matched term: "${matchedTerm}"`);
        decisions.push(decision);
        return false;
      }
      decision.filters.excludedTerms.passed = true;

      // All filters passed
      decision.passed = true;
      decisions.push(decision);
      return true;
    });

    stats.finalResults = filteredResults.length;

    logger.info(`Filtered ${rawResults.length} → ${filteredResults.length} results (seeders: -${stats.filteredBySeeders}, content: -${stats.filteredByContentMatch}, excludedTerms: -${stats.filteredByExcludedTerms})`);

    // Convert to processed format
    const processedResults = filteredResults.map(result => this.processResult(result));

    return { results: processedResults, stats, decisions };
  }

  /**
   * Check if torrent title matches content criteria (with detailed results)
   */
  private matchesContentDetailed(
    torrentTitle: string,
    criteria: TorrentFilterCriteria
  ): { matches: boolean; reason?: string; matchResult?: MatchResult } {

    switch (criteria.contentType) {
      case 'movie': {
        if (!criteria.movieTitle) {
          return { matches: true }; // No movie criteria, accept all
        }

        const matchResult = isMovieMatchDetailed(
          torrentTitle,
          criteria.movieTitle,
          criteria.movieYear
        );

        if (!matchResult.matches) {
          return {
            matches: false,
            reason: matchResult.rejectionReason || `Movie mismatch: expected "${criteria.movieTitle}" (${criteria.movieYear || 'no year'})`,
            matchResult
          };
        }
        return { matches: true, matchResult };
      }

      case 'episode': {
        if (!criteria.showName || !criteria.seasonNumber || !criteria.episodeNumber) {
          return { matches: true }; // No episode criteria, accept all
        }

        // #region agent log
        if (criteria.showName && criteria.showName.toLowerCase().includes('pluribus')) {
          writeDebugLog({location:'torrentFilteringService.ts:298',message:'Calling isEpisodeMatchDetailed for Pluribus',data:{torrentTitle,showName:criteria.showName,seasonNumber:criteria.seasonNumber,episodeNumber:criteria.episodeNumber,showYear:criteria.showYear,episodeTitle:criteria.episodeTitle},timestamp:Date.now(),sessionId:'debug-session',runId:'production',hypothesisId:'I'});
        }
        // #endregion
        const matchResult = isEpisodeMatchDetailed(
          torrentTitle,
          criteria.showName,
          criteria.seasonNumber,
          criteria.episodeNumber,
          criteria.showYear,
          criteria.episodeTitle
        );
        // #region agent log
        if (criteria.showName && criteria.showName.toLowerCase().includes('pluribus')) {
          writeDebugLog({location:'torrentFilteringService.ts:306',message:'isEpisodeMatchDetailed result for Pluribus',data:{matches:matchResult.matches,rejectionReason:matchResult.rejectionReason,torrentTitle},timestamp:Date.now(),sessionId:'debug-session',runId:'production',hypothesisId:'I'});
        }
        // #endregion
        if (!matchResult.matches) {
          const seasonPadded = String(criteria.seasonNumber).padStart(2, '0');
          const episodePadded = String(criteria.episodeNumber).padStart(2, '0');
          return {
            matches: false,
            reason: matchResult.rejectionReason || `Episode mismatch: expected "${criteria.showName}" S${seasonPadded}E${episodePadded} "${criteria.episodeTitle || ''}" (${criteria.showYear || 'no year'})`,
            matchResult
          };
        }
        return { matches: true, matchResult };
      }

      case 'season': {
        if (!criteria.showName || !criteria.seasonNumber) {
          return { matches: true }; // No season criteria, accept all
        }

        const matchResult = isSeasonMatchDetailed(
          torrentTitle,
          criteria.showName,
          criteria.seasonNumber,
          criteria.showYear
        );

        if (!matchResult.matches) {
          const seasonPadded = String(criteria.seasonNumber).padStart(2, '0');
          return {
            matches: false,
            reason: matchResult.rejectionReason || `Season mismatch: expected "${criteria.showName}" S${seasonPadded} (${criteria.showYear || 'no year'})`,
            matchResult
          };
        }
        return { matches: true, matchResult };
      }

      default:
        return { matches: true };
    }
  }

  /**
   * Convert raw Jackett result to processed format
   */
  private processResult(raw: RawJackettResult): ProcessedTorrentResult {
    return {
      title: raw.Title,
      size: raw.Size,
      seeders: raw.Seeders,
      leechers: raw.Peers - raw.Seeders,
      downloadUrl: raw.Link,
      detailsUrl: raw.Details || raw.Comments,
      tracker: raw.Tracker,
      quality: this.extractQuality(raw.Title),
      resolution: this.extractResolution(raw.Title),
      source: this.extractSource(raw.Title)
    };
  }

  /**
   * Extract quality from torrent title (1080p, 720p, 4K, etc.)
   */
  private extractQuality(title: string): string | undefined {
    const qualityMatch = title.match(/\b(2160p|1080p|720p|480p|4K|UHD)\b/i);
    return qualityMatch ? qualityMatch[1] : undefined;
  }

  /**
   * Extract resolution from torrent title
   */
  private extractResolution(title: string): string | undefined {
    if (/2160p|4K|UHD/i.test(title)) return '2160p';
    if (/1080p/i.test(title)) return '1080p';
    if (/720p/i.test(title)) return '720p';
    if (/480p/i.test(title)) return '480p';
    return undefined;
  }

  /**
   * Extract source from torrent title (BluRay, WEB-DL, etc.)
   */
  private extractSource(title: string): string | undefined {
    if (/blu.?ray|bdrip|bdremux/i.test(title)) return 'BluRay';
    if (/web.?dl|webdl/i.test(title)) return 'WEB-DL';
    if (/webrip/i.test(title)) return 'WEBRip';
    if (/hdtv/i.test(title)) return 'HDTV';
    if (/dvdrip|dvd/i.test(title)) return 'DVD';
    return undefined;
  }
}

// Export singleton instance
export default new TorrentFilteringService();
