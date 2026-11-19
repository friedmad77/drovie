import configHelper from '../../../shared/utils/configHelper';
import settingsService from '../../admin/services/settingsService';
import emailService from '../../admin/services/emailService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Capabilities');

/**
 * Which optional integrations are set up, as plain booleans.
 *
 * Clients use this to replace a feature that cannot work with a "not set up"
 * prompt, instead of letting it run and report a misleading result (a request
 * that says "no torrents found" when nothing searched). Booleans plus the
 * "Download with" choice per media type: no keys, URLs or tokens, so safe to
 * hand to any signed-in user.
 */
export interface Capabilities {
  /** Jackett URL and API key stored, and torrent search switched on. */
  torrentSearch: boolean;
  /** put.io switched on with a token: the only way to start a download today. */
  downloads: boolean;
  /** OMDb key: Rotten Tomatoes and IMDb ratings. */
  ratings: boolean;
  /** Fanart.tv key: logos and extra artwork. */
  artwork: boolean;
  /** Trakt client ID: Trakt lists and recommendations. */
  trakt: boolean;
  /** Anthropic key: the written taste-profile summaries. */
  aiSummaries: boolean;
  /** Scheduled Plex library sync is on. */
  plexSync: boolean;
  /** An email provider is configured. */
  email: boolean;
  /**
   * "Download with" per media type. When Radarr or Sonarr handles a type, it
   * searches its own indexers, so a request needs no Jackett check to be found.
   */
  downloadWith: { movies: 'radarr' | 'putio' | 'none'; tv: 'sonarr' | 'putio' | 'none' };
}

async function downloadWith(): Promise<Capabilities['downloadWith']> {
  const read = async (type: 'movie' | 'episode') => {
    try {
      return await settingsService.getDownloadProvider(type);
    } catch (error) {
      logger.warn(`Could not read "Download with" for ${type}; reporting it as off`, error);
      return 'none' as const;
    }
  };
  const [movies, tv] = await Promise.all([read('movie'), read('episode')]);
  return {
    movies: movies === 'radarr' || movies === 'putio' ? movies : 'none',
    tv: tv === 'sonarr' || tv === 'putio' ? tv : 'none',
  };
}

/** Run one check; a check that throws counts as "not set up" rather than failing the whole answer. */
async function check(name: string, fn: () => Promise<boolean>): Promise<boolean> {
  try {
    return await fn();
  } catch (error) {
    logger.warn(`Could not check ${name}; reporting it as not set up`, error);
    return false;
  }
}

async function settingFilled(key: string): Promise<boolean> {
  const setting = await settingsService.getSetting(key);
  return !!setting?.value?.trim();
}

export async function getCapabilities(): Promise<Capabilities> {
  const [torrentSearch, downloads, ratings, artwork, trakt, aiSummaries, plexSync, email, providers] = await Promise.all([
    check('torrent search', () => settingsService.isJackettConfigured()),
    check('downloads', () => settingsService.isPutioConfigured()),
    check('ratings', async () => !!(await configHelper.getOmdbApiKey())),
    check('artwork', () => settingFilled('fanart_api_key')),
    check('trakt', async () => !!(await configHelper.getTraktClientId())),
    check('AI summaries', () => settingFilled('anthropic_api_key')),
    check('Plex sync', async () => (await settingsService.getSetting('plex_sync_enabled'))?.value === 'true'),
    check('email', () => emailService.isConfigured()),
    downloadWith(),
  ]);
  return { torrentSearch, downloads, ratings, artwork, trakt, aiSummaries, plexSync, email, downloadWith: providers };
}
