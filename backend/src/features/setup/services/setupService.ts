import { pool } from '../../../shared/database/db';
import configHelper from '../../../shared/utils/configHelper';
import { markHealthChecksStale } from '../../admin/services/healthCheckSignals';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import plexAuthService from '../../plex/services/plexAuthService';
import tasteSummaryService from '../../personalization/services/tasteSummaryService';
import { getPlexSyncService } from '../../plex/services/plexSyncService';
import { createServiceLogger } from '../../../utils/logger';
import { getActiveProvider, clearAllProviderCaches } from '../../admin/services/emailProviders';
import { getOwnerPlexId, isSetupCompleted, SETUP_COMPLETED_KEY } from './ownerService';
import { detectBundledJackett, readBundledApiKey } from './bundledJackettService';

const logger = createServiceLogger('Setup');

const PLEX_CLIENT_ID = () => process.env.PLEX_CLIENT_IDENTIFIER || 'plex-request-app';
const PLEX_TIMEOUT_MS = 10000;

/** A setup step failed for a reason the owner can fix; `status` is the HTTP answer. */
export class SetupError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'SetupError';
  }
}

export type EmailProviderName = 'smtp' | 'resend';

/** What the email step shows. Secrets come back only as "is one stored". */
export interface EmailSetupStatus {
  provider: EmailProviderName;
  /** The chosen provider has everything it needs and email is switched on. */
  configured: boolean;
  smtp: {
    host: string | null;
    port: number;
    secure: boolean;
    username: string | null;
    passwordSet: boolean;
    fromAddress: string | null;
    fromName: string | null;
  };
  resend: {
    fromEmail: string | null;
    fromName: string | null;
    apiKeySet: boolean;
  };
}

