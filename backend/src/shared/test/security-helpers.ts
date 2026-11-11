import jwt from 'jsonwebtoken';
import { Request, Response } from 'express';
import { Pool } from 'pg';
import { Socket } from 'net';

// Test JWT tokens and user data
export const testUsers = {
  validUser: {
    id: 1,
    plex_id: 12345,
    username: 'testuser',
    email: 'test@example.com',
    is_admin: false,
    plex_token: 'test-plex-token'
  },
  adminUser: {
    id: 2,
    plex_id: 67890,
    username: 'admin',
    email: 'admin@example.com',
    is_admin: true,
    plex_token: 'admin-plex-token'
  },
  deletedUser: {
    id: 999,
    plex_id: 99999,
    username: 'deleted',
    email: 'deleted@example.com',
    is_admin: false,
    plex_token: 'deleted-plex-token'
  }
};

// JWT Token Generation Utilities
export const createValidToken = (userId: number = testUsers.validUser.id): string => {
  const secret = process.env.JWT_SECRET || 'test-secret-key';
  return jwt.sign({ userId }, secret, { expiresIn: '1h' });
};

export const createExpiredToken = (userId: number = testUsers.validUser.id): string => {
  const secret = process.env.JWT_SECRET || 'test-secret-key';
  return jwt.sign({ userId }, secret, { expiresIn: '-1h' });
};

export const createMalformedToken = (): string => {
  return 'malformed.token.here';
};

export const createTokenWithInvalidSecret = (userId: number = testUsers.validUser.id): string => {
  return jwt.sign({ userId }, 'wrong-secret', { expiresIn: '1h' });
};

export const createTokenWithoutUserId = (): string => {
  const secret = process.env.JWT_SECRET || 'test-secret-key';
  return jwt.sign({ someOtherField: 'value' }, secret, { expiresIn: '1h' });
};

// Mock Request/Response Utilities
export const createMockRequest = (overrides: Partial<Request> = {}): Partial<Request> => {
  const mockRequest = {
    headers: {},
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' } as Partial<Socket>,
    get: jest.fn((header: string) => {
      if (header === 'User-Agent') return 'Test-Agent/1.0';
      if (header === 'set-cookie') return [];
      return undefined;
    }) as Request['get'],
    ...overrides
  } as Partial<Request> & { sessionID?: string };
  
  // Add sessionID for audit log tests
  mockRequest.sessionID = 'test-session-id';
  
  return mockRequest;
};

export const createMockResponse = (): Partial<Response> => {
  const res: Partial<Response> = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    send: jest.fn().mockReturnThis()
  };
  return res;
};

export const createMockNext = (): jest.Mock => {
  return jest.fn();
};

// Database Mock Utilities
export interface MockQueryResult {
  rows: unknown[];
  rowCount: number;
}

export const createMockPool = (): jest.Mocked<Pool> => {
  const mockPool = {
    query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    connect: jest.fn(),
    end: jest.fn()
  } as unknown as jest.Mocked<Pool>;

  // Default successful user lookup
  (mockPool.query as jest.Mock).mockImplementation((query: string, params?: unknown[]) => {
    if (query.includes('SELECT * FROM users WHERE id = $1')) {
      const userId = params?.[0];
      if (userId === testUsers.validUser.id) {
        return Promise.resolve({ rows: [testUsers.validUser], rowCount: 1 });
      } else if (userId === testUsers.adminUser.id) {
        return Promise.resolve({ rows: [testUsers.adminUser], rowCount: 1 });
      } else {
        return Promise.resolve({ rows: [], rowCount: 0 });
      }
    }
    
    // Default empty result for other queries
    return Promise.resolve({ rows: [], rowCount: 0 });
  });

  return mockPool;
};

