import { pool } from '../../../shared/database/db';
import configHelper from '../../../shared/utils/configHelper';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import plexAuthService from '../../plex/services/plexAuthService';
import { createServiceLogger } from '../../../utils/logger';
import { getOwnerPlexId, isSetupCompleted, SETUP_COMPLETED_KEY } from './ownerService';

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

async function upsertSetting(key: string, value: string, description: string, category: string, isSensitive: boolean) {
  await pool.query(
    `INSERT INTO settings (key, value, description, category, is_sensitive)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
    [key, value, description, category, isSensitive]
  );
  configHelper.clearCache(key);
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
        'X-Plex-Product': 'Plex Request App',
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
      appUrl: process.env.APP_URL || appUrl,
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
