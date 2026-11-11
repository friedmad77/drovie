import { createServiceLogger } from '../../../utils/logger';
import settingsService from '../../admin/services/settingsService';
import { parseTorrentName, calculateEncodeQualityScore } from '../../../shared/utils/torrentNameParser';

const logger = createServiceLogger('TorrentScoring');

/**
 * Configuration for file size ranges
 */
interface SizeConfig {
  minGb: number;
  maxGb: number;
  optimalGb: number;
}

/**
 * Complete scoring configuration loaded from database
 */
interface ScoringConfig {
  qualityWeight: number;
  seedersWeight: number;
  sizeWeight: number;
  sourceWeight: number;
  encodeWeight: number;
  minScore: number;
  sizeFilterMode: 'strict' | 'soft';
  sizePenaltyFactor: number;
  movieSize: SizeConfig;
  episodeSize: SizeConfig;
  seasonSize: SizeConfig;
}

/**
 * Input torrent data for scoring
 */
export interface TorrentForScoring {
  title: string;
  size: number; // in bytes
  seeders: number;
  quality?: string;
  resolution?: string;
  source?: string;
  tracker?: string;
}

/**
 * Detailed score breakdown and analysis
 */
export interface TorrentScore {
  total: number; // 0-100
  breakdown: {
    quality: number;
    seeders: number;
    size: number;
    source: number;
    encode: number;
  };
  weights: {
    quality: number;
    seeders: number;
    size: number;
    source: number;
    encode: number;
  };
  confidence: 'high' | 'medium' | 'low';
  warnings?: string[];
  penalties?: {
    sizePenalty?: number;
    noSeeders?: boolean;
  };
  /**
   * Whether the title carries the show's first-air year (±1). Only set when the
   * caller knows the show's year; undefined means "not evaluated".
   */
  yearMatch?: boolean;
  /** Points added on top of the weighted components (already in `total`). */
  bonuses?: {
    yearMatch?: number;
  };
  details?: ScoreDetails;
}

/**
 * Detailed scoring rationale for transparency
 */
export interface ScoreDetails {
  quality: {
    detected: string;
    score: number;
    reasoning: string;
  };
  seeders: {
    count: number;
    score: number;
    reasoning: string;
  };
  size: {
    sizeGb: number;
    minGb: number;
    maxGb: number;
    optimalGb: number;
    score: number;
    reasoning: string;
  };
  source: {
    detected: string;
    score: number;
    reasoning: string;
  };
  encode: {
    detected: string;
    score: number;
    reasoning: string;
  };
}

/**
 * Media type for size range selection
 */
export type MediaType = 'movie' | 'episode' | 'season';

/**
 * Torrent Scoring Service
 *
 * Provides intelligent scoring of torrents based on quality, seeders,
 * file size, and source type. Uses configurable weights from database.
 */

/**
 * Points a TV torrent gains when its title carries the show's year. Year-less
 * titles pass the filter by design, but they are ambiguous: "Magnum P I S01"
 * may be the 1980 show or the 2018 reboot, while "Magnum P I 1980 S01-S08"
 * cannot be. Titles with the WRONG year never get here — the filter drops them.
 */
export const YEAR_MATCH_BONUS = 10;

/**
 * How many seasons a pack's title says it covers: "S01-S08" / "S01 - S08" /
 * "S01-03" / "Seasons 1-5" -> the span, anything else -> 1. "Complete Series"
 * without numbers is unknowable from the title, so it stays 1.
 */
export function countSeasonsInTitle(title: string): number {
  const range = title.match(/\bs(\d{1,2})\s*-\s*s?(\d{1,2})\b/i)
    ?? title.match(/\bseasons?\s*(\d{1,2})\s*-\s*(\d{1,2})\b/i);
  if (!range) return 1;
  const span = Number(range[2]) - Number(range[1]) + 1;
  return span > 1 ? span : 1;
}

/** True when the title contains a standalone year within ±1 of `showYear`. */
function titleHasShowYear(title: string, showYear: number): boolean {
  const years = title.match(/(?<![a-z0-9])(19|20)\d{2}(?![a-z0-9])/gi) ?? [];
  return years.some(year => Math.abs(Number(year) - showYear) <= 1);
}

