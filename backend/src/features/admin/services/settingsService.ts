import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import { invalidateServerName, SERVER_NAME_SETTING_KEY } from './serverNameService';
import { invalidateAppBaseUrl, APP_URL_SETTING_KEY } from './appBaseUrlService';
import { markHealthChecksStale } from './healthCheckSignals';

const logger = createServiceLogger('Settings');

/** Settings stored per Arr app, as `<app>_<suffix>`. */
export const ARR_SETTING_SUFFIXES = [
  'url',
  'api_key',
  'quality_profile_id',
  'root_folder',
  'tags',
  'minimum_availability',
  'series_type',
  'season_folder',
] as const;

export interface ArrConfig {
  url: string | null;
  apiKey: string | null;
  qualityProfileId: number | null;
  rootFolder: string | null;
  /** Tag ids applied to everything Drovie adds. */
  tags: number[];
  /** Radarr only: announced, inCinemas or released. */
  minimumAvailability: string;
  /** Sonarr only: standard, daily or anime. */
  seriesType: string;
  /** Sonarr only. */
  seasonFolder: boolean;
  /**
   * Sonarr only: how anime shows are added. Null profile or folder means
   * "same as other shows".
   */
  anime: { enabled: boolean; qualityProfileId: number | null; rootFolder: string | null };
}

/** "Download with": what acquires approved requests of each media type. */
export type MovieDownloadProvider = 'radarr' | 'putio' | 'none';
export type TvDownloadProvider = 'sonarr' | 'putio' | 'none';
export type DownloadProvider = MovieDownloadProvider | TvDownloadProvider;

export const DOWNLOAD_PROVIDER_KEYS = {
  movie: 'download_provider_movies',
  episode: 'download_provider_tv',
} as const;

const DOWNLOAD_PROVIDER_CHOICES: Record<'movie' | 'episode', readonly DownloadProvider[]> = {
  movie: ['radarr', 'putio', 'none'],
  episode: ['sonarr', 'putio', 'none'],
};

/** A valid "Download with" value for this media type, or null. */
export function parseDownloadProvider(contentType: 'movie' | 'episode', raw: string | null | undefined): DownloadProvider | null {
  const value = raw?.trim().toLowerCase() ?? '';
  return (DOWNLOAD_PROVIDER_CHOICES[contentType] as readonly string[]).includes(value) ? value as DownloadProvider : null;
}

type Queryable = { query: (text: string, values?: unknown[]) => Promise<unknown> };

/**
 * putio_enabled follows "Download with": true when either media type uses
 * put.io. The put.io poller, capabilities and the setup wizard still read it.
 */
async function syncPutioEnabled(db: Queryable): Promise<void> {
  await db.query(`
    UPDATE settings
       SET value = CASE WHEN EXISTS (
             SELECT 1 FROM settings
              WHERE key IN ('download_provider_movies', 'download_provider_tv') AND value = 'putio'
           ) THEN 'true' ELSE 'false' END,
           updated_at = CURRENT_TIMESTAMP
     WHERE key = 'putio_enabled'
       AND EXISTS (SELECT 1 FROM settings WHERE key = 'download_provider_movies')
  `);
}

const isDownloadProviderKey = (key: string) =>
  key === DOWNLOAD_PROVIDER_KEYS.movie || key === DOWNLOAD_PROVIDER_KEYS.episode;

export interface Setting {
  id: number;
  key: string;
  value: string | null;
  description: string | null;
  category: string;
  is_sensitive: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface SettingUpdate {
  key: string;
  value: string;
}

class SettingsService {
  async getAllSettings(): Promise<Setting[]> {
    try {
      const result = await pool.query(`
        SELECT id, key, value, description, category, is_sensitive, created_at, updated_at
        FROM settings
        ORDER BY category, key
      `);
      return result.rows;
    } catch (error) {
      logger.error('Error fetching settings:', error);
      throw new Error('Failed to fetch settings');
    }
  }

  async getPublicSettings(): Promise<Setting[]> {
    try {
      // The public endpoint serves UI feature toggles to authenticated users.
      // SMTP server config (host/port/secure/user) is non-sensitive but is mail
      // infrastructure detail the UI never needs — exclude it from the public set
      // so it isn't disclosed to every authenticated user.
      const result = await pool.query(`
        SELECT id, key, value, description, category, is_sensitive, created_at, updated_at
        FROM settings
        WHERE is_sensitive = false
          AND key NOT LIKE 'smtp_%'
        ORDER BY category, key
      `);
      return result.rows;
    } catch (error) {
      logger.error('Error fetching public settings:', error);
      throw new Error('Failed to fetch public settings');
    }
  }

