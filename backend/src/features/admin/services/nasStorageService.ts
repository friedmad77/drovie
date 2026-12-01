import { promises as fs } from 'fs';
import { spawn, ChildProcess } from 'child_process';
import { pool } from '../../../shared/database/db';
import settingsService from './settingsService';
import { createServiceLogger } from '../../../utils/logger';
import { sseManager } from '../../../shared/services/sseManager';
import { stripTrailingSlashes } from '../../../shared/utils/safeText';

const logger = createServiceLogger('NASStorage');

export type NASLibraryType = 'movies' | 'tv' | 'other';

/** What started the in-flight scan: an admin pressing Refresh, or the scheduler. */
export type NASScanTrigger = 'manual' | 'scheduler';

/**
 * The scan state clients poll via `GET /api/nas-storage/status` and receive in the
 * 409 body from `POST /api/nas-storage/snapshot`. Both answer from the same object,
 * so a client that reconnects mid-scan can resume from a query rather than inferring
 * "a scan is running" from whichever progress event happens to arrive next.
 */
export interface NASScanStatus {
  running: boolean;
  startedAt: string | null;
  libraryType: NASLibraryType | null;
  trigger: NASScanTrigger | null;
}

/** Thrown by the walk entry points when the single scan slot is already taken. */
export class NASScanInProgressError extends Error {
  constructor(public readonly status: NASScanStatus) {
    super('A NAS storage scan is already running');
    this.name = 'NASScanInProgressError';
  }
}

interface LibraryTarget {
  type: NASLibraryType;
  path: string;
}

interface ActiveScan {
  userId?: number;
  trigger: NASScanTrigger;
  startedAt: Date;
  libraryType: NASLibraryType | null;
}

interface StorageMetrics {
  libraryPath: string;
  libraryType: NASLibraryType;
  totalBytes: bigint;
  usedBytes: bigint;
  freeBytes: bigint;
  fileCount: number;
}

interface StorageSnapshot {
  id: number;
  library_path: string;
  library_type: string;
  total_bytes: string;
  used_bytes: string;
  free_bytes: string;
  file_count: number;
  snapshot_date: Date;
}

interface StorageTrend {
  date: string;
  used_bytes: string;
  free_bytes: string;
  file_count: number;
}

class NASStorageService {
  private isCancelled: boolean = false;
  private activeProcesses: Set<ChildProcess> = new Set();
  private activeScan: ActiveScan | null = null;

  /**
   * Check if NAS storage monitoring is enabled
   */
  async isEnabled(): Promise<boolean> {
    try {
      const setting = await settingsService.getSetting('nas_storage_enabled');
      return setting?.value === 'true';
    } catch (error) {
      logger.error('Error checking NAS storage enabled setting:', error);
      return false;
    }
  }

  /**
   * Current scan state — the single source of truth for "is a walk in progress?".
   */
  getScanStatus(): NASScanStatus {
    if (!this.activeScan) {
      return { running: false, startedAt: null, libraryType: null, trigger: null };
    }

    return {
      running: true,
      startedAt: this.activeScan.startedAt.toISOString(),
      libraryType: this.activeScan.libraryType,
      trigger: this.activeScan.trigger
    };
  }

  /**
   * Claim the one scan slot, or describe the scan already holding it.
   *
   * Every filesystem walk in this service goes through here. Two concurrent walks
   * interleave their `nas:scan-progress` events on the same SSE connection, which no
   * client can disentangle — an admin on the web client and one on the phone was
   * enough to reach it.
   *
   * Synchronous on purpose: the check and the write happen in one turn of the event
   * loop, so two overlapping requests cannot both observe an idle slot.
   *
   * @returns `null` once the slot is claimed, or the in-flight scan's status otherwise.
   */
  private claimScanOrConflict(trigger: NASScanTrigger, userId?: number): NASScanStatus | null {
    if (this.activeScan) {
      return this.getScanStatus();
    }

    // Clear any cancellation left over from the previous scan. This reset used to be a
    // 1s timer in cancelScan(), which could still be pending when the next scan claimed
    // the slot and would abort it before it reached its first directory.
    this.isCancelled = false;
    this.activeScan = { userId, trigger, startedAt: new Date(), libraryType: null };
    return null;
  }

  private releaseScan(): void {
    this.activeScan = null;
  }

  /** Record which library the in-flight walk is currently working through. */
  private setScanLibrary(libraryType: NASLibraryType | null): void {
    if (this.activeScan) {
      this.activeScan.libraryType = libraryType;
    }
  }

