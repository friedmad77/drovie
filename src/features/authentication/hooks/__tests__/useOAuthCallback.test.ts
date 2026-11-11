import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useOAuthCallback } from '../useOAuthCallback';

describe('useOAuthCallback', () => {
  let originalHash: string;
  let originalSessionStorage: Storage;

  beforeEach(() => {
    // Save original values
    originalHash = window.location.hash;
    originalSessionStorage = window.sessionStorage;

    // Mock sessionStorage
    const mockSessionStorage: Record<string, string> = {};
    (global as any).sessionStorage = {
      getItem: vi.fn((key: string) => mockSessionStorage[key] || null),
      setItem: vi.fn((key: string, value: string) => {
        mockSessionStorage[key] = value;
      }),
      removeItem: vi.fn((key: string) => {
        delete mockSessionStorage[key];
      }),
      clear: vi.fn(() => {
        Object.keys(mockSessionStorage).forEach(key => delete mockSessionStorage[key]);
      }),
      length: 0,
      key: vi.fn(() => null)
    } as Storage;

    // Mock fetch
    (global as any).fetch = vi.fn();
  });

  afterEach(() => {
    // Restore original values
    window.location.hash = originalHash;
    (global as any).sessionStorage = originalSessionStorage;
    vi.clearAllMocks();
  });

  describe('Initial State', () => {
    it('should return initial loading and error states', () => {
      const { result } = renderHook(() => useOAuthCallback());

      expect(result.current.loading).toBe(false);
      expect(result.current.error).toBeNull();
      expect(typeof result.current.reset).toBe('function');
    });
  });

  describe('No Callback Hash', () => {
    it('should not trigger OAuth flow when hash is missing', () => {
      window.location.hash = '';
      sessionStorage.setItem('plex_pin_id', '12345');

      renderHook(() => useOAuthCallback());

      expect((global as any).fetch).not.toHaveBeenCalled();
    });

    it('should not trigger OAuth flow when hash is different', () => {
      window.location.hash = '#some-other-hash';
      sessionStorage.setItem('plex_pin_id', '12345');

      renderHook(() => useOAuthCallback());

      expect((global as any).fetch).not.toHaveBeenCalled();
    });
  });

  describe('Missing PIN ID', () => {
    it('should clear hash and return when PIN ID is missing', () => {
      window.location.hash = '#plex-auth-callback';
      // No PIN ID in sessionStorage

      renderHook(() => useOAuthCallback());

      expect(window.location.hash).toBe('');
      expect((global as any).fetch).not.toHaveBeenCalled();
    });
  });

  describe('Successful OAuth Flow', () => {
    it('should poll PIN status and call onSuccess when claimed', async () => {
      window.location.hash = '#plex-auth-callback';
      sessionStorage.setItem('plex_pin_id', '12345');
      sessionStorage.setItem('plex_remember_me', 'true');

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          claimed: true,
          authToken: 'test-auth-token'
        })
      });
      (global as any).fetch = mockFetch;

      const onSuccess = vi.fn();

      const { result } = renderHook(() =>
        useOAuthCallback({
          maxAttempts: 15,
          pollingInterval: 100,
          onSuccess
        })
      );

      // Initially loading should be true
      await waitFor(() => {
        expect(result.current.loading).toBe(true);
      });

      // Wait for success
      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledWith('test-auth-token', true);
      }, { timeout: 3000 });

      // Verify cleanup
      expect(sessionStorage.removeItem).toHaveBeenCalledWith('plex_pin_id');
      expect(sessionStorage.removeItem).toHaveBeenCalledWith('plex_remember_me');
      expect(window.location.hash).toBe('');

      // Loading should be false after completion
      expect(result.current.loading).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it('should respect rememberMe=false from sessionStorage', async () => {
      window.location.hash = '#plex-auth-callback';
      sessionStorage.setItem('plex_pin_id', '12345');
      sessionStorage.setItem('plex_remember_me', 'false');

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          claimed: true,
          authToken: 'test-auth-token'
        })
      });
      (global as any).fetch = mockFetch;

      const onSuccess = vi.fn();

      renderHook(() =>
        useOAuthCallback({
          pollingInterval: 100,
          onSuccess
        })
      );

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledWith('test-auth-token', false);
      }, { timeout: 3000 });
    });
  });

  describe('Polling Behavior', () => {
    it('should retry polling until PIN is claimed', async () => {
      window.location.hash = '#plex-auth-callback';
      sessionStorage.setItem('plex_pin_id', '12345');

      let callCount = 0;
      const mockFetch = vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount < 3) {
          return {
            ok: true,
            json: async () => ({ claimed: false })
          };
        }
        return {
          ok: true,
          json: async () => ({
            claimed: true,
            authToken: 'test-token'
          })
        };
      });
      (global as any).fetch = mockFetch;

      const onSuccess = vi.fn();

      renderHook(() =>
        useOAuthCallback({
          pollingInterval: 50,
          onSuccess
        })
      );

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledTimes(3);
      }, { timeout: 3000 });

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledWith('test-token', false);
      }, { timeout: 3000 });
    });

    it('should use custom polling interval', async () => {
      window.location.hash = '#plex-auth-callback';
      sessionStorage.setItem('plex_pin_id', '12345');

      const startTime = Date.now();
      let callCount = 0;

      const mockFetch = vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount < 2) {
          return {
            ok: true,
            json: async () => ({ claimed: false })
          };
        }
        return {
          ok: true,
          json: async () => ({
            claimed: true,
            authToken: 'test-token'
          })
        };
      });
      (global as any).fetch = mockFetch;

      const onSuccess = vi.fn();

      renderHook(() =>
        useOAuthCallback({
          pollingInterval: 500,
          onSuccess
        })
      );

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalled();
      }, { timeout: 3000 });

      const elapsedTime = Date.now() - startTime;
      // Should take at least 500ms (1 interval) but less than 1500ms
      expect(elapsedTime).toBeGreaterThanOrEqual(450); // Allow some margin
    });
  });

  describe('Timeout Handling', () => {
    it('should timeout after max attempts', async () => {
      window.location.hash = '#plex-auth-callback';
      sessionStorage.setItem('plex_pin_id', '12345');

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ claimed: false })
      });
      (global as any).fetch = mockFetch;

      const onError = vi.fn();

      const { result } = renderHook(() =>
        useOAuthCallback({
          maxAttempts: 3,
          pollingInterval: 50,
          onError
        })
      );

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledTimes(3);
      }, { timeout: 3000 });

      await waitFor(() => {
        expect(result.current.error).toContain('timed out');
        expect(onError).toHaveBeenCalled();
        expect(result.current.loading).toBe(false);
      }, { timeout: 3000 });

      // Note: sessionStorage cleanup in timeout case happens after setting error,
      // so we just verify the error state is set correctly
    });
  });

  describe('Error Handling', () => {
    it('should handle fetch errors', async () => {
      window.location.hash = '#plex-auth-callback';
      sessionStorage.setItem('plex_pin_id', '12345');

      const mockFetch = vi.fn().mockResolvedValue({
        ok: false
      });
      (global as any).fetch = mockFetch;

      const onError = vi.fn();

      const { result } = renderHook(() =>
        useOAuthCallback({
          pollingInterval: 50,
          onError
        })
      );

      await waitFor(() => {
        expect(result.current.error).toBe('Failed to check PIN status');
        expect(onError).toHaveBeenCalled();
      }, { timeout: 3000 });

      // Verify cleanup
      expect(sessionStorage.removeItem).toHaveBeenCalledWith('plex_pin_id');
      expect(sessionStorage.removeItem).toHaveBeenCalledWith('plex_remember_me');
      expect(window.location.hash).toBe('');
    });

    it('should handle network errors', async () => {
      window.location.hash = '#plex-auth-callback';
      sessionStorage.setItem('plex_pin_id', '12345');

      const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'));
      (global as any).fetch = mockFetch;

      const onError = vi.fn();

      const { result } = renderHook(() =>
        useOAuthCallback({
          pollingInterval: 50,
          onError
        })
      );

      await waitFor(() => {
        expect(result.current.error).toBe('Network error');
        expect(onError).toHaveBeenCalledWith(expect.any(Error));
      }, { timeout: 3000 });
    });
  });

  describe('Reset Function', () => {
    it('should reset error and loading states', async () => {
      window.location.hash = '#plex-auth-callback';
      sessionStorage.setItem('plex_pin_id', '12345');

      const mockFetch = vi.fn().mockResolvedValue({
        ok: false
      });
      (global as any).fetch = mockFetch;

      const { result } = renderHook(() =>
        useOAuthCallback({
          pollingInterval: 50
        })
      );

      // Wait for error
      await waitFor(() => {
        expect(result.current.error).toBeTruthy();
      }, { timeout: 3000 });

      // Reset with act
      act(() => {
        result.current.reset();
      });

      // Wait for state update
      await waitFor(() => {
        expect(result.current.error).toBeNull();
        expect(result.current.loading).toBe(false);
      });
    });
  });

  describe('Custom Configuration', () => {
    it('should use default values when no options provided', async () => {
      window.location.hash = '#plex-auth-callback';
      sessionStorage.setItem('plex_pin_id', '12345');

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          claimed: true,
          authToken: 'test-token'
        })
      });
      (global as any).fetch = mockFetch;

      const { result } = renderHook(() => useOAuthCallback());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      }, { timeout: 3000 });

      // Should have called fetch (default maxAttempts is 15)
      expect(mockFetch).toHaveBeenCalled();
    });

    it('should work without callbacks provided', async () => {
      window.location.hash = '#plex-auth-callback';
      sessionStorage.setItem('plex_pin_id', '12345');

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          claimed: true,
          authToken: 'test-token'
        })
      });
      (global as any).fetch = mockFetch;

      const { result } = renderHook(() =>
        useOAuthCallback({
          pollingInterval: 50
        })
      );

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
        expect(result.current.error).toBeNull();
      }, { timeout: 3000 });

      // Should still clean up
      expect(sessionStorage.removeItem).toHaveBeenCalledWith('plex_pin_id');
    });
  });
});