  async getSetting(key: string): Promise<Setting | null> {
    try {
      const result = await pool.query(`
        SELECT id, key, value, description, category, is_sensitive, created_at, updated_at
        FROM settings
        WHERE key = $1
      `, [key]);
      
      return result.rows.length > 0 ? result.rows[0] : null;
    } catch (error) {
      logger.error(`Error fetching setting ${key}:`, error);
      throw new Error(`Failed to fetch setting: ${key}`);
    }
  }

  async updateSetting(key: string, value: string): Promise<Setting> {
    try {
      if (isDownloadProviderKey(key)) {
        const contentType = key === DOWNLOAD_PROVIDER_KEYS.movie ? 'movie' : 'episode';
        if (!parseDownloadProvider(contentType, value)) {
          throw new Error(`Invalid value for ${key}: ${value}`);
        }
      }
      const result = await pool.query(`
        UPDATE settings 
        SET value = $1, updated_at = CURRENT_TIMESTAMP
        WHERE key = $2
        RETURNING id, key, value, description, category, is_sensitive, created_at, updated_at
      `, [value, key]);

      if (result.rows.length === 0) {
        throw new Error(`Setting not found: ${key}`);
      }

      if (isDownloadProviderKey(key)) await syncPutioEnabled(pool);
      if (key === SERVER_NAME_SETTING_KEY) invalidateServerName();
      if (key === APP_URL_SETTING_KEY) invalidateAppBaseUrl();
      markHealthChecksStale();
      return result.rows[0];
    } catch (error) {
      logger.error(`Error updating setting ${key}:`, error);
      // Re-throw the original error if it's our specific "not found" error
      if (error instanceof Error && (error.message.includes('Setting not found:') || error.message.startsWith('Invalid value for'))) {
        throw error;
      }
      throw new Error(`Failed to update setting: ${key}`);
    }
  }

  async updateMultipleSettings(updates: SettingUpdate[]): Promise<Setting[]> {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      const updatedSettings: Setting[] = [];

      for (const update of updates) {
        if (isDownloadProviderKey(update.key)) {
          const contentType = update.key === DOWNLOAD_PROVIDER_KEYS.movie ? 'movie' : 'episode';
          if (!parseDownloadProvider(contentType, update.value)) {
            throw new Error(`Invalid value for ${update.key}: ${update.value}`);
          }
        }
      }

      for (const update of updates) {
        const result = await client.query(`
          UPDATE settings 
          SET value = $1, updated_at = CURRENT_TIMESTAMP
          WHERE key = $2
          RETURNING id, key, value, description, category, is_sensitive, created_at, updated_at
        `, [update.value, update.key]);

        if (result.rows.length > 0) {
          updatedSettings.push(result.rows[0]);
        }
      }
      
      if (updates.some(u => isDownloadProviderKey(u.key))) await syncPutioEnabled(client);
      await client.query('COMMIT');
      if (updates.some(u => u.key === SERVER_NAME_SETTING_KEY)) invalidateServerName();
      if (updates.some(u => u.key === APP_URL_SETTING_KEY)) invalidateAppBaseUrl();
      markHealthChecksStale();
      return updatedSettings;
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Error updating multiple settings:', error);
      if (error instanceof Error && error.message.startsWith('Invalid value for')) throw error;
      throw new Error('Failed to update settings');
    } finally {
      client.release();
    }
  }

  // Helper methods for commonly used settings
  async isFeatureEnabled(featureKey: string): Promise<boolean> {
    try {
      const setting = await this.getSetting(featureKey);
      return setting?.value === 'true';
    } catch (error) {
      logger.error(`Error checking feature ${featureKey}:`, error);
      return false; // Default to disabled if there's an error
    }
  }

  async getApiKey(keyName: string): Promise<string | null> {
    try {
      const setting = await this.getSetting(keyName);
      return setting?.value || null;
    } catch (error) {
      logger.error(`Error fetching API key ${keyName}:`, error);
      return null;
    }
  }