  /**
   * Cancel any running scan
   *
   * @param requestedBy - User ID of the admin who pressed Cancel, if known.
   */
  cancelScan(requestedBy?: number): void {
    const scanOwner = this.activeScan?.userId;

    logger.info('Cancelling NAS storage scan');
    this.isCancelled = true;

    // Kill all active processes
    for (const process of this.activeProcesses) {
      try {
        process.kill('SIGTERM');
        logger.debug('Killed active scan process');
      } catch (error) {
        logger.error('Error killing scan process:', error);
      }
    }

    this.activeProcesses.clear();

    // Broadcast cancellation only to the admin whose scan this is, plus whoever pressed
    // Cancel if that is someone else. Every other NAS event is per-user; this one used
    // sseManager.broadcast, so one admin cancelling cleared every other admin's scan card.
    // A scheduler-triggered scan has no owner, so only the requester is notified.
    const recipients = new Set<number>();
    if (scanOwner !== undefined) recipients.add(scanOwner);
    if (requestedBy !== undefined) recipients.add(requestedBy);

    for (const userId of recipients) {
      sseManager.broadcastToUser(userId, 'nas:scan-cancelled', {
        timestamp: Date.now(),
        message: 'Scan cancelled by user'
      });
    }
  }

  /**
   * Resolve the configured library paths, in scan order.
   *
   * `takeSnapshot` needs this list *before* the walk so it can announce which libraries
   * the scan will cover, so it is resolved once and passed down rather than re-read.
   */
  private async resolveLibraryTargets(): Promise<LibraryTarget[]> {
    const moviesPath = await this.getMoviesPath();
    const tvPath = await this.getTVPath();
    const otherPath = await this.getOtherPath();

    logger.info(`NAS storage paths - Movies: ${moviesPath}, TV: ${tvPath}, Other: ${otherPath}`);

    const targets: LibraryTarget[] = [];
    if (moviesPath) targets.push({ type: 'movies', path: moviesPath });
    if (tvPath) targets.push({ type: 'tv', path: tvPath });
    if (otherPath) targets.push({ type: 'other', path: otherPath });

    return targets;
  }

  /**
   * Live per-library metrics for `GET /current`.
   *
   * This is a full filesystem walk, so it takes the same single scan slot as every
   * other walk — the guard only means anything if *every* door respects it.
   *
   * @throws NASScanInProgressError - When a scan already holds the slot
   */
  async scanCurrentMetrics(): Promise<StorageMetrics[]> {
    const conflict = this.claimScanOrConflict('manual');
    if (conflict) {
      throw new NASScanInProgressError(conflict);
    }

    try {
      return await this.getCurrentMetrics();
    } finally {
      this.releaseScan();
    }
  }

  /**
   * Get current storage metrics for all configured NAS paths
   *
   * @param userId - Optional user ID for SSE progress broadcasting
   * @param targets - Pre-resolved library paths; resolved here when omitted
   */
  async getCurrentMetrics(userId?: number, targets?: LibraryTarget[]): Promise<StorageMetrics[]> {
    try {
      const libraries = targets ?? (await this.resolveLibraryTargets());
      const metrics: StorageMetrics[] = [];

      for (const target of libraries) {
        if (this.isCancelled) {
          logger.info(`Scan cancelled before ${target.type} scan`);
          throw new Error('Scan cancelled by user');
        }

        this.setScanLibrary(target.type);

        try {
          logger.info(`Scanning ${target.type} directory: ${target.path}`);
          const libraryMetrics = await this.getDirectoryMetrics(target.path, target.type, userId);
          metrics.push(libraryMetrics);

          // Per-library completion. The final totals here are exact, unlike the
          // sampled `nas:scan-progress` payloads, and the absence of `currentPath` is
          // what lets a client mark this library done — the web client's "Done" marker
          // keys off exactly that.
          if (userId) {
            sseManager.broadcastToUser(userId, 'nas:scan-complete', {
              libraryType: target.type,
              filesScanned: libraryMetrics.fileCount,
              bytesScanned: libraryMetrics.usedBytes.toString(),
              sizeGB: Number(libraryMetrics.usedBytes) / (1024 ** 3),
              timestamp: Date.now()
            });
          }
        } catch (error) {
          if (this.isCancelled || (error instanceof Error && error.message.includes('cancelled'))) {
            throw error;
          }
          logger.error(`Failed to get metrics for ${target.type} path ${target.path}:`, error);
        }
      }

      this.setScanLibrary(null);

      return metrics;
    } catch (error) {
      logger.error('Error getting current NAS metrics:', error);
      throw error;
    }
  }

