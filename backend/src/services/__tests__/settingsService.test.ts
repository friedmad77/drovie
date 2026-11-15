import settingsService from '../../features/admin/services/settingsService';
import { pool } from '../../shared/database/db';

// Mock the logger
jest.mock('../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn()
  }))
}));

describe('SettingsService', () => {
  let mockQuery: jest.MockedFunction<any>;

  beforeEach(() => {
    mockQuery = pool.query as jest.MockedFunction<any>;
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    jest.clearAllMocks();
  });

  describe('getAllSettings', () => {
    test('should fetch all settings successfully', async () => {
      const mockSettings = [
        {
          id: 1,
          key: 'test_key',
          value: 'test_value',
          description: 'Test setting',
          category: 'test',
          is_sensitive: false,
          created_at: new Date(),
          updated_at: new Date()
        }
      ];

      mockQuery.mockResolvedValue({ rows: mockSettings, rowCount: 1 });

      const result = await settingsService.getAllSettings();

      expect(result).toEqual(mockSettings);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('SELECT id, key, value, description, category, is_sensitive, created_at, updated_at')
      );
    });

    test('should handle database errors', async () => {
      const dbError = new Error('Database connection failed');
      mockQuery.mockRejectedValue(dbError);

      await expect(settingsService.getAllSettings()).rejects.toThrow('Failed to fetch settings');
      // Logger errors are handled internally
    });
  });

  describe('getSetting', () => {
    test('should fetch a specific setting by key', async () => {
      const mockSetting = {
        id: 1,
        key: 'test_key',
        value: 'test_value',
        description: 'Test setting',
        category: 'test',
        is_sensitive: false,
        created_at: new Date(),
        updated_at: new Date()
      };

      mockQuery.mockResolvedValue({ rows: [mockSetting], rowCount: 1 });

      const result = await settingsService.getSetting('test_key');

      expect(result).toEqual(mockSetting);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('WHERE key = $1'),
        ['test_key']
      );
    });

    test('should return null when setting not found', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });

      const result = await settingsService.getSetting('nonexistent_key');

      expect(result).toBeNull();
    });
  });

  describe('updateSetting', () => {
    test('should update a setting successfully', async () => {
      const updatedSetting = {
        id: 1,
        key: 'test_key',
        value: 'updated_value',
        description: 'Test setting',
        category: 'test',
        is_sensitive: false,
        created_at: new Date(),
        updated_at: new Date()
      };

      mockQuery.mockResolvedValue({ rows: [updatedSetting], rowCount: 1 });

      const result = await settingsService.updateSetting('test_key', 'updated_value');

      expect(result).toEqual(updatedSetting);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE settings'),
        ['updated_value', 'test_key']
      );
    });

    test('should throw error when setting not found', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });

      await expect(settingsService.updateSetting('nonexistent_key', 'value')).rejects.toThrow('Setting not found: nonexistent_key');
    });
  });

  describe('isFeatureEnabled', () => {
    test('should return true when feature is enabled', async () => {
      mockQuery.mockResolvedValue({ rows: [{ value: 'true' }], rowCount: 1 });

      const result = await settingsService.isFeatureEnabled('test_feature');

      expect(result).toBe(true);
    });

    test('should return false when feature is disabled', async () => {
      mockQuery.mockResolvedValue({ rows: [{ value: 'false' }], rowCount: 1 });

      const result = await settingsService.isFeatureEnabled('test_feature');

      expect(result).toBe(false);
    });

    test('should return false on error', async () => {
      mockQuery.mockRejectedValue(new Error('Database error'));

      const result = await settingsService.isFeatureEnabled('test_feature');

      expect(result).toBe(false);
    });
  });

  describe('getApiKey', () => {
    test('should return API key value', async () => {
      mockQuery.mockResolvedValue({ rows: [{ value: 'secret_key' }], rowCount: 1 });

      const result = await settingsService.getApiKey('api_key');

      expect(result).toBe('secret_key');
    });

    test('should return null when API key not found', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });

      const result = await settingsService.getApiKey('nonexistent_key');

      expect(result).toBeNull();
    });
  });

  describe('getJackettConfig', () => {
    test('should return Jackett configuration', async () => {
      // Mock multiple getSetting calls
      const mockValues = [
        'http://localhost:9117',
        'api_key_123',
        'admin_pass',
        '15000',
        'true',
        '2000,5000',
        'cam,ts',
        'adult',
        '5',
        '100'
      ];

      let callCount = 0;
      mockQuery.mockImplementation(() => {
        const value = mockValues[callCount++] || null;
        return Promise.resolve({ rows: value ? [{ value }] : [], rowCount: value ? 1 : 0 });
      });

      const result = await settingsService.getJackettConfig();

      expect(result.url).toBe('http://localhost:9117');
      expect(result.apiKey).toBe('api_key_123');
      expect(result.enabled).toBe(true);
      expect(result.categories).toEqual(['2000', '5000']);
    });

    test('should return default configuration on error', async () => {
      mockQuery.mockRejectedValue(new Error('Database error'));

      const result = await settingsService.getJackettConfig();

      expect(result.url).toBeNull();
      expect(result.enabled).toBe(false);
      expect(result.categories).toEqual(['2000']);
    });
  });

  describe('getArrConfig', () => {
    const byKey = (values: Record<string, string>) => (_sql: string, params: string[]) => {
      const value = values[params[0]];
      return Promise.resolve({ rows: value !== undefined ? [{ key: params[0], value }] : [], rowCount: value !== undefined ? 1 : 0 });
    };

    test('reads the saved Radarr settings', async () => {
      mockQuery.mockImplementation(byKey({
        radarr_url: ' http://radarr:7878 ',
        radarr_api_key: 'key',
        radarr_quality_profile_id: '4',
        radarr_root_folder: '/movies',
        radarr_tags: '2, 5,x',
        radarr_minimum_availability: 'inCinemas',
      }));

      await expect(settingsService.getArrConfig('radarr')).resolves.toEqual({
        url: 'http://radarr:7878',
        apiKey: 'key',
        qualityProfileId: 4,
        rootFolder: '/movies',
        tags: [2, 5],
        minimumAvailability: 'inCinemas',
        seriesType: 'standard',
        seasonFolder: true,
        anime: { enabled: false, qualityProfileId: null, rootFolder: null },
      });
    });

    test('reads Sonarr\'s anime settings, empty meaning "same as other shows"', async () => {
      mockQuery.mockImplementation(byKey({ sonarr_anime_quality_profile_id: '8', sonarr_anime_root_folder: '' }));
      await expect(settingsService.getArrConfig('sonarr')).resolves.toMatchObject({
        anime: { enabled: true, qualityProfileId: 8, rootFolder: null },
      });
      mockQuery.mockImplementation(byKey({ sonarr_anime_enabled: 'false' }));
      expect((await settingsService.getArrConfig('sonarr')).anime.enabled).toBe(false);
    });

    test('treats empty values as not chosen and keeps the defaults', async () => {
      mockQuery.mockImplementation(byKey({
        sonarr_url: '',
        sonarr_api_key: '  ',
        sonarr_quality_profile_id: '',
        sonarr_season_folder: 'false',
      }));

      const config = await settingsService.getArrConfig('sonarr');
      expect(config.url).toBeNull();
      expect(config.apiKey).toBeNull();
      expect(config.qualityProfileId).toBeNull();
      expect(config.tags).toEqual([]);
      expect(config.seriesType).toBe('standard');
      expect(config.seasonFolder).toBe(false);
    });
  });

  describe('"Download with" (download_provider_*)', () => {
    const byKey = (values: Record<string, string>) => (_sql: string, params: string[]) => {
      const value = values[params?.[0]];
      return Promise.resolve({ rows: value !== undefined ? [{ key: params[0], value }] : [], rowCount: value !== undefined ? 1 : 0 });
    };

    test('reads the saved choice per media type', async () => {
      mockQuery.mockImplementation(byKey({ download_provider_movies: 'radarr', download_provider_tv: 'putio' }));
      await expect(settingsService.getDownloadProvider('movie')).resolves.toBe('radarr');
      await expect(settingsService.getDownloadProvider('episode')).resolves.toBe('putio');
    });

    test('rejects a choice that does not fit the media type and falls back to putio_enabled', async () => {
      mockQuery.mockImplementation(byKey({ download_provider_movies: 'sonarr', putio_enabled: 'true' }));
      await expect(settingsService.getDownloadProvider('movie')).resolves.toBe('putio');
      mockQuery.mockImplementation(byKey({}));
      await expect(settingsService.getDownloadProvider('episode')).resolves.toBe('none');
    });

    test('refuses an invalid value on save', async () => {
      await expect(settingsService.updateSetting('download_provider_tv', 'radarr')).rejects.toThrow('Invalid value for download_provider_tv');
      expect(mockQuery).not.toHaveBeenCalled();
    });

    test('keeps putio_enabled in step after a single save', async () => {
      mockQuery.mockResolvedValue({ rows: [{ key: 'download_provider_movies', value: 'putio' }], rowCount: 1 });
      await settingsService.updateSetting('download_provider_movies', 'putio');
      const syncSql = (mockQuery.mock.calls as unknown[][]).map(c => c[0] as string).find((sql: string) => sql.includes("WHERE key = 'putio_enabled'"));
      expect(syncSql).toContain("value = 'putio'");
    });

    test('keeps putio_enabled in step inside the bulk save transaction', async () => {
      const clientQuery = jest.fn().mockResolvedValue({ rows: [{ key: 'x' }], rowCount: 1 });
      (pool.connect as jest.Mock).mockResolvedValue({ query: clientQuery, release: jest.fn() });

      await settingsService.updateMultipleSettings([{ key: 'download_provider_movies', value: 'radarr' }]);

      const sqls = clientQuery.mock.calls.map(c => c[0] as string);
      const syncAt = sqls.findIndex(sql => sql.includes("WHERE key = 'putio_enabled'"));
      expect(syncAt).toBeGreaterThan(0);
      expect(syncAt).toBeLessThan(sqls.indexOf('COMMIT'));
    });

    test('bulk save with an invalid choice writes nothing', async () => {
      const clientQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
      (pool.connect as jest.Mock).mockResolvedValue({ query: clientQuery, release: jest.fn() });

      await expect(settingsService.updateMultipleSettings([
        { key: 'smtp_host', value: 'mail' },
        { key: 'download_provider_movies', value: 'sonarr' },
      ])).rejects.toThrow('Invalid value for download_provider_movies');
      expect(clientQuery.mock.calls.map(c => c[0])).toEqual(['BEGIN', 'ROLLBACK']);
    });
  });

  describe('isJackettConfigured', () => {
    test('should return true when properly configured', async () => {
      jest.spyOn(settingsService, 'getJackettConfig').mockResolvedValue({
        url: 'http://localhost:9117',
        apiKey: 'api_key',
        adminPassword: null,
        timeout: 10000,
        enabled: true,
        categories: ['2000'],
        excludeTerms: [],
        minSeeders: 1,
        maxResults: 50
      });

      const result = await settingsService.isJackettConfigured();
      expect(result).toBe(true);
    });

    test('should return false when not enabled', async () => {
      jest.spyOn(settingsService, 'getJackettConfig').mockResolvedValue({
        url: 'http://localhost:9117',
        apiKey: 'api_key',
        adminPassword: null,
        timeout: 10000,
        enabled: false,
        categories: ['2000'],
        excludeTerms: [],
        minSeeders: 1,
        maxResults: 50
      });

      const result = await settingsService.isJackettConfigured();
      expect(result).toBe(false);
    });
  });

  describe('getEmailConfig', () => {
    test('should return email configuration', async () => {
      const mockValues = [
        'true',
        'smtp.example.com',
        '587',
        'false',
        'user@example.com',
        'password',
        'App Name',
        'noreply@example.com'
      ];

      let callCount = 0;
      mockQuery.mockImplementation(() => {
        const value = mockValues[callCount++] || null;
        return Promise.resolve({ rows: value ? [{ value }] : [], rowCount: value ? 1 : 0 });
      });

      const result = await settingsService.getEmailConfig();

      expect(result.enabled).toBe(true);
      expect(result.smtpHost).toBe('smtp.example.com');
      expect(result.smtpPort).toBe(587);
      expect(result.fromAddress).toBe('noreply@example.com');
    });
  });

  describe('isEmailConfigured', () => {
    test('should return true when properly configured', async () => {
      jest.spyOn(settingsService, 'getEmailConfig').mockResolvedValue({
        enabled: true,
        smtpHost: 'smtp.example.com',
        smtpPort: 587,
        smtpSecure: false,
        smtpUsername: 'user',
        smtpPassword: 'pass',
        fromName: 'App',
        fromAddress: 'noreply@example.com'
      });

      const result = await settingsService.isEmailConfigured();
      expect(result).toBe(true);
    });

    test('should return false when from address missing', async () => {
      jest.spyOn(settingsService, 'getEmailConfig').mockResolvedValue({
        enabled: true,
        smtpHost: 'smtp.example.com',
        smtpPort: 587,
        smtpSecure: false,
        smtpUsername: 'user',
        smtpPassword: 'pass',
        fromName: 'App',
        fromAddress: null
      });

      const result = await settingsService.isEmailConfigured();
      expect(result).toBe(false);
    });
  });

  describe('shouldFilterAdultContent', () => {
    test('should return true when filtering enabled', async () => {
      mockQuery.mockResolvedValue({ rows: [{ value: 'true' }], rowCount: 1 });

      const result = await settingsService.shouldFilterAdultContent();
      expect(result).toBe(true);
    });

    test('should return false when filtering disabled', async () => {
      mockQuery.mockResolvedValue({ rows: [{ value: 'false' }], rowCount: 1 });

      const result = await settingsService.shouldFilterAdultContent();
      expect(result).toBe(false);
    });

    test('should return true by default on error (safety)', async () => {
      mockQuery.mockRejectedValue(new Error('Database error'));

      const result = await settingsService.shouldFilterAdultContent();
      expect(result).toBe(true);
    });
  });
});