  // Jackett-specific helper methods
  async getJackettConfig(): Promise<{
    url: string | null;
    apiKey: string | null;
    adminPassword: string | null;
    timeout: number;
    enabled: boolean;
    categories: string[];
    excludeTerms: string[];
    minSeeders: number;
    maxResults: number;
  }> {
    try {
      const [
        urlSetting,
        apiKeySetting,
        adminPasswordSetting,
        timeoutSetting,
        enabledSetting,
        categoriesSetting,
        excludeTermsSetting,
        minSeedersSetting,
        maxResultsSetting
      ] = await Promise.all([
        this.getSetting('jackett_url'),
        this.getSetting('jackett_api_key'),
        this.getSetting('jackett_admin_password'),
        this.getSetting('jackett_timeout'),
        this.getSetting('enable_torrent_search'),
        this.getSetting('torrent_categories'),
        this.getSetting('torrent_exclude_terms'),
        this.getSetting('torrent_min_seeders'),
        this.getSetting('torrent_max_results')
      ]);

      return {
        url: urlSetting?.value || null,
        apiKey: apiKeySetting?.value || null,
        adminPassword: adminPasswordSetting?.value || null,
        timeout: parseInt(timeoutSetting?.value || '10000'),
        enabled: enabledSetting?.value === 'true',
        categories: categoriesSetting?.value ? categoriesSetting.value.split(',').map(c => c.trim()) : ['2000'],
        excludeTerms: excludeTermsSetting?.value ? excludeTermsSetting.value.split(',').map(t => t.trim().toLowerCase()) : [],
        minSeeders: parseInt(minSeedersSetting?.value || '1'),
        maxResults: parseInt(maxResultsSetting?.value || '50')
      };
    } catch (error) {
      logger.error('Error fetching Jackett config:', error);
      return {
        url: null,
        apiKey: null,
        adminPassword: null,
        timeout: 10000,
        enabled: false,
        categories: ['2000'],
        excludeTerms: [],
        minSeeders: 1,
        maxResults: 50
      };
    }
  }

  async isJackettConfigured(): Promise<boolean> {
    try {
      const config = await this.getJackettConfig();
      return !!(config.url && config.apiKey && config.enabled);
    } catch (error) {
      logger.error('Error checking Jackett configuration:', error);
      return false;
    }
  }

  async updateJackettTrackers(trackers: string[]): Promise<void> {
    try {
      const trackersString = trackers.join(',');
      await this.updateSetting('torrent_trackers_configured', trackersString);
    } catch (error) {
      logger.error('Error updating Jackett trackers:', error);
      throw new Error('Failed to update configured trackers');
    }
  }

  async getConfiguredTrackers(): Promise<string[]> {
    try {
      const setting = await this.getSetting('torrent_trackers_configured');
      const trackersString = setting?.value || '';
      return trackersString ? trackersString.split(',').filter(t => t.trim()) : [];
    } catch (error) {
      logger.error('Error fetching configured trackers:', error);
      return [];
    }
  }

  // put.io-specific helper methods
  async getPutioConfig(): Promise<{
    enabled: boolean;
    oauthToken: string | null;
    downloadFolder: string;
    autoDeleteAfterDownload: boolean;
    timeout: number;
  }> {
    try {
      const [
        enabledSetting,
        oauthTokenSetting,
        downloadFolderSetting,
        autoDeleteSetting,
        timeoutSetting
      ] = await Promise.all([
        this.getSetting('putio_enabled'),
        this.getSetting('putio_oauth_token'),
        this.getSetting('putio_download_folder'),
        this.getSetting('putio_auto_delete_after_download'),
        this.getSetting('putio_timeout')
      ]);

      return {
        enabled: enabledSetting?.value === 'true',
        oauthToken: oauthTokenSetting?.value || null,
        downloadFolder: downloadFolderSetting?.value || '0',
        autoDeleteAfterDownload: autoDeleteSetting?.value === 'true',
        timeout: parseInt(timeoutSetting?.value || '30000')
      };
    } catch (error) {
      logger.error('Error fetching put.io config:', error);
      return {
        enabled: false,
        oauthToken: null,
        downloadFolder: '0',
        autoDeleteAfterDownload: false,
        timeout: 30000
      };
    }
  }

  async isPutioConfigured(): Promise<boolean> {
    try {
      const config = await this.getPutioConfig();
      return !!(config.enabled && config.oauthToken);
    } catch (error) {
      logger.error('Error checking put.io configuration:', error);
      return false;
    }
  }