class TorrentScoringService {
  private config: ScoringConfig | null = null;
  private lastConfigLoad: number = 0;
  private CONFIG_CACHE_MS = 5 * 60 * 1000; // 5 minutes

  /**
   * Helper to get setting value by key
   */
  private async getSettingValue(key: string, defaultValue: string = ''): Promise<string> {
    const setting = await settingsService.getSetting(key);
    return setting?.value || defaultValue;
  }

  /**
   * Load scoring configuration from database
   */
  private async loadConfig(): Promise<ScoringConfig> {
    const now = Date.now();

    // Use cached config if fresh
    if (this.config && (now - this.lastConfigLoad) < this.CONFIG_CACHE_MS) {
      return this.config;
    }

    // Load all settings in parallel for efficiency
    const [
      qualityWeight,
      seedersWeight,
      sizeWeight,
      sourceWeight,
      encodeWeight,
      minScore,
      sizeFilterMode,
      sizePenaltyFactor,
      movieMinSize,
      movieMaxSize,
      movieOptimalSize,
      episodeMinSize,
      episodeMaxSize,
      episodeOptimalSize,
      seasonMinSize,
      seasonMaxSize,
      seasonOptimalSize
    ] = await Promise.all([
      this.getSettingValue('torrent_scoring_quality_weight', '30'),
      this.getSettingValue('torrent_scoring_seeders_weight', '25'),
      this.getSettingValue('torrent_scoring_size_weight', '10'),
      this.getSettingValue('torrent_scoring_source_weight', '10'),
      this.getSettingValue('torrent_scoring_encode_weight', '25'),
      this.getSettingValue('torrent_bulk_min_score', '60'),
      this.getSettingValue('torrent_size_filter_mode', 'soft'),
      this.getSettingValue('torrent_size_penalty_factor', '0.5'),
      this.getSettingValue('torrent_movie_min_size_gb', '1.5'),
      this.getSettingValue('torrent_movie_max_size_gb', '25'),
      this.getSettingValue('torrent_movie_optimal_size_gb', '8'),
      this.getSettingValue('torrent_episode_min_size_gb', '0.3'),
      this.getSettingValue('torrent_episode_max_size_gb', '5'),
      this.getSettingValue('torrent_episode_optimal_size_gb', '1.5'),
      this.getSettingValue('torrent_season_min_size_gb', '5'),
      this.getSettingValue('torrent_season_max_size_gb', '60'),
      this.getSettingValue('torrent_season_optimal_size_gb', '15')
    ]);

    this.config = {
      qualityWeight: parseInt(qualityWeight),
      seedersWeight: parseInt(seedersWeight),
      sizeWeight: parseInt(sizeWeight),
      sourceWeight: parseInt(sourceWeight),
      encodeWeight: parseInt(encodeWeight),
      minScore: parseInt(minScore),
      sizeFilterMode: sizeFilterMode as 'strict' | 'soft',
      sizePenaltyFactor: parseFloat(sizePenaltyFactor),
      movieSize: {
        minGb: parseFloat(movieMinSize),
        maxGb: parseFloat(movieMaxSize),
        optimalGb: parseFloat(movieOptimalSize)
      },
      episodeSize: {
        minGb: parseFloat(episodeMinSize),
        maxGb: parseFloat(episodeMaxSize),
        optimalGb: parseFloat(episodeOptimalSize)
      },
      seasonSize: {
        minGb: parseFloat(seasonMinSize),
        maxGb: parseFloat(seasonMaxSize),
        optimalGb: parseFloat(seasonOptimalSize)
      }
    };

    // Validate weights total 100
    const totalWeight = this.config.qualityWeight + this.config.seedersWeight +
                       this.config.sizeWeight + this.config.sourceWeight +
                       this.config.encodeWeight;

    if (Math.abs(totalWeight - 100) > 0.01) {
      logger.warn(`Scoring weights do not total 100 (${totalWeight}). Normalizing...`);
      const factor = 100 / totalWeight;
      this.config.qualityWeight *= factor;
      this.config.seedersWeight *= factor;
      this.config.sizeWeight *= factor;
      this.config.sourceWeight *= factor;
      this.config.encodeWeight *= factor;
    }

    this.lastConfigLoad = now;

    return this.config;
  }

