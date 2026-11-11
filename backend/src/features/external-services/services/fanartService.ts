import settingsService from '../../admin/services/settingsService';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { logoUrl } from '../../../shared/tmdb/imageUrls';
import { createServiceLogger } from '../../../utils/logger';
import { pool } from '../../../shared/database/db';

const logger = createServiceLogger('Fanart');

/**
 * Fanart.tv API image object
 */
interface FanartImage {
  id: string;
  url: string;
  lang: string;
  likes: string;
}

/**
 * Fanart.tv movie API response structure
 */
interface FanartMovieResponse {
  name: string;
  tmdb_id: string;
  imdb_id: string;
  hdmovielogo?: FanartImage[];
  movielogo?: FanartImage[];
  hdmovieclearart?: FanartImage[];
  movieart?: FanartImage[];
  moviebackground?: FanartImage[];
  movieposter?: FanartImage[];
  moviedisc?: FanartImage[];
  moviebanner?: FanartImage[];
  moviethumb?: FanartImage[];
}

/**
 * Fanart.tv TV show API response structure
 */
interface FanartTVResponse {
  name: string;
  thetvdb_id: string;
  hdtvlogo?: FanartImage[];
  tvlogo?: FanartImage[];  // Standard logo
  clearlogo?: FanartImage[];
  hdclearart?: FanartImage[];
  clearart?: FanartImage[];
  showbackground?: FanartImage[];
  tvthumb?: FanartImage[];
  tvbanner?: FanartImage[];
  tvposter?: FanartImage[];
  seasonposter?: FanartImage[];
  seasonthumb?: FanartImage[];
  seasonbanner?: FanartImage[];
  characterart?: FanartImage[];
}

/**
 * Simplified response for our use case
 */
export interface FanartImages {
  clearLogo: string | null;
  background: string | null;
}

/**
 * Cached image data from database
 */
interface CachedImages {
  clearlogo_url: string | null;
  background_url: string | null;
  tvdb_id: number | null;
  fetched_at: Date | string | null;
}

/** One entry of TMDB's `/images` `logos` array. */
interface TmdbLogo {
  file_path: string;
  iso_639_1: string | null;
  vote_average?: number;
  vote_count?: number;
}

type LogoSource = 'fanart' | 'tmdb';

/**
 * Outcome of one upstream lookup. 'not_found' is an answer and may be cached;
 * 'error' is not; 'skipped' means the source isn't configured.
 */
type FetchStatus = 'ok' | 'not_found' | 'error' | 'skipped';

/**
 * How long a row with no logo is served before both sources are asked again.
 * Logo coverage for unreleased titles climbs toward release, so a day keeps
 * pickup prompt while costing at most one lookup pair per title per day.
 */
export const MISSING_LOGO_RECHECK_MS = 24 * 60 * 60 * 1000;

/** Fanart lang codes usable for a logo: English, blank, and '00' (no language). */
const FANART_LOGO_LANGS = new Set(['en', '', '00']);

function toResult(clearLogo: string | null, background: string | null): FanartImages | null {
  return clearLogo || background ? { clearLogo, background } : null;
}

/**
 * Best TMDB logo: English over language-neutral, raster only, then by votes.
 * SVG is excluded because the native clients decode logos with UIImage, which
 * cannot render SVG — an SVG URL would load as a failed image, not a fallback.
 */
export function selectBestTmdbLogo(logos?: TmdbLogo[]): string | null {
  const usable = (logos ?? []).filter(l =>
    (l.iso_639_1 === 'en' || l.iso_639_1 == null || l.iso_639_1 === '') &&
    /\.png$/i.test(l.file_path ?? '')
  );
  if (usable.length === 0) return null;

  const rank = (l: TmdbLogo) => (l.iso_639_1 === 'en' ? 0 : 1);
  const best = [...usable].sort((a, b) =>
    rank(a) - rank(b) ||
    (b.vote_average ?? 0) - (a.vote_average ?? 0) ||
    (b.vote_count ?? 0) - (a.vote_count ?? 0)
  )[0];
  return logoUrl(best.file_path) ?? null;
}

/**
 * Fanart.tv API Service (plus TMDB as the logo fallback)
 *
 * Provides access to high-quality artwork including clearLogos and backgrounds.
 * Supports both movies (via TMDB ID) and TV shows (via TVDB ID).
 * Logos: Fanart.tv (English/neutral only) → TMDB `/images` logos.
 * Backgrounds: Fanart.tv only.
 * Caches results in media_image_cache table; logo-less rows are rechecked
 * after MISSING_LOGO_RECHECK_MS.
 *
 * API documentation: https://api.fanart.tv/
 */