  // Radarr / Sonarr helper methods
  /**
   * The saved connection and defaults for Radarr or Sonarr. Empty strings and
   * unparseable numbers come back as null, so callers can tell "not chosen"
   * apart from a real value.
   */
  async getArrConfig(app: 'radarr' | 'sonarr'): Promise<ArrConfig> {
    const keys = ARR_SETTING_SUFFIXES.map(suffix => `${app}_${suffix}`);
    const rows = await Promise.all(keys.map(key => this.getSetting(key)));
    const value = (suffix: typeof ARR_SETTING_SUFFIXES[number]): string | null => {
      const raw = rows[ARR_SETTING_SUFFIXES.indexOf(suffix)]?.value?.trim();
      return raw ? raw : null;
    };
    const profile = Number.parseInt(value('quality_profile_id') ?? '', 10);
    const anime = app === 'sonarr'
      ? await Promise.all(['enabled', 'quality_profile_id', 'root_folder'].map(s => this.getSetting(`sonarr_anime_${s}`)))
      : [];
    const animeValue = (i: number): string | null => anime[i]?.value?.trim() || null;
    const animeProfile = Number.parseInt(animeValue(1) ?? '', 10);
    return {
      url: value('url'),
      apiKey: value('api_key'),
      qualityProfileId: Number.isFinite(profile) ? profile : null,
      rootFolder: value('root_folder'),
      tags: (value('tags') ?? '')
        .split(',')
        .map(t => Number.parseInt(t.trim(), 10))
        .filter(n => Number.isFinite(n)),
      minimumAvailability: value('minimum_availability') ?? 'released',
      seriesType: value('series_type') ?? 'standard',
      seasonFolder: value('season_folder') !== 'false',
      anime: {
        enabled: app === 'sonarr' && animeValue(0) !== 'false',
        qualityProfileId: Number.isFinite(animeProfile) ? animeProfile : null,
        rootFolder: animeValue(2),
      },
    };
  }

  /**
   * What acquires approved requests of this media type ("Download with").
   * Falls back to put.io when the setting is missing and put.io is switched
   * on, which is how every install behaved before the choice existed.
   */
  async getDownloadProvider(contentType: 'movie' | 'episode'): Promise<DownloadProvider> {
    try {
      const setting = await this.getSetting(DOWNLOAD_PROVIDER_KEYS[contentType]);
      const parsed = parseDownloadProvider(contentType, setting?.value);
      if (parsed) return parsed;
      const putio = await this.getSetting('putio_enabled');
      return putio?.value === 'true' ? 'putio' : 'none';
    } catch (error) {
      logger.error(`Error reading download provider for ${contentType}:`, error);
      return 'none';
    }
  }

  // Email-specific helper methods
  async getEmailConfig(): Promise<{
    enabled: boolean;
    smtpHost: string | null;
    smtpPort: number;
    smtpSecure: boolean;
    smtpUsername: string | null;
    smtpPassword: string | null;
    fromName: string;
    fromAddress: string | null;
  }> {
    try {
      const [
        enabledSetting,
        smtpHostSetting,
        smtpPortSetting,
        smtpSecureSetting,
        smtpUsernameSetting,
        smtpPasswordSetting,
        fromNameSetting,
        fromAddressSetting
      ] = await Promise.all([
        this.getSetting('email_notifications_enabled'),
        this.getSetting('smtp_host'),
        this.getSetting('smtp_port'),
        this.getSetting('smtp_secure'),
        this.getSetting('smtp_username'),
        this.getSetting('smtp_password'),
        this.getSetting('email_from_name'),
        this.getSetting('email_from_address')
      ]);

      return {
        enabled: enabledSetting?.value === 'true',
        smtpHost: smtpHostSetting?.value || null,
        smtpPort: parseInt(smtpPortSetting?.value || '587'),
        smtpSecure: smtpSecureSetting?.value === 'true',
        smtpUsername: smtpUsernameSetting?.value || null,
        smtpPassword: smtpPasswordSetting?.value || null,
        fromName: fromNameSetting?.value || 'Drovie',
        fromAddress: fromAddressSetting?.value || null
      };
    } catch (error) {
      logger.error('Error fetching email config:', error);
      return {
        enabled: false,
        smtpHost: null,
        smtpPort: 587,
        smtpSecure: true,
        smtpUsername: null,
        smtpPassword: null,
        fromName: 'Drovie',
        fromAddress: null
      };
    }
  }