  /**
   * Get latest snapshot from database (fast - no filesystem scan)
   * Returns cached data from last snapshot
   */
  async getLatestSnapshot(): Promise<{
    filesystem: {
      totalBytes: bigint;
      usedBytes: bigint;
      freeBytes: bigint;
    };
    libraries: Array<{
      libraryType: NASLibraryType;
      libraryPath: string;
      directoryBytes: bigint;
      fileCount: number;
    }>;
    lastUpdated: Date | null;
  } | null> {
    try {
      // Every configured library, "Other" included. This used to filter to the movies
      // and TV paths only, while takeSnapshot writes an `other` row and GET /snapshots
      // returns it unfiltered — so "Other" appeared during a live scan and vanished
      // afterwards, and the timeline chart disagreed with the overview card on total used.
      //
      // Filtering to the *currently configured* paths (rather than dropping the WHERE
      // clause) keeps a renamed or retired path from lingering as a phantom library.
      const targets = await this.resolveLibraryTargets();
      if (targets.length === 0) {
        logger.warn('No NAS library paths configured');
        return null;
      }

      // Get most recent snapshots for each library
      const result = await pool.query<StorageSnapshot & { directory_bytes: string }>(`
        SELECT DISTINCT ON (library_path)
          library_path,
          library_type,
          total_bytes,
          used_bytes,
          free_bytes,
          file_count,
          directory_bytes,
          snapshot_date
        FROM nas_storage_snapshots
        WHERE library_path = ANY($1)
        ORDER BY library_path, snapshot_date DESC
      `, [targets.map(t => t.path)]);

      if (result.rows.length === 0) {
        logger.warn('No snapshots found in database');
        return null;
      }

      // Build libraries array from cached snapshot data
      const libraries = [];
      let oldestSnapshot: Date | null = null;
      let totalLibraryBytes = BigInt(0);

      for (const snapshot of result.rows) {
        if (!oldestSnapshot || snapshot.snapshot_date < oldestSnapshot) {
          oldestSnapshot = snapshot.snapshot_date;
        }

        const directoryBytes = BigInt(snapshot.directory_bytes || '0');
        totalLibraryBytes += directoryBytes;

        libraries.push({
          libraryType: snapshot.library_type as NASLibraryType,
          libraryPath: snapshot.library_path,
          directoryBytes,
          fileCount: snapshot.file_count
        });
      }

      // Derive filesystem usage the same way the live scan does: configured capacity
      // minus the sum of every library's directory size.
      //
      // This field used to be `result.rows[0].used_bytes` — and since takeSnapshot writes
      // `used_bytes = directory_bytes` per library row and the query orders by
      // library_path, that was the alphabetically-first library's own size standing in for
      // whole-filesystem usage. The route computes usedPercentage from it, so a client
      // could render "storage healthy" with the volume nearly full.
      const totalCapacityGB = await this.getTotalCapacityGB();
      const totalBytes = BigInt(totalCapacityGB) * BigInt(1024 ** 3);
      const usedBytes = totalLibraryBytes;
      const freeBytes = totalBytes > usedBytes ? totalBytes - usedBytes : BigInt(0);

      logger.debug(`Retrieved cached snapshot data (last updated: ${oldestSnapshot})`);

      return {
        filesystem: { totalBytes, usedBytes, freeBytes },
        libraries,
        lastUpdated: oldestSnapshot
      };
    } catch (error) {
      logger.error('Error fetching latest snapshot:', error);
      return null;
    }
  }

  /**
   * Get combined NAS overview with filesystem stats and per-library breakdowns
   * @param useCached - If true, uses database snapshot (fast); if false, scans filesystem (slow)
   * @throws NASScanInProgressError - When `useCached` is false and a scan already holds the slot
   */
  async getNASOverview(useCached: boolean = true): Promise<{
    filesystem: {
      totalBytes: bigint;
      usedBytes: bigint;
      freeBytes: bigint;
    };
    libraries: Array<{
      libraryType: NASLibraryType;
      libraryPath: string;
      directoryBytes: bigint;
      fileCount: number;
    }>;
    lastUpdated?: Date | null;
  }> {
    // A live overview is a filesystem walk like any other, so it takes the same slot —
    // otherwise `?refresh=true` reintroduces the concurrent-walk hazard from a second door.
    if (!useCached) {
      const conflict = this.claimScanOrConflict('manual');
      if (conflict) {
        throw new NASScanInProgressError(conflict);
      }

      try {
        return await this.runLiveOverview();
      } finally {
        this.releaseScan();
      }
    }

    // Cached data comes from the database (fast)
    const cached = await this.getLatestSnapshot();
    if (cached) {
      return cached;
    }

    // No cached data available - return minimal response instead of expensive live scan
    // Live scans should only be triggered manually via useCached=false
    logger.warn('No snapshots found in database, returning minimal response');

    const totalCapacityGB = await this.getTotalCapacityGB();
    const totalBytes = BigInt(totalCapacityGB) * BigInt(1024 ** 3);

    return {
      filesystem: {
        totalBytes,
        usedBytes: BigInt(0),
        freeBytes: totalBytes
      },
      libraries: [],
      lastUpdated: null
    };
  }

