import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import settingsService from '../../admin/services/settingsService';

const logger = createServiceLogger('DeletionScoring');

export interface MediaData {
  // Rating data
  rottenTomatoesCritics?: number | null;
  rottenTomatoesAudience?: number | null;
  tmdbRating?: number | null;

  // Watch history
  viewCount: number;
  lastViewedAt?: number | null;

  // Video quality
  videoQuality?: string | null; // e.g., "4K", "1080p", "720p", "480p"

  // File size
  fileSize?: number | null; // Total file size in bytes

  // Request history
  requestedAt?: Date | null;
  requestCount?: number;

  // Curated lists
  listCount: number;

  // Media metadata
  mediaType: 'movie' | 'tv';
  title: string;
  year?: number | null;
}

export interface ScoreBreakdown {
  rating_score: number;
  watch_score: number;
  quality_score: number;
  list_score: number;
  request_score: number;
  factors: {
    rotten_tomatoes?: number | null;
    tmdb_rating?: number | null;
    view_count: number;
    last_watched?: number | null;
    video_quality?: string | null;
    file_size?: number | null;
    list_count: number;
    requested_at?: string | null;
    request_count?: number;
  };
}

export interface ScoringResult {
  finalScore: number; // 0-10 scale
  breakdown: ScoreBreakdown;
  isUpgradeCandidate: boolean;
}

export interface ScoringWeights {
  ratingWeight: number;
  watchWeight: number;
  qualityWeight: number;
  listWeight: number;
  requestDecayDays: number;
}

class DeletionScoringService {
  private defaultWeights: ScoringWeights = {
    ratingWeight: 0.45,  // RT/TMDB dominant (40-50%)
    watchWeight: 0.30,    // Engagement (30%)
    qualityWeight: 0.20, // Quality protection (20%)
    listWeight: 0.05,    // Curated lists (5%)
    requestDecayDays: 730 // 2 years
  };

  /**
   * Get current scoring weights from settings or use defaults
   */
  async getWeights(): Promise<ScoringWeights> {
    try {
      const [
        ratingWeight,
        watchWeight,
        qualityWeight,
        listWeight,
        requestDecayDays
      ] = await Promise.all([
        settingsService.getSetting('deletion_rating_weight'),
        settingsService.getSetting('deletion_watch_weight'),
        settingsService.getSetting('deletion_quality_weight'),
        settingsService.getSetting('deletion_list_weight'),
        settingsService.getSetting('deletion_request_decay_days')
      ]);

      return {
        ratingWeight: ratingWeight?.value ? parseFloat(ratingWeight.value) : this.defaultWeights.ratingWeight,
        watchWeight: watchWeight?.value ? parseFloat(watchWeight.value) : this.defaultWeights.watchWeight,
        qualityWeight: qualityWeight?.value ? parseFloat(qualityWeight.value) : this.defaultWeights.qualityWeight,
        listWeight: listWeight?.value ? parseFloat(listWeight.value) : this.defaultWeights.listWeight,
        requestDecayDays: requestDecayDays?.value ? parseInt(requestDecayDays.value, 10) : this.defaultWeights.requestDecayDays
      };
    } catch (error) {
      logger.warn('Failed to load scoring weights from settings, using defaults:', error);
      return this.defaultWeights;
    }
  }