  async isEmailConfigured(): Promise<boolean> {
    try {
      const config = await this.getEmailConfig();
      return !!(config.enabled && config.smtpHost && config.fromAddress);
    } catch (error) {
      logger.error('Error checking email configuration:', error);
      return false;
    }
  }

  /**
   * Get Resend email provider configuration
   */
  async getResendConfig(): Promise<{
    enabled: boolean;
    apiKey: string | null;
    fromEmail: string | null;
    fromName: string;
    templateMediaAvailable: string | null;
    templateRequestAck: string | null;
    templateAdminRequest: string | null;
    verifiedDomains: string[];
  }> {
    try {
      const [
        providerSetting,
        apiKeySetting,
        fromEmailSetting,
        fromNameSetting,
        templateMediaAvailable,
        templateRequestAck,
        templateAdminRequest,
        verifiedDomainsSetting
      ] = await Promise.all([
        this.getSetting('email_provider'),
        this.getSetting('resend_api_key'),
        this.getSetting('resend_from_email'),
        this.getSetting('resend_from_name'),
        this.getSetting('resend_template_media_available'),
        this.getSetting('resend_template_request_acknowledgment'),
        this.getSetting('resend_template_admin_new_request'),
        this.getSetting('resend_verified_domains')
      ]);

      return {
        enabled: providerSetting?.value === 'resend',
        apiKey: apiKeySetting?.value || null,
        fromEmail: fromEmailSetting?.value || null,
        fromName: fromNameSetting?.value || 'Drovie',
        templateMediaAvailable: templateMediaAvailable?.value || null,
        templateRequestAck: templateRequestAck?.value || null,
        templateAdminRequest: templateAdminRequest?.value || null,
        verifiedDomains: verifiedDomainsSetting?.value?.split(',').filter(Boolean) || []
      };
    } catch (error) {
      logger.error('Error fetching Resend config:', error);
      return {
        enabled: false,
        apiKey: null,
        fromEmail: null,
        fromName: 'Drovie',
        templateMediaAvailable: null,
        templateRequestAck: null,
        templateAdminRequest: null,
        verifiedDomains: []
      };
    }
  }

  /**
   * Check if Resend is properly configured
   */
  async isResendConfigured(): Promise<boolean> {
    try {
      const config = await this.getResendConfig();
      return !!(config.enabled && config.apiKey && config.fromEmail);
    } catch (error) {
      logger.error('Error checking Resend configuration:', error);
      return false;
    }
  }

  /**
   * Get current email provider name
   */
  async getEmailProvider(): Promise<'smtp' | 'resend'> {
    try {
      const setting = await this.getSetting('email_provider');
      return setting?.value === 'resend' ? 'resend' : 'smtp';
    } catch (error) {
      logger.error('Error getting email provider:', error);
      return 'smtp';
    }
  }

