import sharp from 'sharp';
import axios from 'axios';
import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import { backdropUrl } from '../../../shared/tmdb/imageUrls';

const logger = createServiceLogger('BackdropColor');

interface UltraBlurColors {
  topLeft: string;
  topRight: string;
  bottomLeft: string;
  bottomRight: string;
}

/**
 * Extracts dominant colors from TMDB backdrop images as a fallback
 * when Plex UltraBlur colors are unavailable (non-Plex movies).
 * Colors are cached in backdrop_colors_cache table.
 */
class BackdropColorService {
  /**
   * Get 4-corner dominant colors for a movie backdrop.
   * Returns cached result if available, otherwise downloads and analyzes the image.
   */
  async getColors(tmdbId: number, backdropPath: string | null, mediaType: string = 'movie'): Promise<UltraBlurColors | null> {
    if (!backdropPath) {
      return null;
    }

    try {
      // Check cache first
      const cached = await this.getCached(tmdbId, mediaType);
      if (cached) {
        logger.debug(`Cache hit for backdrop colors, tmdb_id=${tmdbId}`);
        return cached;
      }

      // Download small backdrop for color analysis
      const imageUrl = backdropUrl(backdropPath, 'w300')!;
      const response = await axios.get(imageUrl, {
        responseType: 'arraybuffer',
        timeout: 5000,
      });

      const imageBuffer = Buffer.from(response.data);
      const colors = await this.extractQuadrantColors(imageBuffer);

      if (colors) {
        await this.cacheColors(tmdbId, backdropPath, colors, mediaType);
        logger.debug(`Extracted and cached backdrop colors for tmdb_id=${tmdbId}`);
      }

      return colors;
    } catch (error: any) {
      logger.debug(`Failed to extract backdrop colors for tmdb_id=${tmdbId}: ${error.message || error}`);
      return null;
    }
  }

  /**
   * Check the database cache for previously extracted colors.
   */
  private async getCached(tmdbId: number, mediaType: string = 'movie'): Promise<UltraBlurColors | null> {
    const result = await pool.query(
      'SELECT top_left, top_right, bottom_left, bottom_right FROM backdrop_colors_cache WHERE tmdb_id = $1 AND media_type = $2',
      [tmdbId, mediaType]
    );

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];
    return {
      topLeft: row.top_left,
      topRight: row.top_right,
      bottomLeft: row.bottom_left,
      bottomRight: row.bottom_right,
    };
  }

  /**
   * Store extracted colors in the database cache.
   */
  private async cacheColors(tmdbId: number, backdropPath: string, colors: UltraBlurColors, mediaType: string = 'movie'): Promise<void> {
    await pool.query(
      `INSERT INTO backdrop_colors_cache (tmdb_id, media_type, backdrop_path, top_left, top_right, bottom_left, bottom_right)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (tmdb_id, media_type) DO UPDATE SET
         backdrop_path = EXCLUDED.backdrop_path,
         top_left = EXCLUDED.top_left,
         top_right = EXCLUDED.top_right,
         bottom_left = EXCLUDED.bottom_left,
         bottom_right = EXCLUDED.bottom_right,
         created_at = NOW()`,
      [tmdbId, mediaType, backdropPath, colors.topLeft, colors.topRight, colors.bottomLeft, colors.bottomRight]
    );
  }

  /**
   * Split image into 4 quadrants and extract the dominant color from each.
   * Uses sharp's stats().dominant for each quadrant region.
   */
  private async extractQuadrantColors(imageBuffer: Buffer): Promise<UltraBlurColors | null> {
    const metadata = await sharp(imageBuffer).metadata();
    const width = metadata.width;
    const height = metadata.height;

    if (!width || !height) {
      return null;
    }

    const halfW = Math.floor(width / 2);
    const halfH = Math.floor(height / 2);

    // Extract 4 quadrants in parallel
    const [topLeft, topRight, bottomLeft, bottomRight] = await Promise.all([
      this.getDominantColor(imageBuffer, 0, 0, halfW, halfH),
      this.getDominantColor(imageBuffer, halfW, 0, width - halfW, halfH),
      this.getDominantColor(imageBuffer, 0, halfH, halfW, height - halfH),
      this.getDominantColor(imageBuffer, halfW, halfH, width - halfW, height - halfH),
    ]);

    return { topLeft, topRight, bottomLeft, bottomRight };
  }

  /**
   * Extract the dominant color from a region of the image.
   * Returns a hex color string (e.g. "#1a2b3c").
   */
  private async getDominantColor(
    imageBuffer: Buffer,
    left: number,
    top: number,
    width: number,
    height: number
  ): Promise<string> {
    // Extract quadrant to a new buffer first, then compute stats on it.
    // Without toBuffer(), sharp may compute stats on the full image.
    const quadrantBuffer = await sharp(imageBuffer)
      .extract({ left, top, width, height })
      .toBuffer();
    const stats = await sharp(quadrantBuffer).stats();

    const r = Math.round(stats.channels[0].mean);
    const g = Math.round(stats.channels[1].mean);
    const b = Math.round(stats.channels[2].mean);
    return this.rgbToHex(r, g, b);
  }

  /**
   * Convert RGB values to a hex color string.
   */
  private rgbToHex(r: number, g: number, b: number): string {
    return '#' + [r, g, b].map(c => c.toString(16).padStart(2, '0')).join('');
  }
}

const backdropColorService = new BackdropColorService();
export default backdropColorService;
