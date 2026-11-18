import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, ReactNode } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { apiClient } from '../../shared/utils/apiClient';
import { useUI } from '../../shared/contexts/UIContext';
import { reset as resetExplicitMarks } from '../personalization/services/explicitMarksStore';
import { isLegalPath } from '../legal/legalPaths';
import { readSetupCode, clearSetupCode } from '../setup/setupCode';

export interface User {
  id: number;
  username: string;
  title: string;
  email?: string;
  thumb?: string;
  isAdmin: boolean;
  // Presence flag only — the backend never sends the raw Plex token to the client (F-5).
  hasPlexToken?: boolean;
}

interface AutoLoginUser {
  id: number;
  username: string;
  title: string;
  email?: string;
  thumb?: string;
  isAdmin: boolean;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  autoLoginUser: AutoLoginUser | null;
  login: (username: string, password: string, rememberMe?: boolean) => Promise<void>;
  plexOAuthLogin: (authToken: string, rememberMe?: boolean) => Promise<void>;
  completeAutoLogin: () => Promise<void>;
  logout: (logoutAllDevices?: boolean) => Promise<void>;
  loading: boolean;
  error: string | null;
  isAuthenticated: boolean;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(localStorage.getItem('authToken'));
  const [autoLoginUser, setAutoLoginUser] = useState<AutoLoginUser | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useUI();

  // Clear tokens function that can be used by callbacks
  const handleTokenExpiration = useCallback((reason?: 'expired' | 'malformed' | 'invalid') => {
    console.log('[AuthContext] handleTokenExpiration called:', {
      reason,
      currentPath: location.pathname,
      hasToken: !!localStorage.getItem('authToken'),
      hasUser: !!user
    });
    console.trace('[AuthContext] handleTokenExpiration call stack');

    localStorage.removeItem('authToken');
    localStorage.removeItem('refreshToken');
    setToken(null);
    setUser(null);
    setAutoLoginUser(null);

    // Show graceful notification to user
    const messages = {
      expired: 'Your session has expired. Please log in again.',
      malformed: 'Authentication error detected. Please log in again.',
      invalid: 'Invalid authentication. Please log in again.'
    };

    const message = reason ? messages[reason] : 'Your session has ended. Please log in again.';
    toast.showToast(message, 'warning', 4000);

    // Graceful redirect with delay to let user see the notification
    if (location.pathname !== '/' && !isLegalPath(location.pathname)) {
      console.log('AuthContext: Redirecting to login due to token expiration');
      setTimeout(() => {
        navigate('/', { replace: true });
      }, 2500); // 2.5 second delay for user to read the message
    }
  }, [navigate, location.pathname, toast, user]);

  // Setup API client callback for token expiration
  useEffect(() => {
    apiClient.setOnTokenExpired(handleTokenExpiration);
  }, [handleTokenExpiration]);

  // const isAuthenticated = !!user && !!token;

