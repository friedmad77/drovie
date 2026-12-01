import { promises as fs, constants as fsConstants } from 'fs';
import path from 'path';
import { pool } from '../../../shared/database/db';
import configHelper from '../../../shared/utils/configHelper';
import { markHealthChecksStale } from '../../admin/services/healthCheckSignals';
import { createServiceLogger } from '../../../utils/logger';
import { SetupError } from './setupService';
import { stripTrailingSlashes } from '../../../shared/utils/safeText';

const logger = createServiceLogger('StorageSetup');

/**
 * The NAS Storage page (disk usage of the media folders) in the setup wizard.
 *
 * The page walks folders *inside the container*, so it only works once the
 * owner mounts their media into it (docker-compose: `- /path/to/media:/media:ro`).
 * Fresh installs start with it off (migration 197); the wizard checks the paths
 * exist in the container before switching it on.
 */

export type StorageLibrary = 'movies' | 'tv';
/** A folder the storage page reads: a library, or the optional "Other" folder. */
export type StorageFolder = StorageLibrary | 'other';

export interface StoragePathCheck {
  library: StorageFolder;
  path: string;
  /** The path exists in the container and is a readable folder. */
  ok: boolean;
  /** Why it isn't usable, in words for the owner. Null when ok. */
  problem: string | null;
}

export interface StorageSetupStatus {
  enabled: boolean;
  moviesPath: string;
  tvPath: string;
  /** Size of the drive in GB, as stored for the usage calculation. */
  capacityGb: number | null;
  /** The disk size the container reports for the movies folder, in GB, when it can tell. */
  detectedCapacityGb: number | null;
  checks: StoragePathCheck[];
}

export interface StorageSetupInput {
  enabled?: unknown;
  moviesPath?: unknown;
  tvPath?: unknown;
  capacityGb?: unknown;
}


const DEFAULT_PATHS: Record<StorageFolder, string> = { movies: '/media/Movies', tv: '/media/TV', other: '/media' };
const SETTING_KEYS: Record<StorageLibrary, string> = { movies: 'nas_movies_path', tv: 'nas_tv_path' };
const LABELS: Record<StorageFolder, string> = { movies: 'Movies', tv: 'TV', other: 'Other' };

async function readSetting(key: string): Promise<string | null> {
  const result = await pool.query('SELECT value FROM settings WHERE key = $1', [key]);
  const value = result.rows[0]?.value;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

async function upsertSetting(key: string, value: string, description: string) {
  await pool.query(
    `INSERT INTO settings (key, value, description, category, is_sensitive)
     VALUES ($1, $2, $3, 'nas_config', false)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
    [key, value, description]
  );
  configHelper.clearCache(key);
  markHealthChecksStale();
}

/** An absolute container path with trailing slashes and `..` resolved, or null. */
export function normalizeContainerPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return null;
  const resolved = stripTrailingSlashes(path.posix.normalize(trimmed));
  return resolved || '/';
}

/** Is this a folder the app can read? Never throws. */
export async function checkStoragePath(library: StorageFolder, raw: unknown): Promise<StoragePathCheck> {
  const label = LABELS[library];
  const normalized = normalizeContainerPath(raw);
  if (!normalized) {
    return {
      library,
      path: typeof raw === 'string' ? raw.trim() : '',
      ok: false,
      problem: `Enter the ${label} folder as a path inside the container, starting with /, like ${DEFAULT_PATHS[library]}.`,
    };
  }
  try {
    const stat = await fs.stat(normalized);
    if (!stat.isDirectory()) {
      return { library, path: normalized, ok: false, problem: `${normalized} is a file, not a folder.` };
    }
    await fs.access(normalized, fsConstants.R_OK | fsConstants.X_OK);
    return { library, path: normalized, ok: true, problem: null };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'EACCES' || code === 'EPERM') {
      return { library, path: normalized, ok: false, problem: `Drovie can't read ${normalized}. Check the folder's permissions.` };
    }
    return {
      library,
      path: normalized,
      ok: false,
      problem: `${normalized} doesn't exist in the container. Mount the folder that holds it in docker-compose.yml, then run docker compose up -d. In a VM, mount the share inside the VM first.`,
    };
  }
}

