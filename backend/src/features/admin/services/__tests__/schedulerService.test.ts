/// <reference types="jest" />

import { SchedulerService } from '../schedulerService';
import settingsService from '../settingsService';
import emailService from '../emailService';
import { getPlexAvailabilityService } from '../../../plex/services/plexAvailabilityService';
import { createAvailabilityCheckService } from '../../../requests/services/availabilityCheckService';
import { syncTransferProgress, hasActiveTransfers } from '../../../external-services/routes/putio';
import { pool } from '../../../../shared/database/db';

// Mock dependencies
jest.mock('../settingsService');
jest.mock('../emailService');
jest.mock('../../../plex/services/plexAvailabilityService');
jest.mock('../../../requests/services/availabilityCheckService');
jest.mock('../../../external-services/routes/putio');
jest.mock('../../../../shared/database/db', () => ({
  pool: {
    query: jest.fn(),
  },
}));

// Mock the logger
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  })),
}));

// Mock NAS storage service
jest.mock('../nasStorageService', () => ({
  default: {
    isEnabled: jest.fn().mockResolvedValue(false),
    getLastSnapshotTime: jest.fn(),
    getCheckIntervalHours: jest.fn(),
    takeSnapshot: jest.fn(),
    cleanupOldSnapshots: jest.fn(),
  },
}));

/**
 * `checkAndUpdateStatuses` is deliberately fire-and-forget (the scheduler must
 * not block on a tick), so assertions about work it performs have to let the
 * promise chain advance first. A single `await Promise.resolve()` only drains
 * one microtask, which made these tests depend on exactly how many `await`s
 * preceded the step under test — they broke when a cheap SQL refresh was added
 * ahead of the availability check. Draining a fixed number of ticks keeps the
 * assertions about *what runs* rather than *in which microtask*.
 */
const flushMicrotasks = async (ticks = 10): Promise<void> => {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
  }
};

