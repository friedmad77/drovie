import settingsService from '../../features/admin/services/settingsService';
import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('ConfigHelper');

/**
 * Built-in floors for the foreign-language notability gate, used whenever the
 * corresponding setting is unset or unparseable. Exported so callers that need
 * the threshold without an await (or as an error fallback) reference the same
 * numbers instead of hardcoding a second copy — see
 * `popularPeopleService.resolveNotabilityThresholds`.
 */
export const DEFAULT_MIN_FOREIGN_VOTE_COUNT = 1000;
export const DEFAULT_MIN_FOREIGN_TV_VOTE_COUNT = 200;

/**
 * Env values that look like a key but are not one.
 *
 * `.github/workflows/ci.yml` writes `TMDB_API_KEY=configured_in_database` into the
 * deployed env file because `deployment/scripts/deploy-*.sh` refuse to deploy
 * unless a non-empty `TMDB_API_KEY=` line exists; the real key lives in the
 * settings table. `setup-env.sh` uses the `your_*_api_key_here` form.
 *
 * Since key resolution is `setting || process.env.X || null`, an empty settings
 * row otherwise falls back to one of these literals and every upstream call
 * returns 401 — which reads as a third-party outage rather than a config
 * problem. Treating them as absent surfaces the actionable
 * "API key not configured" error the callers already handle.
 */
const PLACEHOLDER_API_KEYS = new Set([
  'configured_in_database',
  'your_tmdb_api_key_here',
  'your_omdb_api_key_here',
  'your_api_key_here',
]);

/** Null out placeholders (and blanks) so they never reach an upstream API. */
export const realKeyOrNull = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || PLACEHOLDER_API_KEYS.has(trimmed)) return null;
  return trimmed;
};

class ConfigHelper {
  private cache: { [key: string]: string | null } = {};
  private cacheExpiry: { [key: string]: number } = {};
  private readonly DEFAULT_CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

  // Get configurable cache duration for settings
  private async getSettingsCacheDuration(): Promise<number> {
    try {
      // Use default duration for this specific call to avoid infinite recursion
      const now = Date.now();
      const cacheKey = 'cache_settings_minutes';
      
      // Check if we have a valid cached value
      if (this.cache[cacheKey] !== undefined && this.cacheExpiry[cacheKey] > now) {
        const minutes = parseInt(this.cache[cacheKey] || '5', 10);
        return minutes * 60 * 1000; // Convert minutes to milliseconds
      }

      // Fetch from database without using getCachedSetting to avoid recursion
      const setting = await settingsService.getSetting('cache_settings_minutes');
      const value = setting?.value || '5';
      
      // Cache the result
      this.cache[cacheKey] = value;
      this.cacheExpiry[cacheKey] = now + this.DEFAULT_CACHE_DURATION;
      
      const minutes = parseInt(value, 10);
      return minutes * 60 * 1000; // Convert minutes to milliseconds
    } catch (error) {
      logger.warn('Failed to get settings cache duration, using default 5 minutes:', error);
      return this.DEFAULT_CACHE_DURATION;
    }
  }

  async getTmdbApiKey(): Promise<string | null> {
    const setting = await this.getCachedSetting('tmdb_api_key');
    return realKeyOrNull(setting) || realKeyOrNull(process.env.TMDB_API_KEY);
  }

  async getOmdbApiKey(): Promise<string | null> {
    const setting = await this.getCachedSetting('omdb_api_key');
    return realKeyOrNull(setting) || realKeyOrNull(process.env.OMDB_API_KEY);
  }

  async getPlexServerUrl(): Promise<string> {
    const setting = await this.getCachedSetting('plex_server_url');

    // Return setting if configured via admin panel
    if (setting) {
      return setting;
    }

    // Return environment variable if set
    if (process.env.PLEX_SERVER_URL) {
      return process.env.PLEX_SERVER_URL;
    }

    // Default based on environment - use host.docker.internal in Docker containers
    if (process.env.NODE_ENV === 'production' && process.env.DOCKER_CONTAINER) {
      return 'http://host.docker.internal:32400';
    }

    return 'http://localhost:32400';
  }

  async getPlexToken(): Promise<string | null> {
    const setting = await this.getCachedSetting('plex_token');
    return setting || process.env.PLEX_TOKEN || null;
  }

  async getTraktClientId(): Promise<string | null> {
    const setting = await this.getCachedSetting('trakt_client_id');
    return setting || process.env.TRAKT_CLIENT_ID || null;
  }

  async getTraktClientSecret(): Promise<string | null> {
    const setting = await this.getCachedSetting('trakt_client_secret');
    return setting || process.env.TRAKT_CLIENT_SECRET || null;
  }

  /**
   * Minimum TMDB vote_count a non-English film must have to appear in movie
   * search results. Used by the search notability gate (see
   * notabilityFilter.passesLanguageNotability). Falls back to
   * DEFAULT_MIN_FOREIGN_VOTE_COUNT when the setting is unset or invalid; 0
   * admits all languages. Cached + invalidated via
   * clearCache('min_foreign_vote_count') on settings update.
   */
  async getMinForeignVoteCount(): Promise<number> {
    const setting = await this.getCachedSetting('min_foreign_vote_count');
    const parsed = parseInt(setting ?? '', 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_MIN_FOREIGN_VOTE_COUNT;
  }

  /**
   * Minimum TMDB vote_count a non-English TV show must have to appear in
   * discovery/For You shelves. Separate from the movie threshold because TV
   * vote counts run far lower than films. Falls back to
   * DEFAULT_MIN_FOREIGN_TV_VOTE_COUNT when unset/invalid; 0 admits all
   * languages.
   */
  async getMinForeignTvVoteCount(): Promise<number> {
    const setting = await this.getCachedSetting('min_foreign_tv_vote_count');
    const parsed = parseInt(setting ?? '', 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_MIN_FOREIGN_TV_VOTE_COUNT;
  }

  private async getCachedSetting(key: string): Promise<string | null> {
    const now = Date.now();
    
    // Check if we have a valid cached value
    if (this.cache[key] !== undefined && this.cacheExpiry[key] > now) {
      return this.cache[key];
    }

    try {
      // Fetch from database
      const setting = await settingsService.getSetting(key);
      const value = setting?.value || null;
      
      // Get configurable cache duration
      const cacheDuration = await this.getSettingsCacheDuration();
      
      // Cache the result
      this.cache[key] = value;
      this.cacheExpiry[key] = now + cacheDuration;
      
      return value;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logger.error(`Error fetching setting ${key}:`, errorMessage);
      // Return cached value if available, even if expired
      return this.cache[key] || null;
    }
  }

  // Clear cache when settings are updated
  clearCache(key?: string): void {
    if (key) {
      delete this.cache[key];
      delete this.cacheExpiry[key];
    } else {
      this.cache = {};
      this.cacheExpiry = {};
    }
  }
}

export default new ConfigHelper();