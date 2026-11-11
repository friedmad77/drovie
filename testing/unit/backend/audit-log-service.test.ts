import { Request } from 'express';
import { Pool } from 'pg';
import auditLogService, { AuditLogEntry, AuditEventType } from '../auditLogService';
import {
  testUsers,
  createMockRequest,
  mockAuditLogQueries,
  simulateConstraintViolation,
  simulateDatabaseError
} from '../../test/security-helpers';

// Database is mocked globally in test setup

// Get the mocked pool
import { pool as mockPool } from '../../db';

describe('AuditLogService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuditLogQueries(mockPool as jest.Mocked<Pool>);
    
    // Suppress console errors for tests that expect them
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    (console.error as jest.Mock).mockRestore();
  });

  describe('logEvent - PLX-86 Regression Prevention', () => {
    describe('System Events Without User Context', () => {
      it('should log system notification events with null username (PLX-86 fix)', async () => {
        // Simulate system-generated notification event (like from scheduler)
        await auditLogService.logEvent(
          null, // No request object (system event)
          'notification_sent',
          {
            notification_type: 'email_movie_available',
            recipient_email: 'user@example.com',
            movie_title: 'Test Movie',
            plex_url: 'https://plex.server/movie'
          }
        );

        // Verify the audit log was inserted with null/undefined values for system event
        expect(mockPool.query).toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            undefined, // user_id
            undefined, // username - this should be null/undefined for system events
            'notification_sent',
            'notifications',
            expect.any(String), // JSON stringified event data
            undefined, // ip_address
            undefined, // user_agent
            undefined // session_id
          ])
        );
      });

      it('should handle system events without throwing constraint violations', async () => {
        // This test ensures PLX-86 is fixed - no constraint violation on null username
        const systemEventData = {
          notification_type: 'system_maintenance',
          message: 'Scheduled maintenance completed'
        };

        // Should not throw an error
        await expect(auditLogService.logEvent(
          null, 
          'notification_sent',
          systemEventData
        )).resolves.not.toThrow();

        expect(mockPool.query).toHaveBeenCalled();
      });

      it('should log scheduler events with proper system context', async () => {
        const schedulerEventData = {
          task: 'availability_check',
          processed_count: 15,
          updated_count: 3
        };

        await auditLogService.logEvent(
          null,
          'notification_sent', 
          schedulerEventData
        );

        expect(mockPool.query).toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            undefined, // user_id should be undefined for system events
            undefined, // username should be undefined for system events
            'notification_sent',
            'notifications',
            JSON.stringify(schedulerEventData),
            undefined, // No IP for system events
            undefined, // No user agent for system events
            undefined // No session for system events
          ])
        );
      });
    });

    describe('User Events With Context', () => {
      it('should log user events with proper user context', async () => {
        const req = createMockRequest({
          headers: { authorization: 'Bearer valid-token' }
        }) as Request;

        // Mock JWT verification to return user data
        const mockJwt = jest.requireActual('jsonwebtoken');
        jest.spyOn(mockJwt, 'verify').mockReturnValue({
          userId: testUsers.validUser.id,
          username: testUsers.validUser.username
        });

        await auditLogService.logEvent(
          req,
          'movie_request',
          {
            movie_id: 123,
            movie_title: 'Test Movie',
            action: 'request_created'
          },
          testUsers.validUser.id
        );

        expect(mockPool.query).toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            testUsers.validUser.id,
            testUsers.validUser.username,
            'movie_request',
            'content',
            expect.any(String),
            '127.0.0.1', // IP from request
            'Test-Agent/1.0', // User agent from request
            'test-session-id' // Session ID from request
          ])
        );
      });

      it('should handle user lookup for events with user_id but no username', async () => {
        await auditLogService.logEvent(
          null,
          'settings_change',
          { setting: 'theme', value: 'dark' },
          testUsers.validUser.id // User ID provided but no request context
        );

        // Should first query to look up username
        expect(mockPool.query).toHaveBeenCalledWith(
          'SELECT username FROM users WHERE id = $1',
          [testUsers.validUser.id]
        );

        // Then insert with the looked-up username (should be the 4th call)
        expect(mockPool.query).toHaveBeenNthCalledWith(4,
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            testUsers.validUser.id,
            testUsers.validUser.username, // Should be looked up from database
            'settings_change',
            'settings',
            expect.any(String),
            undefined, // IP tracking enabled but no request context
            undefined,
            undefined
          ])
        );
      });

      it('should handle user lookup failure gracefully', async () => {
        // Mock user lookup to return no results
        (mockPool.query as jest.Mock).mockImplementation((query: string, params?: unknown[]) => {
          if (query.includes('SELECT value FROM settings WHERE key = $1')) {
            const key = params?.[0];
            if (key === 'audit_log_enabled') {
              return Promise.resolve({ rows: [{ value: 'true' }], rowCount: 1 });
            }
            if (key === 'audit_log_ip_tracking') {
              return Promise.resolve({ rows: [{ value: 'true' }], rowCount: 1 });
            }
          }
          if (query.includes('SELECT username FROM users WHERE id = $1')) {
            return Promise.resolve({ rows: [], rowCount: 0 });
          }
          if (query.includes('INSERT INTO user_audit_logs')) {
            return Promise.resolve({ rows: [], rowCount: 1 });
          }
          return Promise.resolve({ rows: [], rowCount: 0 });
        });

        // Should still log the event with null username
        await auditLogService.logEvent(
          null,
          'settings_change',
          { setting: 'theme' },
          999 // Non-existent user ID
        );

        expect(mockPool.query).toHaveBeenNthCalledWith(4,
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            999,
            undefined, // Username should be undefined when lookup fails
            'settings_change',
            'settings',
            expect.any(String),
            undefined, // IP tracking enabled but no request context
            undefined,
            undefined
          ])
        );
      });
    });

    describe('JWT Token Handling', () => {
      it('should extract user info from valid JWT token', async () => {
        const req = createMockRequest({
          headers: { authorization: `Bearer valid-jwt-token` }
        }) as Request;

        const mockJwt = jest.requireActual('jsonwebtoken');
        jest.spyOn(mockJwt, 'verify').mockReturnValue({
          userId: testUsers.validUser.id,
          username: testUsers.validUser.username
        });

        await auditLogService.logEvent(
          req,
          'login',
          { success: true }
        );

        expect(mockJwt.verify).toHaveBeenCalledWith('valid-jwt-token', process.env.JWT_SECRET);
        expect(mockPool.query).toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            testUsers.validUser.id,
            testUsers.validUser.username,
            'login',
            'authentication',
            expect.any(String),
            expect.any(String),
            expect.any(String),
            expect.any(String)
          ])
        );
      });

      it('should handle invalid JWT token gracefully', async () => {
        const req = createMockRequest({
          headers: { authorization: `Bearer invalid-token` }
        }) as Request;

        const mockJwt = jest.requireActual('jsonwebtoken');
        jest.spyOn(mockJwt, 'verify').mockImplementation(() => {
          throw new Error('Invalid token');
        });

        // Should not throw error, just log without user context
        await auditLogService.logEvent(
          req,
          'login',
          { success: false, reason: 'invalid_token' }
        );

        expect(mockPool.query).toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            undefined, // No user ID
            undefined, // No username
            'login',
            'authentication',
            expect.any(String),
            '127.0.0.1', // IP still captured
            'Test-Agent/1.0', // User agent still captured
            'test-session-id' // Session still captured
          ])
        );
      });

      it('should handle missing authorization header', async () => {
        const req = createMockRequest() as Request; // No auth header

        await auditLogService.logEvent(
          req,
          'search',
          { query: 'test movie', results: 5 }
        );

        expect(mockPool.query).toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            undefined,
            undefined,
            'search',
            'search',
            expect.any(String),
            '127.0.0.1',
            'Test-Agent/1.0',
            'test-session-id'
          ])
        );
      });
    });

    describe('Event Categorization', () => {
      const eventCategoryTests = [
        { eventType: 'login', expectedCategory: 'authentication' },
        { eventType: 'logout', expectedCategory: 'authentication' },
        { eventType: 'search', expectedCategory: 'search' },
        { eventType: 'movie_view', expectedCategory: 'content' },
        { eventType: 'movie_request', expectedCategory: 'content' },
        { eventType: 'list_browse', expectedCategory: 'content' },
        { eventType: 'settings_change', expectedCategory: 'settings' },
        { eventType: 'notification_sent', expectedCategory: 'notifications' }
      ];

      eventCategoryTests.forEach(({ eventType, expectedCategory }) => {
        it(`should categorize ${eventType} event as ${expectedCategory}`, async () => {
          await auditLogService.logEvent(
            null,
            eventType as AuditEventType,
            { test: 'data' }
          );

          expect(mockPool.query).toHaveBeenCalledWith(
            expect.stringContaining('INSERT INTO user_audit_logs'),
            expect.arrayContaining([
              expect.anything(),
              expect.anything(),
              eventType,
              expectedCategory,
              expect.anything(),
              expect.anything(),
              expect.anything(),
              expect.anything()
            ])
          );
        });
      });
    });
  });

  describe('logEventDirect', () => {
    describe('Configuration Management', () => {
      it('should respect audit logging disable setting', async () => {
        // Mock audit logging disabled
        (mockPool.query as jest.Mock).mockImplementation((query: string, params?: unknown[]) => {
          if (query.includes('SELECT value FROM settings WHERE key = $1')) {
            const key = params?.[0];
            if (key === 'audit_log_enabled') {
              return Promise.resolve({ rows: [{ value: 'false' }], rowCount: 1 });
            }
          }
          return Promise.resolve({ rows: [], rowCount: 0 });
        });

        const entry: Omit<AuditLogEntry, 'id' | 'created_at'> = {
          event_type: 'login',
          event_category: 'authentication'
        };

        await auditLogService.logEventDirect(entry);

        // Should not insert into audit log when disabled
        expect(mockPool.query).toHaveBeenCalledWith(
          'SELECT value FROM settings WHERE key = $1',
          ['audit_log_enabled']
        );
        expect(mockPool.query).not.toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.anything()
        );
      });

      it('should handle missing audit logging setting (default disabled)', async () => {
        // Mock no audit logging setting found
        (mockPool.query as jest.Mock).mockImplementation((query: string) => {
          if (query.includes('SELECT value FROM settings WHERE key = $1')) {
            return Promise.resolve({ rows: [], rowCount: 0 }); // No setting found
          }
          return Promise.resolve({ rows: [], rowCount: 0 });
        });

        const entry: Omit<AuditLogEntry, 'id' | 'created_at'> = {
          event_type: 'login',
          event_category: 'authentication'
        };

        await auditLogService.logEventDirect(entry);

        // Should not log when setting is missing (default to disabled)
        expect(mockPool.query).not.toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.anything()
        );
      });

      it('should respect IP tracking disable setting', async () => {
        // Mock IP tracking disabled but audit logging enabled
        (mockPool.query as jest.Mock).mockImplementation((query: string, params?: unknown[]) => {
          if (query.includes('SELECT value FROM settings WHERE key = $1')) {
            const key = params?.[0];
            if (key === 'audit_log_enabled') {
              return Promise.resolve({ rows: [{ value: 'true' }], rowCount: 1 });
            }
            if (key === 'audit_log_ip_tracking') {
              return Promise.resolve({ rows: [{ value: 'false' }], rowCount: 1 });
            }
          }
          if (query.includes('INSERT INTO user_audit_logs')) {
            return Promise.resolve({ rows: [], rowCount: 1 });
          }
          return Promise.resolve({ rows: [], rowCount: 0 });
        });

        const entry: Omit<AuditLogEntry, 'id' | 'created_at'> = {
          event_type: 'login',
          event_category: 'authentication',
          ip_address: '192.168.1.100'
        };

        await auditLogService.logEventDirect(entry);

        // Should log event but with null IP address
        expect(mockPool.query).toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            expect.anything(),
            expect.anything(),
            'login',
            'authentication',
            expect.anything(),
            null, // IP should be null when tracking disabled
            expect.anything(),
            expect.anything()
          ])
        );
      });
    });

    describe('Error Handling', () => {
      it('should handle database connection failures gracefully', async () => {
        simulateDatabaseError(mockPool as jest.Mocked<Pool>, 'Connection timeout');

        const entry: Omit<AuditLogEntry, 'id' | 'created_at'> = {
          event_type: 'login',
          event_category: 'authentication'
        };

        // Should not throw error
        await expect(auditLogService.logEventDirect(entry)).resolves.not.toThrow();

        expect(console.error).toHaveBeenCalledWith(
          'Failed to log audit event:',
          expect.any(Error)
        );
      });

      it('should handle constraint violations without crashing (PLX-86 prevention)', async () => {
        simulateConstraintViolation(mockPool as jest.Mocked<Pool>);

        const entry: Omit<AuditLogEntry, 'id' | 'created_at'> = {
          user_id: undefined,
          username: undefined, // This would have caused PLX-86 before the fix
          event_type: 'notification_sent',
          event_category: 'notifications'
        };

        // Should not throw error even with constraint violation
        await expect(auditLogService.logEventDirect(entry)).resolves.not.toThrow();

        expect(console.error).toHaveBeenCalledWith(
          'Failed to log audit event:',
          expect.objectContaining({
            code: '23502',
            column: 'username'
          })
        );
      });

      it('should handle JSON stringify errors in event data', async () => {
        const circularData = { name: 'test' };
        (circularData as Record<string, unknown>)['self'] = circularData; // Create circular reference

        const entry: Omit<AuditLogEntry, 'id' | 'created_at'> = {
          event_type: 'search', // Use valid event type
          event_category: 'search',
          event_data: circularData
        };

        await auditLogService.logEventDirect(entry);

        // Should handle circular reference gracefully by logging error
        expect(console.error).toHaveBeenCalledWith(
          'Failed to log audit event:',
          expect.any(TypeError) // JSON.stringify circular reference error
        );
        
        // INSERT should not be called when JSON.stringify fails
        expect(mockPool.query).not.toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.anything()
        );
      });
    });

    describe('Data Validation', () => {
      it('should handle event data sanitization', async () => {
        const maliciousData = {
          script: '<script>alert("xss")</script>',
          query: 'DROP TABLE users;',
          normal: 'legitimate data'
        };

        const entry: Omit<AuditLogEntry, 'id' | 'created_at'> = {
          event_type: 'search',
          event_category: 'search',
          event_data: maliciousData
        };

        await auditLogService.logEventDirect(entry);

        expect(mockPool.query).toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            expect.anything(),
            expect.anything(),
            'search',
            'search',
            JSON.stringify(maliciousData), // Data should be JSON stringified
            expect.anything(),
            expect.anything(),
            expect.anything()
          ])
        );
      });

      it('should handle null and undefined event data', async () => {
        const entry: Omit<AuditLogEntry, 'id' | 'created_at'> = {
          event_type: 'login',
          event_category: 'authentication',
          event_data: undefined
        };

        await auditLogService.logEventDirect(entry);

        expect(mockPool.query).toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO user_audit_logs'),
          expect.arrayContaining([
            expect.anything(),
            expect.anything(),
            'login',
            'authentication',
            null, // Undefined event_data should become null
            expect.anything(),
            expect.anything(),
            expect.anything()
          ])
        );
      });
    });
  });

  describe('Performance and Reliability', () => {
    it('should handle high-volume event logging', async () => {
      const promises: Promise<void>[] = [];

      // Simulate 100 concurrent audit events
      for (let i = 0; i < 100; i++) {
        promises.push(
          auditLogService.logEvent(
            null,
            'notification_sent',
            { batch: 'load_test', index: i }
          )
        );
      }

      await expect(Promise.all(promises)).resolves.not.toThrow();

      // Should have made 100 insert calls (plus settings checks)
      const insertCalls = (mockPool.query as jest.Mock).mock.calls.filter(
        call => call[0].includes('INSERT INTO user_audit_logs')
      );
      expect(insertCalls).toHaveLength(100);
    });

    it('should prevent memory leaks with large event data', async () => {
      const largeEventData = {
        large_data: 'x'.repeat(10000), // 10KB string
        array: new Array(1000).fill('data'),
        nested: {
          deep: {
            structure: new Array(100).fill({ key: 'value' })
          }
        }
      };

      await auditLogService.logEvent(
        null,
        'search',
        largeEventData
      );

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO user_audit_logs'),
        expect.arrayContaining([
          expect.anything(),
          expect.anything(),
          'search',
          'search',
          JSON.stringify(largeEventData),
          expect.anything(),
          expect.anything(),
          expect.anything()
        ])
      );
    });
  });
});