  /**
   * Live filesystem scan (slow but accurate) backing `getNASOverview(false)`.
   * The caller owns the scan slot.
   */
  private async runLiveOverview(): Promise<{
    filesystem: {
      totalBytes: bigint;
      usedBytes: bigint;
      freeBytes: bigint;
    };
    libraries: Array<{
      libraryType: NASLibraryType;
      libraryPath: string;
      directoryBytes: bigint;
      fileCount: number;
    }>;
  }> {
    const moviesPath = await this.getMoviesPath();
    const tvPath = await this.getTVPath();

    // Get filesystem stats from first available path
    let filesystemStats;
    const firstPath = moviesPath || tvPath;
    if (!firstPath) {
      throw new Error('No NAS paths configured');
    }

    try {
      // Get configured total capacity (Docker can't read NAS stats via df on macOS)
      const totalCapacityGB = await this.getTotalCapacityGB();
      const totalBytes = BigInt(totalCapacityGB) * BigInt(1024 ** 3);

      // Get free space from statfs (this part works correctly)
      const stats = await fs.statfs(firstPath);
      const freeBytes = BigInt(stats.bfree) * BigInt(stats.bsize);
      const usedBytes = totalBytes - freeBytes;

      logger.debug(`Using configured NAS capacity: ${totalCapacityGB} GB total, ${Number(freeBytes) / (1024**3)} GB free`);

      filesystemStats = { totalBytes, usedBytes, freeBytes };
    } catch (error) {
      logger.error(`Error getting filesystem stats from ${firstPath}:`, error);
      throw error;
    }

    // Get per-library sizes and file counts
    const libraries = [];
    let totalLibraryBytes = BigInt(0);

    if (moviesPath) {
      try {
        const result = await this.getDirectorySize(moviesPath, 'movies');
        libraries.push({
          libraryType: 'movies' as const,
          libraryPath: moviesPath,
          directoryBytes: result.size,
          fileCount: result.count
        });
        totalLibraryBytes += result.size;
      } catch (error) {
        logger.error(`Error getting movies library stats:`, error);
      }
    }

    if (tvPath) {
      try {
        const result = await this.getDirectorySize(tvPath, 'tv');
        libraries.push({
          libraryType: 'tv' as const,
          libraryPath: tvPath,
          directoryBytes: result.size,
          fileCount: result.count
        });
        totalLibraryBytes += result.size;
      } catch (error) {
        logger.error(`Error getting TV library stats:`, error);
      }
    }

    // Scan for "Other" files (files in parent directory but not in Movies or TV)
    const otherPath = await this.getOtherPath();
    if (otherPath) {
      try {
        const result = await this.getOtherFilesSize(otherPath, moviesPath, tvPath);
        libraries.push({
          libraryType: 'other' as const,
          libraryPath: otherPath,
          directoryBytes: result.size,
          fileCount: result.count
        });
        totalLibraryBytes += result.size;
      } catch (error) {
        logger.error(`Error getting Other files stats:`, error);
      }
    }

    // Calculate accurate free space: Total - Movies - TV - Other
    const accurateFreeBytes = filesystemStats.totalBytes - totalLibraryBytes;
    const accurateUsedBytes = totalLibraryBytes;

    logger.info(`Calculated accurate free space: ${Number(accurateFreeBytes) / (1024**3)} GB free (Total: ${Number(filesystemStats.totalBytes) / (1024**3)} GB - Libraries: ${Number(totalLibraryBytes) / (1024**3)} GB)`);

    return {
      filesystem: {
        totalBytes: filesystemStats.totalBytes,
        usedBytes: accurateUsedBytes,
        freeBytes: accurateFreeBytes
      },
      libraries
    };
  }

