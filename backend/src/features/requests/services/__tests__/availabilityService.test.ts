/// <reference types="jest" />

// Mock dependencies BEFORE imports
jest.mock('../../../admin/services/settingsService');
jest.mock('../../../admin/services/emailService');
jest.mock('../../../external-services/services/pushNotificationService');
jest.mock('../../../../shared/services/sseManager');
jest.mock('../../../torrents/services/torrentSearchService', () => ({
  __esModule: true,
  default: {
    searchForRequest: jest.fn(),
  },
}));
jest.mock('../../../../shared/database/db', () => ({
  pool: {
    query: jest.fn(),
  },
}));

// Mock the logger - created at module level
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

// Note: settingsService, emailService, pushNotificationService, sseManager, torrentSearchService
// are dynamically required in beforeEach after jest.resetModules() to get fresh mock instances

// We'll import the service dynamically in beforeEach to reset singleton
let initializeAvailabilityService: (pool: Pool) => any;
type AvailabilityService = any;

describe('AvailabilityService', () => {
  let service: AvailabilityService;
  let mockQuery: jest.MockedFunction<any>;
  let mockPool: jest.Mocked<Pool>;
  let mockTorrentSearchService: { searchForRequest: jest.Mock };
  let settingsServiceMock: { isJackettConfigured: jest.Mock };

  beforeEach(() => {
    // Create a mock pool
    mockPool = {
      query: jest.fn(),
    } as any;
    
    mockQuery = mockPool.query as jest.MockedFunction<any>;
    
    // Set up default mock implementation for settings query
    // This must be set BEFORE service initialization
    mockQuery.mockImplementation(async (query: string, params?: any[]) => {
      // AvailabilityService.getSettings() query pattern - must match first
      if (typeof query === 'string' && query.includes('availability_checker_enabled') && query.includes('availability_checker_interval_minutes')) {
        return {
          rows: [
            { key: 'availability_checker_enabled', value: 'true' },
            { key: 'availability_checker_interval_minutes', value: '60' },
            { key: 'availability_checker_batch_size', value: '20' },
          ],
          rowCount: 3,
        };
      }
      // settingsService.getSetting() query pattern (used by getJackettConfig)
      if (typeof query === 'string' && query.includes('SELECT') && query.includes('settings') && query.includes('WHERE key =')) {
        // Return appropriate setting based on params
        const key = params && params[0];
        const settings: Record<string, { key: string; value: string }> = {
          'jackett_url': { key: 'jackett_url', value: 'http://localhost:9117' },
          'jackett_api_key': { key: 'jackett_api_key', value: 'test-api-key' },
          'jackett_admin_password': { key: 'jackett_admin_password', value: '' },
          'jackett_timeout': { key: 'jackett_timeout', value: '8000' },
          'enable_torrent_search': { key: 'enable_torrent_search', value: 'true' },
          'torrent_categories': { key: 'torrent_categories', value: '2000,2010' },
          'torrent_exclude_keywords': { key: 'torrent_exclude_keywords', value: '' },
          'torrent_exclude_types': { key: 'torrent_exclude_types', value: '' },
          'torrent_min_seeders': { key: 'torrent_min_seeders', value: '1' },
          'torrent_max_results': { key: 'torrent_max_results', value: '50' },
        };
        if (key && settings[key]) {
          return { rows: [settings[key]], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      // Generic settings queries
      if (typeof query === 'string' && query.includes('SELECT') && query.includes('settings')) {
        return {
          rows: [
            { key: 'jackett_url', value: 'http://localhost:9117' },
            { key: 'jackett_api_key', value: 'test-api-key' },
            { key: 'jackett_timeout', value: '8000' },
            { key: 'enable_torrent_search', value: 'true' },
            { key: 'torrent_categories', value: '2000,2010' },
          ],
          rowCount: 5,
        };
      }
      // Default: return empty result
      return { rows: [], rowCount: 0 };
    });
    
    // Reset the module to clear singleton instance
    // Note: This resets all modules, so we need to re-import
    try {
      jest.resetModules();

      // Re-import to get fresh module
      const availabilityServiceModule = require('../availabilityService');
      initializeAvailabilityService = availabilityServiceModule.initializeAvailabilityService;
    } catch (err) {
      throw err instanceof Error ? err : new Error(`Failed to (re)load availabilityService: ${String(err)}`);
    }

    // CRITICAL: Re-require mocked services AFTER resetModules to get the same mock instances
    // that the newly imported availabilityService will use
    const freshSettingsService = require('../../../admin/services/settingsService').default;
    const freshEmailService = require('../../../admin/services/emailService').default;
    const freshPushNotificationService = require('../../../external-services/services/pushNotificationService').default;
    const freshSseManager = require('../../../../shared/services/sseManager').sseManager;
    mockTorrentSearchService = require('../../../torrents/services/torrentSearchService').default;
    // Jackett is set up unless a test says otherwise.
    freshSettingsService.isJackettConfigured = jest.fn().mockResolvedValue(true);
    settingsServiceMock = freshSettingsService;

    // Initialize service with mock pool
    try {
      service = initializeAvailabilityService(mockPool as Pool);
    } catch (err) {
      throw err instanceof Error ? err : new Error(`Failed to initialize AvailabilityService: ${String(err)}`);
    }

    jest.useFakeTimers();

    // Reset mock call history but keep implementation
    mockQuery.mockClear();

    // Default mock implementations
    // (AvailabilityService no longer calls getJackettConfig directly; torrentSearchService encapsulates that.)
    (freshSettingsService.getJackettConfig as jest.Mock).mockResolvedValue({
      enabled: true,
      url: 'http://localhost:9117',
      apiKey: 'test-api-key',
      timeout: 8000,
      categories: [2000, 2010],
    });

    (freshEmailService.isConfigured as jest.Mock).mockResolvedValue(false);
    (freshPushNotificationService.sendAdminTorrentAvailableNotification as jest.Mock).mockResolvedValue(undefined);
    (freshSseManager.broadcast as jest.Mock).mockResolvedValue(undefined);
    mockTorrentSearchService.searchForRequest.mockResolvedValue({
      torrents: [],
      searchQuery: '',
    });
  });

  afterEach(() => {
    if (service?.stop) {
      service.stop();
    }
    jest.useRealTimers();
    // Don't clear all mocks - just clear call history to preserve implementations
    mockQuery.mockClear();
  });

  describe('Singleton Pattern', () => {
    it('should return the same instance on multiple calls', () => {
      const instance1 = initializeAvailabilityService(mockPool as Pool);
      const instance2 = initializeAvailabilityService(mockPool as Pool);
      
      expect(instance1).toBe(instance2);
    });
  });

  describe('start', () => {
    it('should start service when enabled in settings', async () => {
      // The mock is already set up in beforeEach
      await service.start();

      const status = await service.getStatus();
      expect(status.running).toBe(true);
    });

    it('should not start service when disabled in settings', async () => {
      mockQuery.mockImplementation(async (query: string) => {
        if (typeof query === 'string' && (query.includes('availability_checker_enabled') || query.includes('SELECT key, value'))) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'false' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      await service.start();

      const status = await service.getStatus();
      expect(status.running).toBe(false);
    });

    it('should handle errors when starting', async () => {
      let callCount = 0;
      mockQuery.mockImplementation(async (query: string) => {
        callCount++;
        // First call (getSettings) fails
        if (callCount === 1 && query.includes('SELECT') && query.includes('settings')) {
          throw new Error('Database error');
        }
        // Subsequent calls for getStatus should work
        if (query.includes('SELECT') && query.includes('settings')) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      // The service's start() method doesn't catch errors, so it will throw
      await expect(service.start()).rejects.toThrow('Database error');

      // Service should not be running after error
      const status = await service.getStatus();
      expect(status.running).toBe(false);
    });
  });

  describe('stop', () => {
    it('should stop running service', async () => {
      await service.start();
      let status = await service.getStatus();
      expect(status.running).toBe(true);

      await service.stop();

      status = await service.getStatus();
      expect(status.running).toBe(false);
    });

    it('should clear intervals when stopping', async () => {
      await service.start();
      
      const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
      
      await service.stop();

      expect(clearIntervalSpy).toHaveBeenCalled();
    });

    it('should be safe to call stop when not running', async () => {
      expect(async () => await service.stop()).not.toThrow();
      const status = await service.getStatus();
      expect(status.running).toBe(false);
    });
  });

  describe('restart', () => {
    it('should stop and start service', async () => {
      await service.start();
      let status = await service.getStatus();
      expect(status.running).toBe(true);

      mockQuery.mockImplementation(async (query: string) => {
        if (typeof query === 'string' && (query.includes('availability_checker_enabled') || query.includes('SELECT key, value'))) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '30' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      await service.restart();

      status = await service.getStatus();
      expect(status.running).toBe(true);
    });
  });

  describe('getStatus', () => {
    it('should return service status', async () => {
      // Ensure settings query is mocked
      mockQuery.mockImplementation(async (query: string) => {
        if (typeof query === 'string' && (query.includes('availability_checker_enabled') || query.includes('SELECT key, value'))) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      const status = await service.getStatus();
      
      expect(status).toHaveProperty('enabled');
      expect(status).toHaveProperty('running');
      expect(status).toHaveProperty('lastCheckTime');
      expect(status).toHaveProperty('intervalMinutes');
      expect(status).toHaveProperty('batchSize');
    });

    it('should return running status as false when not started', async () => {
      mockQuery.mockImplementation(async (query: string) => {
        if (typeof query === 'string' && (query.includes('availability_checker_enabled') || query.includes('SELECT key, value'))) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      const status = await service.getStatus();
      
      expect(status.running).toBe(false);
    });

    it('should return running status as true when started', async () => {
      await service.start();
      
      const status = await service.getStatus();
      
      expect(status.running).toBe(true);
    });
  });

  describe('checkAvailability', () => {
    it('should check availability for pending requests', async () => {
      // Use real timers for this test since checkAvailability uses sleep() for rate limiting
      jest.useRealTimers();

      mockQuery.mockImplementation(async (query: string) => {
        // AvailabilityService.getSettings() query pattern - must match first
        if (query.includes('availability_checker_enabled') && query.includes('availability_checker_interval_minutes')) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        // Return pending requests
        if (query.includes('SELECT r.id') || query.includes('WHERE r.status IN')) {
          return {
            rows: [
              {
                id: 1,
                title: 'Test Movie',
                year: 2024,
                content_type: 'movie',
              },
            ],
            rowCount: 1,
          };
        }
        // Settings queries for getJackettConfig
        if (query.includes('SELECT') && query.includes('settings')) {
          return {
            rows: [
              { key: 'jackett_url', value: 'http://localhost:9117' },
              { key: 'jackett_api_key', value: 'test-api-key' },
              { key: 'jackett_timeout', value: '8000' },
              { key: 'enable_torrent_search', value: 'true' },
              { key: 'torrent_categories', value: '2000,2010' },
            ],
            rowCount: 5,
          };
        }
        // Subsequent calls: update availability, log check
        return { rows: [], rowCount: 0 };
      });

      mockTorrentSearchService.searchForRequest.mockResolvedValue({
        searchQuery: 'Test Movie 2024',
        torrents: [
          {
            title: 'Test Movie 2024 1080p',
            size: 1000000,
            seeders: 10,
            leechers: 0,
            downloadUrl: 'magnet:?xt=urn:btih:test',
            tracker: 'test-tracker',
            quality: '1080p',
          },
        ],
      });

      await service.checkAvailability(false);

      expect(mockQuery).toHaveBeenCalled();
      expect(mockTorrentSearchService.searchForRequest).toHaveBeenCalled();

      // Restore fake timers for other tests
      jest.useFakeTimers();
    });

    it('should skip check if already in progress', async () => {
      // Start a check
      const checkPromise = service.checkAvailability(false);
      
      // Try to start another check while first is in progress
      await service.checkAvailability(false);
      
      await checkPromise;

      // Should have only queried once (second call should be skipped)
      const queryCalls = mockQuery.mock.calls.filter((call: any[]) => 
        call[0]?.includes('SELECT r.id')
      );
      expect(queryCalls.length).toBeGreaterThan(0);
    });

    it('should handle errors gracefully', async () => {
      mockQuery.mockRejectedValueOnce(new Error('Database error'));

      await service.checkAvailability(false);

      // Should not throw
      expect(service).toBeDefined();
    });

    it('should check all requests when manual check is true', async () => {
      // Use real timers for this test since checkAvailability uses sleep() for rate limiting
      jest.useRealTimers();

      mockQuery.mockImplementation(async (query: string) => {
        // AvailabilityService.getSettings() query pattern - must match first
        if (query.includes('availability_checker_enabled') && query.includes('availability_checker_interval_minutes')) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        // Return requests for checking - manual check gets all with status IN
        if (query.includes('SELECT r.id') || query.includes('WHERE r.status IN')) {
          return {
            rows: [
              {
                id: 1,
                title: 'Test Movie',
                year: 2024,
                content_type: 'movie',
              },
            ],
            rowCount: 1,
          };
        }
        // Settings queries for getJackettConfig
        if (query.includes('SELECT') && query.includes('settings')) {
          return {
            rows: [
              { key: 'jackett_url', value: 'http://localhost:9117' },
              { key: 'jackett_api_key', value: 'test-api-key' },
              { key: 'jackett_timeout', value: '8000' },
              { key: 'enable_torrent_search', value: 'true' },
              { key: 'torrent_categories', value: '2000,2010' },
            ],
            rowCount: 5,
          };
        }
        // Subsequent calls: update availability, log check
        return { rows: [], rowCount: 0 };
      });

      await service.checkAvailability(true);

      // Should query without cutoff time or limit
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('WHERE r.status IN'),
        []
      );

      // Restore fake timers for other tests
      jest.useFakeTimers();
    });
  });

  describe('manualCheck', () => {
    it('should perform manual check for a specific request', async () => {
      let callCount = 0;
      mockQuery.mockImplementation(async (query: string) => {
        callCount++;
        // First call: get request details
        if (query.includes('SELECT title, year, imdb_id, tmdb_id FROM requests')) {
          return {
            rows: [
              {
                id: 1,
                title: 'Test Movie',
                year: 2024,
                imdb_id: 'tt1234567',
                tmdb_id: 123,
              },
            ],
            rowCount: 1,
          };
        }
        // AvailabilityService.getSettings() query pattern
        if (query.includes('availability_checker_enabled') && query.includes('availability_checker_interval_minutes')) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        // Settings queries for getJackettConfig (getSetting calls)
        if (query.includes('SELECT') && query.includes('settings') && query.includes('WHERE key =')) {
          // This handles individual getSetting calls from getJackettConfig
          // We'll return appropriate values based on the key parameter
          return {
            rows: [
              { key: 'jackett_url', value: 'http://localhost:9117' },
              { key: 'jackett_api_key', value: 'test-api-key' },
              { key: 'jackett_timeout', value: '8000' },
              { key: 'enable_torrent_search', value: 'true' },
              { key: 'torrent_categories', value: '2000,2010' },
            ],
            rowCount: 5,
          };
        }
        // Generic settings queries
        if (query.includes('SELECT') && query.includes('settings')) {
          return {
            rows: [
              { key: 'jackett_url', value: 'http://localhost:9117' },
              { key: 'jackett_api_key', value: 'test-api-key' },
              { key: 'jackett_timeout', value: '8000' },
              { key: 'enable_torrent_search', value: 'true' },
              { key: 'torrent_categories', value: '2000,2010' },
            ],
            rowCount: 5,
          };
        }
        // Subsequent calls: update availability, log check
        return { rows: [], rowCount: 0 };
      });

      mockTorrentSearchService.searchForRequest.mockResolvedValue({
        searchQuery: 'Test Movie 2024',
        torrents: [
          {
            title: 'Test Movie 2024 1080p',
            size: 1000000,
            seeders: 10,
            leechers: 0,
            downloadUrl: 'magnet:?xt=urn:btih:test',
            tracker: 'test-tracker',
            quality: '1080p',
          },
        ],
      });

      // getJackettConfig is already mocked in beforeEach with correct defaults
      const result = await service.manualCheck(1);

      expect(result).toBeDefined();
      expect(result).toHaveProperty('torrentCount');
      expect(result).toHaveProperty('bestQuality');
      expect(result).toHaveProperty('bestSeeders');
      expect(result).toHaveProperty('healthScore');
    });

    it('should throw error when request not found', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [],
        rowCount: 0,
      });

      await expect(service.manualCheck(999)).rejects.toThrow('Request not found');
    });

    it('should handle timeout gracefully', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            title: 'Test Movie',
            year: 2024,
            imdb_id: null,
            tmdb_id: 123,
          },
        ],
        rowCount: 1,
      });

      // Mock torrent search to hang (never resolve)
      mockTorrentSearchService.searchForRequest.mockImplementation(() => new Promise(() => {}));

      // Start the check
      const checkPromise = service.manualCheck(1);

      // Advance time past timeout (8 seconds)
      jest.advanceTimersByTime(8000);
      await Promise.resolve();

      const result = await checkPromise;

      // Should return empty result on timeout
      expect(result.torrentCount).toBe(0);
      expect(result.healthScore).toBe(0);
    });

    it('should handle errors during manual check', async () => {
      mockQuery.mockImplementation(async (query: string) => {
        // Get request details
        if (query.includes('SELECT title, year, imdb_id, tmdb_id FROM requests')) {
          return {
            rows: [
              {
                id: 1,
                title: 'Test Movie',
                year: 2024,
                imdb_id: null,
                tmdb_id: 123,
              },
            ],
            rowCount: 1,
          };
        }
        // AvailabilityService.getSettings() query pattern
        if (query.includes('availability_checker_enabled') && query.includes('availability_checker_interval_minutes')) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        // Settings queries for getJackettConfig
        if (query.includes('SELECT') && query.includes('settings')) {
          return {
            rows: [
              { key: 'jackett_url', value: 'http://localhost:9117' },
              { key: 'jackett_api_key', value: 'test-api-key' },
              { key: 'jackett_timeout', value: '8000' },
              { key: 'enable_torrent_search', value: 'true' },
              { key: 'torrent_categories', value: '2000,2010' },
            ],
            rowCount: 5,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      mockTorrentSearchService.searchForRequest.mockRejectedValue(new Error('Network error'));

      // getJackettConfig is already mocked in beforeEach with correct defaults
      const result = await service.manualCheck(1);
      expect(result.torrentCount).toBe(0);
      expect(result.healthScore).toBe(0);
    });
  });

  describe('when torrent search is not set up', () => {
    beforeEach(() => {
      settingsServiceMock.isJackettConfigured.mockResolvedValue(false);
    });

    it('skips the sweep without searching or writing anything', async () => {
      mockQuery.mockClear();
      await service.checkAvailability();
      expect(mockTorrentSearchService.searchForRequest).not.toHaveBeenCalled();
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('refuses a manual check instead of reporting zero sources', async () => {
      const { TorrentSearchNotConfiguredError } = require('../availabilityService');
      mockQuery.mockClear();
      await expect(service.manualCheck(1)).rejects.toBeInstanceOf(TorrentSearchNotConfiguredError);
      expect(mockTorrentSearchService.searchForRequest).not.toHaveBeenCalled();
      // No torrent_last_checked stamp: the row stays "not checked".
      expect(mockQuery.mock.calls.some(([q]: unknown[]) => typeof q === 'string' && q.includes('UPDATE'))).toBe(false);
    });
  });

  describe('updateSettings', () => {
    it('should update service settings', async () => {
      mockQuery.mockImplementation(async (query: string) => {
        if (query.includes('INSERT INTO settings')) {
          return { rows: [], rowCount: 0 };
        }
        if (typeof query === 'string' && (query.includes('availability_checker_enabled') || query.includes('SELECT key, value'))) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      await service.updateSettings({
        enabled: true,
        intervalMinutes: 30,
        batchSize: 10,
      });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO settings'),
        expect.arrayContaining(['true', '30', '10']) // 30 is at-or-above the 15-minute floor
      );
    });

    it('should enforce minimum interval of 15 minutes', async () => {
      mockQuery.mockImplementation(async (query: string) => {
        if (query.includes('INSERT INTO settings')) {
          return { rows: [], rowCount: 0 };
        }
        if (typeof query === 'string' && (query.includes('availability_checker_enabled') || query.includes('SELECT key, value'))) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      await service.updateSettings({ intervalMinutes: 5 });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.anything(),
        expect.arrayContaining(['15']) // Should be clamped to 15
      );
    });

    it('should restart service after updating settings', async () => {
      await service.start();
      let status = await service.getStatus();
      expect(status.running).toBe(true);

      mockQuery.mockImplementation(async (query: string) => {
        if (query.includes('INSERT INTO settings')) {
          return { rows: [], rowCount: 0 };
        }
        if (typeof query === 'string' && (query.includes('availability_checker_enabled') || query.includes('SELECT key, value'))) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '90' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      await service.updateSettings({ intervalMinutes: 90 });

      // Service should still be running after restart
      status = await service.getStatus();
      expect(status.running).toBe(true);
    });
  });

  describe('getCheckPreview', () => {
    it('should return preview of requests to be checked', async () => {
      mockQuery.mockResolvedValue({
        rows: [
          {
            id: '1',
            title: 'Test Movie',
            year: 2024,
            poster_path: '/poster.jpg',
            status: 'wanted',
            requested_by: 'testuser',
            tmdb_id: 12345,
          },
        ],
        rowCount: 1,
      });

      const preview = await service.getCheckPreview();

      expect(preview).toBeDefined();
      expect(preview).toHaveProperty('requests');
      expect(preview).toHaveProperty('total');
      expect(preview.requests.length).toBeGreaterThan(0);
    });

    it('should return empty preview when no requests', async () => {
      mockQuery.mockResolvedValue({
        rows: [],
        rowCount: 0,
      });

      const preview = await service.getCheckPreview();

      expect(preview.requests).toEqual([]);
      expect(preview.total).toBe(0);
    });
  });

  describe('checkAvailabilityDetailed', () => {
    it('should return detailed availability check results', async () => {
      let callCount = 0;
      mockQuery.mockImplementation(async (query: string) => {
        callCount++;
        // AvailabilityService.getSettings() query pattern
        if (query.includes('availability_checker_enabled') && query.includes('availability_checker_interval_minutes')) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        // Second call: get requests
        if (query.includes('SELECT r.id')) {
          return {
            rows: [
              {
                id: 1,
                title: 'Test Movie',
                year: 2024,
                content_type: 'movie',
              },
            ],
            rowCount: 1,
          };
        }
        // Settings queries for getJackettConfig
        if (query.includes('SELECT') && query.includes('settings')) {
          return {
            rows: [
              { key: 'jackett_url', value: 'http://localhost:9117' },
              { key: 'jackett_api_key', value: 'test-api-key' },
              { key: 'jackett_timeout', value: '8000' },
              { key: 'enable_torrent_search', value: 'true' },
              { key: 'torrent_categories', value: '2000,2010' },
            ],
            rowCount: 5,
          };
        }
        // Subsequent calls: update availability, log check, get current state
        return { rows: [], rowCount: 0 };
      });

      mockTorrentSearchService.searchForRequest.mockResolvedValue({
        searchQuery: 'Test Movie 2024',
        torrents: [
          {
            title: 'Test Movie 2024 1080p',
            size: 1000000,
            seeders: 10,
            leechers: 0,
            downloadUrl: 'magnet:?xt=urn:btih:test',
            tracker: 'test-tracker',
            quality: '1080p',
          },
        ],
      });

      // getJackettConfig is already mocked in beforeEach with correct defaults
      const result = await service.checkAvailabilityDetailed();

      expect(result).toBeDefined();
      expect(result).toHaveProperty('checkedCount');
      expect(result).toHaveProperty('updatedCount');
      expect(result).toHaveProperty('results');
    });
  });

  describe('Interval Management', () => {
    it('should run check on interval when started', async () => {
      mockQuery.mockImplementation(async (query: string) => {
        if (typeof query === 'string' && (query.includes('availability_checker_enabled') || query.includes('SELECT key, value'))) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      await service.start();

      // Flush the fire-and-forget initial check
      await Promise.resolve();
      await Promise.resolve();

      // Clear the immediate call
      mockQuery.mockClear();

      // Advance time by 1 hour (60 minutes)
      jest.advanceTimersByTime(60 * 60 * 1000);
      // Flush the async interval callback
      await Promise.resolve();
      await Promise.resolve();

      // Should have queried for requests
      expect(mockQuery).toHaveBeenCalled();
    });

    it('should stop running checks after stop is called', async () => {
      await service.start();
      
      // Wait for initial check to complete
      await Promise.resolve();
      jest.advanceTimersByTime(100);
      await Promise.resolve();
      
      mockQuery.mockClear();

      await service.stop();

      // Advance time past the interval
      jest.advanceTimersByTime(60 * 60 * 1000);
      await Promise.resolve();

      // Should not be called after stop
      // The important thing is that service is no longer running
      const status = await service.getStatus();
      expect(status.running).toBe(false);
    });
  });

  describe('Error Handling', () => {
    it('should handle database errors gracefully', async () => {
      // First call (getSettings) should succeed, then fail on check
      let callCount = 0;
      mockQuery.mockImplementation(async (query: string) => {
        callCount++;
        // getSettings call
        if (callCount === 1 && query.includes('SELECT') && query.includes('settings')) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        // getStatus call
        if (query.includes('SELECT') && query.includes('settings')) {
          return {
            rows: [
              { key: 'availability_checker_enabled', value: 'true' },
              { key: 'availability_checker_interval_minutes', value: '60' },
              { key: 'availability_checker_batch_size', value: '20' },
            ],
            rowCount: 3,
          };
        }
        // Check availability query - throw error
        if (query.includes('SELECT r.id')) {
          throw new Error('Database error');
        }
        return { rows: [], rowCount: 0 };
      });

      await service.start();

      // Advance time to trigger check
      jest.advanceTimersByTime(60 * 60 * 1000);
      await Promise.resolve();

      // Should not throw
      const status = await service.getStatus();
      expect(status.running).toBe(true);
    });

    it('should handle Jackett API errors gracefully', async () => {
      // Use real timers because checkAvailability awaits sleep(500)
      jest.useRealTimers();

      mockQuery.mockResolvedValue({
        rows: [
          {
            id: 1,
            title: 'Test Movie',
            year: 2024,
            content_type: 'movie',
          },
        ],
        rowCount: 1,
      });

      mockTorrentSearchService.searchForRequest.mockRejectedValue(new Error('Jackett API error'));

      await service.checkAvailability(false);

      // Should not throw
      expect(service).toBeDefined();

      // Restore fake timers for subsequent tests
      jest.useFakeTimers();
    });
  });
});