  /**
   * Score a single torrent
   */
  async scoreTorrent(
    torrent: TorrentForScoring,
    mediaType: MediaType = 'movie',
    episodeCount?: number,
    showYear?: number
  ): Promise<TorrentScore> {
    const config = await this.loadConfig();

    const warnings: string[] = [];
    const penalties: TorrentScore['penalties'] = {};

    // Score each component with detailed results
    const qualityResult = this.scoreQualityDetailed(torrent);
    const seedersResult = this.scoreSeedersDetailed(torrent, warnings, penalties);
    const sizeResult = this.scoreSizeDetailed(torrent, mediaType, config, warnings, penalties, episodeCount);
    const sourceResult = this.scoreSourceDetailed(torrent);
    const encodeResult = this.scoreEncodeDetailed(torrent);

    // Calculate weighted total
    let total = (
      (qualityResult.score * config.qualityWeight) +
      (seedersResult.score * config.seedersWeight) +
      (sizeResult.score * config.sizeWeight) +
      (sourceResult.score * config.sourceWeight) +
      (encodeResult.score * config.encodeWeight)
    ) / 100;

    // Apply size penalty if in soft mode
    if (penalties.sizePenalty && config.sizeFilterMode === 'soft') {
      total *= config.sizePenaltyFactor;
      warnings.push(`Size penalty applied (${Math.round((1 - config.sizePenaltyFactor) * 100)}% reduction)`);
    }

    // Year bonus for TV (see YEAR_MATCH_BONUS). Evaluated only when the show's
    // year is known, so `yearMatch` stays undefined for movies and old callers.
    const yearMatch = showYear && mediaType !== 'movie'
      ? titleHasShowYear(torrent.title, showYear)
      : undefined;
    if (yearMatch) {
      total += YEAR_MATCH_BONUS;
    }

    // Ensure score is within bounds
    total = Math.max(0, Math.min(100, Math.round(total)));

    // Determine confidence level
    let confidence: TorrentScore['confidence'] = 'high';
    if (total < 40 || penalties.noSeeders || penalties.sizePenalty) {
      confidence = 'low';
    } else if (total < 70 || warnings.length > 0) {
      confidence = 'medium';
    }

    return {
      total,
      breakdown: {
        quality: config.qualityWeight > 0 ? Math.round(qualityResult.score) : 0,
        seeders: config.seedersWeight > 0 ? Math.round(seedersResult.score) : 0,
        size: config.sizeWeight > 0 ? Math.round(sizeResult.score) : 0,
        source: config.sourceWeight > 0 ? Math.round(sourceResult.score) : 0,
        encode: config.encodeWeight > 0 ? Math.round(encodeResult.score) : 0
      },
      weights: {
        quality: config.qualityWeight,
        seeders: config.seedersWeight,
        size: config.sizeWeight,
        source: config.sourceWeight,
        encode: config.encodeWeight
      },
      confidence,
      warnings: warnings.length > 0 ? warnings : undefined,
      penalties: Object.keys(penalties).length > 0 ? penalties : undefined,
      yearMatch,
      bonuses: yearMatch ? { yearMatch: YEAR_MATCH_BONUS } : undefined,
      details: {
        quality: qualityResult,
        seeders: seedersResult,
        size: sizeResult,
        source: sourceResult,
        encode: encodeResult
      }
    };
  }

  /**
   * Score torrents in batch and return sorted by score
   */
  async scoreTorrents(
    torrents: TorrentForScoring[],
    mediaType: MediaType = 'movie',
    episodeCount?: number,
    showYear?: number
  ): Promise<Array<{ torrent: TorrentForScoring; score: TorrentScore }>> {
    const scored = await Promise.all(
      torrents.map(async (torrent) => ({
        torrent,
        score: await this.scoreTorrent(torrent, mediaType, episodeCount, showYear)
      }))
    );

    // Sort by total score descending
    return scored.sort((a, b) => b.score.total - a.score.total);
  }

