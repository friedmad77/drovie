import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from '../../../src/features/authentication/AuthContext';

// Mock react-router-dom
const mockNavigate = vi.fn();
const mockLocation = { pathname: '/test', search: '', hash: '', state: null };

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useLocation: () => mockLocation,
  };
});

// Mock UIContext
const mockToast = {
  showToast: vi.fn(),
  hideToast: vi.fn(),
};

const mockUIContextValue = {
  state: {
    modals: {
      trailerModal: { isOpen: false },
      processingModal: { isOpen: false },
      torrentSearchModal: { isOpen: false },
      blockedMoviesModal: { isOpen: false },
      listsManagementModal: { isOpen: false },
    },
    toast: {
      message: '',
      type: 'info' as const,
      isVisible: false,
      duration: 3000,
    },
    loading: {
      global: false,
      operations: {},
    },
  },
  dispatch: vi.fn(),
  modals: {
    openTrailerModal: vi.fn(),
    closeTrailerModal: vi.fn(),
    openProcessingModal: vi.fn(),
    updateProcessingModal: vi.fn(),
    closeProcessingModal: vi.fn(),
    openTorrentSearchModal: vi.fn(),
    closeTorrentSearchModal: vi.fn(),
    openBlockedMoviesModal: vi.fn(),
    closeBlockedMoviesModal: vi.fn(),
  },
  toast: mockToast,
  loading: {
    setGlobalLoading: vi.fn(),
    setOperationLoading: vi.fn(),
    isOperationLoading: vi.fn().mockReturnValue(false),
  },
};

vi.mock('../../../src/shared/contexts/UIContext', async () => {
  const actual = await vi.importActual('../../../src/shared/contexts/UIContext');
  return {
    ...actual,
    useUI: () => mockUIContextValue,
  };
});

// Mock apiClient - must be defined before the mock
const mockOnTokenExpired = vi.fn();