  /**
   * Handle provider switch with queue transition logic
   * Checks for pending emails in the queue and provides warnings
   *
   * @param newProvider - The provider to switch to ('smtp' or 'resend')
   * @returns Object with success status, warnings, and pending email counts
   */
  async handleProviderSwitch(newProvider: 'smtp' | 'resend'): Promise<{
    success: boolean;
    warnings: string[];
    pendingSmtpEmails: number;
    pendingResendEmails: number;
  }> {
    const warnings: string[] = [];

    try {
      const currentProvider = await this.getEmailProvider();

      // If not actually switching, just return success
      if (currentProvider === newProvider) {
        return {
          success: true,
          warnings: [],
          pendingSmtpEmails: 0,
          pendingResendEmails: 0,
        };
      }

      // Check for pending emails in the old provider's queue
      let pendingSmtpEmails = 0;
      let pendingResendEmails = 0;

      // Check SMTP queue (email_queue table) for pending emails
      try {
        const smtpQueueResult = await pool.query(
          `SELECT COUNT(*) as count FROM email_queue WHERE status = 'pending'`
        );
        pendingSmtpEmails = parseInt(smtpQueueResult.rows[0]?.count || '0', 10);
      } catch {
        // Table might not exist, ignore
      }

      // Check Resend queue for pending emails
      try {
        const resendQueueResult = await pool.query(
          `SELECT COUNT(*) as count FROM resend_email_queue WHERE status = 'pending'`
        );
        pendingResendEmails = parseInt(resendQueueResult.rows[0]?.count || '0', 10);
      } catch {
        // Table might not exist, ignore
      }

      // Add warnings for pending emails
      if (currentProvider === 'smtp' && pendingSmtpEmails > 0) {
        warnings.push(
          `There are ${pendingSmtpEmails} pending email(s) in the SMTP queue. ` +
          `These will NOT be sent after switching to Resend. ` +
          `Consider waiting for them to send or clearing the queue first.`
        );
      }

      if (currentProvider === 'resend' && pendingResendEmails > 0) {
        warnings.push(
          `There are ${pendingResendEmails} pending email(s) in the Resend queue. ` +
          `These will NOT be sent after switching to SMTP. ` +
          `Consider waiting for them to send or clearing the queue first.`
        );
      }

      // Import and clear caches from providers
      const { clearAllProviderCaches } = await import('./emailProviders');
      clearAllProviderCaches();

      logger.info(`Email provider switch requested: ${currentProvider} → ${newProvider}`);
      if (warnings.length > 0) {
        logger.warn(`Provider switch warnings:`, warnings);
      }

      return {
        success: true,
        warnings,
        pendingSmtpEmails,
        pendingResendEmails,
      };
    } catch (error) {
      logger.error('Error handling provider switch:', error);
      return {
        success: false,
        warnings: [`Failed to check queue status: ${error instanceof Error ? error.message : String(error)}`],
        pendingSmtpEmails: 0,
        pendingResendEmails: 0,
      };
    }
  }

  // Plex detection config helper methods

  // Content filtering helper methods
  async shouldFilterAdultContent(): Promise<boolean> {
    try {
      const setting = await this.getSetting('filter_adult_content');
      return setting?.value === 'true';
    } catch (error) {
      logger.error('Error checking adult content filter setting:', error);
      return true; // Default to filtering for safety
    }
  }

  // Sentry monitoring configuration
  async getSentryConfig(): Promise<{
    enabled: boolean;
    backendDsn: string | null;
    frontendDsn: string | null;
    environment: string;
    tracesSampleRate: number;
    logLevel: 'warning' | 'error';
    replaySampleRate: number;
    replayOnErrorRate: number;
  }> {
    try {
      const [
        enabledSetting,
        backendDsnSetting,
        frontendDsnSetting,
        environmentSetting,
        tracesSampleRateSetting,
        logLevelSetting,
        replaySampleRateSetting,
        replayOnErrorRateSetting
      ] = await Promise.all([
        this.getSetting('sentry_enabled'),
        this.getSetting('sentry_backend_dsn'),
        this.getSetting('sentry_frontend_dsn'),
        this.getSetting('sentry_environment'),
        this.getSetting('sentry_traces_sample_rate'),
        this.getSetting('sentry_log_level'),
        this.getSetting('sentry_replay_sample_rate'),
        this.getSetting('sentry_replay_on_error_rate')
      ]);

      return {
        enabled: enabledSetting?.value === 'true',
        backendDsn: backendDsnSetting?.value || null,
        frontendDsn: frontendDsnSetting?.value || null,
        environment: environmentSetting?.value || 'production',
        tracesSampleRate: parseFloat(tracesSampleRateSetting?.value || '0.1'),
        logLevel: (logLevelSetting?.value === 'error' ? 'error' : 'warning') as 'warning' | 'error',
        replaySampleRate: parseFloat(replaySampleRateSetting?.value || '0.1'),
        replayOnErrorRate: parseFloat(replayOnErrorRateSetting?.value || '1.0')
      };
    } catch (error) {
      logger.error('Error fetching Sentry config:', error);
      return {
        enabled: true,
        backendDsn: null,
        frontendDsn: null,
        environment: 'production',
        tracesSampleRate: 0.1,
        logLevel: 'warning',
        replaySampleRate: 0.1,
        replayOnErrorRate: 1.0
      };
    }
  }

  async isSentryEnabled(): Promise<boolean> {
    try {
      const config = await this.getSentryConfig();
      return config.enabled;
    } catch (error) {
      logger.error('Error checking Sentry enabled status:', error);
      return true; // Default to enabled
    }
  }
}

export default new SettingsService();