class FanartService {
  private baseUrl = 'https://webservice.fanart.tv/v3';
  private apiKey: string | null = null;
  private tmdbApiKey: string | null = null;
  private apiKeyLastFetched: number = 0;
  private readonly API_KEY_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  /**
   * Get the Fanart.tv API key from settings, with caching
   */
  private async getApiKey(): Promise<string | null> {
    const now = Date.now();
    if (this.apiKey && (now - this.apiKeyLastFetched) < this.API_KEY_CACHE_TTL) {
      return this.apiKey;
    }

    try {
      const setting = await settingsService.getSetting('fanart_api_key');
      this.apiKey = setting?.value || null;
      this.apiKeyLastFetched = now;
      return this.apiKey;
    } catch (error) {
      logger.error('Failed to fetch Fanart.tv API key:', error);
      return null;
    }
  }

  /**
   * Get the TMDB API key from settings
   */
  private async getTmdbApiKey(): Promise<string | null> {
    if (this.tmdbApiKey) {
      return this.tmdbApiKey;
    }

    try {
      const setting = await settingsService.getSetting('tmdb_api_key');
      this.tmdbApiKey = setting?.value || null;
      return this.tmdbApiKey;
    } catch (error) {
      logger.error('Failed to fetch TMDB API key:', error);
      return null;
    }
  }

  /**
   * Check if Fanart.tv integration is configured
   */
  async isConfigured(): Promise<boolean> {
    const apiKey = await this.getApiKey();
    return !!apiKey && apiKey.trim().length > 0;
  }

  /**
   * Get cached images from database
   */
  private async getCachedImages(tmdbId: number, mediaType: 'movie' | 'tv'): Promise<CachedImages | null> {
    try {
      const result = await pool.query(
        `SELECT clearlogo_url, background_url, tvdb_id, fetched_at
         FROM media_image_cache
         WHERE tmdb_id = $1 AND media_type = $2`,
        [tmdbId, mediaType]
      );

      if (result.rows.length > 0) {
        logger.debug(`Cache hit for ${mediaType} ${tmdbId}`);
        return result.rows[0];
      }
      return null;
    } catch (error) {
      logger.error(`Error checking image cache for ${mediaType} ${tmdbId}:`, error);
      return null;
    }
  }

  /**
   * Whether a cached row can be served without asking the upstreams again.
   *
   * A row with a logo is final. A row without one is only good for
   * MISSING_LOGO_RECHECK_MS: logos are routinely published after the
   * background, close to release, and a row that was treated as final the
   * moment it had *either* image (the old rule) froze an unreleased title
   * logo-less forever.
   */
  private isCacheFresh(cached: CachedImages, now: number = Date.now()): boolean {
    if (cached.clearlogo_url) return true;
    if (!cached.fetched_at) return false;
    return now - new Date(cached.fetched_at).getTime() < MISSING_LOGO_RECHECK_MS;
  }

  /**
   * Store images in database cache. COALESCE keeps a previously found image
   * when a later fetch comes back without it; `source` follows the logo.
   */
  private async cacheImages(
    tmdbId: number,
    mediaType: 'movie' | 'tv',
    clearlogoUrl: string | null,
    backgroundUrl: string | null,
    tvdbId: number | null = null,
    source: LogoSource = 'fanart'
  ): Promise<void> {
    try {
      await pool.query(
        `INSERT INTO media_image_cache (tmdb_id, media_type, tvdb_id, clearlogo_url, background_url, source, fetched_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (tmdb_id, media_type)
         DO UPDATE SET
           clearlogo_url = COALESCE(EXCLUDED.clearlogo_url, media_image_cache.clearlogo_url),
           background_url = COALESCE(EXCLUDED.background_url, media_image_cache.background_url),
           tvdb_id = COALESCE(EXCLUDED.tvdb_id, media_image_cache.tvdb_id),
           source = CASE WHEN EXCLUDED.clearlogo_url IS NOT NULL THEN EXCLUDED.source ELSE media_image_cache.source END,
           fetched_at = NOW()`,
        [tmdbId, mediaType, tvdbId, clearlogoUrl, backgroundUrl, source]
      );
      logger.debug(`Cached images for ${mediaType} ${tmdbId}`);
    } catch (error) {
      logger.error(`Error caching images for ${mediaType} ${tmdbId}:`, error);
    }
  }