  /**
   * Score quality/resolution with detailed reasoning
   */
  private scoreQualityDetailed(torrent: TorrentForScoring): ScoreDetails['quality'] {
    const title = torrent.title.toLowerCase();
    const quality = torrent.quality?.toLowerCase() || '';
    const resolution = torrent.resolution?.toLowerCase() || '';

    // Check for 4K/2160p
    if (title.includes('2160p') || title.includes('4k') ||
        resolution.includes('2160') || quality.includes('4k')) {
      return {
        detected: '4K/2160p',
        score: 100,
        reasoning: 'Highest quality 4K/2160p resolution detected'
      };
    }

    // Check for 1080p
    if (title.includes('1080p') || resolution.includes('1080')) {
      return {
        detected: '1080p',
        score: 75,
        reasoning: 'High quality 1080p resolution detected'
      };
    }

    // Check for 720p
    if (title.includes('720p') || resolution.includes('720')) {
      return {
        detected: '720p',
        score: 50,
        reasoning: 'Medium quality 720p resolution detected'
      };
    }

    // Check for 480p
    if (title.includes('480p') || resolution.includes('480')) {
      return {
        detected: '480p',
        score: 30,
        reasoning: 'Lower quality 480p resolution detected'
      };
    }

    // Check for known SD qualities
    if (title.includes('dvdrip') || title.includes('xvid') ||
        title.includes('divx') || quality.includes('sd')) {
      return {
        detected: 'SD',
        score: 25,
        reasoning: 'Standard definition quality detected'
      };
    }

    // Unknown/unspecified quality
    return {
      detected: 'Unknown',
      score: 20,
      reasoning: 'Quality/resolution not specified or unrecognized'
    };
  }

  /**
   * Score seeders count with detailed reasoning
   */
  private scoreSeedersDetailed(
    torrent: TorrentForScoring,
    warnings: string[],
    penalties: NonNullable<TorrentScore['penalties']>
  ): ScoreDetails['seeders'] {
    const seeders = torrent.seeders || 0;

    if (seeders === 0) {
      warnings.push('No seeders available');
      penalties.noSeeders = true;
      return {
        count: 0,
        score: 0,
        reasoning: 'No seeders available - download unlikely to complete'
      };
    }

    if (seeders < 3) {
      warnings.push(`Very low seeders (${seeders})`);
      return {
        count: seeders,
        score: 10,
        reasoning: `Very low seeder count (${seeders}) - download may be slow or incomplete`
      };
    }

    // Logarithmic scale:
    // 1-5 seeders = 10-40
    // 5-20 seeders = 40-70
    // 20-100 seeders = 70-90
    // 100+ seeders = 90-100
    const logSeeders = Math.log10(seeders + 1);
    const score = Math.min(100, 20 + (logSeeders * 30));

    let reasoning: string;
    if (seeders >= 100) {
      reasoning = `Excellent seeder count (${seeders}) - fast, reliable download expected`;
    } else if (seeders >= 20) {
      reasoning = `Good seeder count (${seeders}) - reliable download expected`;
    } else if (seeders >= 5) {
      reasoning = `Moderate seeder count (${seeders}) - download should complete`;
    } else {
      reasoning = `Low seeder count (${seeders}) - download may be slower`;
    }

    return {
      count: seeders,
      score,
      reasoning
    };
  }