  useEffect(() => {
    const initAuth = async () => {
      setLoading(true);
      
      try {
        const storedToken = localStorage.getItem('authToken');
        const storedRefreshToken = localStorage.getItem('refreshToken');
        
        if (storedToken) {
          try {
            const response = await fetch('/api/auth/me', {
              headers: {
                'Authorization': `Bearer ${storedToken}`,
              },
            });

            if (response.ok) {
              const userData = await response.json();
              setUser(userData);
              setToken(storedToken);
            } else {
              // JWT expired, check if we can auto-login
              if (storedRefreshToken) {
                await checkAutoLogin(storedRefreshToken);
              } else {
                clearTokens(true); // Clear tokens and redirect for expired JWT
              }
            }
          } catch (error) {
            console.error('AuthContext: Failed to validate token:', error);
            if (storedRefreshToken) {
              await checkAutoLogin(storedRefreshToken);
            } else {
              clearTokens(true); // Clear tokens and redirect for failed validation
            }
          }
        } else if (storedRefreshToken) {
          console.log('AuthContext: No JWT, checking refresh token');
          // No JWT but we have refresh token - check for auto-login
          await checkAutoLogin(storedRefreshToken);
        } else {
          console.log('AuthContext: No tokens found, user not authenticated');
        }
      } catch (error) {
        console.error('AuthContext: Critical error in initAuth:', error);
      } finally {
        setLoading(false);
      }
    };

    const checkAutoLogin = async (refreshToken: string) => {
      try {
        console.log('AuthContext: Checking auto-login with refresh token');
        const response = await fetch('/api/auth/check-auto-login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refreshToken }),
        });

        if (response.ok) {
          const data = await response.json();
          console.log('AuthContext: Auto-login response:', data.canAutoLogin);
          if (data.canAutoLogin) {
            // Update the refresh token since it was rotated
            localStorage.setItem('refreshToken', data.refreshToken);
            // Set auto-login user to show the profile button
            setAutoLoginUser(data.user);
            console.log('AuthContext: Auto-login user set');
          } else {
            console.log('AuthContext: Auto-login not available, clearing tokens');
            clearTokens(true); // Clear tokens and redirect when auto-login fails
          }
        } else {
          console.log('AuthContext: Auto-login request failed, clearing tokens');
          clearTokens(true); // Clear tokens and redirect when auto-login request fails
        }
      } catch (error) {
        console.error('AuthContext: Auto-login check failed:', error);
        clearTokens(true); // Clear tokens and redirect when auto-login check fails
      }
    };

    const clearTokens = (shouldRedirect: boolean = false) => {
      localStorage.removeItem('authToken');
      localStorage.removeItem('refreshToken');
      setToken(null);
      setUser(null);
      setAutoLoginUser(null);
      
      // Immediate redirect if requested (for token expiration scenarios)
      if (shouldRedirect && location.pathname !== '/' && !isLegalPath(location.pathname)) {
        console.log('AuthContext: Tokens cleared due to expiration, redirecting to login');
        navigate('/', { replace: true });
      }
    };

    initAuth();
  }, []);

  // Handle automatic redirect to login when authentication fails
  useEffect(() => {
    if (!loading && !user && !autoLoginUser && token === null) {
      // Only redirect if we're not already at the root (which shows login)
      // and if we have definitely finished authentication attempt
      // The public legal pages stay put for signed-out visitors (PLX-246).
      if (location.pathname !== '/' && !isLegalPath(location.pathname) && !loading) {
        console.log('AuthContext: Authentication failed, redirecting to login');
        navigate('/', { replace: true });
      }
    }
  }, [user, autoLoginUser, token, loading, location.pathname, navigate]);

  const login = useCallback(async (username: string, password: string, rememberMe: boolean = false) => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username, password, rememberMe, setupCode: readSetupCode() }),
      });

      const data = await response.json();

      if (response.ok) {
        clearSetupCode();
        setUser(data.user);
        setToken(data.token);
        localStorage.setItem('authToken', data.token);
        
        // Store refresh token if provided
        if (data.refreshToken) {
          localStorage.setItem('refreshToken', data.refreshToken);
        }
      } else {
        throw new Error(data.error || 'Login failed');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);


  const plexOAuthLogin = useCallback(async (authToken: string, rememberMe: boolean = false) => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/plex/oauth-login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ authToken, rememberMe, setupCode: readSetupCode() }),
      });

      const data = await response.json();

      if (response.ok) {
        clearSetupCode();
        setUser(data.user);
        setToken(data.token);
        localStorage.setItem('authToken', data.token);

        // Store refresh token if provided
        if (data.refreshToken) {
          localStorage.setItem('refreshToken', data.refreshToken);
        }
      } else {
        throw new Error(data.error || 'OAuth login failed');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OAuth login failed');
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const completeAutoLogin = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) {
        throw new Error('No refresh token found');
      }

      const response = await fetch('/api/auth/complete-auto-login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refreshToken }),
      });

      const data = await response.json();

      if (response.ok) {
        setUser(data.user);
        setToken(data.token);
        setAutoLoginUser(null); // Clear auto-login state
        localStorage.setItem('authToken', data.token);
        localStorage.setItem('refreshToken', data.refreshToken);
      } else {
        throw new Error(data.error || 'Auto-login failed');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-login failed');
      // Clear tokens on failure
      localStorage.removeItem('authToken');
      localStorage.removeItem('refreshToken');
      setToken(null);
      setUser(null);
      setAutoLoginUser(null);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async (logoutAllDevices: boolean = false) => {
    // Clear session-scoped personalization caches so the next login starts
    // from scratch instead of reusing the previous user's marks.
    resetExplicitMarks();

    const refreshToken = localStorage.getItem('refreshToken');
    
    try {
      // Call logout endpoint to revoke refresh tokens
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ 
          refreshToken,
          logoutAllDevices
        }),
      });
    } catch (error) {
      console.error('Logout API call failed:', error);
      // Continue with local cleanup even if API call fails
    }

    // Clear local storage and state
    setUser(null);
    setToken(null);
    setAutoLoginUser(null);
    localStorage.removeItem('authToken');
    localStorage.removeItem('refreshToken');
    setError(null);
  }, [token]);

  const value: AuthContextType = useMemo(() => ({
    user,
    token,
    autoLoginUser,
    login,
    plexOAuthLogin,
    completeAutoLogin,
    logout,
    loading,
    error,
    isAuthenticated: !!user && !!token,
  }), [user, token, autoLoginUser, login, plexOAuthLogin, completeAutoLogin, logout, loading, error]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};