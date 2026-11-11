import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { SettingsProvider, useSettings } from '../../../src/shared/contexts/SettingsContext';
import { useAuth } from '../../../src/features/authentication/AuthContext';

// Mock dependencies
vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: vi.fn(),
}));

// Mock GraphQL SDK - always fail so tests use REST fallback
// This maintains backwards compatibility with existing tests
const mockPublicSettings = vi.fn();
vi.mock('../../../src/shared/graphql', () => ({
  sdk: {
    PublicSettings: () => mockPublicSettings(),
  },
  PublicSettingsQuery: {},
}));

// Mock localStorage
const mockLocalStorage = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
};

Object.defineProperty(window, 'localStorage', {
  value: mockLocalStorage,
  writable: true,
});

// Test component
const TestComponent = () => {
  const settings = useSettings();
  return (
    <div>
      <div data-testid="loading">{settings.loading ? 'loading' : 'not-loading'}</div>
      <div data-testid="error">{settings.error || 'null'}</div>
      <div data-testid="setting-value">{settings.getSetting('test_key', 'default')}</div>
      <div data-testid="request-stats">{settings.isRequestStatsEnabled ? 'true' : 'false'}</div>
    </div>
  );
};

describe('SettingsContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLocalStorage.getItem.mockReturnValue('test-token');
    globalThis.fetch = vi.fn();
    // Make GraphQL SDK fail so tests use REST fallback (maintains backwards compatibility)
    mockPublicSettings.mockRejectedValue(new Error('GraphQL not available in tests'));
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  describe('Initialization', () => {
    it('should provide settings context', () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: false,
        token: null,
        loading: false,
      });

      render(
        <SettingsProvider>
          <TestComponent />
        </SettingsProvider>
      );

      expect(screen.getByTestId('loading')).toBeTruthy();
      expect(screen.getByTestId('setting-value')).toBeTruthy();
    });

    it('should set default values when not authenticated', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: false,
        token: null,
        loading: false,
      });

      render(
        <SettingsProvider>
          <TestComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('loading').textContent).toBe('not-loading');
      });

      // Should have default values
      expect(screen.getByTestId('request-stats').textContent).toBe('true');
    });

    it('should fetch settings when authenticated', async () => {
      const mockSettings = {
        enable_request_statistics: 'true',
        enable_trending_movies: 'false',
        enable_tv_shows: 'true',
      };

      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => mockSettings,
      });

      render(
        <SettingsProvider>
          <TestComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith('/api/settings/public', {
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer test-token',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByTestId('loading').textContent).toBe('not-loading');
      });
    });

    it('should include auth token in request when authenticated', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      render(
        <SettingsProvider>
          <TestComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith(
          '/api/settings/public',
          expect.objectContaining({
            headers: expect.objectContaining({
              Authorization: 'Bearer test-token',
            }),
          })
        );
      });
    });

    it('should not fetch when token is not available', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: null,
        loading: false,
      });

      render(
        <SettingsProvider>
          <TestComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('loading').textContent).toBe('not-loading');
      });

      // Should NOT have called fetch because token is null
      expect(globalThis.fetch).not.toHaveBeenCalled();
      // Should have default values
      expect(screen.getByTestId('request-stats').textContent).toBe('true');
    });
  });

  describe('Error Handling', () => {
    it('should handle fetch errors gracefully', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Network error'));

      const TestErrorComponent = () => {
        const settings = useSettings();
        return (
          <div>
            <div data-testid="error">{settings.error || 'null'}</div>
            <div data-testid="loading">{settings.loading ? 'loading' : 'not-loading'}</div>
          </div>
        );
      };

      render(
        <SettingsProvider>
          <TestErrorComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('loading').textContent).toBe('not-loading');
      });

      await waitFor(() => {
        expect(screen.getByTestId('error').textContent).toBe('Network error');
      });
    });

    it('should set default values on fetch error', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Network error'));

      render(
        <SettingsProvider>
          <TestComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('loading').textContent).toBe('not-loading');
      });

      // Should have default values even on error
      expect(screen.getByTestId('request-stats').textContent).toBe('true');
    });

    it('should handle non-ok response', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

      const TestErrorComponent = () => {
        const settings = useSettings();
        return (
          <div>
            <div data-testid="error">{settings.error || 'null'}</div>
          </div>
        );
      };

      render(
        <SettingsProvider>
          <TestErrorComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('error').textContent).toBe('Failed to fetch settings via REST');
      });
    });
  });

  describe('getSetting', () => {
    it('should return setting value when present', async () => {
      const mockSettings = {
        test_key: 'test_value',
      };

      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => mockSettings,
      });

      const TestGetSettingComponent = () => {
        const settings = useSettings();
        return <div data-testid="setting-value">{settings.getSetting('test_key', 'default')}</div>;
      };

      render(
        <SettingsProvider>
          <TestGetSettingComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('setting-value').textContent).toBe('test_value');
      });
    });

    it('should return default value when setting not present', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      const TestGetSettingComponent = () => {
        const settings = useSettings();
        return <div data-testid="setting-value">{settings.getSetting('missing_key', 'default_value')}</div>;
      };

      render(
        <SettingsProvider>
          <TestGetSettingComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('setting-value').textContent).toBe('default_value');
      });
    });

    it('should use "false" as default when no default provided', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      const TestGetSettingComponent = () => {
        const settings = useSettings();
        return <div data-testid="setting-value">{settings.getSetting('missing_key')}</div>;
      };

      render(
        <SettingsProvider>
          <TestGetSettingComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('setting-value').textContent).toBe('false');
      });
    });
  });

  describe('Convenience Boolean Flags', () => {
    const booleanFlags = [
      { key: 'enable_request_statistics', flag: 'isRequestStatsEnabled' },
      { key: 'enable_trending_movies', flag: 'isTrendingMoviesEnabled' },
      { key: 'enable_featured_tv_shows', flag: 'isFeaturedTVShowsEnabled' },
      { key: 'enable_in_theaters', flag: 'isInTheatersEnabled' },
      { key: 'enable_streaming_movies', flag: 'isStreamingMoviesEnabled' },
      { key: 'enable_streaming_tv_shows', flag: 'isStreamingTVShowsEnabled' },
      { key: 'enable_recently_added_tv_shows', flag: 'isRecentlyAddedTVShowsEnabled' },
      { key: 'enable_recently_added', flag: 'isRecentlyAddedEnabled' },
      { key: 'show_related_movies', flag: 'isRelatedMoviesEnabled' },
      { key: 'enable_torrent_search', flag: 'isTorrentSearchEnabled' },
      { key: 'curated_lists_enabled', flag: 'isCuratedListsEnabled' },
      { key: 'enable_curated_lists_promo', flag: 'isCuratedListsPromoEnabled' },
      // Note: isTVShowsEnabled is always true (feature flag removed), so not tested here
    ];

    booleanFlags.forEach(({ key, flag }) => {
      it(`should correctly compute ${flag} when setting is "true"`, async () => {
        const mockSettings = {
          [key]: 'true',
        };

        (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
          isAuthenticated: true,
          token: 'test-token',
          loading: false,
        });

        (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
          ok: true,
          json: async () => mockSettings,
        });

        const TestFlagComponent = () => {
          const settings = useSettings();
          const flagValue = (settings as Record<string, boolean>)[flag];
          return <div data-testid="flag-value">{flagValue ? 'true' : 'false'}</div>;
        };

        render(
          <SettingsProvider>
            <TestFlagComponent />
          </SettingsProvider>
        );

        await waitFor(() => {
          expect(screen.getByTestId('flag-value').textContent).toBe('true');
        });
      });

      it(`should correctly compute ${flag} when setting is "false"`, async () => {
        const mockSettings = {
          [key]: 'false',
        };

        (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
          isAuthenticated: true,
          token: 'test-token',
          loading: false,
        });

        (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
          ok: true,
          json: async () => mockSettings,
        });

        const TestFlagComponent = () => {
          const settings = useSettings();
          const flagValue = (settings as Record<string, boolean>)[flag];
          return <div data-testid="flag-value">{flagValue ? 'true' : 'false'}</div>;
        };

        render(
          <SettingsProvider>
            <TestFlagComponent />
          </SettingsProvider>
        );

        await waitFor(() => {
          expect(screen.getByTestId('flag-value').textContent).toBe('false');
        });
      });

      it(`should correctly compute ${flag} when setting is missing`, async () => {
        (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
          isAuthenticated: true,
          token: 'test-token',
          loading: false,
        });

        (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
          ok: true,
          json: async () => ({}),
        });

        const TestFlagComponent = () => {
          const settings = useSettings();
          const flagValue = (settings as Record<string, boolean>)[flag];
          return <div data-testid="flag-value">{flagValue ? 'true' : 'false'}</div>;
        };

        render(
          <SettingsProvider>
            <TestFlagComponent />
          </SettingsProvider>
        );

        await waitFor(() => {
          expect(screen.getByTestId('flag-value').textContent).toBe('false');
        });
      });
    });
  });

  describe('refreshSettings', () => {
    it('should refresh settings when called', async () => {
      const mockSettings1 = {
        enable_request_statistics: 'true',
      };

      const mockSettings2 = {
        enable_request_statistics: 'false',
      };

      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockSettings1,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockSettings2,
        });

      const TestRefreshComponent = () => {
        const settings = useSettings();
        return (
          <div>
            <button onClick={() => settings.refreshSettings()} data-testid="refresh-button">
              Refresh
            </button>
            <div data-testid="setting-value">{settings.getSetting('enable_request_statistics', 'false')}</div>
          </div>
        );
      };

      render(
        <SettingsProvider>
          <TestRefreshComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('setting-value').textContent).toBe('true');
      });

      const refreshButton = screen.getByTestId('refresh-button');
      await act(async () => {
        refreshButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('setting-value').textContent).toBe('false');
      });
    });

    it('should handle errors during refresh', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ enable_request_statistics: 'true' }),
        })
        .mockRejectedValueOnce(new Error('Refresh error'));

      const TestRefreshComponent = () => {
        const settings = useSettings();
        return (
          <div>
            <button onClick={() => settings.refreshSettings()} data-testid="refresh-button">
              Refresh
            </button>
            <div data-testid="error">{settings.error || 'null'}</div>
          </div>
        );
      };

      render(
        <SettingsProvider>
          <TestRefreshComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('error').textContent).toBe('null');
      });

      const refreshButton = screen.getByTestId('refresh-button');
      await act(async () => {
        refreshButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('error').textContent).toBe('Refresh error');
      });
    });
  });

  describe('Authentication Dependency', () => {
    it('should refetch when authentication state changes', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: false,
        token: null,
        loading: false,
      });

      const { rerender } = render(
        <SettingsProvider>
          <TestComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('loading').textContent).toBe('not-loading');
      });

      // Change to authenticated - need to set up fetch before the change
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ enable_request_statistics: 'true' }),
      });

      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        isAuthenticated: true,
        token: 'test-token',
        loading: false,
      });

      // Trigger re-render using rerender from the first render
      rerender(
        <SettingsProvider>
          <TestComponent />
        </SettingsProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalled();
      });
    });
  });
});