  /**
   * Get storage metrics for a specific directory
   */
  private async getDirectoryMetrics(
    dirPath: string,
    type: 'movies' | 'tv' | 'other',
    userId?: number
  ): Promise<StorageMetrics> {
    try {
      // Get configured total capacity (Docker can't read NAS stats via df on macOS)
      const totalCapacityGB = await this.getTotalCapacityGB();
      const totalBytes = BigInt(totalCapacityGB) * BigInt(1024 ** 3);

      // Get free space from statfs
      const stats = await fs.statfs(dirPath);
      const freeBytes = BigInt(stats.bfree) * BigInt(stats.bsize);

      let fileCount = 0;

      // For "other" type, use special scanning that excludes Movies and TV
      if (type === 'other') {
        const moviesPath = await this.getMoviesPath();
        const tvPath = await this.getTVPath();
        const result = await this.getOtherFilesSize(dirPath, moviesPath, tvPath, userId);
        fileCount = result.count;

        logger.debug(`Got metrics for "Other" files: ${Number(result.size) / (1024**3)}GB in ${fileCount} files`);

        return {
          libraryPath: dirPath,
          libraryType: type,
          totalBytes,
          usedBytes: result.size, // For "other", use actual scanned size instead of total - free
          freeBytes,
          fileCount
        };
      }

      // For movies and TV, calculate actual directory size using shell scan
      const result = await this.getDirectorySize(dirPath, type, userId);
      fileCount = result.count;
      const actualUsedBytes = result.size;

      logger.debug(`Got metrics for ${dirPath}: ${Number(actualUsedBytes) / (1024**3)}GB used, ${fileCount} files, ${totalCapacityGB}GB total (configured)`);

      return {
        libraryPath: dirPath,
        libraryType: type,
        totalBytes,
        usedBytes: actualUsedBytes, // Use actual scanned directory size
        freeBytes,
        fileCount
      };
    } catch (error) {
      logger.error(`Error getting metrics for ${dirPath}:`, error);
      throw error;
    }
  }

