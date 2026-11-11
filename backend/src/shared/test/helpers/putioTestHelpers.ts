/**
 * Put.io Integration Test Helpers
 * 
 * Provides comprehensive mocking utilities for testing Put.io service integration
 * across the application. Includes mock data, error scenarios, and response builders.
 * 
 * This is a utility file, not a test file.
 */

 

import { PutioTransfer, PutioFile, PutioApiResponse } from '../../../features/external-services/services/putioService';

// Mock Put.io API Response Types
export interface MockPutioTransferResponse {
  response: {
    transfer: PutioTransfer;
  };
}

export interface MockPutioTransfersResponse {
  response: {
    transfers: PutioTransfer[];
  };
}

export interface MockPutioFilesResponse {
  response: {
    files: PutioFile[];
  };
}

// Sample Put.io Transfer Data
export const createMockPutioTransfer = (overrides: Partial<PutioTransfer> = {}): PutioTransfer => ({
  id: 12345,
  name: 'Sample Movie 2023 1080p BluRay',
  status: 'DOWNLOADING',
  down_speed: 1048576, // 1 MB/s
  up_speed: 0,
  downloaded: 524288000, // 500 MB
  uploaded: 0,
  size: 2147483648, // 2 GB
  percent_done: 25,
  completion_percent: 25,
  current_ratio: 0,
  created_at: '2023-12-01T10:00:00',
  availability: 100,
  source: 'https://example.com/torrent.torrent',
  finished_at: undefined,
  error_message: undefined,
  ...overrides
});

export const createMockPutioFile = (overrides: Partial<PutioFile> = {}): PutioFile => ({
  id: 67890,
  name: 'Sample Movie 2023 1080p BluRay.mkv',
  size: 2147483648, // 2 GB
  content_type: 'video/x-matroska',
  created_at: '2023-12-01T10:00:00',
  parent_id: 0,
  is_mp4_available: true,
  is_shared: false,
  file_type: 'VIDEO',
  screenshot: 'https://put.io/screenshots/67890.jpg',
  ...overrides
});

// Put.io Transfer Status Constants
export const PUTIO_TRANSFER_STATUSES = {
  DOWNLOADING: 'DOWNLOADING',
  SEEDING: 'SEEDING',
  COMPLETED: 'COMPLETED',
  ERROR: 'ERROR'
} as const;

// Mock API Response Builders
export const createMockApiResponse = <T>(
  data: T,
  status: 'OK' | 'ERROR' = 'OK',
  error?: string,
  errorType?: string,
  extra?: Record<string, unknown>
): PutioApiResponse<T> => ({
  status,
  response: status === 'OK' ? data : undefined,
  error,
  error_type: errorType,
  extra,
});

// Common Mock Responses
export const mockSuccessfulTransferAdd = (transfer: PutioTransfer = createMockPutioTransfer()) =>
  createMockApiResponse({ transfer });

export const mockTransferAlreadyExists = (existingId: number = 11111) =>
  createMockApiResponse(
    null,
    'ERROR',
    'Transfer already exists',
    'TRANSFER_ALREADY_ADDED',
    { existing_id: existingId }
  );

export const mockTransfersList = (transfers: PutioTransfer[] = [createMockPutioTransfer()]) =>
  createMockApiResponse({ transfers });

export const mockFilesList = (files: PutioFile[] = [createMockPutioFile()]) =>
  createMockApiResponse({ files });

export const mockTransferNotFound = () =>
  createMockApiResponse(
    null,
    'ERROR',
    'Transfer not found',
    'NotFound'
  );

export const mockTransferError = (message: string = 'Put.io service unavailable') =>
  createMockApiResponse(
    null,
    'ERROR',
    message,
    'ServiceUnavailable'
  );