  /**
   * Get TVDB ID for a TV show from TMDB external IDs endpoint
   */
  private async getTvdbId(tmdbId: number): Promise<number | null> {
    const tmdbApiKey = await this.getTmdbApiKey();
    if (!tmdbApiKey) {
      logger.debug('TMDB API key not configured, cannot fetch TVDB ID');
      return null;
    }

    try {
      // Through the shared TMDB client so this shares the process-wide
      // concurrency budget and 429 handling with request-serving paths.
      const response = await tmdbGet<{ tvdb_id?: number }>(
        `/tv/${tmdbId}/external_ids`,
        { params: { api_key: tmdbApiKey } }
      );
      return response.data.tvdb_id || null;
    } catch (error) {
      logger.error(`Failed to fetch TVDB ID for TV ${tmdbId}:`, error);
      return null;
    }
  }

  /**
   * Movie clearLogo + background: Fanart.tv first, TMDB as the logo fallback.
   *
   * @param tmdbId - The TMDB ID of the movie
   * @returns Images, or null when no source has either
   */
  async getMovieImages(tmdbId: number): Promise<FanartImages | null> {
    return this.getImages(tmdbId, 'movie');
  }

  /**
   * TV clearLogo + background: Fanart.tv first (via TVDB id), TMDB as the
   * logo fallback.
   *
   * @param tmdbId - The TMDB ID of the TV show (not the TVDB id)
   * @returns Images, or null when no source has either
   */
  async getTVShowImages(tmdbId: number): Promise<FanartImages | null> {
    return this.getImages(tmdbId, 'tv');
  }

  private async getImages(tmdbId: number, mediaType: 'movie' | 'tv'): Promise<FanartImages | null> {
    const cached = await this.getCachedImages(tmdbId, mediaType);
    if (cached && this.isCacheFresh(cached)) {
      return toResult(cached.clearlogo_url, cached.background_url);
    }

    const fanart = await this.fetchFanart(tmdbId, mediaType, cached?.tvdb_id ?? null);

    let clearLogo = fanart.logo;
    let source: LogoSource = 'fanart';
    let tmdbStatus: FetchStatus = 'skipped';
    if (!clearLogo) {
      const tmdb = await this.fetchTmdbLogo(tmdbId, mediaType);
      tmdbStatus = tmdb.status;
      if (tmdb.logo) {
        clearLogo = tmdb.logo;
        source = 'tmdb';
      }
    }

    // A transient upstream failure must not stamp the row: that would
    // suppress the retry for a full recheck window on the strength of an
    // answer nobody actually gave. A found logo is always worth keeping.
    const anyErrored = fanart.status === 'error' || tmdbStatus === 'error';
    if (clearLogo || !anyErrored) {
      await this.cacheImages(tmdbId, mediaType, clearLogo, fanart.background, fanart.tvdbId, source);
    }

    logger.debug(`Images for ${mediaType} ${tmdbId}:`, {
      logoSource: clearLogo ? source : null,
      hasBackground: !!fanart.background,
    });

    // Never regress below what the cache already held.
    return toResult(
      clearLogo ?? cached?.clearlogo_url ?? null,
      fanart.background ?? cached?.background_url ?? null
    );
  }