  /**
   * Calculate size of "Other" files (files in parent directory but not in Movies or TV)
   * Uses find with path exclusions to skip Movies and TV subdirectories
   */
  private async getOtherFilesSize(
    parentPath: string,
    moviesPath: string | null,
    tvPath: string | null,
    userId?: number
  ): Promise<{ size: bigint; count: number }> {
    try {
      logger.info(`Scanning "Other" files in ${parentPath} (excluding Movies and TV)`);

      // Build exclusion paths
      const exclusions: string[] = [];
      if (moviesPath) {
        exclusions.push(moviesPath);
        logger.info(`  Excluding Movies path: ${moviesPath}`);
      }
      if (tvPath) {
        exclusions.push(tvPath);
        logger.info(`  Excluding TV path: ${tvPath}`);
      }

      if (exclusions.length === 0) {
        logger.warn('No Movies or TV paths configured, skipping Other files scan');
        return { size: BigInt(0), count: 0 };
      }

      // Operator-configured trees to leave alone, such as a downloader's
      // staging folder. Pruning is not only about the total: on Docker Desktop
      // for macOS every file the walk stats leaves the VM holding a host-side
      // handle that survives the container, so a file the downloader then
      // deletes on an SMB share cannot be removed — macOS parks it as a
      // full-size `.smbdelete*` tombstone until Docker restarts.
      for (const extra of await this.getOtherExcludePaths()) {
        exclusions.push(extra);
        logger.info(`  Excluding configured path: ${extra}`);
      }

      logger.info(`  Total exclusions: ${exclusions.length}`);

      // Use find with -prune to skip Movies and TV directory trees entirely
      const isBSD = process.platform === 'darwin';
      const statFormat = isBSD ? '-f' : '-c';
      const statArgs = isBSD ? '%z %N' : '%s %n';

      // Build find command with -prune to exclude entire directory trees
      // Pattern: find /media \( -path /media/Movies -o -path /media/TV \) -prune -o -type f -exec stat ...
      const findArgs = [parentPath];

      // Add exclusions using -prune
      if (exclusions.length > 0) {
        findArgs.push('(');
        exclusions.forEach((exclusion, index) => {
          if (index > 0) findArgs.push('-o');
          findArgs.push('-path', exclusion);
        });
        findArgs.push(')', '-prune', '-o');
      }

      findArgs.push('-type', 'f', '-exec', 'stat', statFormat, statArgs, '{}', ';');

      logger.debug(`Find command: find ${findArgs.join(' ')}`);

      return new Promise((resolve, reject) => {
        const findProcess = spawn('find', findArgs);
        this.activeProcesses.add(findProcess);

        let totalSize = BigInt(0);
        let fileCount = 0;
        let buffer = '';
        const state = { lastBroadcast: Date.now() };

        findProcess.stdout.on('data', (data: Buffer) => {
          buffer += data.toString();
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (!line.trim()) continue;

            const spaceIndex = line.indexOf(' ');
            if (spaceIndex === -1) continue;

            const sizeStr = line.substring(0, spaceIndex);

            try {
              if (!/^\d+$/.test(sizeStr)) {
                throw new Error(`Invalid size format: "${sizeStr}"`);
              }

              const fileSize = BigInt(sizeStr);
              totalSize += fileSize;
              fileCount++;

              // Broadcast progress every 500 files or every 1 second
              const now = Date.now();
              if (userId && (fileCount % 500 === 0 || (now - state.lastBroadcast) >= 1000)) {
                sseManager.broadcastToUser(userId, 'nas:scan-progress', {
                  libraryType: 'other',
                  filesScanned: fileCount,
                  bytesScanned: totalSize.toString(),
                  sizeGB: Number(totalSize) / (1024 ** 3),
                  currentPath: 'Other files',
                  timestamp: now
                });
                state.lastBroadcast = now;
              }
            } catch (error) {
              if (error instanceof Error && !error.message.includes('Invalid size format')) {
                logger.warn(`Error processing file: ${error.message}`);
              }
            }
          }
        });

        findProcess.stderr.on('data', (data: Buffer) => {
          logger.warn(`find stderr: ${data.toString()}`);
        });

        findProcess.on('close', (code) => {
          this.activeProcesses.delete(findProcess);

          if (this.isCancelled) {
            logger.info('Other files scan cancelled');
            reject(new Error('Scan cancelled by user'));
            return;
          }

          if (code !== 0 && code !== null) {
            logger.warn(`find process exited with code ${code}`);
          }

          logger.info(`Other files scan complete: ${fileCount} files, ${Number(totalSize) / (1024**3)} GB`);
          resolve({ size: totalSize, count: fileCount });
        });

        findProcess.on('error', (error) => {
          this.activeProcesses.delete(findProcess);
          logger.error('Error running find command:', error);
          reject(error);
        });
      });
    } catch (error) {
      logger.error('Error scanning Other files:', error);
      return { size: BigInt(0), count: 0 };
    }
  }

  /**
   * Calculate total size of a directory using find + stat
   * Used for Movies and TV directories to get actual disk usage
   */
  private async getDirectorySize(
    dirPath: string,
    libraryType: 'movies' | 'tv',
    userId?: number
  ): Promise<{ size: bigint; count: number }> {
    try {
      logger.info(`Calculating directory size for ${dirPath}`);

      // Determine stat format based on platform (BSD/macOS vs GNU/Linux)
      const isBSD = process.platform === 'darwin';
      const statFormat = isBSD ? '-f' : '-c';
      const statArgs = isBSD ? '%z %N' : '%s %n';

      // Build find command: find <dir> -type f -exec stat -f '%z %N' {} ;
      const findArgs = [dirPath, '-type', 'f', '-exec', 'stat', statFormat, statArgs, '{}', ';'];

      logger.debug(`Find command: find ${findArgs.join(' ')}`);

      return new Promise((resolve, reject) => {
        const findProcess = spawn('find', findArgs);
        this.activeProcesses.add(findProcess);

        let totalSize = BigInt(0);
        let fileCount = 0;
        let buffer = '';
        const state = { lastBroadcast: Date.now() };

        findProcess.stdout.on('data', (data: Buffer) => {
          buffer += data.toString();
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (!line.trim()) continue;

            const spaceIndex = line.indexOf(' ');
            if (spaceIndex === -1) continue;

            const sizeStr = line.substring(0, spaceIndex);

            try {
              if (!/^\d+$/.test(sizeStr)) {
                throw new Error(`Invalid size format: "${sizeStr}"`);
              }

              const fileSize = BigInt(sizeStr);
              totalSize += fileSize;
              fileCount++;

              // Broadcast progress every 500 files or every 1 second
              const now = Date.now();
              if (userId && (fileCount % 500 === 0 || (now - state.lastBroadcast) >= 1000)) {
                // Labelled from the caller's library type, not inferred from the path.
                // `dirPath.includes('Movies')` mislabelled every progress event as `tv`
                // for a movies path not literally containing "Movies", which would put
                // these events on a different library than the matching scan-complete.
                sseManager.broadcastToUser(userId, 'nas:scan-progress', {
                  libraryType,
                  filesScanned: fileCount,
                  bytesScanned: totalSize.toString(),
                  sizeGB: Number(totalSize) / (1024 ** 3),
                  currentPath: dirPath,
                  timestamp: now
                });
                state.lastBroadcast = now;
              }
            } catch (error) {
              if (error instanceof Error && !error.message.includes('Invalid size format')) {
                logger.warn(`Error processing file: ${error.message}`);
              }
            }
          }
        });

        findProcess.stderr.on('data', (data: Buffer) => {
          logger.warn(`find stderr: ${data.toString()}`);
        });

        findProcess.on('close', (code) => {
          this.activeProcesses.delete(findProcess);

          if (this.isCancelled) {
            logger.info('Directory scan cancelled');
            reject(new Error('Scan cancelled by user'));
            return;
          }

          if (code !== 0 && code !== null) {
            logger.warn(`find process exited with code ${code}`);
          }

          logger.info(`Directory scan complete for ${dirPath}: ${fileCount} files, ${Number(totalSize) / (1024**3)} GB`);
          resolve({ size: totalSize, count: fileCount });
        });

        findProcess.on('error', (error) => {
          this.activeProcesses.delete(findProcess);
          logger.error('Error running find command:', error);
          reject(error);
        });
      });
    } catch (error) {
      logger.error(`Error calculating directory size for ${dirPath}:`, error);
      return { size: BigInt(0), count: 0 };
    }
  }

  /**
   * Take a snapshot of current storage metrics and save to database
   * This is the slow operation that scans the entire filesystem.
   *
   * Skips (rather than throws) when a scan is already running — the scheduler calls
   * this on a timer and a busy slot is a normal, non-exceptional outcome for it.
   * Interactive callers should use {@link startSnapshot}, which reports the conflict.
   *
   * @param userId - Optional user ID for SSE progress broadcasting
   * @param trigger - What initiated the scan; surfaced in {@link getScanStatus}
   */
  async takeSnapshot(userId?: number, trigger: NASScanTrigger = 'scheduler'): Promise<void> {
    const conflict = this.claimScanOrConflict(trigger, userId);
    if (conflict) {
      logger.warn(
        `Skipping ${trigger} NAS snapshot - a ${conflict.trigger} scan started at ${conflict.startedAt} is still running`
      );
      return;
    }

    await this.runClaimedSnapshot(userId);
  }

  /**
   * Claim the scan slot and run the snapshot in the background, for callers that must
   * answer immediately (the 202 on `POST /api/nas-storage/snapshot`).
   *
   * The claim is taken synchronously before returning, so two overlapping requests
   * cannot both be told the scan started.
   *
   * @returns `null` if the scan was started, or the in-flight scan's status if one was
   *          already running — the caller should answer 409 with it.
   */
  startSnapshot(userId?: number): NASScanStatus | null {
    const conflict = this.claimScanOrConflict('manual', userId);
    if (conflict) {
      return conflict;
    }

    // Fire-and-forget: the scan reports progress over SSE, not through this response.
    this.runClaimedSnapshot(userId).catch(error => {
      logger.error('Error in background snapshot scan:', error);
    });

    return null;
  }

  /**
   * Run a snapshot whose scan slot is already claimed, releasing it when done.
   */
  private async runClaimedSnapshot(userId?: number): Promise<void> {
    try {
      await this.runSnapshot(userId);
    } finally {
      this.releaseScan();
    }
  }

  private async runSnapshot(userId?: number): Promise<void> {
    // Announce the scan BEFORE the walk. getCurrentMetrics is what walks the filesystem
    // and emits every nas:scan-progress event, so broadcasting afterwards put `start` on
    // the wire *after* the progress events it was meant to precede — forcing every client
    // to carry an idempotent-reset guard for a start event arriving last.
    const targets = await this.resolveLibraryTargets();

    if (targets.length === 0) {
      logger.warn('No NAS library paths configured, nothing to snapshot');
      return;
    }

    if (userId) {
      sseManager.broadcastToUser(userId, 'nas:scan-start', {
        libraries: targets.map(t => t.type),
        timestamp: Date.now()
      });
    }

    // Past this point the client has seen `scan-start` and is showing a scan in
    // progress, so every exit has to close it out — otherwise a failure strands the
    // UI mid-scan forever. Cancellation is the one exception: cancelScan() has
    // already sent `nas:scan-cancelled`, which resets the client on its own.
    const broadcastFinished = () => {
      if (userId && !this.isCancelled) {
        sseManager.broadcastToUser(userId, 'nas:scan-finished', { timestamp: Date.now() });
      }
    };

    try {
      const metrics = await this.getCurrentMetrics(userId, targets);

      if (metrics.length === 0) {
        logger.warn('No metrics available to snapshot');
        return;
      }

      for (const metric of metrics) {
        // We already have the directory size from getCurrentMetrics() in metric.usedBytes
        // No need to re-scan here

        await pool.query(`
          INSERT INTO nas_storage_snapshots
          (library_path, library_type, total_bytes, used_bytes, free_bytes, file_count, directory_bytes)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `, [
          metric.libraryPath,
          metric.libraryType,
          metric.totalBytes.toString(),
          metric.usedBytes.toString(),
          metric.freeBytes.toString(),
          metric.fileCount,
          metric.usedBytes.toString() // directory_bytes = used_bytes (actual scanned size)
        ]);

        logger.debug(`Stored snapshot for ${metric.libraryType}: ${Number(metric.usedBytes) / (1024**3)} GB in ${metric.fileCount} files`);
      }

      logger.info(`Stored NAS storage snapshots for ${metrics.length} libraries`);
    } catch (error) {
      logger.error('Error taking NAS storage snapshot:', error);
      throw error;
    } finally {
      // Broadcast final completion event
      broadcastFinished();
    }
  }

  /**
   * Get historical snapshots for trend analysis
   */
  async getSnapshots(days: number = 30): Promise<Record<string, StorageSnapshot[]>> {
    try {
      const result = await pool.query<StorageSnapshot>(`
        SELECT *
        FROM nas_storage_snapshots
        WHERE snapshot_date >= NOW() - INTERVAL '${days} days'
        ORDER BY library_path, snapshot_date ASC
      `);

      // Group by library path
      const grouped: Record<string, StorageSnapshot[]> = {};
      for (const row of result.rows) {
        if (!grouped[row.library_path]) {
          grouped[row.library_path] = [];
        }
        grouped[row.library_path].push(row);
      }

      return grouped;
    } catch (error) {
      logger.error('Error fetching NAS storage snapshots:', error);
      throw error;
    }
  }

  /**
   * Get storage trend data for charting
   */
  async getTrends(libraryPath: string, days: number = 90): Promise<StorageTrend[]> {
    try {
      const result = await pool.query<StorageTrend>(`
        SELECT
          DATE(snapshot_date) as date,
          used_bytes,
          free_bytes,
          file_count
        FROM nas_storage_snapshots
        WHERE library_path = $1
          AND snapshot_date >= NOW() - INTERVAL '${days} days'
        ORDER BY snapshot_date ASC
      `, [libraryPath]);

      return result.rows;
    } catch (error) {
      logger.error('Error fetching storage trends:', error);
      throw error;
    }
  }

  /**
   * Clean up old snapshots based on retention policy
   */
  async cleanupOldSnapshots(): Promise<void> {
    try {
      const retentionDays = await this.getRetentionDays();

      const result = await pool.query(`
        DELETE FROM nas_storage_snapshots
        WHERE snapshot_date < NOW() - INTERVAL '${retentionDays} days'
      `);

      const deletedCount = result.rowCount || 0;
      if (deletedCount > 0) {
        logger.info(`Cleaned up ${deletedCount} old NAS storage snapshots (retention: ${retentionDays} days)`);
      }
    } catch (error) {
      logger.error('Error cleaning up old snapshots:', error);
    }
  }

  /**
   * Get the last snapshot timestamp
   */
  async getLastSnapshotTime(): Promise<Date | null> {
    try {
      const result = await pool.query(`
        SELECT MAX(snapshot_date) as last_snapshot
        FROM nas_storage_snapshots
      `);
      return result.rows[0]?.last_snapshot || null;
    } catch (error) {
      logger.error('Error getting last snapshot time:', error);
      return null;
    }
  }

  /**
   * Helper methods for settings
   */
  private async getMoviesPath(): Promise<string | null> {
    const setting = await settingsService.getSetting('nas_movies_path');
    return setting?.value || null;
  }

  private async getTVPath(): Promise<string | null> {
    const setting = await settingsService.getSetting('nas_tv_path');
    return setting?.value || null;
  }

  private async getOtherPath(): Promise<string | null> {
    const setting = await settingsService.getSetting('nas_other_path');
    return setting?.value || null;
  }

  /**
   * `nas_other_exclude_paths`: comma- or newline-separated container paths the
   * "Other" walk prunes. Trailing slashes are dropped because `find -path`
   * compares the whole string and `/media/x/` never matches the entry `/media/x`.
   */
  private async getOtherExcludePaths(): Promise<string[]> {
    const setting = await settingsService.getSetting('nas_other_exclude_paths');
    if (!setting?.value) return [];
    return setting.value
      .split(/[\n,]/)
      .map(p => stripTrailingSlashes(p.trim()))
      .filter(p => p.length > 0);
  }

  private async getTotalCapacityGB(): Promise<number> {
    const setting = await settingsService.getSetting('nas_total_capacity_gb');
    // Default to 17000 GB (~16 TiB) if not configured. A blank or malformed value falls
    // back to the same default: this is the denominator of every usedPercentage the
    // overview reports, and `BigInt(NaN)` throws rather than degrading.
    const parsed = setting?.value ? parseInt(setting.value, 10) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 17000;
  }

  private async getRetentionDays(): Promise<number> {
    const setting = await settingsService.getSetting('nas_storage_retention_days');
    return parseInt(setting?.value || '90');
  }

  async getCheckIntervalHours(): Promise<number> {
    const setting = await settingsService.getSetting('nas_storage_check_interval_hours');
    return parseInt(setting?.value || '6');
  }
}

export default new NASStorageService();