/** Disk size the container sees at this path, in whole GB, or null. */
export async function detectCapacityGb(dir: string): Promise<number | null> {
  try {
    const stats = await fs.statfs(dir);
    const bytes = Number(stats.blocks) * Number(stats.bsize);
    return Number.isFinite(bytes) && bytes > 0 ? Math.round(bytes / 1024 ** 3) : null;
  } catch {
    return null;
  }
}

class StorageSetupService {
  async getStatus(): Promise<StorageSetupStatus> {
    const [enabled, moviesPath, tvPath, capacity] = await Promise.all([
      readSetting('nas_storage_enabled'),
      readSetting(SETTING_KEYS.movies),
      readSetting(SETTING_KEYS.tv),
      readSetting('nas_total_capacity_gb'),
    ]);
    const movies = moviesPath ?? DEFAULT_PATHS.movies;
    const tv = tvPath ?? DEFAULT_PATHS.tv;
    const checks = await Promise.all([checkStoragePath('movies', movies), checkStoragePath('tv', tv)]);
    const parsedCapacity = parseFloat(capacity ?? '');
    return {
      enabled: enabled === 'true',
      moviesPath: movies,
      tvPath: tv,
      capacityGb: Number.isFinite(parsedCapacity) && parsedCapacity > 0 ? parsedCapacity : null,
      detectedCapacityGb: checks[0].ok ? await detectCapacityGb(checks[0].path) : null,
      checks,
    };
  }

  /** Check paths without saving them. */
  async check(input: StorageSetupInput): Promise<StoragePathCheck[]> {
    return Promise.all([checkStoragePath('movies', input.moviesPath), checkStoragePath('tv', input.tvPath)]);
  }

  /**
   * Store the paths and switch monitoring on or off. Turning it on needs both
   * folders to exist in the container; turning it off stores whatever was given.
   */
  async save(input: StorageSetupInput): Promise<StorageSetupStatus> {
    if (typeof input.enabled !== 'boolean') {
      throw new SetupError('enabled must be true or false.');
    }
    const current = await this.getStatus();
    const moviesRaw = input.moviesPath ?? current.moviesPath;
    const tvRaw = input.tvPath ?? current.tvPath;

    let capacityGb: number | null = null;
    if (input.capacityGb !== undefined && input.capacityGb !== null && input.capacityGb !== '') {
      const parsed = typeof input.capacityGb === 'number' ? input.capacityGb : parseFloat(String(input.capacityGb));
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new SetupError('Enter the drive size as a number of GB, like 8000.');
      }
      capacityGb = parsed;
    }

    if (input.enabled) {
      const checks = await this.check({ moviesPath: moviesRaw, tvPath: tvRaw });
      const failed = checks.find(c => !c.ok);
      if (failed) throw new SetupError(failed.problem ?? 'A media folder could not be read.');
      await upsertSetting(SETTING_KEYS.movies, checks[0].path, 'Path to NAS movies directory');
      await upsertSetting(SETTING_KEYS.tv, checks[1].path, 'Path to NAS TV shows directory');
      // Without a size the usage maths falls back to a guess; use what the container reports.
      const size = capacityGb ?? current.detectedCapacityGb ?? (await detectCapacityGb(checks[0].path));
      if (size) await upsertSetting('nas_total_capacity_gb', String(size), 'Total capacity of the NAS in GB');
    } else {
      for (const library of ['movies', 'tv'] as const) {
        const normalized = normalizeContainerPath(library === 'movies' ? moviesRaw : tvRaw);
        if (normalized) await upsertSetting(SETTING_KEYS[library], normalized, library === 'movies' ? 'Path to NAS movies directory' : 'Path to NAS TV shows directory');
      }
      if (capacityGb) await upsertSetting('nas_total_capacity_gb', String(capacityGb), 'Total capacity of the NAS in GB');
    }

    await upsertSetting('nas_storage_enabled', String(input.enabled), 'Track disk usage of your media folders (needs them mounted into the container)');
    logger.info(`Setup: NAS storage monitoring ${input.enabled ? 'on' : 'off'}`);
    return this.getStatus();
  }
}

export const storageSetupService = new StorageSetupService();
export default storageSetupService;