export interface EmailSetupInput {
  provider?: unknown;
  smtpHost?: unknown;
  smtpPort?: unknown;
  smtpSecure?: unknown;
  smtpUsername?: unknown;
  smtpPassword?: unknown;
  fromAddress?: unknown;
  fromName?: unknown;
  resendApiKey?: unknown;
  resendFromEmail?: unknown;
  resendFromName?: unknown;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface PlexServerConnection {
  uri: string;
  local: boolean;
  relay: boolean;
}

export interface PlexServerOption {
  name: string;
  machineIdentifier: string;
  connections: PlexServerConnection[];
}

interface PlexResource {
  name?: string;
  clientIdentifier?: string;
  provides?: string;
  owned?: boolean;
  accessToken?: string;
  connections?: Array<{ uri?: string; local?: boolean; relay?: boolean }>;
}

export interface SetupStatus {
  claimed: boolean;
  completed: boolean;
  plexConfigured: boolean;
  tmdbConfigured: boolean;
  appUrl: string | null;
}

/** Optional integrations the wizard can switch on. Each maps to existing settings rows. */
export interface IntegrationStatus {
  omdb: boolean;
  fanart: boolean;
  trakt: boolean;
  anthropic: boolean;
  putio: { enabled: boolean; tokenConfigured: boolean };
  jackett: { url: string | null; apiKeyConfigured: boolean };
  plexSync: { enabled: boolean; intervalMinutes: number };
}

const DEFAULT_SYNC_MINUTES = 60;
const MIN_SYNC_MINUTES = 15;

/**
 * Values the wizard may write. A field that is absent or blank leaves the
 * stored value alone, so "Skip" and "Keep current" never wipe a key that was
 * set earlier or in Settings.
 */
export interface IntegrationInput {
  omdbApiKey?: unknown;
  fanartApiKey?: unknown;
  traktClientId?: unknown;
  traktClientSecret?: unknown;
  anthropicApiKey?: unknown;
  putioEnabled?: unknown;
  putioOauthToken?: unknown;
  jackettUrl?: unknown;
  jackettApiKey?: unknown;
  /** Use the Jackett container from docker-compose; its address and key are filled in here. */
  useBundledJackett?: unknown;
  plexSyncEnabled?: unknown;
  plexSyncIntervalMinutes?: unknown;
}

const SECRET_FIELDS: Array<[keyof IntegrationInput, string, string, string]> = [
  ['omdbApiKey', 'omdb_api_key', 'Open Movie Database API key for Rotten Tomatoes ratings', 'api_keys'],
  ['fanartApiKey', 'fanart_api_key', 'Fanart.tv API key for logos and background artwork', 'external_apis'],
  ['traktClientId', 'trakt_client_id', 'Trakt.tv client ID for streaming service integration', 'external_apis'],
  ['traktClientSecret', 'trakt_client_secret', 'Trakt.tv client secret for API access', 'external_apis'],
  ['anthropicApiKey', 'anthropic_api_key', 'Anthropic API key for taste profile summaries', 'external_apis'],
  ['putioOauthToken', 'putio_oauth_token', 'Put.io OAuth token for download integration', 'putio_config'],
  ['jackettApiKey', 'jackett_api_key', 'Jackett API key for torrent indexer access', 'torrent_config'],
];

const filled = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

async function upsertSetting(key: string, value: string, description: string, category: string, isSensitive: boolean) {
  await pool.query(
    `INSERT INTO settings (key, value, description, category, is_sensitive)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
    [key, value, description, category, isSensitive]
  );
  configHelper.clearCache(key);
  markHealthChecksStale();
}

async function readSetting(key: string): Promise<string | null> {
  const result = await pool.query('SELECT value FROM settings WHERE key = $1', [key]);
  const value = result.rows[0]?.value;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Servers on the owner's plex.tv account. The access tokens never leave the backend. */
async function fetchOwnedServers(ownerToken: string): Promise<Array<PlexServerOption & { accessToken: string }>> {
  let response: Response;
  try {
    response = await fetch('https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1', {
      headers: {
        'Accept': 'application/json',
        'X-Plex-Token': ownerToken,
        'X-Plex-Client-Identifier': PLEX_CLIENT_ID(),
        'X-Plex-Product': 'Drovie',
      },
      signal: AbortSignal.timeout(PLEX_TIMEOUT_MS),
    });
  } catch (error) {
    logger.error('Failed to reach plex.tv for the server list:', error);
    throw new SetupError('Could not reach plex.tv. Check this server\'s internet connection and try again.', 502);
  }

  if (response.status === 401) {
    throw new SetupError('Your Plex sign-in has expired. Sign out and sign in with Plex again.', 401);
  }
  if (!response.ok) {
    throw new SetupError(`plex.tv answered ${response.status} for the server list.`, 502);
  }

  const resources = await response.json() as PlexResource[];
  return (Array.isArray(resources) ? resources : [])
    .filter(r => r.owned && r.clientIdentifier && r.accessToken && (r.provides ?? '').split(',').includes('server'))
    .map(r => ({
      name: r.name || 'Plex Media Server',
      machineIdentifier: r.clientIdentifier!,
      accessToken: r.accessToken!,
      connections: (r.connections ?? [])
        .filter((c): c is { uri: string; local?: boolean; relay?: boolean } => typeof c.uri === 'string' && c.uri.length > 0)
        .map(c => ({ uri: c.uri.replace(/\/+$/, ''), local: !!c.local, relay: !!c.relay }))
        // Local first, relay last: the order the owner most likely wants.
        .sort((a, b) => Number(b.local) - Number(a.local) || Number(a.relay) - Number(b.relay)),
    }));
}

class SetupService {
  async getStatus(): Promise<SetupStatus> {
    const [ownerId, completed, plexToken, tmdbKey, appUrl, adminCount] = await Promise.all([
      getOwnerPlexId(),
      isSetupCompleted(),
      configHelper.getPlexToken(),
      configHelper.getTmdbApiKey(),
      readSetting('email_app_url'),
      pool.query('SELECT COUNT(*)::int AS count FROM users WHERE is_admin = true'),
    ]);

    return {
      claimed: !!ownerId || (adminCount.rows[0]?.count ?? 0) > 0,
      completed,
      plexConfigured: !!plexToken,
      tmdbConfigured: !!tmdbKey,
      appUrl: appUrl || process.env.APP_URL || null,
    };
  }

  async listServers(ownerToken: string | undefined): Promise<PlexServerOption[]> {
    if (!ownerToken) {
      throw new SetupError('No Plex token is stored for your account. Sign out and sign in with Plex again.', 401);
    }
    const servers = await fetchOwnedServers(ownerToken);
    return servers.map(({ accessToken: _token, ...server }) => server);
  }

  /**
   * Store the chosen server. The URI must be one plex.tv lists for it, and the
   * server must answer on it with its own access token before anything is saved.
   */
  async selectServer(ownerToken: string | undefined, machineIdentifier: string, uri: string): Promise<{ name: string; uri: string }> {
    if (!ownerToken) {
      throw new SetupError('No Plex token is stored for your account. Sign out and sign in with Plex again.', 401);
    }
    const servers = await fetchOwnedServers(ownerToken);
    const server = servers.find(s => s.machineIdentifier === machineIdentifier);
    if (!server) {
      throw new SetupError('That server is not on your Plex account.', 404);
    }
    const wanted = uri.replace(/\/+$/, '');
    if (!server.connections.some(c => c.uri === wanted)) {
      throw new SetupError('That address is not one plex.tv lists for this server.');
    }

    try {
      const identity = await fetch(`${wanted}/identity`, {
        headers: { 'Accept': 'application/json', 'X-Plex-Token': server.accessToken },
        signal: AbortSignal.timeout(PLEX_TIMEOUT_MS),
      });
      if (!identity.ok) {
        throw new Error(`HTTP ${identity.status}`);
      }
      const body = await identity.json() as { MediaContainer?: { machineIdentifier?: string } };
      const answered = body.MediaContainer?.machineIdentifier;
      if (answered && answered !== machineIdentifier) {
        throw new Error(`a different server answered (${answered})`);
      }
    } catch (error) {
      logger.warn(`Plex server ${server.name} did not answer on ${wanted}:`, error);
      throw new SetupError(`${server.name} did not answer on ${wanted}. Try another address.`, 502);
    }

    await upsertSetting('plex_server_url', wanted, 'Plex Media Server URL', 'plex_config', false);
    await upsertSetting('plex_token', server.accessToken, 'Plex authentication token', 'plex_config', true);
    plexAuthService.resetCaches();
    logger.info(`Setup: Plex server set to ${server.name} at ${wanted}`);
    return { name: server.name, uri: wanted };
  }

  async saveTmdbKey(apiKey: string): Promise<void> {
    const key = apiKey.trim();
    if (!key) {
      throw new SetupError('Enter a TMDB API key.');
    }
    try {
      await tmdbGet('/configuration', { params: { api_key: key }, timeout: PLEX_TIMEOUT_MS });
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status === 401) {
        throw new SetupError('TMDB rejected that key. Use the "API Key" (v3), not the read access token.');
      }
      logger.warn('TMDB key check failed:', status ?? (error as Error).message);
      throw new SetupError('Could not reach TMDB to check the key. Try again.', 502);
    }
    await upsertSetting('tmdb_api_key', key, 'TMDB API key', 'api_keys', true);
  }

  async saveAppUrl(rawUrl: string): Promise<string> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      throw new SetupError('Enter a full address, like https://requests.example.com.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new SetupError('The address must start with http:// or https://.');
    }
    const value = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    await upsertSetting('email_app_url', value, 'Application URL for links in emails', 'email_config', false);
    return value;
  }

  async getIntegrations(): Promise<IntegrationStatus> {
    const [omdb, fanart, traktId, anthropic, putioEnabled, putioToken, jackettUrl, jackettKey, syncEnabled, syncMinutes] = await Promise.all([
      configHelper.getOmdbApiKey(),
      readSetting('fanart_api_key'),
      configHelper.getTraktClientId(),
      readSetting('anthropic_api_key'),
      readSetting('putio_enabled'),
      readSetting('putio_oauth_token'),
      readSetting('jackett_url'),
      readSetting('jackett_api_key'),
      readSetting('plex_sync_enabled'),
      readSetting('plex_sync_interval_minutes'),
    ]);
    const minutes = parseInt(syncMinutes ?? '', 10);
    return {
      omdb: !!omdb,
      fanart: !!fanart,
      trakt: !!traktId,
      anthropic: !!anthropic,
      putio: { enabled: putioEnabled === 'true', tokenConfigured: !!putioToken },
      jackett: { url: jackettUrl, apiKeyConfigured: !!jackettKey },
      // Same reading as plexSyncService: only 'true' is on, and a bad interval means the default.
      plexSync: {
        enabled: syncEnabled === 'true',
        intervalMinutes: Number.isFinite(minutes) && minutes >= MIN_SYNC_MINUTES ? minutes : DEFAULT_SYNC_MINUTES,
      },
    };
  }

  /** Store the optional integrations. Keys are saved as given; Settings has the connection tests. */
  async saveIntegrations(rawInput: IntegrationInput): Promise<IntegrationStatus> {
    const input: IntegrationInput = { ...rawInput };
    if (input.useBundledJackett !== undefined && typeof input.useBundledJackett !== 'boolean') {
      throw new SetupError('useBundledJackett must be true or false.');
    }
    if (input.useBundledJackett === true) {
      const bundled = await detectBundledJackett();
      const key = await readBundledApiKey();
      if (!bundled.found || !key) {
        throw new SetupError('The bundled Jackett is not running or its API key could not be read. Start it with `docker compose --profile jackett up -d`, or enter your own Jackett address and key.');
      }
      input.jackettUrl = bundled.url;
      input.jackettApiKey = key;
    }

    let jackettUrl: string | null = null;
    const rawJackett = filled(input.jackettUrl);
    if (rawJackett) {
      try {
        const parsed = new URL(rawJackett);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol');
        jackettUrl = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
      } catch {
        throw new SetupError('Enter the Jackett address in full, like http://jackett:9117.');
      }
    }

    const putioEnabled = input.putioEnabled;
    if (putioEnabled !== undefined && typeof putioEnabled !== 'boolean') {
      throw new SetupError('putioEnabled must be true or false.');
    }
    if (putioEnabled === true && !filled(input.putioOauthToken) && !(await readSetting('putio_oauth_token'))) {
      throw new SetupError('Add your put.io OAuth token to turn put.io on.');
    }

    const syncEnabled = input.plexSyncEnabled;
    if (syncEnabled !== undefined && typeof syncEnabled !== 'boolean') {
      throw new SetupError('plexSyncEnabled must be true or false.');
    }
    const syncMinutes = input.plexSyncIntervalMinutes;
    if (syncMinutes !== undefined && (typeof syncMinutes !== 'number' || !Number.isInteger(syncMinutes) || syncMinutes < MIN_SYNC_MINUTES)) {
      throw new SetupError(`Sync the Plex library every ${MIN_SYNC_MINUTES} minutes or more.`);
    }

    for (const [field, key, description, category] of SECRET_FIELDS) {
      const value = filled(input[field]);
      if (value) await upsertSetting(key, value, description, category, true);
    }
    if (jackettUrl) {
      await upsertSetting('jackett_url', jackettUrl, 'Jackett server URL for torrent search', 'torrent_config', false);
    }
    // Torrent search starts off on a fresh install; it turns on once Jackett
    // has both an address and a key, so it never shows as enabled-but-unreachable.
    if (jackettUrl || filled(input.jackettApiKey)) {
      const url = jackettUrl ?? (await readSetting('jackett_url'));
      const key = filled(input.jackettApiKey) ?? (await readSetting('jackett_api_key'));
      if (url && key) {
        await upsertSetting('enable_torrent_search', 'true', 'Enable torrent search functionality for admin users', 'torrent_config', false);
      }
    }
    if (typeof putioEnabled === 'boolean') {
      await upsertSetting('putio_enabled', String(putioEnabled), 'Enable Put.io integration for downloading', 'putio_config', false);
      // "Download with" is what decides; keep it in step with the wizard's
      // put.io switch without overriding a Radarr or Sonarr choice.
      await pool.query(
        `UPDATE settings SET value = $1, updated_at = CURRENT_TIMESTAMP
          WHERE key IN ('download_provider_movies', 'download_provider_tv') AND value IN ('putio', 'none')`,
        [putioEnabled ? 'putio' : 'none'],
      );
    }
    if (filled(input.anthropicApiKey)) {
      tasteSummaryService.invalidateApiKeyCache();
    }
    if (typeof syncEnabled === 'boolean' || typeof syncMinutes === 'number') {
      await this.applyPlexSync(syncEnabled as boolean | undefined, syncMinutes as number | undefined);
    }

    const saved = SECRET_FIELDS.filter(([field]) => filled(input[field])).map(([, key]) => key);
    logger.info(`Setup: integrations saved (${saved.join(', ') || 'no keys'}${typeof putioEnabled === 'boolean' ? `, put.io ${putioEnabled ? 'on' : 'off'}` : ''})`);
    return this.getIntegrations();
  }

  /**
   * Store the library sync settings and restart the sync service on them. A
   * restart also runs a first sync a few seconds later, which on a fresh
   * install is the first time the chosen Plex server gets read.
   */
  private async applyPlexSync(enabled: boolean | undefined, minutes: number | undefined): Promise<void> {
    const current = (await this.getIntegrations()).plexSync;
    const nextEnabled = enabled ?? current.enabled;
    const nextMinutes = minutes ?? current.intervalMinutes;
    await upsertSetting('plex_sync_enabled', String(nextEnabled), 'Enable automatic Plex library synchronization', 'plex_config', false);
    await upsertSetting('plex_sync_interval_minutes', String(nextMinutes), 'Minutes between Plex library sync operations', 'plex_config', false);

    const sync = getPlexSyncService(pool);
    sync.stop();
    if (nextEnabled) await sync.startWithSettings(true, nextMinutes);
    logger.info(`Setup: Plex library sync ${nextEnabled ? `every ${nextMinutes} minutes` : 'off'}`);
  }

  async getEmail(): Promise<EmailSetupStatus> {
    const [provider, enabled, host, port, secure, username, password, fromAddress, fromName, resendKey, resendFrom, resendName] = await Promise.all([
      readSetting('email_provider'),
      readSetting('email_notifications_enabled'),
      readSetting('smtp_host'),
      readSetting('smtp_port'),
      readSetting('smtp_secure'),
      readSetting('smtp_username'),
      readSetting('smtp_password'),
      readSetting('email_from_address'),
      readSetting('email_from_name'),
      readSetting('resend_api_key'),
      readSetting('resend_from_email'),
      readSetting('resend_from_name'),
    ]);
    const name: EmailProviderName = provider === 'resend' ? 'resend' : 'smtp';
    const parsedPort = parseInt(port ?? '', 10);
    const configured = enabled === 'true' && (
      name === 'smtp' ? !!(host && fromAddress) : !!(resendKey && resendFrom)
    );
    return {
      provider: name,
      configured,
      smtp: {
        host,
        port: Number.isFinite(parsedPort) ? parsedPort : 587,
        secure: secure === 'true',
        username,
        passwordSet: !!password,
        fromAddress,
        fromName,
      },
      resend: { fromEmail: resendFrom, fromName: resendName, apiKeySet: !!resendKey },
    };
  }

  /**
   * Store the chosen email provider and switch email on. Everything is checked
   * before anything is written; a blank password or API key keeps the stored one.
   */
  async saveEmail(input: EmailSetupInput): Promise<EmailSetupStatus> {
    if (input.provider !== 'smtp' && input.provider !== 'resend') {
      throw new SetupError('Choose SMTP or Resend.');
    }
    const current = await this.getEmail();
    const writes: Array<[string, string, string, boolean]> = [];

    if (input.provider === 'smtp') {
      const host = filled(input.smtpHost);
      if (!host) throw new SetupError('Enter your SMTP server, like smtp.gmail.com.');
      const port = typeof input.smtpPort === 'number' ? input.smtpPort : parseInt(String(input.smtpPort ?? ''), 10);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new SetupError('Enter the SMTP port, usually 587 or 465.');
      }
      if (input.smtpSecure !== undefined && typeof input.smtpSecure !== 'boolean') {
        throw new SetupError('smtpSecure must be true or false.');
      }
      const fromAddress = filled(input.fromAddress);
      if (!fromAddress || !EMAIL_PATTERN.test(fromAddress)) {
        throw new SetupError('Enter the address email is sent from, like requests@example.com.');
      }
      const secure = typeof input.smtpSecure === 'boolean' ? input.smtpSecure : port === 465;
      writes.push(
        ['smtp_host', host, 'SMTP server hostname (e.g., smtp.gmail.com)', false],
        ['smtp_port', String(port), 'SMTP server port', false],
        ['smtp_secure', String(secure), 'Use TLS from the start (port 465)', false],
        ['smtp_username', filled(input.smtpUsername) ?? '', 'SMTP authentication username', false],
        ['email_from_address', fromAddress, 'From email address for outgoing emails', false],
      );
      const password = filled(input.smtpPassword);
      if (password) writes.push(['smtp_password', password, 'SMTP authentication password or app password', true]);
      const fromName = filled(input.fromName);
      if (fromName) writes.push(['email_from_name', fromName, 'From name for outgoing emails', false]);
    } else {
      const apiKey = filled(input.resendApiKey);
      if (!apiKey && !current.resend.apiKeySet) {
        throw new SetupError('Enter your Resend API key.');
      }
      const fromEmail = filled(input.resendFromEmail);
      if (!fromEmail || !EMAIL_PATTERN.test(fromEmail)) {
        throw new SetupError('Enter the address email is sent from. Its domain must be verified in Resend.');
      }
      writes.push(['resend_from_email', fromEmail, 'From email address for Resend (must be from verified domain)', false]);
      if (apiKey) writes.push(['resend_api_key', apiKey, 'Resend.com API key for sending emails', true]);
      const fromName = filled(input.resendFromName);
      if (fromName) writes.push(['resend_from_name', fromName, 'From name for Resend emails', false]);
    }

    for (const [key, value, description, sensitive] of writes) {
      await upsertSetting(key, value, description, 'email_config', sensitive);
    }
    await upsertSetting('email_provider', input.provider, 'Email provider: smtp or resend', 'email_config', false);
    await upsertSetting('email_notifications_enabled', 'true', 'Enable email notifications for movie requests', 'email_config', false);
    clearAllProviderCaches();
    logger.info(`Setup: email set up with ${input.provider}`);
    return this.getEmail();
  }

  /** Check the stored email settings against the provider without sending anything. */
  async testEmail(): Promise<{ success: boolean; message: string }> {
    clearAllProviderCaches();
    try {
      const provider = await getActiveProvider();
      const result = await provider.testConnection();
      return { success: result.success, message: result.message };
    } catch (error) {
      // A provider that can't even be built (missing settings) is a failed test, not a server error.
      return { success: false, message: error instanceof Error ? error.message : 'Could not reach the email provider' };
    }
  }

  async complete(): Promise<void> {
    const status = await this.getStatus();
    const missing = [
      !status.plexConfigured && 'a Plex server',
      !status.tmdbConfigured && 'a TMDB API key',
    ].filter(Boolean);
    if (missing.length > 0) {
      throw new SetupError(`Setup still needs ${missing.join(' and ')}.`);
    }
    await upsertSetting(SETUP_COMPLETED_KEY, 'true', 'First-run setup wizard has been completed', 'setup', false);
    logger.info('Setup wizard completed');
  }
}

export const setupService = new SetupService();
export default setupService;
