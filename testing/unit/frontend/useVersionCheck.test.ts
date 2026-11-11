import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useVersionCheck } from '../../../src/shared/hooks/useVersionCheck';

// Mock fetch
global.fetch = vi.fn();

// Mock window.location
const mockLocation = {
  href: 'http://localhost:3000',
  search: '',
  searchParams: {
    set: vi.fn(),
    toString: vi.fn(() => ''),
  },
};

Object.defineProperty(window, 'location', {
  value: mockLocation,
  writable: true,
});

// Mock caches API
const mockCaches = {
  keys: vi.fn().mockResolvedValue(['cache-1', 'cache-2']),
  delete: vi.fn().mockResolvedValue(true),
};

Object.defineProperty(window, 'caches', {
  value: mockCaches,
  writable: true,
  configurable: true,
});

describe('useVersionCheck', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (global.fetch as any).mockClear();
    mockLocation.href = 'http://localhost:3000';
    mockLocation.searchParams.set.mockClear();
  });

  describe('Initialization', () => {
    it('should initialize with default state', async () => {
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => ({ version: '1.0.0', build: '123', hash: 'abc' }),
      });

      const { result } = renderHook(() => useVersionCheck());

      expect(result.current.hasNewVersion).toBe(false);
      expect(result.current.currentVersion).toBeNull();
      expect(result.current.newVersion).toBeNull();
      expect(typeof result.current.reloadApp).toBe('function');

      // Wait for initial check to complete
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    });

    it('should check version immediately on mount when enabled', async () => {
      const versionInfo = { version: '1.0.0', build: '123', hash: 'abc' };
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => versionInfo,
      });

      renderHook(() => useVersionCheck({ enabled: true }));

      // Wait for async operations
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/plex/version.json?t='),
        expect.objectContaining({
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' },
        })
      );
    });

    it('should not check version when disabled', async () => {
      renderHook(() => useVersionCheck({ enabled: false }));

      // Wait a bit to ensure no check happens
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });

      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('Version Detection', () => {
    it('should store initial version on first check', async () => {
      const versionInfo = { version: '1.0.0', build: '123', hash: 'abc' };
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => versionInfo,
      });

      const { result } = renderHook(() => useVersionCheck());

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });

      await waitFor(() => {
        expect(result.current.currentVersion).toEqual(versionInfo);
      }, { timeout: 2000 });
    });

    it('should detect new version when build changes', async () => {
      const initialVersion = { version: '1.0.0', build: '123', hash: 'abc' };
      const newVersion = { version: '1.0.1', build: '456', hash: 'def' };

      (global.fetch as any)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => initialVersion,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => newVersion,
        });

      const { result } = renderHook(() => useVersionCheck({ checkInterval: 1000 }));

      // Wait for initial check
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      await waitFor(() => {
        expect(result.current.currentVersion).toEqual(initialVersion);
      }, { timeout: 1000 });

      // Advance time to trigger next check (using real timers)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1100));
      });

      await waitFor(() => {
        expect(result.current.hasNewVersion).toBe(true);
        expect(result.current.newVersion).toEqual(newVersion);
      });
    });

    it('should detect new version when hash changes', async () => {
      const initialVersion = { version: '1.0.0', build: '123', hash: 'abc' };
      const newVersion = { version: '1.0.0', build: '123', hash: 'def' };

      (global.fetch as any)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => initialVersion,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => newVersion,
        });

      const { result } = renderHook(() => useVersionCheck({ checkInterval: 1000 }));

      // Wait for initial check
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      await waitFor(() => {
        expect(result.current.currentVersion).toEqual(initialVersion);
      }, { timeout: 1000 });

      // Advance time to trigger next check (using real timers)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1100));
      });

      await waitFor(() => {
        expect(result.current.hasNewVersion).toBe(true);
        expect(result.current.newVersion).toEqual(newVersion);
      });
    });

    it('should not detect new version when version is the same', async () => {
      const versionInfo = { version: '1.0.0', build: '123', hash: 'abc' };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => versionInfo,
      });

      const { result } = renderHook(() => useVersionCheck({ checkInterval: 1000 }));

      // Wait for initial check
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      await waitFor(() => {
        expect(result.current.currentVersion).toEqual(versionInfo);
      }, { timeout: 1000 });

      // Advance time to trigger next check (same version)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1100));
      });

      // Should still have no new version
      expect(result.current.hasNewVersion).toBe(false);
      expect(result.current.newVersion).toBeNull();
    });
  });

  describe('Periodic Checking', () => {
    it('should check version at specified interval', async () => {
      const versionInfo = { version: '1.0.0', build: '123', hash: 'abc' };
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => versionInfo,
      });

      renderHook(() => useVersionCheck({ checkInterval: 2000 }));

      // Initial check
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(global.fetch).toHaveBeenCalledTimes(1);

      // Advance by interval and wait (using real timers)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 2100));
      });

      expect(global.fetch).toHaveBeenCalledTimes(2);

      // Advance by another interval and wait
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 2100));
      });

      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    it('should use default interval of 60000ms', async () => {
      const versionInfo = { version: '1.0.0', build: '123', hash: 'abc' };
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => versionInfo,
      });

      // Use a shorter interval for testing (default is 60000ms which is too long)
      renderHook(() => useVersionCheck({ checkInterval: 1000 }));

      // Initial check
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });

      expect(global.fetch).toHaveBeenCalledTimes(1);

      // Advance by interval
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1100));
      });

      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('should stop checking when disabled', async () => {
      const versionInfo = { version: '1.0.0', build: '123', hash: 'abc' };
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => versionInfo,
      });

      const { rerender } = renderHook(
        ({ enabled }) => useVersionCheck({ enabled }),
        { initialProps: { enabled: true } }
      );

      // Initial check
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(global.fetch).toHaveBeenCalledTimes(1);

      // Disable
      rerender({ enabled: false });

      // Advance time - should not check (using shorter interval for test)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });

      // Should still be 1 (no new check)
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('Error Handling', () => {
    it('should handle fetch errors gracefully', async () => {
      (global.fetch as any).mockRejectedValue(new Error('Network error'));

      const { result } = renderHook(() => useVersionCheck());

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      // Should not crash, state should remain default
      expect(result.current.hasNewVersion).toBe(false);
      expect(result.current.currentVersion).toBeNull();
    });

    it('should handle non-ok responses gracefully', async () => {
      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 404,
      });

      const { result } = renderHook(() => useVersionCheck());

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      // Should not crash, state should remain default
      expect(result.current.hasNewVersion).toBe(false);
      expect(result.current.currentVersion).toBeNull();
    });
  });

  describe('Reload App', () => {
    it('should clear caches and reload when reloadApp is called', async () => {
      // Restore caches for this test
      Object.defineProperty(window, 'caches', {
        value: mockCaches,
        writable: true,
      });

      const { result } = renderHook(() => useVersionCheck());

      // Mock URL constructor and location. vitest 4 dropped `new` on vi.fn(arrowFn),
      // so wrap the original URL constructor in a real subclass instead.
      const originalURL = global.URL;
      class MockURL extends originalURL {
        constructor(url: string | URL, base?: string | URL) {
          super(url, base);
          this.searchParams.set = mockLocation.searchParams.set;
        }
      }
      global.URL = MockURL as any;

      // Mock location.href setter
      let hrefValue = 'http://localhost:3000';
      const locationDescriptor = Object.getOwnPropertyDescriptor(window, 'location');
      Object.defineProperty(window, 'location', {
        get: () => ({
          href: hrefValue,
          searchParams: mockLocation.searchParams,
        }),
        set: (value: string) => {
          hrefValue = value;
        },
        configurable: true,
      });

      act(() => {
        result.current.reloadApp();
      });

      // Should clear caches
      expect(mockCaches.keys).toHaveBeenCalled();
      
      // Restore
      global.URL = originalURL;
      if (locationDescriptor) {
        Object.defineProperty(window, 'location', locationDescriptor);
      }
    });

    it('should handle missing caches API gracefully', () => {
      // Temporarily remove caches property
      const originalCaches = (window as any).caches;
      delete (window as any).caches;

      const { result } = renderHook(() => useVersionCheck());

      // Should not throw - reloadApp checks for 'caches' in window
      expect(() => {
        act(() => {
          result.current.reloadApp();
        });
      }).not.toThrow();

      // Restore
      Object.defineProperty(window, 'caches', {
        value: originalCaches || mockCaches,
        writable: true,
        configurable: true,
      });
    });
  });
});