// Progress Simulation Helpers
export const createTransferProgressSequence = (transferId: number = 12345) => {
  const baseTransfer = createMockPutioTransfer({ id: transferId });
  
  return {
    // Initial state - just added
    initial: createMockPutioTransfer({
      id: transferId,
      status: 'DOWNLOADING',
      percent_done: 0,
      completion_percent: 0,
      downloaded: 0,
      down_speed: 0
    }),
    
    // Downloading progress states
    downloading25: createMockPutioTransfer({
      id: transferId,
      status: 'DOWNLOADING',
      percent_done: 25,
      completion_percent: 25,
      downloaded: Math.floor(baseTransfer.size * 0.25),
      down_speed: 1048576 // 1 MB/s
    }),
    
    downloading50: createMockPutioTransfer({
      id: transferId,
      status: 'DOWNLOADING',
      percent_done: 50,
      completion_percent: 50,
      downloaded: Math.floor(baseTransfer.size * 0.50),
      down_speed: 2097152 // 2 MB/s
    }),
    
    downloading75: createMockPutioTransfer({
      id: transferId,
      status: 'DOWNLOADING',
      percent_done: 75,
      completion_percent: 75,
      downloaded: Math.floor(baseTransfer.size * 0.75),
      down_speed: 1572864 // 1.5 MB/s
    }),
    
    // Completed state
    completed: createMockPutioTransfer({
      id: transferId,
      status: 'COMPLETED',
      percent_done: 100,
      completion_percent: 100,
      downloaded: baseTransfer.size,
      down_speed: 0,
      finished_at: '2023-12-01T14:00:00'
    }),
    
    // Error state
    error: createMockPutioTransfer({
      id: transferId,
      status: 'ERROR',
      percent_done: 33,
      completion_percent: 33,
      downloaded: Math.floor(baseTransfer.size * 0.33),
      down_speed: 0,
      error_message: 'Tracker connection failed'
    })
  };
};

// Error Scenario Builders
export const createNetworkErrorScenario = () => {
  const error = new Error('Network request failed');
  (error as any).code = 'ENOTFOUND';
  return error;
};

export const createTimeoutErrorScenario = () => {
  const error = new Error('Request timeout');
  (error as any).code = 'TIMEOUT';
  return error;
};

export const createUnauthorizedErrorScenario = () =>
  createMockApiResponse(
    null,
    'ERROR',
    'Invalid OAuth token',
    'Unauthorized'
  );

export const createRateLimitErrorScenario = () =>
  createMockApiResponse(
    null,
    'ERROR',
    'Rate limit exceeded',
    'TooManyRequests',
    { retry_after: 60 }
  );

export const createQuotaExceededErrorScenario = () =>
  createMockApiResponse(
    null,
    'ERROR',
    'Storage quota exceeded',
    'InsufficientStorage'
  );

// Mock Service Configuration
export const mockPutioConfig = {
  oauthToken: 'mock-oauth-token-12345',
  downloadFolder: '0',
  timeout: 30000,
  maxConcurrentDownloads: 3,
  autoDeleteCompletedTransfers: false,
  extractArchives: true
};

// Fetch Mock Helpers
export const createFetchMockResponse = (
  data: unknown,
  options: {
    status?: number;
    statusText?: string;
    headers?: Record<string, string>;
  } = {}
): Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  headers: Map<string, string>;
  json: jest.Mock;
  text: jest.Mock;
  arrayBuffer: jest.Mock;
}> => {
  const response = {
    ok: (options.status || 200) >= 200 && (options.status || 200) < 300,
    status: options.status || 200,
    statusText: options.statusText || 'OK',
    headers: new Map(Object.entries(options.headers || {})),
    json: jest.fn().mockResolvedValue(data as object),
    text: jest.fn().mockResolvedValue(JSON.stringify(data)),
    arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(1024)),
  };
  
  return Promise.resolve(response);
};