describe('SchedulerService', () => {
  let scheduler: SchedulerService;
  let mockQuery: jest.MockedFunction<any>;

  beforeEach(() => {
    // Clear the singleton instance
    (SchedulerService as any).instance = undefined;
    scheduler = SchedulerService.getInstance();
    
    mockQuery = pool.query as jest.MockedFunction<any>;
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    
    jest.clearAllMocks();
    jest.useFakeTimers();
    
    // Reset all mocks
    (settingsService.getSetting as jest.Mock).mockResolvedValue({ value: 'true' });
    (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
      if (key === 'plex_auto_detection') {
        return { value: 'true' };
      }
      if (key === 'plex_detection_interval_minutes') {
        return { value: '60' };
      }
      if (key === 'auto_archive_after_hours') {
        return { value: '24' };
      }
      return null;
    });
    
    (emailService.isConfigured as jest.Mock).mockResolvedValue(false);
    (emailService.processPendingEmails as jest.Mock).mockResolvedValue(undefined);
    (emailService.cleanupOldEmails as jest.Mock).mockResolvedValue(undefined);
    
    (getPlexAvailabilityService as jest.Mock).mockReturnValue({
      checkAllAvailability: jest.fn().mockResolvedValue(undefined),
    });
    
    (createAvailabilityCheckService as jest.Mock).mockReturnValue({
      checkAndUpdateAllRequestsForStatuses: jest.fn().mockResolvedValue(undefined),
    });
    
    (hasActiveTransfers as jest.Mock).mockResolvedValue(false);
    (syncTransferProgress as jest.Mock).mockResolvedValue({ activeCount: 0 });
  });

  afterEach(() => {
    // Stop scheduler and clear intervals
    scheduler.stop();
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  describe('Singleton Pattern', () => {
    it('should return the same instance on multiple calls', () => {
      const instance1 = SchedulerService.getInstance();
      const instance2 = SchedulerService.getInstance();
      
      expect(instance1).toBe(instance2);
    });
  });

  describe('start', () => {
    it('should start scheduler when enabled in settings', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'plex_auto_detection') {
          return { value: 'true' };
        }
        if (key === 'plex_detection_interval_minutes') {
          return { value: '60' };
        }
        return null;
      });

      await scheduler.start();

      expect(scheduler.getStatus().isRunning).toBe(true);
    });

    it('should not start scheduler when disabled in settings', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'plex_auto_detection') {
          return { value: 'false' };
        }
        return null;
      });

      await scheduler.start();

      expect(scheduler.getStatus().isRunning).toBe(false);
    });

    it('should not start scheduler if already running', async () => {
      await scheduler.startWithSettings(true, 60);
      expect(scheduler.getStatus().isRunning).toBe(true);

      await scheduler.start();

      expect(scheduler.getStatus().isRunning).toBe(true);
    });

    it('should handle errors when starting', async () => {
      (settingsService.getSetting as jest.Mock).mockRejectedValue(new Error('Database error'));

      await scheduler.start();

      // Should not throw, but scheduler should not be running
      expect(scheduler.getStatus().isRunning).toBe(false);
    });
  });

  describe('startWithSettings', () => {
    it('should start scheduler with explicit settings', async () => {
      await scheduler.startWithSettings(true, 60);

      expect(scheduler.getStatus().isRunning).toBe(true);
    });

    it('should not start scheduler when enabled is false', async () => {
      await scheduler.startWithSettings(false, 60);

      expect(scheduler.getStatus().isRunning).toBe(false);
    });

    it('should not start scheduler if already running', async () => {
      await scheduler.startWithSettings(true, 60);
      expect(scheduler.getStatus().isRunning).toBe(true);

      await scheduler.startWithSettings(true, 30);

      expect(scheduler.getStatus().isRunning).toBe(true);
    });

    it('should run check immediately on start', async () => {
      const plexService = getPlexAvailabilityService();
      const checkSpy = jest.spyOn(plexService as any, 'checkAllAvailability');
      checkSpy.mockResolvedValue(undefined);

      await scheduler.startWithSettings(true, 60);
      await flushMicrotasks();

      // Should be called immediately
      expect(checkSpy).toHaveBeenCalled();
    });

    it('should handle errors when starting with settings', async () => {
      // Mock the Plex availability service to throw an error
      const plexService = getPlexAvailabilityService();
      (plexService?.checkAllAvailability as jest.Mock).mockRejectedValue(new Error('Check error'));

      await scheduler.startWithSettings(true, 60);

      // Should not throw, but scheduler should still be running
      expect(scheduler.getStatus().isRunning).toBe(true);
    });
  });

  describe('stop', () => {
    it('should stop running scheduler', async () => {
      await scheduler.startWithSettings(true, 60);
      expect(scheduler.getStatus().isRunning).toBe(true);

      scheduler.stop();

      expect(scheduler.getStatus().isRunning).toBe(false);
    });

    it('should clear intervals when stopping', async () => {
      await scheduler.startWithSettings(true, 60);
      
      const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
      
      scheduler.stop();

      expect(clearIntervalSpy).toHaveBeenCalled();
    });

    it('should be safe to call stop when not running', () => {
      expect(() => scheduler.stop()).not.toThrow();
      expect(scheduler.getStatus().isRunning).toBe(false);
    });
  });

  describe('restart', () => {
    it('should stop and start scheduler', async () => {
      await scheduler.startWithSettings(true, 60);
      expect(scheduler.getStatus().isRunning).toBe(true);

      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'plex_auto_detection') {
          return { value: 'true' };
        }
        if (key === 'plex_detection_interval_minutes') {
          return { value: '30' };
        }
        return null;
      });

      await scheduler.restart();

      expect(scheduler.getStatus().isRunning).toBe(true);
    });

    it('should not restart if scheduler is disabled', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'plex_auto_detection') {
          return { value: 'false' };
        }
        return null;
      });

      await scheduler.restart();

      expect(scheduler.getStatus().isRunning).toBe(false);
    });
  });

  describe('getStatus', () => {
    it('should return running status as false when not started', () => {
      const status = scheduler.getStatus();
      
      expect(status.isRunning).toBe(false);
    });

    it('should return running status as true when started', async () => {
      await scheduler.startWithSettings(true, 60);
      
      const status = scheduler.getStatus();
      
      expect(status.isRunning).toBe(true);
    });
  });

  describe('applySettings', () => {
    it('starts the scheduler when it was stopped', async () => {
      await scheduler.applySettings(true, 30);
      const status = scheduler.getStatus();
      expect(status.isRunning).toBe(true);
      expect(status.runningIntervalMinutes).toBe(30);
      expect(status.nextRunAt).not.toBeNull();
    });

    it('stops the scheduler when switched off', async () => {
      await scheduler.startWithSettings(true, 60);
      await scheduler.applySettings(false, 60);
      const status = scheduler.getStatus();
      expect(status.isRunning).toBe(false);
      expect(status.runningIntervalMinutes).toBeNull();
      expect(status.nextRunAt).toBeNull();
    });

    it('re-arms on a new interval without running a check straight away', async () => {
      await scheduler.startWithSettings(true, 60);
      await flushMicrotasks();
      const checkSpy = jest.spyOn(scheduler as any, 'checkAndUpdateStatuses');

      await scheduler.applySettings(true, 1);
      expect(checkSpy).not.toHaveBeenCalled();
      expect(scheduler.getStatus().runningIntervalMinutes).toBe(1);

      jest.advanceTimersByTime(60 * 1000);
      expect(checkSpy).toHaveBeenCalledTimes(1);
    });

    it('does nothing when the interval is unchanged', async () => {
      await scheduler.startWithSettings(true, 60);
      const before = scheduler.getStatus().nextRunAt;
      jest.advanceTimersByTime(1000);
      await scheduler.applySettings(true, 60);
      expect(scheduler.getStatus().nextRunAt).toBe(before);
    });

    it('applyStoredSettings follows the saved switch', async () => {
      await scheduler.applyStoredSettings();
      expect(scheduler.getStatus().isRunning).toBe(true);

      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) =>
        key === 'plex_auto_detection' ? { value: 'false' } : { value: '60' }
      );
      await scheduler.applyStoredSettings();
      expect(scheduler.getStatus().isRunning).toBe(false);
    });

    it('records when the last check finished', async () => {
      await scheduler.startWithSettings(true, 60);
      await flushMicrotasks(50);
      expect(scheduler.getStatus().lastRunAt).not.toBeNull();
    });
  });

  describe('triggerManualCheck', () => {
    it('should trigger status check manually', async () => {
      const plexService = getPlexAvailabilityService();
      const checkSpy = jest.spyOn(plexService as any, 'checkAllAvailability');
      checkSpy.mockResolvedValue(undefined);

      await scheduler.triggerManualCheck();

      expect(checkSpy).toHaveBeenCalled();
    });

    it('should handle errors during manual check', async () => {
      const plexService = getPlexAvailabilityService();
      (plexService?.checkAllAvailability as jest.Mock).mockRejectedValue(new Error('Check error'));

      // triggerManualCheck should not throw, it handles errors internally
      await scheduler.triggerManualCheck();

      // Should have attempted to check
      expect(plexService?.checkAllAvailability).toHaveBeenCalled();
    });
  });

  describe('Interval Management', () => {
    it('should run check on interval', async () => {
      const plexService = getPlexAvailabilityService();
      const checkSpy = jest.spyOn(plexService as any, 'checkAllAvailability');
      checkSpy.mockResolvedValue(undefined);

      await scheduler.startWithSettings(true, 1); // 1 minute interval
      await flushMicrotasks();

      // Clear the immediate call
      checkSpy.mockClear();

      // Advance time by 1 minute
      jest.advanceTimersByTime(60 * 1000);
      await flushMicrotasks();

      expect(checkSpy).toHaveBeenCalled();
    });

    it('should stop running checks after stop is called', async () => {
      const checkSpy = jest.spyOn(scheduler as any, 'checkAndUpdateStatuses');
      checkSpy.mockResolvedValue(undefined);

      await scheduler.startWithSettings(true, 1);
      checkSpy.mockClear();

      scheduler.stop();

      // Advance time
      jest.advanceTimersByTime(60 * 1000);

      // Should not be called after stop
      expect(checkSpy).not.toHaveBeenCalled();
    });
  });

  describe('Transfer Progress Syncing', () => {
    it('should start transfer progress check on scheduler start', async () => {
      // The check should be called immediately on start
      const hasActiveSpy = hasActiveTransfers as jest.Mock;
      hasActiveSpy.mockResolvedValue(false);

      await scheduler.startWithSettings(true, 60);

      // Should check for active transfers
      expect(hasActiveSpy).toHaveBeenCalled();
    });

    it('should start syncing when active transfers are detected', async () => {
      (hasActiveTransfers as jest.Mock).mockResolvedValue(true);
      const syncSpy = jest.spyOn(scheduler as any, 'startTransferProgressSyncing');
      syncSpy.mockImplementation(() => {});

      await scheduler.startWithSettings(true, 60);

      // Wait for the check to run (30 seconds)
      jest.advanceTimersByTime(30000);
      
      // Process pending promises
      await Promise.resolve();

      expect(syncSpy).toHaveBeenCalled();
    });

    it('should stop syncing when no active transfers', async () => {
      (hasActiveTransfers as jest.Mock).mockResolvedValue(false);
      const stopSyncSpy = jest.spyOn(scheduler as any, 'stopTransferProgressSyncing');
      stopSyncSpy.mockImplementation(() => {});

      await scheduler.startWithSettings(true, 60);

      // Wait for the check to run (30 seconds)
      jest.advanceTimersByTime(30000);
      
      // Process pending promises
      await Promise.resolve();

      // Should not start syncing if no active transfers
      expect(stopSyncSpy).not.toHaveBeenCalled();
    });

    it('should sync transfer progress every 5 seconds when active', async () => {
      (hasActiveTransfers as jest.Mock).mockResolvedValue(true);
      (syncTransferProgress as jest.Mock).mockResolvedValue({ activeCount: 1 });

      await scheduler.startWithSettings(true, 60);

      // Wait for active transfer detection (30 seconds)
      jest.advanceTimersByTime(30000);
      await Promise.resolve();

      // Clear previous calls
      (syncTransferProgress as jest.Mock).mockClear();

      // Advance 5 seconds
      jest.advanceTimersByTime(5000);
      await Promise.resolve();

      expect(syncTransferProgress).toHaveBeenCalled();
    });
  });

  describe('Error Handling', () => {
    it('should handle errors in checkAndUpdateStatuses gracefully', async () => {
      const plexService = getPlexAvailabilityService();
      (plexService?.checkAllAvailability as jest.Mock).mockRejectedValue(new Error('Plex error'));

      await scheduler.startWithSettings(true, 60);

      // Advance time to trigger check
      jest.advanceTimersByTime(60 * 1000);
      await Promise.resolve();

      // Should not throw, scheduler should still be running
      expect(scheduler.getStatus().isRunning).toBe(true);
    });

    it('should handle database errors gracefully', async () => {
      mockQuery.mockRejectedValue(new Error('Database error'));

      await scheduler.startWithSettings(true, 60);

      // Advance time to trigger check
      jest.advanceTimersByTime(60 * 1000);
      await Promise.resolve();

      // Should not throw
      expect(scheduler.getStatus().isRunning).toBe(true);
    });
  });
});