  /**
   * Calculate deletion score for a media item (0-10 scale)
   * 0 = definitely delete, 10 = definitely keep
   */
  async calculateScore(mediaData: MediaData): Promise<ScoringResult> {
    const weights = await this.getWeights();

    // Calculate individual factor scores
    const ratingScore = this.calculateRatingScore(
      mediaData.rottenTomatoesCritics,
      mediaData.rottenTomatoesAudience,
      mediaData.tmdbRating
    );

    const watchScore = this.calculateWatchScore(
      mediaData.viewCount
      // lastViewedAt reserved for future time-decay calculations
    );

    const qualityScore = this.calculateQualityScore(mediaData.videoQuality);

    const listScore = this.calculateListScore(mediaData.listCount);

    const requestScore = this.calculateRequestScore(
      mediaData.requestedAt,
      weights.requestDecayDays
    );

    // Calculate weighted final score
    const weightedScore = (
      ratingScore * weights.ratingWeight +
      watchScore * weights.watchWeight +
      qualityScore * weights.qualityWeight +
      listScore * weights.listWeight
    );

    // Add request protection (time-decay bonus, 0 to +2.0)
    const finalScore = Math.min(10, Math.max(0, weightedScore + requestScore));

    // Determine if this is an upgrade candidate
    // High ratings (RT >= 70% OR TMDB >= 7.0) AND low quality (<1080p)
    const isUpgradeCandidate = this.isUpgradeCandidate(ratingScore, mediaData.videoQuality);

    const breakdown: ScoreBreakdown = {
      rating_score: ratingScore,
      watch_score: watchScore,
      quality_score: qualityScore,
      list_score: listScore,
      request_score: requestScore,
      factors: {
        rotten_tomatoes: mediaData.rottenTomatoesCritics ?? mediaData.rottenTomatoesAudience ?? null,
        tmdb_rating: mediaData.tmdbRating ?? null,
        view_count: mediaData.viewCount,
        last_watched: mediaData.lastViewedAt ?? null,
        video_quality: mediaData.videoQuality || 'Unknown', // Store 'Unknown' instead of null for UI display
        file_size: mediaData.fileSize ?? null,
        list_count: mediaData.listCount,
        requested_at: mediaData.requestedAt ? mediaData.requestedAt.toISOString() : null,
        request_count: mediaData.requestCount || 0
      }
    };

    // Debug logging for score breakdown
    logger.debug(`Score breakdown for ${mediaData.title} (${mediaData.mediaType}):`);
    logger.debug(`  - view_count: ${breakdown.factors.view_count}`);
    logger.debug(`  - last_watched: ${breakdown.factors.last_watched} (${breakdown.factors.last_watched ? new Date(breakdown.factors.last_watched).toISOString() : 'null'})`);
    logger.debug(`  - Raw mediaData.viewCount: ${mediaData.viewCount}`);
    logger.debug(`  - Raw mediaData.lastViewedAt: ${mediaData.lastViewedAt} (${mediaData.lastViewedAt ? new Date(mediaData.lastViewedAt).toISOString() : 'null'})`);

    return {
      finalScore: Math.round(finalScore * 10) / 10, // Round to 1 decimal
      breakdown,
      isUpgradeCandidate
    };
  }

  /**
   * Calculate rating score (0-10)
   * RT >= 70% OR TMDB >= 7.0 = highly rated
   * If no RT, fall back to TMDB
   * Missing data = high deletion risk (low score)
   */
  private calculateRatingScore(
    rtCritics?: number | null,
    rtAudience?: number | null,
    tmdbRating?: number | null
  ): number {
    // Prefer RT critics, fall back to RT audience, then TMDB
    const rtScore = rtCritics ?? rtAudience ?? null;
    
    // RT >= 70% = highly rated (score 8-10)
    if (rtScore !== null && rtScore >= 70) {
      // Scale 70-100% to 8-10
      return 8 + ((rtScore - 70) / 30) * 2;
    }
    
    // TMDB >= 7.0 = highly rated (score 8-10)
    if (tmdbRating != null && tmdbRating >= 7.0) {
      // Scale 7.0-10.0 to 8-10
      return 8 + ((tmdbRating - 7.0) / 3.0) * 2;
    }

    // Use RT if available (even if < 70%)
    if (rtScore !== null) {
      // Scale 0-70% to 0-8
      return (rtScore / 70) * 8;
    }

    // Use TMDB if available (even if < 7.0)
    if (tmdbRating != null) {
      // Scale 0-7.0 to 0-8
      return (tmdbRating / 7.0) * 8;
    }
    
    // Missing data = high deletion risk (score 2.0)
    return 2.0;
  }

  /**
   * Calculate watch history score (0-10)
   * Based on viewCount (primary metric)
   */
  private calculateWatchScore(
    viewCount: number
    // Note: lastViewedAt parameter removed but reserved for future time-decay calculations
  ): number {
    // Never watched = low score (0-2)
    if (viewCount === 0) {
      return 0.5;
    }
    
    // Watched once = medium-low score (2-4)
    if (viewCount === 1) {
      return 3.0;
    }
    
    // Watched 2-5 times = medium score (4-6)
    if (viewCount >= 2 && viewCount <= 5) {
      return 4.0 + ((viewCount - 2) / 3) * 2;
    }
    
    // Watched 6-10 times = medium-high score (6-8)
    if (viewCount >= 6 && viewCount <= 10) {
      return 6.0 + ((viewCount - 6) / 4) * 2;
    }
    
    // Watched 11+ times = high score (8-10)
    // Scale 11-50+ to 8-10
    const cappedCount = Math.min(viewCount, 50);
    return 8 + ((cappedCount - 11) / 39) * 2;
  }

  /**
   * Calculate quality score (0-10)
   * High quality (4K/1080p) gets protection bonus
   * Low quality (<1080p) gets deletion boost
   */
  private calculateQualityScore(videoQuality?: string | null): number {
    if (!videoQuality) {
      // Missing quality = neutral (5.0)
      return 5.0;
    }
    
    const quality = videoQuality.toLowerCase();
    
    // 4K = highest protection (9-10)
    if (quality.includes('4k') || quality.includes('2160p')) {
      return 9.5;
    }
    
    // 1080p = high protection (7-8)
    if (quality.includes('1080p') || quality.includes('1080')) {
      return 7.5;
    }
    
    // 720p = medium-low (3-4)
    if (quality.includes('720p') || quality.includes('720')) {
      return 3.5;
    }
    
    // <720p = low (1-2)
    return 1.5;
  }