  /**
   * Score file size with detailed reasoning
   */
  private scoreSizeDetailed(
    torrent: TorrentForScoring,
    mediaType: MediaType,
    config: ScoringConfig,
    warnings: string[],
    penalties: NonNullable<TorrentScore['penalties']>,
    episodeCount?: number
  ): ScoreDetails['size'] {
    let sizeGb = torrent.size / (1024 * 1024 * 1024);

    // Get appropriate size config
    let sizeConfig: SizeConfig;
    let sizeContext = '';
    switch (mediaType) {
      case 'episode':
        sizeConfig = config.episodeSize;
        sizeContext = 'for single episode';
        break;
      case 'season':
        // For season packs, score based on per-episode size if episode count provided
        if (episodeCount && episodeCount > 0) {
          const totalSizeGb = sizeGb;
          // A multi-season pack ("S01-S08") holds every season, not just the
          // requested one; dividing by one season's episodes made a complete
          // series look like ~15GB per episode and sank it in the ranking.
          // Other seasons' episode counts are estimated from this one's.
          const seasons = countSeasonsInTitle(torrent.title);
          sizeGb = sizeGb / (episodeCount * seasons); // Calculate per-episode size
          sizeConfig = config.episodeSize; // Use episode size ranges
          sizeContext = seasons > 1
            ? `(${totalSizeGb.toFixed(2)}GB ÷ (${episodeCount} episodes × ${seasons} seasons) = ${sizeGb.toFixed(2)}GB per episode)`
            : `(${totalSizeGb.toFixed(2)}GB ÷ ${episodeCount} episodes = ${sizeGb.toFixed(2)}GB per episode)`;
        } else {
          sizeConfig = config.seasonSize; // Fall back to season size ranges
          sizeContext = 'for season pack';
        }
        break;
      default:
        sizeConfig = config.movieSize;
        sizeContext = 'for movie';
    }

    // Check if size is outside acceptable range
    if (sizeGb < sizeConfig.minGb) {
      warnings.push(`File size too small (${sizeGb.toFixed(1)}GB < ${sizeConfig.minGb}GB)`);
      penalties.sizePenalty = 1;
      return {
        sizeGb,
        minGb: sizeConfig.minGb,
        maxGb: sizeConfig.maxGb,
        optimalGb: sizeConfig.optimalGb,
        score: 0,
        reasoning: `File size (${sizeGb.toFixed(2)}GB) below minimum (${sizeConfig.minGb}GB) ${sizeContext} - likely low quality`
      };
    }

    if (sizeGb > sizeConfig.maxGb) {
      warnings.push(`File size too large (${sizeGb.toFixed(1)}GB > ${sizeConfig.maxGb}GB)`);
      penalties.sizePenalty = 1;
      return {
        sizeGb,
        minGb: sizeConfig.minGb,
        maxGb: sizeConfig.maxGb,
        optimalGb: sizeConfig.optimalGb,
        score: 0,
        reasoning: `File size (${sizeGb.toFixed(2)}GB) above maximum (${sizeConfig.maxGb}GB) ${sizeContext} - may be bloated or wrong content`
      };
    }

    // Calculate score based on distance from optimal
    const optimalDistance = Math.abs(sizeGb - sizeConfig.optimalGb);
    const maxDistance = Math.max(
      sizeConfig.optimalGb - sizeConfig.minGb,
      sizeConfig.maxGb - sizeConfig.optimalGb
    );

    // Linear scoring: 100 at optimal, 0 at min/max
    const score = Math.max(0, 100 * (1 - optimalDistance / maxDistance));

    let reasoning: string;
    if (Math.abs(sizeGb - sizeConfig.optimalGb) < 1) {
      reasoning = `File size (${sizeGb.toFixed(2)}GB) very close to optimal (${sizeConfig.optimalGb}GB) ${sizeContext}`;
    } else if (sizeGb < sizeConfig.optimalGb) {
      reasoning = `File size (${sizeGb.toFixed(2)}GB) below optimal (${sizeConfig.optimalGb}GB) ${sizeContext} - acceptable but may have lower quality`;
    } else {
      reasoning = `File size (${sizeGb.toFixed(2)}GB) above optimal (${sizeConfig.optimalGb}GB) ${sizeContext} - acceptable but larger than typical`;
    }

    return {
      sizeGb,
      minGb: sizeConfig.minGb,
      maxGb: sizeConfig.maxGb,
      optimalGb: sizeConfig.optimalGb,
      score,
      reasoning
    };
  }