// Common Test Scenarios
export const commonPutioTestScenarios = {
  // Successful operations
  successfulTransferAdd: () => ({
    fetchMock: createFetchMockResponse(mockSuccessfulTransferAdd()),
    expected: expect.objectContaining({
      id: expect.any(Number),
      name: expect.any(String),
      status: expect.any(String)
    })
  }),
  
  // Error scenarios
  transferAlreadyExists: (existingId: number = 11111) => ({
    fetchMock: createFetchMockResponse(mockTransferAlreadyExists(existingId), { status: 400 }),
    expectedError: 'Transfer already exists',
    expectedExistingId: existingId
  }),
  
  networkError: () => ({
    fetchMock: Promise.reject(createNetworkErrorScenario()),
    expectedError: 'Network request failed'
  }),
  
  unauthorizedError: () => ({
    fetchMock: createFetchMockResponse(createUnauthorizedErrorScenario(), { status: 401 }),
    expectedError: 'Invalid OAuth token'
  }),
  
  rateLimitError: () => ({
    fetchMock: createFetchMockResponse(createRateLimitErrorScenario(), { status: 429 }),
    expectedError: 'Rate limit exceeded'
  }),
  
  quotaExceededError: () => ({
    fetchMock: createFetchMockResponse(createQuotaExceededErrorScenario(), { status:507 }),
    expectedError: 'Storage quota exceeded'
  })
};

// Mock Setup Helpers
export const setupPutioServiceMocks = () => {
  const fetchSpy = jest.spyOn(global, 'fetch');
  const settingsServiceMock = {
    getPutioConfig: jest.fn().mockResolvedValue(mockPutioConfig),
    isPutioConfigured: jest.fn().mockResolvedValue(true)
  };
  
  return {
    fetchSpy,
    settingsServiceMock,
    cleanup: () => {
      fetchSpy.mockRestore();
    }
  };
};

// Assertion Helpers
export const expectPutioTransfer = (transfer: unknown) => {
  expect(transfer).toMatchObject({
    id: expect.any(Number),
    name: expect.any(String),
    status: expect.stringMatching(/^(WAITING|DOWNLOADING|SEEDING|COMPLETED|ERROR|CANCELLED)$/),
    size: expect.any(Number),
    downloaded: expect.any(Number),
    percent_done: expect.any(Number),
    created_at: expect.any(String)
  });
};

export const expectPutioFile = (file: unknown) => {
  expect(file).toMatchObject({
    id: expect.any(Number),
    name: expect.any(String),
    size: expect.any(Number),
    content_type: expect.any(String),
    created_at: expect.any(String),
    parent_id: expect.any(Number)
  });
};

// Integration Test Utilities
export const simulatePutioWorkflow = {
  // Simulate adding a transfer and tracking its progress
  transferLifecycle: (transferId: number = 12345) => {
    const sequence = createTransferProgressSequence(transferId);
    let currentState = 'initial';
    
    return {
      // Get current transfer state
      getCurrentTransfer: () => sequence[currentState as keyof typeof sequence],
      
      // Advance to next state
      advanceToDownloading: () => { currentState = 'downloading25'; },
      advanceToMidpoint: () => { currentState = 'downloading50'; },
      advanceToNearCompletion: () => { currentState = 'downloading75'; },
      advanceToCompleted: () => { currentState = 'completed'; },
      simulateError: () => { currentState = 'error'; },
      
      // Get all states for testing
      getAllStates: () => sequence
    };
  },
  
  // Simulate batch operations
  batchTransferOperations: (transferIds: number[] = [1, 2, 3]) => {
    return transferIds.map(id => createMockPutioTransfer({ id }));
  }
};

export default {
  createMockPutioTransfer,
  createMockPutioFile,
  createMockApiResponse,
  mockSuccessfulTransferAdd,
  mockTransferAlreadyExists,
  mockTransfersList,
  mockFilesList,
  mockTransferNotFound,
  mockTransferError,
  createTransferProgressSequence,
  createNetworkErrorScenario,
  createTimeoutErrorScenario,
  createUnauthorizedErrorScenario,
  createRateLimitErrorScenario,
  createQuotaExceededErrorScenario,
  mockPutioConfig,
  createFetchMockResponse,
  commonPutioTestScenarios,
  setupPutioServiceMocks,
  expectPutioTransfer,
  expectPutioFile,
  simulatePutioWorkflow,
  PUTIO_TRANSFER_STATUSES
};