vi.mock('../../../src/shared/utils/apiClient', () => ({
  apiClient: {
    setOnTokenExpired: (callback: () => void) => {
      mockOnTokenExpired(callback);
    },
  },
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

// Test component that uses AuthContext
const TestComponent = () => {
  const auth = useAuth();
  return (
    <div>
      <div data-testid="user">{auth.user ? auth.user.username : 'null'}</div>
      <div data-testid="token">{auth.token || 'null'}</div>
      <div data-testid="loading">{auth.loading ? 'loading' : 'not-loading'}</div>
      <div data-testid="error">{auth.error || 'null'}</div>
      <div data-testid="isAuthenticated">{auth.isAuthenticated ? 'true' : 'false'}</div>
      <div data-testid="autoLoginUser">{auth.autoLoginUser ? auth.autoLoginUser.username : 'null'}</div>
    </div>
  );
};

describe('AuthContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLocalStorage.getItem.mockReturnValue(null);
    mockLocalStorage.setItem.mockClear();
    mockLocalStorage.removeItem.mockClear();
    mockNavigate.mockClear();
    mockToast.showToast.mockClear();
    mockOnTokenExpired.mockClear();
    
    // Reset mockLocation to ensure test isolation
    mockLocation.pathname = '/test';
    mockLocation.search = '';
    mockLocation.hash = '';
    mockLocation.state = null;
    
    // Reset fetch mock
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers(); // Always restore real timers to prevent test pollution
  });

  describe('Initialization', () => {
    it('should provide authentication state', () => {
      render(
        <BrowserRouter>
          <AuthProvider>
            <TestComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      expect(screen.getByTestId('user').textContent).toBe('null');
      expect(screen.getByTestId('token').textContent).toBe('null');
      expect(screen.getByTestId('isAuthenticated').textContent).toBe('false');
    });

    it('should initialize with token from localStorage', async () => {
      const mockToken = 'test-token';
      const mockUser = {
        id: 1,
        username: 'testuser',
        title: 'Test User',
        isAdmin: false,
      };

      mockLocalStorage.getItem.mockImplementation((key: string) => {
        if (key === 'authToken') return mockToken;
        if (key === 'refreshToken') return null;
        return null;
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => mockUser,
      });

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      await waitFor(() => {
        expect(screen.getByTestId('user').textContent).toBe('testuser');
        expect(screen.getByTestId('token').textContent).toBe('test-token');
        expect(screen.getByTestId('isAuthenticated').textContent).toBe('true');
      });
    });

    it('should handle expired token and check auto-login', async () => {
      const mockRefreshToken = 'refresh-token';
      const mockAutoLoginUser = {
        id: 1,
        username: 'testuser',
        title: 'Test User',
        isAdmin: false,
      };

      mockLocalStorage.getItem.mockImplementation((key: string) => {
        if (key === 'authToken') return 'expired-token';
        if (key === 'refreshToken') return mockRefreshToken;
        return null;
      });

      // First call: /api/auth/me returns 401
      (globalThis.fetch as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
        })
        // Second call: /api/auth/check-auto-login succeeds
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            canAutoLogin: true,
            user: mockAutoLoginUser,
            refreshToken: 'new-refresh-token',
          }),
        });

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      await waitFor(() => {
        expect(screen.getByTestId('autoLoginUser').textContent).toBe('testuser');
      });

      expect(mockLocalStorage.setItem).toHaveBeenCalledWith('refreshToken', 'new-refresh-token');
    });

    it('should clear tokens when auto-login fails', async () => {
      const mockRefreshToken = 'refresh-token';

      mockLocalStorage.getItem.mockImplementation((key: string) => {
        if (key === 'authToken') return 'expired-token';
        if (key === 'refreshToken') return mockRefreshToken;
        return null;
      });

      // First call: /api/auth/me returns 401
      (globalThis.fetch as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
        })
        // Second call: /api/auth/check-auto-login fails
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
        });

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      await waitFor(() => {
        expect(mockLocalStorage.removeItem).toHaveBeenCalledWith('authToken');
        expect(mockLocalStorage.removeItem).toHaveBeenCalledWith('refreshToken');
      });
    });
  });

  describe('Login', () => {
    it('should handle successful login', async () => {
      const mockUser = {
        id: 1,
        username: 'testuser',
        title: 'Test User',
        isAdmin: false,
      };
      const mockToken = 'new-token';
      const mockRefreshToken = 'refresh-token';

      mockLocalStorage.getItem.mockReturnValue(null);

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          user: mockUser,
          token: mockToken,
          refreshToken: mockRefreshToken,
        }),
      });

      const TestLoginComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <button
              onClick={() => auth.login('testuser', 'password', false)}
              data-testid="login-button"
            >
              Login
            </button>
            <div data-testid="user">{auth.user ? auth.user.username : 'null'}</div>
            <div data-testid="token">{auth.token || 'null'}</div>
          </div>
        );
      };

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestLoginComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      const loginButton = screen.getByTestId('login-button');
      await act(async () => {
        loginButton.click();
      });

      await waitFor(() => {
      expect(screen.getByTestId('user').textContent).toBe('testuser');
      expect(screen.getByTestId('token').textContent).toBe('new-token');
      expect(mockLocalStorage.setItem).toHaveBeenCalledWith('authToken', mockToken);
      expect(mockLocalStorage.setItem).toHaveBeenCalledWith('refreshToken', mockRefreshToken);
      });
    });

    it('should handle login failure', async () => {
      mockLocalStorage.getItem.mockReturnValue(null);

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: false,
        json: async () => ({
          error: 'Invalid credentials',
        }),
      });

      const TestLoginComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <button
              onClick={() => auth.login('testuser', 'wrongpassword', false).catch(() => {})}
              data-testid="login-button"
            >
              Login
            </button>
            <div data-testid="error">{auth.error || 'null'}</div>
          </div>
        );
      };

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestLoginComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      const loginButton = screen.getByTestId('login-button');
      await act(async () => {
        loginButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('error').textContent).toBe('Invalid credentials');
      });
    });

    it('should handle login with rememberMe', async () => {
      const mockUser = {
        id: 1,
        username: 'testuser',
        title: 'Test User',
        isAdmin: false,
      };
      const mockToken = 'new-token';

      mockLocalStorage.getItem.mockReturnValue(null);

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          user: mockUser,
          token: mockToken,
          refreshToken: 'refresh-token',
        }),
      });

      const TestLoginComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <button
              onClick={() => auth.login('testuser', 'password', true)}
              data-testid="login-button"
            >
              Login
            </button>
          </div>
        );
      };

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestLoginComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      const loginButton = screen.getByTestId('login-button');
      await act(async () => {
        loginButton.click();
      });

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith(
          '/api/auth/login',
          expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ username: 'testuser', password: 'password', rememberMe: true }),
          })
        );
      });
    });
  });

  describe('Plex OAuth Login', () => {
    it('should handle successful Plex OAuth login', async () => {
      const mockUser = {
        id: 1,
        username: 'testuser',
        title: 'Test User',
        isAdmin: false,
      };
      const mockToken = 'plex-token';
      const mockRefreshToken = 'refresh-token';

      mockLocalStorage.getItem.mockReturnValue(null);

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          user: mockUser,
          token: mockToken,
          refreshToken: mockRefreshToken,
        }),
      });

      const TestOAuthComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <button
              onClick={() => auth.plexOAuthLogin('plex-auth-token', false)}
              data-testid="oauth-button"
            >
              OAuth Login
            </button>
            <div data-testid="user">{auth.user ? auth.user.username : 'null'}</div>
            <div data-testid="token">{auth.token || 'null'}</div>
          </div>
        );
      };

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestOAuthComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      const oauthButton = screen.getByTestId('oauth-button');
      await act(async () => {
        oauthButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('user').textContent).toBe('testuser');
        expect(screen.getByTestId('token').textContent).toBe('plex-token');
        expect(mockLocalStorage.setItem).toHaveBeenCalledWith('authToken', mockToken);
        expect(mockLocalStorage.setItem).toHaveBeenCalledWith('refreshToken', mockRefreshToken);
      });
    });

    it('should handle Plex OAuth login failure', async () => {
      mockLocalStorage.getItem.mockReturnValue(null);

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: false,
        json: async () => ({
          error: 'OAuth authentication failed',
        }),
      });

      const TestOAuthComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <button
              onClick={() => auth.plexOAuthLogin('invalid-token', false).catch(() => {})}
              data-testid="oauth-button"
            >
              OAuth Login
            </button>
            <div data-testid="error">{auth.error || 'null'}</div>
          </div>
        );
      };

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestOAuthComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      const oauthButton = screen.getByTestId('oauth-button');
      await act(async () => {
        oauthButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('error').textContent).toBe('OAuth authentication failed');
      });
    });
  });

  describe('Auto Login', () => {
    it('should complete auto-login successfully', async () => {
      const mockUser = {
        id: 1,
        username: 'testuser',
        title: 'Test User',
        isAdmin: false,
      };
      const mockToken = 'new-token';
      const mockRefreshToken = 'new-refresh-token';

      mockLocalStorage.getItem.mockImplementation((key: string) => {
        if (key === 'refreshToken') return 'old-refresh-token';
        return null;
      });

      // Mock the check-auto-login call that happens on init
      (globalThis.fetch as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
        })
        // Mock the complete-auto-login call
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            user: mockUser,
            token: mockToken,
            refreshToken: mockRefreshToken,
          }),
        });

      const TestAutoLoginComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <button
              onClick={() => auth.completeAutoLogin()}
              data-testid="auto-login-button"
            >
              Complete Auto Login
            </button>
            <div data-testid="user">{auth.user ? auth.user.username : 'null'}</div>
            <div data-testid="autoLoginUser">{auth.autoLoginUser ? auth.autoLoginUser.username : 'null'}</div>
          </div>
        );
      };

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestAutoLoginComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      // Set up auto-login user first - we'll test completeAutoLogin directly

      const autoLoginButton = screen.getByTestId('auto-login-button');
      await act(async () => {
        autoLoginButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('user').textContent).toBe('testuser');
        expect(mockLocalStorage.setItem).toHaveBeenCalledWith('authToken', mockToken);
        expect(mockLocalStorage.setItem).toHaveBeenCalledWith('refreshToken', mockRefreshToken);
      });
    });

    it('should handle auto-login failure when no refresh token', async () => {
      mockLocalStorage.getItem.mockReturnValue(null);

      const TestAutoLoginComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <button
              onClick={() => auth.completeAutoLogin().catch(() => {})}
              data-testid="auto-login-button"
            >
              Complete Auto Login
            </button>
            <div data-testid="error">{auth.error || 'null'}</div>
          </div>
        );
      };

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestAutoLoginComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      const autoLoginButton = screen.getByTestId('auto-login-button');
      await act(async () => {
        autoLoginButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('error').textContent).toBe('No refresh token found');
      });
    });
  });

  describe('Logout', () => {
    it('should handle logout successfully', async () => {
      const mockToken = 'test-token';
      const mockRefreshToken = 'refresh-token';

      mockLocalStorage.getItem.mockImplementation((key: string) => {
        if (key === 'authToken') return mockToken;
        if (key === 'refreshToken') return mockRefreshToken;
        return null;
      });

      // Mock initial auth check
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 1,
          username: 'testuser',
          title: 'Test User',
          isAdmin: false,
        }),
      });

      // Mock logout call
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
      });

      const TestLogoutComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <button
              onClick={() => auth.logout(false)}
              data-testid="logout-button"
            >
              Logout
            </button>
            <div data-testid="user">{auth.user ? auth.user.username : 'null'}</div>
            <div data-testid="token">{auth.token || 'null'}</div>
          </div>
        );
      };

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestLogoutComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      // Wait for initial auth
      await waitFor(() => {
        expect(screen.getByTestId('user').textContent).toBe('testuser');
      });

      const logoutButton = screen.getByTestId('logout-button');
      await act(async () => {
        logoutButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('user').textContent).toBe('null');
        expect(screen.getByTestId('token').textContent).toBe('null');
        expect(mockLocalStorage.removeItem).toHaveBeenCalledWith('authToken');
        expect(mockLocalStorage.removeItem).toHaveBeenCalledWith('refreshToken');
      });
    });

    it('should handle logout all devices', async () => {
      const mockToken = 'test-token';
      const mockRefreshToken = 'refresh-token';

      mockLocalStorage.getItem.mockImplementation((key: string) => {
        if (key === 'authToken') return mockToken;
        if (key === 'refreshToken') return mockRefreshToken;
        return null;
      });

      // Mock initial auth check
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 1,
          username: 'testuser',
          title: 'Test User',
          isAdmin: false,
        }),
      });

      // Mock logout call
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
      });

      const TestLogoutComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <button
              onClick={() => auth.logout(true)}
              data-testid="logout-button"
            >
              Logout All
            </button>
          </div>
        );
      };

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestLogoutComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      // Wait for initial auth
      await waitFor(() => {
        expect(screen.getByTestId('logout-button')).toBeTruthy();
      });

      const logoutButton = screen.getByTestId('logout-button');
      await act(async () => {
        logoutButton.click();
      });

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith(
          '/api/auth/logout',
          expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({
              refreshToken: mockRefreshToken,
              logoutAllDevices: true,
            }),
          })
        );
      });
    });
  });

  describe('Token Expiration', () => {
    it('should handle token expiration callback', async () => {
      render(
        <BrowserRouter>
          <AuthProvider>
            <TestComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      await waitFor(() => {
        expect(mockOnTokenExpired).toHaveBeenCalled();
      });

      // Get the callback function
      const expirationCallback = mockOnTokenExpired.mock.calls[0][0];
      
      // Call it with 'expired' reason
      act(() => {
        expirationCallback('expired');
      });

      await waitFor(() => {
        expect(mockLocalStorage.removeItem).toHaveBeenCalledWith('authToken');
        expect(mockLocalStorage.removeItem).toHaveBeenCalledWith('refreshToken');
        expect(mockToast.showToast).toHaveBeenCalledWith(
          'Your session has expired. Please log in again.',
          'warning',
          4000
        );
      });
    });

    it('should redirect on token expiration when not on root', async () => {
      // Update mock location to be not on root
      const originalLocation = mockLocation.pathname;
      mockLocation.pathname = '/dashboard';

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      await waitFor(() => {
        expect(mockOnTokenExpired).toHaveBeenCalled();
      });

      const expirationCallback = mockOnTokenExpired.mock.calls[0][0];
      
      // Use fake timers to test the redirect delay
      vi.useFakeTimers();
      
      act(() => {
        expirationCallback('expired');
      });

      // Fast-forward time to trigger the setTimeout
      act(() => {
        vi.advanceTimersByTime(2500);
      });

      // Run all pending timers
      act(() => {
        vi.runAllTimers();
      });

      // Check that navigate was called
      expect(mockNavigate).toHaveBeenCalledWith('/', { replace: true });

      vi.useRealTimers();
      // Restore original location
      mockLocation.pathname = originalLocation;
    });
  });

  describe('isAuthenticated', () => {
    it('should return true when user and token are present', async () => {
      const mockToken = 'test-token';
      const mockUser = {
        id: 1,
        username: 'testuser',
        title: 'Test User',
        isAdmin: false,
      };

      mockLocalStorage.getItem.mockImplementation((key: string) => {
        if (key === 'authToken') return mockToken;
        if (key === 'refreshToken') return null;
        return null;
      });

      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => mockUser,
      });

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      // Wait for loading to finish first
      await waitFor(
        () => {
          const loading = screen.getByTestId('loading');
          expect(loading.textContent).toBe('not-loading');
        },
        { timeout: 3000 }
      );

      // Then check authentication status
      await waitFor(
        () => {
          const isAuthenticated = screen.getByTestId('isAuthenticated');
          expect(isAuthenticated.textContent).toBe('true');
        },
        { timeout: 2000 }
      );
    });

    it('should return false when user or token is missing', () => {
      mockLocalStorage.getItem.mockReturnValue(null);

      render(
        <BrowserRouter>
          <AuthProvider>
            <TestComponent />
          </AuthProvider>
        </BrowserRouter>
      );

      expect(screen.getByTestId('isAuthenticated').textContent).toBe('false');
    });
  });
});