// Audit Log Test Utilities
export const mockAuditLogQueries = (mockPool: jest.Mocked<Pool>) => {
  (mockPool.query as jest.Mock).mockImplementation((query: string, params?: unknown[]) => {
    // Settings queries for audit log configuration
    if (query.includes('SELECT value FROM settings WHERE key = $1')) {
      const key = params?.[0];
      if (key === 'audit_logging_enabled') {
        return Promise.resolve({ rows: [{ value: 'true' }], rowCount: 1 });
      }
      if (key === 'audit_track_ip_addresses') {
        return Promise.resolve({ rows: [{ value: 'true' }], rowCount: 1 });
      }
    }
    
    // Audit log insertion
    if (query.includes('INSERT INTO user_audit_logs')) {
      return Promise.resolve({ rows: [], rowCount: 1 });
    }
    
    // User lookup for audit logs
    if (query.includes('SELECT username FROM users WHERE id = $1')) {
      const userId = params?.[0];
      if (userId === testUsers.validUser.id) {
        return Promise.resolve({ rows: [{ username: testUsers.validUser.username }], rowCount: 1 });
      }
      return Promise.resolve({ rows: [], rowCount: 0 });
    }
    
    // Default empty result
    return Promise.resolve({ rows: [], rowCount: 0 });
  });
};

// Security Test Assertions
export const expectUnauthorizedResponse = (res: Partial<Response>) => {
  expect(res.status).toHaveBeenCalledWith(401);
  expect(res.json).toHaveBeenCalledWith({ error: expect.any(String) });
};

export const expectInvalidTokenResponse = (res: Partial<Response>) => {
  expect(res.status).toHaveBeenCalledWith(403);
  expect(res.json).toHaveBeenCalledWith({ error: 'Invalid or expired token' });
};

export const expectExpiredTokenResponse = (res: Partial<Response>) => {
  expect(res.status).toHaveBeenCalledWith(401);
  expect(res.json).toHaveBeenCalledWith({ error: 'jwt expired' });
};

export const expectForbiddenResponse = (res: Partial<Response>) => {
  expect(res.status).toHaveBeenCalledWith(403);
  expect(res.json).toHaveBeenCalledWith({ error: expect.any(String) });
};

export const expectSuccessfulAuthentication = (req: { user?: { id?: unknown; username?: unknown } }, next: jest.Mock) => {
  expect(req.user).toBeDefined();
  expect(req.user?.id).toBeDefined();
  expect(req.user?.username).toBeDefined();
  expect(next).toHaveBeenCalledWith();
};

// Database Error Simulation
export const simulateDatabaseError = (mockPool: jest.Mocked<Pool>, errorMessage: string = 'Database connection failed') => {
  (mockPool.query as jest.Mock).mockRejectedValue(new Error(errorMessage));
};

// Fix for Jest mock typing issues
export const resetMockPool = (mockPool: jest.Mocked<Pool>) => {
  (mockPool.query as jest.Mock).mockReset();
  (mockPool.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
};

// PostgreSQL Error Interface for proper typing
interface PostgreSQLError extends Error {
  code: string;
  detail: string;
  column: string;
  table: string;
}

// Constraint Violation Simulation (for PLX-86 testing)
export const simulateConstraintViolation = (mockPool: jest.Mocked<Pool>) => {
  const constraintError = new Error('null value in column "username" of relation "user_audit_logs" violates not-null constraint') as PostgreSQLError;
  constraintError.code = '23502';
  constraintError.detail = 'Failing row contains (uuid, null, null, notification_sent, notifications, {...})';
  constraintError.column = 'username';
  constraintError.table = 'user_audit_logs';
  
  (mockPool.query as jest.Mock).mockImplementation((query: string, params?: unknown[]) => {
    if (query.includes('SELECT value FROM settings WHERE key = $1')) {
      const key = params?.[0];
      if (key === 'audit_logging_enabled') {
        return Promise.resolve({ rows: [{ value: 'true' }], rowCount: 1 });
      }
      if (key === 'audit_track_ip_addresses') {
        return Promise.resolve({ rows: [{ value: 'true' }], rowCount: 1 });
      }
    }
    if (query.includes('INSERT INTO user_audit_logs')) {
      return Promise.reject(constraintError);
    }
    return Promise.resolve({ rows: [], rowCount: 0 });
  });
};