  /**
   * Score source type with detailed reasoning
   */
  private scoreSourceDetailed(torrent: TorrentForScoring): ScoreDetails['source'] {
    const title = torrent.title.toLowerCase();
    const source = torrent.source?.toLowerCase() || '';

    // BluRay/Remux is best
    if (title.includes('bluray') || title.includes('blu-ray') ||
        title.includes('remux') || source.includes('bluray')) {
      return {
        detected: 'BluRay/Remux',
        score: 100,
        reasoning: 'Highest quality BluRay/Remux source - best video and audio quality'
      };
    }

    // WEB-DL/WEBRip is very good
    if (title.includes('web-dl') || title.includes('webdl') ||
        title.includes('webrip') || source.includes('web')) {
      return {
        detected: 'WEB-DL/WEBRip',
        score: 85,
        reasoning: 'High quality WEB source - excellent quality from streaming services'
      };
    }

    // HDTV is good
    if (title.includes('hdtv') || source.includes('hdtv')) {
      return {
        detected: 'HDTV',
        score: 70,
        reasoning: 'Good quality HDTV source - acceptable for TV shows'
      };
    }

    // DVD is acceptable
    if (title.includes('dvdrip') || title.includes('dvd') ||
        source.includes('dvd')) {
      return {
        detected: 'DVD',
        score: 50,
        reasoning: 'DVD source - lower resolution but acceptable'
      };
    }

    // CAM/TS/Screener is poor
    if (title.includes('cam') || title.includes('ts') ||
        title.includes('screener') || title.includes('telecine')) {
      return {
        detected: 'CAM/TS/Screener',
        score: 10,
        reasoning: 'Poor quality CAM/TS/Screener source - avoid if better options available'
      };
    }

    // Unknown source
    return {
      detected: 'Unknown',
      score: 40,
      reasoning: 'Source type not specified or unrecognized'
    };
  }

  /**
   * Score encode quality (video codec, audio codec, HDR, bit depth) with detailed reasoning.
   * This is the key differentiator for torrents of the same resolution and source.
   */
  private scoreEncodeDetailed(torrent: TorrentForScoring): ScoreDetails['encode'] {
    const parsed = parseTorrentName(torrent.title);
    const result = calculateEncodeQualityScore(parsed);

    return {
      detected: result.detected,
      score: result.score,
      reasoning: result.reasoning
    };
  }

  /**
   * Filter torrents by minimum score threshold
   */
  async filterByMinScore(
    torrents: TorrentForScoring[],
    mediaType: MediaType = 'movie',
    customMinScore?: number,
    episodeCount?: number
  ): Promise<Array<{ torrent: TorrentForScoring; score: TorrentScore }>> {
    const config = await this.loadConfig();
    const minScore = customMinScore ?? config.minScore;

    const scored = await this.scoreTorrents(torrents, mediaType, episodeCount);
    return scored.filter(item => item.score.total >= minScore);
  }

  /**
   * Get the best torrent from a list
   */
  async getBestTorrent(
    torrents: TorrentForScoring[],
    mediaType: MediaType = 'movie',
    episodeCount?: number
  ): Promise<{ torrent: TorrentForScoring; score: TorrentScore } | null> {
    if (torrents.length === 0) {
      return null;
    }

    const scored = await this.scoreTorrents(torrents, mediaType, episodeCount);
    return scored[0] || null;
  }

  /**
   * Check if a torrent meets minimum quality standards
   */
  async meetsMinimumStandards(
    torrent: TorrentForScoring,
    mediaType: MediaType = 'movie',
    episodeCount?: number
  ): Promise<boolean> {
    const config = await this.loadConfig();
    const score = await this.scoreTorrent(torrent, mediaType, episodeCount);

    // In strict mode, reject if size penalty
    if (config.sizeFilterMode === 'strict' && score.penalties?.sizePenalty) {
      return false;
    }

    // Must have at least 1 seeder
    if (score.penalties?.noSeeders) {
      return false;
    }

    // Must meet minimum score
    return score.total >= config.minScore;
  }

  /**
   * Clear cached configuration (useful after settings update)
   */
  clearConfigCache(): void {
    this.config = null;
    this.lastConfigLoad = 0;
    logger.info('Scoring configuration cache cleared');
  }
}

// Export singleton instance
export const torrentScoringService = new TorrentScoringService();
export default torrentScoringService;