  /**
   * One Fanart.tv lookup. Never throws; reports what happened so the caller
   * can tell "Fanart has nothing" (cacheable) from "Fanart failed" (not).
   */
  private async fetchFanart(
    tmdbId: number,
    mediaType: 'movie' | 'tv',
    knownTvdbId: number | null
  ): Promise<{ status: FetchStatus; logo: string | null; background: string | null; tvdbId: number | null }> {
    const none = (status: FetchStatus, tvdbId: number | null = knownTvdbId) =>
      ({ status, logo: null, background: null, tvdbId });

    const apiKey = await this.getApiKey();
    if (!apiKey) {
      logger.debug('Fanart.tv API key not configured, skipping Fanart lookup');
      return none('skipped');
    }

    let tvdbId = knownTvdbId;
    if (mediaType === 'tv' && !tvdbId) {
      tvdbId = await this.getTvdbId(tmdbId);
      if (!tvdbId) {
        logger.debug(`No TVDB ID for TV show ${tmdbId}, cannot query Fanart.tv`);
        return none('not_found', null);
      }
    }

    const url = mediaType === 'movie'
      ? `${this.baseUrl}/movies/${tmdbId}?api_key=${apiKey}`
      : `${this.baseUrl}/tv/${tvdbId}?api_key=${apiKey}`;

    try {
      const response = await fetch(url, { headers: { 'Accept': 'application/json' } });

      if (response.status === 404) {
        logger.debug(`No Fanart.tv images for ${mediaType} ${tmdbId}`);
        return none('not_found', tvdbId);
      }
      if (!response.ok) {
        logger.warn(`Fanart.tv API error for ${mediaType} ${tmdbId}: ${response.status} ${response.statusText}`);
        return none('error', tvdbId);
      }

      if (mediaType === 'movie') {
        const data = await response.json() as FanartMovieResponse;
        return {
          status: 'ok',
          logo: this.selectBestLogo(data.hdmovielogo) || this.selectBestLogo(data.movielogo),
          background: this.selectBestImage(data.moviebackground),
          tvdbId: null,
        };
      }

      const data = await response.json() as FanartTVResponse;
      return {
        status: 'ok',
        // hdtvlogo first, then clearlogo, then tvlogo
        logo: this.selectBestLogo(data.hdtvlogo) ||
              this.selectBestLogo(data.clearlogo) ||
              this.selectBestLogo(data.tvlogo),
        background: this.selectBestImage(data.showbackground),
        tvdbId,
      };
    } catch (error) {
      logger.error(`Failed to fetch Fanart.tv images for ${mediaType} ${tmdbId}:`, error);
      return none('error', tvdbId);
    }
  }

  /**
   * TMDB's own logo set (`/{movie|tv}/{id}/images`). Fills most of Fanart's
   * gap, especially for unreleased titles (measured 2026-11-08: top-25
   * unreleased movies 64% → 96%).
   */
  private async fetchTmdbLogo(
    tmdbId: number,
    mediaType: 'movie' | 'tv'
  ): Promise<{ status: FetchStatus; logo: string | null }> {
    const tmdbApiKey = await this.getTmdbApiKey();
    if (!tmdbApiKey) {
      return { status: 'skipped', logo: null };
    }

    try {
      const response = await tmdbGet<{ logos?: TmdbLogo[] }>(
        `/${mediaType}/${tmdbId}/images`,
        { params: { api_key: tmdbApiKey, include_image_language: 'en,null' } }
      );
      const logo = selectBestTmdbLogo(response.data.logos);
      return { status: logo ? 'ok' : 'not_found', logo };
    } catch (error: any) {
      if (error?.response?.status === 404) {
        return { status: 'not_found', logo: null };
      }
      logger.warn(`TMDB logo lookup failed for ${mediaType} ${tmdbId}:`, error?.message ?? error);
      return { status: 'error', logo: null };
    }
  }

  /**
   * Best Fanart logo, restricted to English or language-neutral. A logo is
   * lettering, so a Japanese wordmark over an English UI is worse than the
   * title-text fallback — unlike backgrounds, there is no "any language"
   * fall-through here.
   */
  private selectBestLogo(images?: FanartImage[]): string | null {
    const usable = (images ?? []).filter(i => FANART_LOGO_LANGS.has(i.lang ?? ''));
    return this.selectBestImage(usable);
  }

  /**
   * Select the best image from an array, preferring English images with most likes
   */
  private selectBestImage(images?: FanartImage[]): string | null {
    if (!images || images.length === 0) {
      return null;
    }

    // Sort by: English first, then by likes (descending)
    const sorted = [...images].sort((a, b) => {
      // Prefer English
      const aIsEnglish = a.lang === 'en' || a.lang === '';
      const bIsEnglish = b.lang === 'en' || b.lang === '';

      if (aIsEnglish && !bIsEnglish) return -1;
      if (!aIsEnglish && bIsEnglish) return 1;

      // Then by likes
      return parseInt(b.likes || '0') - parseInt(a.likes || '0');
    });

    return sorted[0]?.url || null;
  }

  /**
   * Clear the cached API keys (useful when settings change)
   */
  clearCache(): void {
    this.apiKey = null;
    this.tmdbApiKey = null;
    this.apiKeyLastFetched = 0;
    logger.debug('Fanart.tv API key cache cleared');
  }
}

// Export singleton instance
export const fanartService = new FanartService();
export default fanartService;
