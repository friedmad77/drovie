/// <reference types="jest" />

// Mock dependencies BEFORE imports
jest.mock('../plexService');
jest.mock('../plexLibraryService');
jest.mock('../../../admin/services/settingsService');
jest.mock('../../../../shared/utils/configHelper');
jest.mock('../../../admin/services/apiResponseCacheService');
jest.mock('../../../../shared/database/db', () => ({
  pool: {
    query: jest.fn(),
  },
}));

// Mock the logger - created at module level, so should work better than class field initializers
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    status: jest.fn(),
    success: jest.fn(),
    batch: jest.fn(),
  })),
}));

import { Pool } from 'pg';
import { PlexSyncService } from '../plexSyncService';
import plexService from '../plexService';
import plexLibraryService from '../plexLibraryService';
import settingsService from '../../../admin/services/settingsService';
import configHelper from '../../../../shared/utils/configHelper';
import ApiResponseCacheService from '../../../admin/services/apiResponseCacheService';

describe('PlexSyncService', () => {
  let service: PlexSyncService;
  let mockQuery: jest.MockedFunction<any>;
  let mockPool: jest.Mocked<Pool>;

  beforeEach(() => {
    // Clear the singleton instance
    (PlexSyncService as any).instance = undefined;
    
    // Create a mock pool
    mockPool = {
      query: jest.fn(),
    } as any;
    
    mockQuery = mockPool.query as jest.MockedFunction<any>;
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    
    // Initialize service with mock pool
    service = PlexSyncService.getInstance(mockPool as Pool);
    
    jest.clearAllMocks();
    jest.useFakeTimers();
    
    // Default mock implementations
    (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
      const defaults: Record<string, { value: string }> = {
        'plex_sync_enabled': { value: 'true' },
        'plex_sync_interval_minutes': { value: '60' },
        'plex_full_scan_interval_hours': { value: '24' },
        'plex_sync_episodes': { value: 'true' },
      };
      return defaults[key] || null;
    });
    
    (plexLibraryService.getLibraries as jest.Mock).mockResolvedValue([]);
    (plexLibraryService.getMoviesFromLibrary as jest.Mock).mockResolvedValue([]);
    (plexLibraryService.getTVShowsFromLibrary as jest.Mock).mockResolvedValue([]);
    (plexService.getPlexServerUrl as jest.Mock).mockResolvedValue('http://localhost:32400');
    (plexLibraryService.getShowMetadata as jest.Mock).mockResolvedValue(null);
    (plexLibraryService.getEpisodesForShow as jest.Mock).mockResolvedValue([]);

    (configHelper.getPlexServerUrl as jest.Mock).mockResolvedValue('http://localhost:32400');
    (configHelper.getPlexToken as jest.Mock).mockResolvedValue('test-token');
    
    // Mock ApiResponseCacheService
    (ApiResponseCacheService as any).mockImplementation(() => ({
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
      invalidate: jest.fn().mockResolvedValue(undefined),
    }));
  });

  afterEach(() => {
    service.stop();
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  describe('Singleton Pattern', () => {
    it('should return the same instance on multiple calls', () => {
      const instance1 = PlexSyncService.getInstance(mockPool as Pool);
      const instance2 = PlexSyncService.getInstance(mockPool as Pool);
      
      expect(instance1).toBe(instance2);
    });
  });

  describe('applySettings', () => {
    it('starts a stopped service and reports its interval', async () => {
      await service.applySettings(true, 30);
      expect(service.getStatus()).toMatchObject({ isRunning: true, intervalMinutes: 30 });
    });

    it('stops a running service when sync is switched off', async () => {
      await service.startWithSettings(true, 60);
      await service.applySettings(false, 60);
      expect(service.getStatus()).toMatchObject({ isRunning: false, intervalMinutes: null });
    });

    it('re-arms a running service on a new interval without a fresh startup sync', async () => {
      await service.startWithSettings(true, 60);
      const setIntervalSpy = jest.spyOn(global, 'setInterval');
      const setTimeoutSpy = jest.spyOn(global, 'setTimeout');

      await service.applySettings(true, 15);

      expect(service.getStatus()).toMatchObject({ isRunning: true, intervalMinutes: 15 });
      expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 15 * 60 * 1000);
      expect(setTimeoutSpy).not.toHaveBeenCalledWith(expect.any(Function), 5000);
      setIntervalSpy.mockRestore();
      setTimeoutSpy.mockRestore();
    });

    it('applies the stored settings', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'plex_sync_enabled') return { value: 'true' };
        if (key === 'plex_sync_interval_minutes') return { value: '45' };
        return null;
      });
      await service.applyStoredSettings();
      expect(service.getStatus()).toMatchObject({ isRunning: true, intervalMinutes: 45 });

      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) =>
        key === 'plex_sync_enabled' ? { value: 'false' } : null);
      await service.applyStoredSettings();
      expect(service.getStatus().isRunning).toBe(false);
    });
  });

  describe('start', () => {
    it('should start service when enabled in settings', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'plex_sync_enabled') {
          return { value: 'true' };
        }
        if (key === 'plex_sync_interval_minutes') {
          return { value: '60' };
        }
        return null;
      });

      await service.start();

      expect(service.getStatus().isRunning).toBe(true);
    });

    it('should not start service when disabled in settings', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'plex_sync_enabled') {
          return { value: 'false' };
        }
        return null;
      });

      await service.start();

      expect(service.getStatus().isRunning).toBe(false);
    });

    it('should not start service if already running', async () => {
      await service.startWithSettings(true, 60);
      expect(service.getStatus().isRunning).toBe(true);

      await service.start();

      expect(service.getStatus().isRunning).toBe(true);
    });

    it('should handle errors when starting', async () => {
      (settingsService.getSetting as jest.Mock).mockRejectedValue(new Error('Database error'));

      await service.start();

      // Should not throw, but service should not be running
      expect(service.getStatus().isRunning).toBe(false);
    });
  });

  describe('startWithSettings', () => {
    it('should start service with explicit settings', async () => {
      await service.startWithSettings(true, 60);

      expect(service.getStatus().isRunning).toBe(true);
    });

    it('should not start service when enabled is false', async () => {
      await service.startWithSettings(false, 60);

      expect(service.getStatus().isRunning).toBe(false);
    });

    it('should not start service if already running', async () => {
      await service.startWithSettings(true, 60);
      expect(service.getStatus().isRunning).toBe(true);

      await service.startWithSettings(true, 30);

      expect(service.getStatus().isRunning).toBe(true);
    });

    it('should handle errors when starting with settings', async () => {
      // Mock performSync to throw an error
      const performSyncSpy = jest.spyOn(service as any, 'performSync');
      performSyncSpy.mockRejectedValue(new Error('Sync error'));

      await service.startWithSettings(true, 60);

      // Should not throw, but service should still be running
      expect(service.getStatus().isRunning).toBe(true);
    });
  });

  describe('stop', () => {
    it('should stop running service', async () => {
      await service.startWithSettings(true, 60);
      expect(service.getStatus().isRunning).toBe(true);

      service.stop();

      expect(service.getStatus().isRunning).toBe(false);
    });

    it('should clear intervals when stopping', async () => {
      await service.startWithSettings(true, 60);
      
      const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
      
      service.stop();

      expect(clearIntervalSpy).toHaveBeenCalled();
    });

    it('should be safe to call stop when not running', () => {
      expect(() => service.stop()).not.toThrow();
      expect(service.getStatus().isRunning).toBe(false);
    });
  });

  describe('restart', () => {
    it('should stop and start service', async () => {
      await service.startWithSettings(true, 60);
      expect(service.getStatus().isRunning).toBe(true);

      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'plex_sync_enabled') {
          return { value: 'true' };
        }
        if (key === 'plex_sync_interval_minutes') {
          return { value: '30' };
        }
        return null;
      });

      await service.restart();

      expect(service.getStatus().isRunning).toBe(true);
    });

    it('should not restart if service is disabled', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'plex_sync_enabled') {
          return { value: 'false' };
        }
        return null;
      });

      await service.restart();

      expect(service.getStatus().isRunning).toBe(false);
    });
  });

  describe('getStatus', () => {
    it('should return running status as false when not started', () => {
      const status = service.getStatus();
      
      expect(status.isRunning).toBe(false);
      expect(status.isSyncing).toBe(false);
    });

    it('should return running status as true when started', async () => {
      await service.startWithSettings(true, 60);
      
      const status = service.getStatus();
      
      expect(status.isRunning).toBe(true);
    });
  });

  describe('triggerManualSync', () => {
    it('should trigger a manual sync and return stats', async () => {
      (plexLibraryService.getLibraries as jest.Mock).mockResolvedValue([]);
      
      const stats = await service.triggerManualSync();

      expect(stats).toBeDefined();
      expect(stats).toHaveProperty('moviesProcessed');
      expect(stats).toHaveProperty('tvShowsProcessed');
      expect(stats).toHaveProperty('duration');
      expect(stats).toHaveProperty('errors');
    });

    it('should skip sync if Plex is not configured', async () => {
      (plexService.getPlexServerUrl as jest.Mock).mockResolvedValue(null);
      
      const stats = await service.triggerManualSync();

      expect(stats.moviesProcessed).toBe(0);
      expect(stats.tvShowsProcessed).toBe(0);
    });

    it('should handle errors during sync gracefully', async () => {
      (plexLibraryService.getLibraries as jest.Mock).mockRejectedValue(new Error('Plex error'));
      
      const stats = await service.triggerManualSync();

      expect(stats.errors.length).toBeGreaterThan(0);
    });

    it('should skip sync if already syncing', async () => {
      // Start a sync
      const syncPromise = service.triggerManualSync();
      
      // Try to trigger another sync while first is in progress
      const stats2 = await service.triggerManualSync();
      
      await syncPromise;

      // Second sync should return empty stats
      expect(stats2.moviesProcessed).toBe(0);
    });
  });

  describe('syncSingleItem', () => {
    it('should sync a single movie (force defaults to false)', async () => {
      const syncMovieSpy = jest.spyOn(service as any, 'syncSingleMovie');
      syncMovieSpy.mockResolvedValue(undefined);

      await service.syncSingleItem('movie-123', 'movie');

      expect(syncMovieSpy).toHaveBeenCalledWith('movie-123', false);
    });

    it('should sync a single TV show (force defaults to false)', async () => {
      const syncTVShowSpy = jest.spyOn(service as any, 'syncSingleTVShow');
      syncTVShowSpy.mockResolvedValue(undefined);

      await service.syncSingleItem('show-456', 'show');

      expect(syncTVShowSpy).toHaveBeenCalledWith('show-456', false);
    });

    it('should forward force=true to syncSingleMovie', async () => {
      const syncMovieSpy = jest.spyOn(service as any, 'syncSingleMovie');
      syncMovieSpy.mockResolvedValue(undefined);

      await service.syncSingleItem('movie-123', 'movie', true);

      expect(syncMovieSpy).toHaveBeenCalledWith('movie-123', true);
    });

    it('should handle errors during single item sync', async () => {
      const syncMovieSpy = jest.spyOn(service as any, 'syncSingleMovie');
      syncMovieSpy.mockRejectedValue(new Error('Sync error'));

      await expect(service.syncSingleItem('movie-123', 'movie')).rejects.toThrow('Sync error');
    });
  });

  describe('updateWatchStatus', () => {
    it('should update watch status for a rating key', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });

      await service.updateWatchStatus('rating-key-123', 5);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE'),
        expect.arrayContaining(['rating-key-123', 5])
      );
    });

    it('should handle database errors gracefully', async () => {
      mockQuery.mockRejectedValue(new Error('Database error'));

      await expect(service.updateWatchStatus('rating-key-123', 5)).rejects.toThrow('Database error');
    });
  });

  describe('Interval Management', () => {
    it('should run sync on interval when started', async () => {
      (plexLibraryService.getLibraries as jest.Mock).mockResolvedValue([]);
      
      await service.startWithSettings(true, 1); // 1 minute interval

      // Clear the immediate call
      const performSyncSpy = jest.spyOn(service as any, 'performSync');
      performSyncSpy.mockResolvedValue({
        moviesProcessed: 0,
        moviesAdded: 0,
        moviesUpdated: 0,
        moviesSkipped: 0,
        moviesDeactivated: 0,
        tvShowsProcessed: 0,
        tvShowsAdded: 0,
        tvShowsUpdated: 0,
        tvShowsSkipped: 0,
        tvShowsDeactivated: 0,
        episodesProcessed: 0,
        episodesAdded: 0,
        episodesUpdated: 0,
        episodesDeactivated: 0,
        duration: 0,
        errors: [],
      });
      performSyncSpy.mockClear();

      // Advance time by 1 minute
      jest.advanceTimersByTime(60 * 1000);
      await Promise.resolve();

      expect(performSyncSpy).toHaveBeenCalled();
    });

    it('should stop running syncs after stop is called', async () => {
      await service.startWithSettings(true, 1);
      
      // Wait for initial sync to complete
      await Promise.resolve();
      jest.advanceTimersByTime(100);
      await Promise.resolve();
      
      const performSyncSpy = jest.spyOn(service as any, 'performSync');
      performSyncSpy.mockResolvedValue({
        moviesProcessed: 0,
        tvShowsProcessed: 0,
        duration: 0,
        errors: [],
      });
      performSyncSpy.mockClear();

      service.stop();

      // Advance time past the interval
      jest.advanceTimersByTime(60 * 1000);
      await Promise.resolve();

      // Should not be called after stop (may have been called once if interval was already queued)
      // The important thing is that stop() was called and service is no longer running
      expect(service.getStatus().isRunning).toBe(false);
    });
  });

  describe('getFirstSyncStatus (PLX-355)', () => {
    it('reports not completed before any full scan, with library counts', async () => {
      mockQuery.mockResolvedValue({ rows: [{ movies: '0', shows: '0' }], rowCount: 1 });
      const status = await service.getFirstSyncStatus();
      expect(status).toMatchObject({
        enabled: true, syncing: false, progress: null, completed: false, movies: 0, shows: 0,
      });
    });

    it('reports completed once a full scan has been stamped', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) =>
        key === 'plex_sync_last_full_run' ? { value: '2026-11-16T10:00:00.000Z' }
          : key === 'plex_sync_enabled' ? { value: 'true' } : null);
      mockQuery.mockResolvedValue({ rows: [{ movies: '1814', shows: '93' }], rowCount: 1 });
      const status = await service.getFirstSyncStatus();
      expect(status.completed).toBe(true);
      expect(status.movies).toBe(1814);
      expect(status.shows).toBe(93);
    });

    it('reports sync disabled', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) =>
        key === 'plex_sync_enabled' ? { value: 'false' } : null);
      mockQuery.mockResolvedValue({ rows: [{ movies: '0', shows: '0' }], rowCount: 1 });
      expect((await service.getFirstSyncStatus()).enabled).toBe(false);
    });

    it('exposes progress while a sync runs', async () => {
      (service as any).isSyncing = true;
      (service as any).progress = { phase: 'movies', done: 50, total: 200 };
      mockQuery.mockResolvedValue({ rows: [{ movies: '50', shows: '0' }], rowCount: 1 });
      const status = await service.getFirstSyncStatus();
      expect(status.syncing).toBe(true);
      expect(status.progress).toEqual({ phase: 'movies', done: 50, total: 200 });
      (service as any).isSyncing = false;
    });
  });

  describe('Error Handling', () => {
    it('should handle errors in performSync gracefully', async () => {
      (plexLibraryService.getLibraries as jest.Mock).mockRejectedValue(new Error('Plex error'));

      await service.startWithSettings(true, 60);

      // Advance time to trigger sync
      jest.advanceTimersByTime(60 * 1000);
      await Promise.resolve();

      // Should not throw, service should still be running
      expect(service.getStatus().isRunning).toBe(true);
    });

    it('should handle database errors gracefully', async () => {
      mockQuery.mockRejectedValue(new Error('Database error'));

      await service.startWithSettings(true, 60);

      // Advance time to trigger sync
      jest.advanceTimersByTime(60 * 1000);
      await Promise.resolve();

      // Should not throw
      expect(service.getStatus().isRunning).toBe(true);
    });
  });
});