  /**
   * Calculate curated list score (0-10)
   * Equal weight boost for all lists
   */
  private calculateListScore(listCount: number): number {
    if (listCount === 0) {
      return 0;
    }
    
    // Each list adds 1.0 point, capped at 2.0 total
    return Math.min(2.0, listCount * 1.0);
  }

  /**
   * Calculate request history protection (0 to +2.0 bonus)
   * Time-decay: recent requests = strong protection, old requests = diminishing
   */
  private calculateRequestScore(
    requestedAt?: Date | null,
    decayDays: number = 730
  ): number {
    if (!requestedAt) {
      return 0;
    }
    
    const now = new Date();
    const daysSinceRequest = (now.getTime() - requestedAt.getTime()) / (1000 * 60 * 60 * 24);
    
    // Recent requests (last 6 months) = full protection (+2.0)
    if (daysSinceRequest <= 180) {
      return 2.0;
    }
    
    // Old requests (2+ years) = no protection (0)
    if (daysSinceRequest >= decayDays) {
      return 0;
    }
    
    // Decay linearly from 180 days to decayDays
    // Scale from +2.0 to 0
    const decayRange = decayDays - 180;
    const daysIntoDecay = daysSinceRequest - 180;
    return Math.max(0, 2.0 * (1 - daysIntoDecay / decayRange));
  }

  /**
   * Determine if media is an upgrade candidate
   * High ratings (RT >= 70% OR TMDB >= 7.0) AND low quality (<1080p)
   */
  private isUpgradeCandidate(ratingScore: number, videoQuality?: string | null): boolean {
    // Must have high rating (score >= 8.0 from rating factor)
    if (ratingScore < 8.0) {
      return false;
    }
    
    // Must have low quality (<1080p)
    if (!videoQuality) {
      return false; // Can't determine, not an upgrade candidate
    }
    
    const quality = videoQuality.toLowerCase();
    
    // 4K or 1080p = not upgrade candidate
    if (quality.includes('4k') || quality.includes('2160p') || 
        quality.includes('1080p') || quality.includes('1080')) {
      return false;
    }
    
    // <1080p = upgrade candidate
    return true;
  }

  /**
   * Save score to database cache
   */
  async saveScore(
    mediaType: 'movie' | 'tv',
    plexRatingKey: string,
    tmdbId: number | null,
    title: string,
    year: number | null,
    result: ScoringResult,
    fileSize?: number | null
  ): Promise<void> {
    try {
      // Debug: Log what we're saving
      logger.debug(`Saving score for ${title} (${mediaType}): view_count=${result.breakdown.factors.view_count}, file_size=${fileSize}`);

      await pool.query(`
        INSERT INTO media_deletion_scores (
          media_type, plex_rating_key, tmdb_id, title, year,
          final_score, score_breakdown, is_upgrade_candidate, file_size
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (media_type, plex_rating_key) DO UPDATE SET
          tmdb_id = EXCLUDED.tmdb_id,
          title = EXCLUDED.title,
          year = EXCLUDED.year,
          final_score = EXCLUDED.final_score,
          score_breakdown = EXCLUDED.score_breakdown,
          is_upgrade_candidate = EXCLUDED.is_upgrade_candidate,
          file_size = EXCLUDED.file_size,
          last_calculated = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
      `, [
        mediaType,
        plexRatingKey,
        tmdbId,
        title,
        year,
        result.finalScore,
        JSON.stringify(result.breakdown),
        result.isUpgradeCandidate,
        fileSize ?? null
      ]);
    } catch (error) {
      logger.error(`Failed to save score for ${mediaType} ${plexRatingKey}:`, error);
      throw error;
    }
  }

  /**
   * Get cached score from database
   */
  async getCachedScore(
    mediaType: 'movie' | 'tv',
    plexRatingKey: string
  ): Promise<ScoringResult | null> {
    try {
      const result = await pool.query(`
        SELECT final_score, score_breakdown, is_upgrade_candidate
        FROM media_deletion_scores
        WHERE media_type = $1 AND plex_rating_key = $2
      `, [mediaType, plexRatingKey]);

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      return {
        finalScore: parseFloat(row.final_score),
        breakdown: row.score_breakdown,
        isUpgradeCandidate: row.is_upgrade_candidate
      };
    } catch (error) {
      logger.error(`Failed to get cached score for ${mediaType} ${plexRatingKey}:`, error);
      return null;
    }
  }
}

export default new DeletionScoringService();
