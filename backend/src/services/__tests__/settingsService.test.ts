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