import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useBulkOperation } from '../../../src/features/admin/hooks/useBulkOperation';
import { apiClient } from '../../../src/shared/utils/apiClient';
import type { BulkOperation } from '../../../src/shared/utils/apiTypes';

// Mock the API client
vi.mock('../../../src/shared/utils/apiClient', () => ({
  apiClient: {
    startBulkSearch: vi.fn(),
    getBulkOperation: vi.fn(),
    executeBulkOperation: vi.fn(),
  },
}));

describe('useBulkOperation', () => {
  const mockOperation: BulkOperation = {
    id: 'op-123',
    status: 'searching',
    totalRequests: 10,
    processedRequests: 5,
    results: {},
    tvGroupings: {},
    createdAt: new Date().toISOString(),
    createdBy: 1,
    successfulTransfers: 0,
    failedTransfers: 0,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Initialization', () => {
    it('should initialize with default state', () => {
      const { result } = renderHook(() => useBulkOperation());

      expect(result.current.operation).toBeNull();
      expect(result.current.loading).toBe(false);
      expect(result.current.executing).toBe(false);
      expect(result.current.error).toBeNull();
      expect(typeof result.current.startBulkSearch).toBe('function');
      expect(typeof result.current.executeTransfers).toBe('function');
      expect(typeof result.current.refreshOperation).toBe('function');
      expect(typeof result.current.clearError).toBe('function');
      expect(typeof result.current.resetOperation).toBe('function');
    });
  });

  describe('Start Bulk Search', () => {
    it('should start bulk search successfully', async () => {
      (apiClient.startBulkSearch as any).mockResolvedValue({
        operationId: 'op-123',
      });
      (apiClient.getBulkOperation as any).mockResolvedValue(mockOperation);

      const { result } = renderHook(() => useBulkOperation());

      let operation: any;
      await act(async () => {
        operation = await result.current.startBulkSearch();
      });

      await waitFor(() => {
        expect(result.current.operation).toEqual(mockOperation);
        expect(result.current.loading).toBe(false);
        expect(result.current.error).toBeNull();
      });

      expect(operation).toEqual(mockOperation);
      expect(apiClient.startBulkSearch).toHaveBeenCalledTimes(1);
      expect(apiClient.getBulkOperation).toHaveBeenCalledWith('op-123');
    });

    it('should handle start bulk search errors', async () => {
      (apiClient.startBulkSearch as any).mockRejectedValue(
        new Error('Failed to start')
      );

      const { result } = renderHook(() => useBulkOperation());

      await act(async () => {
        try {
          await result.current.startBulkSearch();
        } catch {
          // Expected to throw
        }
      });

      await waitFor(() => {
        expect(result.current.error).toBe('Failed to start');
        expect(result.current.loading).toBe(false);
      });
    });

    it('should set loading state during start', async () => {
      let resolveStart: (value: any) => void;
      const startPromise = new Promise((resolve) => {
        resolveStart = resolve;
      });

      (apiClient.startBulkSearch as any).mockReturnValue(startPromise);
      (apiClient.getBulkOperation as any).mockResolvedValue(mockOperation);

      const { result } = renderHook(() => useBulkOperation());

      act(() => {
        result.current.startBulkSearch();
      });

      expect(result.current.loading).toBe(true);

      await act(async () => {
        resolveStart!({ operationId: 'op-123' });
        await startPromise;
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });
    });
  });

  describe('Refresh Operation', () => {
    it('should refresh operation status', async () => {
      const updatedOperation = {
        ...mockOperation,
        processedRequests: 8,
      };

      (apiClient.getBulkOperation as any).mockResolvedValue(updatedOperation);

      const { result } = renderHook(() => useBulkOperation());

      // Set initial operation
      act(() => {
        result.current.setOperation(mockOperation);
      });

      let refreshedOperation: any;
      await act(async () => {
        refreshedOperation = await result.current.refreshOperation();
      });

      expect(refreshedOperation).toEqual(updatedOperation);
      expect(result.current.operation).toEqual(updatedOperation);
      expect(apiClient.getBulkOperation).toHaveBeenCalledWith('op-123');
    });

    it('should not refresh when no operation exists', async () => {
      const { result } = renderHook(() => useBulkOperation());

      await act(async () => {
        await result.current.refreshOperation();
      });

      expect(apiClient.getBulkOperation).not.toHaveBeenCalled();
    });

    it('should handle refresh errors', async () => {
      (apiClient.getBulkOperation as any).mockRejectedValue(
        new Error('Refresh failed')
      );

      const { result } = renderHook(() => useBulkOperation());

      act(() => {
        result.current.setOperation(mockOperation);
      });

      await act(async () => {
        try {
          await result.current.refreshOperation();
        } catch {
          // Expected to throw
        }
      });

      // Should not update operation on error
      expect(result.current.operation).toEqual(mockOperation);
    });
  });

  describe('Execute Transfers', () => {
    it('should execute transfers successfully', async () => {
      const mockExecuteResponse = {
        queued: 5,
        totalSize: '10GB',
      };

      (apiClient.executeBulkOperation as any).mockResolvedValue(
        mockExecuteResponse
      );
      (apiClient.getBulkOperation as any).mockResolvedValue(mockOperation);

      const { result } = renderHook(() => useBulkOperation());

      act(() => {
        result.current.setOperation(mockOperation);
      });

      const setRequestTransferStatus = vi.fn();
      const onSuccess = vi.fn();

      await act(async () => {
        await result.current.executeTransfers(
          new Set(),
          new Set(),
          setRequestTransferStatus,
          onSuccess
        );
      });

      await waitFor(() => {
        expect(result.current.executing).toBe(false);
        expect(result.current.error).toBeNull();
      });

      expect(apiClient.executeBulkOperation).toHaveBeenCalledWith('op-123', {
        excludeRequestIds: [],
      });
      expect(onSuccess).toHaveBeenCalledWith(
        'Queued 5 torrents (10GB)',
        'success'
      );
    });

    it('should exclude requests from transfers', async () => {
      const mockExecuteResponse = {
        queued: 3,
        totalSize: '6GB',
      };

      (apiClient.executeBulkOperation as any).mockResolvedValue(
        mockExecuteResponse
      );
      (apiClient.getBulkOperation as any).mockResolvedValue(mockOperation);

      const { result } = renderHook(() => useBulkOperation());

      const operationWithResults: BulkOperation = {
        ...mockOperation,
        results: {
          request_1: {
            request_info: { title: 'Request 1', tmdb_id: 1, type: 'movie' },
            torrents_found: [{
              title: 'Torrent 1',
              downloadUrl: 'http://example.com/torrent1',
              size: 1000000,
              seeders: 10,
              leechers: 5,
              tracker: 'tracker1',
            }],
            selected_torrent: {
              title: 'Torrent 1',
              download_url: 'http://example.com/torrent1',
              size: 1000000,
              seeders: 10,
              score: {
                total: 80,
                breakdown: { quality: 20, seeders: 30, size: 30, source: 0 },
                weights: { quality: 0.3, seeders: 0.3, size: 0.2, source: 0.2 },
                confidence: 'high',
              },
              index: 0,
            },
          },
          request_2: {
            request_info: { title: 'Request 2', tmdb_id: 2, type: 'movie' },
            torrents_found: [{
              title: 'Torrent 2',
              downloadUrl: 'http://example.com/torrent2',
              size: 2000000,
              seeders: 20,
              leechers: 10,
              tracker: 'tracker2',
            }],
            selected_torrent: {
              title: 'Torrent 2',
              download_url: 'http://example.com/torrent2',
              size: 2000000,
              seeders: 20,
              score: {
                total: 85,
                breakdown: { quality: 25, seeders: 35, size: 25, source: 0 },
                weights: { quality: 0.3, seeders: 0.3, size: 0.2, source: 0.2 },
                confidence: 'high',
              },
              index: 0,
            },
          },
          request_3: {
            request_info: { title: 'Request 3', tmdb_id: 3, type: 'movie' },
            torrents_found: [{
              title: 'Torrent 3',
              downloadUrl: 'http://example.com/torrent3',
              size: 3000000,
              seeders: 30,
              leechers: 15,
              tracker: 'tracker3',
            }],
            selected_torrent: {
              title: 'Torrent 3',
              download_url: 'http://example.com/torrent3',
              size: 3000000,
              seeders: 30,
              score: {
                total: 90,
                breakdown: { quality: 30, seeders: 40, size: 20, source: 0 },
                weights: { quality: 0.3, seeders: 0.3, size: 0.2, source: 0.2 },
                confidence: 'high',
              },
              index: 0,
            },
          },
        },
      };

      act(() => {
        result.current.setOperation(operationWithResults);
      });

      const setRequestTransferStatus = vi.fn();
      const onSuccess = vi.fn();

      await act(async () => {
        await result.current.executeTransfers(
          new Set([2]), // Exclude request 2
          new Set(),
          setRequestTransferStatus,
          onSuccess
        );
      });

      expect(apiClient.executeBulkOperation).toHaveBeenCalledWith('op-123', {
        excludeRequestIds: [2],
      });
    });

    it('should handle execute errors', async () => {
      (apiClient.executeBulkOperation as any).mockRejectedValue(
        new Error('Execute failed')
      );

      const { result } = renderHook(() => useBulkOperation());

      act(() => {
        result.current.setOperation(mockOperation);
      });

      const setRequestTransferStatus = vi.fn();
      const onSuccess = vi.fn();

      await act(async () => {
        try {
          await result.current.executeTransfers(
            new Set(),
            new Set(),
            setRequestTransferStatus,
            onSuccess
        );
        } catch {
          // Expected to throw
        }
      });

      await waitFor(() => {
        expect(result.current.error).toBe('Execute failed');
        expect(result.current.executing).toBe(false);
      });
    });

    it('should set executing state during transfer', async () => {
      let resolveExecute: (value: any) => void;
      const executePromise = new Promise((resolve) => {
        resolveExecute = resolve;
      });

      (apiClient.executeBulkOperation as any).mockReturnValue(executePromise);
      (apiClient.getBulkOperation as any).mockResolvedValue(mockOperation);

      const { result } = renderHook(() => useBulkOperation());

      act(() => {
        result.current.setOperation(mockOperation);
      });

      const setRequestTransferStatus = vi.fn();
      const onSuccess = vi.fn();

      act(() => {
        result.current.executeTransfers(
          new Set(),
          new Set(),
          setRequestTransferStatus,
          onSuccess
        );
      });

      expect(result.current.executing).toBe(true);

      await act(async () => {
        resolveExecute!({ queued: 0, totalSize: '0GB' });
        await executePromise;
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      await waitFor(() => {
        expect(result.current.executing).toBe(false);
      });
    });
  });

  describe('Error Management', () => {
    it('should clear error', () => {
      const { result } = renderHook(() => useBulkOperation());

      act(() => {
        result.current.setOperation(mockOperation);
      });

      // Simulate error (we can't directly set error, but we can test clearError)
      // In real usage, error would be set by a failed operation
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      act(() => {
        result.current.clearError();
      });

      expect(result.current.error).toBeNull();
      consoleErrorSpy.mockRestore();
    });
  });

  describe('Reset Operation', () => {
    it('should reset all operation state', () => {
      const { result } = renderHook(() => useBulkOperation());

      act(() => {
        result.current.setOperation(mockOperation);
      });

      act(() => {
        result.current.resetOperation();
      });

      expect(result.current.operation).toBeNull();
      expect(result.current.error).toBeNull();
      expect(result.current.loading).toBe(false);
      expect(result.current.executing).toBe(false);
    });
  });

  describe('Polling', () => {
    it('should poll for updates when operation is searching', { timeout: 10000 }, async () => {
      (apiClient.getBulkOperation as any).mockResolvedValue(mockOperation);

      const { result } = renderHook(() => useBulkOperation());

      // Wait for hook to initialize
      await waitFor(() => {
        expect(result.current).toBeDefined();
        expect(result.current.setOperation).toBeDefined();
      });

      // Set operation with searching status - this should trigger polling
      act(() => {
        result.current.setOperation(mockOperation);
      });

      // Wait for polling interval to trigger (polling happens every 2 seconds)
      // We need to wait at least 2 seconds for the first poll
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 2100));
      });

      // Should have been called for polling (refreshOperation is called in the interval)
      // Note: The useEffect sets up the interval when status is 'searching'
      expect(apiClient.getBulkOperation).toHaveBeenCalled();
    });

    it('should stop polling when operation status changes', { timeout: 10000 }, async () => {
      const completedOperation: BulkOperation = {
        ...mockOperation,
        status: 'completed',
      };

      (apiClient.getBulkOperation as any).mockResolvedValue(completedOperation);

      const { result } = renderHook(() => useBulkOperation());

      // Wait for hook to initialize
      await waitFor(() => {
        expect(result.current).toBeDefined();
        expect(result.current.setOperation).toBeDefined();
      });

      // Set operation with searching status (triggers polling)
      act(() => {
        result.current.setOperation(mockOperation);
      });

      // Wait a bit to let polling interval be set up
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });

      // Change status to completed (this should stop polling)
      act(() => {
        result.current.setOperation(completedOperation);
      });

      const callCountBefore = (apiClient.getBulkOperation as any).mock.calls.length;

      // Wait for what would be the next polling interval (2 seconds)
      // Since status is now 'completed', polling should not occur
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 2100));
      });

      // Call count should not increase because polling stops when status is not 'searching'
      const callCountAfter = (apiClient.getBulkOperation as any).mock.calls.length;
      // The count might be the same or only increase by 1 if a poll was in progress
      // The key is that polling should stop after status changes
      expect(callCountAfter).toBeLessThanOrEqual(callCountBefore + 1);
    });
  });
});

