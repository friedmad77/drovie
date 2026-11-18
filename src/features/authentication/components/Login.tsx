import React, { useState, useCallback, useEffect } from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { Input } from '../../../shared/components/ui/Input';
import { useOAuthCallback } from '../hooks/useOAuthCallback';
import LoginPosters from './LoginPosters';
import { appUrl } from '../../../shared/utils/basePath';
import { LegalLinks } from '../../legal/components/LegalLinks';
import { readSetupCode, storeSetupCode } from '../../setup/setupCode';

// REMOVED: AutoLoginUser interface (security vulnerability)

interface AutoLoginUser {
  id: number;
  username: string;
  title: string;
  email?: string;
  thumb?: string;
  isAdmin: boolean;
}

interface LoginProps {
  onLogin: (username: string, password: string, rememberMe?: boolean) => Promise<void>;
  onPlexOAuthLogin?: (authToken: string, rememberMe?: boolean) => Promise<void>;
  onCompleteAutoLogin?: () => Promise<void>;
  autoLoginUser?: AutoLoginUser | null;
  loading?: boolean;
  error?: string;
  /** Shown above the Plex button, e.g. the first-run owner claim prompt. */
  setupMessage?: string;
  /** Show the one-time setup code field (fresh install, PLX-396). */
  setupCodeRequired?: boolean;
}

export const Login: React.FC<LoginProps> = ({ onLogin, onPlexOAuthLogin, onCompleteAutoLogin, autoLoginUser, loading = false, error, setupMessage, setupCodeRequired = false }) => {
  const [setupCode, setSetupCode] = useState(() => readSetupCode() ?? '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [postersOffScreen, setPostersOffScreen] = useState(false);
  const [pendingRedirectUrl, setPendingRedirectUrl] = useState<string | null>(null);

  // Add class to body for iOS safe area handling on login page
  useEffect(() => {
    document.body.classList.add('login-page-active');
    document.documentElement.style.backgroundColor = '#000';
    return () => {
      document.body.classList.remove('login-page-active');
      document.documentElement.style.backgroundColor = '';
    };
  }, []);

  // Memoize the onSuccess callback to prevent useOAuthCallback from re-running on every render
  const handleOAuthSuccess = useCallback(async (authToken: string, rememberMe: boolean) => {
    if (onPlexOAuthLogin) {
      await onPlexOAuthLogin(authToken, rememberMe);
    }
  }, [onPlexOAuthLogin]);

  // Use OAuth callback hook for handling Plex authentication callback
  const { loading: callbackLoading, error: callbackError } = useOAuthCallback({
    maxAttempts: 15,
    pollingInterval: 2000,
    onSuccess: handleOAuthSuccess
  });

  // REMOVED: Auto-login feature was a security vulnerability
  // useEffect(() => { ... }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (username.trim() && password.trim()) {
      await onLogin(username.trim(), password, rememberMe);
    }
  };

  // REMOVED: handleAutoLogin function (security vulnerability)


  const handleAutoLogin = async () => {
    if (onCompleteAutoLogin) {
      await onCompleteAutoLogin();
    }
  };

  const handlePlexOAuth = async () => {
    try {
      setOauthLoading(true);
      setOauthError(null);

      // Request PIN from backend
      // flow: 2 (PLX-400) — the PIN is created under this server's own Plex
      // client identifier and comes with a poll secret only this tab holds.
      const pinResponse = await fetch('/api/auth/plex/pin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ flow: 2 })
      });

      if (!pinResponse.ok) {
        throw new Error('Failed to create authentication PIN');
      }

      const pinData = await pinResponse.json();

      // Store PIN ID and rememberMe in sessionStorage for callback
      sessionStorage.setItem('plex_pin_id', pinData.id.toString());
      sessionStorage.setItem('plex_remember_me', rememberMe.toString());
      if (typeof pinData.pollSecret === 'string') {
        sessionStorage.setItem('plex_pin_secret', pinData.pollSecret);
      } else {
        sessionStorage.removeItem('plex_pin_secret');
      }

      // Open Plex authorization page with forwardUrl (web app method). The
      // clientID must be the one the PIN was created under.
      const clientId: string = typeof pinData.clientIdentifier === 'string'
        ? pinData.clientIdentifier
        : 'plex-request-app';
      const forwardUrl = `${window.location.origin}${window.location.pathname}#plex-auth-callback`;

      // Build auth URL - use /auth/# format with trailing slash
      const authUrl = `https://app.plex.tv/auth/#?` +
        `clientID=${encodeURIComponent(clientId)}` +
        `&code=${encodeURIComponent(pinData.code)}` +
        `&forwardUrl=${encodeURIComponent(forwardUrl)}` +
        `&context[device][product]=${encodeURIComponent('Drovie')}`;

      console.log('Opening Plex auth URL:', authUrl);
      console.log('Forward URL:', forwardUrl);

      // Store the URL and trigger exit animation
      // The actual redirect will happen when poster animations complete
      setPendingRedirectUrl(authUrl);
      setIsExiting(true);

    } catch (error) {
      console.error('OAuth error:', error);
      setOauthError(error instanceof Error ? error.message : 'Failed to start authentication');
      setOauthLoading(false);
      setIsExiting(false);
    }
  };

  // Handle when posters have slid off screen (before fade)
  const handlePostersOffScreen = useCallback(() => {
    setPostersOffScreen(true);
  }, []);

  // Handle redirect when poster exit animation completes
  const handlePosterExitComplete = useCallback(() => {
    if (pendingRedirectUrl) {
      window.location.href = pendingRedirectUrl;
    }
  }, [pendingRedirectUrl]);

  return (
    <div
      className="min-h-screen flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 relative login-page-fade-in"
      style={{ paddingTop: 'calc(3rem + var(--promo-banner-h, 0px))' }}
    >
      {/* Animated poster background */}
      <LoginPosters isExiting={isExiting} onExitComplete={handlePosterExitComplete} onPostersOffScreen={handlePostersOffScreen} />

      {/* Plex-matching background - revealed when posters slide off during exit */}
      <div
        className="fixed inset-0 z-0"
        style={{
          backgroundColor: '#3f4245',
          backgroundImage: `url(${appUrl('static/images/backgrounds/plex-auth-bg.png')})`,
          backgroundSize: '100% 100%'
        }}
      />

      {/* Dark overlay for better text readability - fades out with modal after posters are off screen */}
      <div className={`fixed inset-0 z-[5] transition-opacity duration-500 ${postersOffScreen ? 'opacity-0' : 'bg-black/60'}`}></div>

      {/* Liquid Glass Modal - only fade after posters are off screen */}
      <div className={`liquid-glass-modal max-w-md w-full space-y-8 relative z-10 ${postersOffScreen ? 'login-modal-exit' : 'login-modal-animate'}`}>
        <div>
          {/* Drovie logo */}
          <div className="flex justify-center mb-6">
            <img
              src={appUrl('static/images/logos/drovie-wordmark.svg')}
              alt="Drovie"
              className="h-[34px] w-auto border-0"
            />
          </div>
          
          {autoLoginUser && (
            <h2 className="mt-6 text-center text-3xl font-extrabold text-white tracking-wide">
              Welcome back!
            </h2>
          )}
          <p className="mt-2 text-center text-sm text-gray-300">
            {autoLoginUser ? 'Continue with your saved account' : 'Use your Plex account credentials to sign in'}
          </p>
        </div>

        {/* Auto-login section */}
        {autoLoginUser && (
          <div className="mt-8 space-y-6">
            <div className="bg-white/5 border border-plex-orange/30 rounded-xl p-4 backdrop-blur-sm">
              <div className="flex items-center space-x-4">
                <div className="flex-shrink-0">
                  {autoLoginUser.thumb ? (
                    <img
                      className="h-12 w-12 rounded-full border-2 border-plex-orange"
                      src={autoLoginUser.thumb}
                      alt={autoLoginUser.title}
                    />
                  ) : (
                    <div className="h-12 w-12 rounded-full bg-plex-orange flex items-center justify-center border-2 border-plex-orange">
                      <span className="text-plex-black font-bold text-lg">
                        {autoLoginUser.title?.charAt(0).toUpperCase() || autoLoginUser.username?.charAt(0).toUpperCase() || 'U'}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-white truncate">
                    {autoLoginUser.title || autoLoginUser.username}
                  </p>
                  <p className="text-xs text-gray-300 truncate">
                    {autoLoginUser.email || autoLoginUser.username}
                  </p>
                  {autoLoginUser.isAdmin && (
                    <p className="text-xs text-plex-orange font-medium">Administrator</p>
                  )}
                </div>
              </div>
              <Button
                type="button"
                className="w-full mt-4"
                disabled={loading}
                onClick={handleAutoLogin}
              >
                {loading ? 'Signing in...' : `Continue as ${autoLoginUser.title || autoLoginUser.username}`}
              </Button>
            </div>
            
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-gray-600" />
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-2 text-white">Or sign in with different account</span>
              </div>
            </div>
          </div>
        )}

        {/* Plex OAuth Section */}
        <div className={`${autoLoginUser ? 'mt-6' : 'mt-8'} space-y-4`}>
          {setupMessage && (
            <div role="status" className="bg-plex-orange/10 border border-plex-orange/60 rounded-lg p-3">
              <p className="text-sm text-gray-100">{setupMessage}</p>
            </div>
          )}
          {setupCodeRequired && (
            <div>
              <label htmlFor="setup-code" className="block text-sm font-medium text-gray-300 mb-1">
                Setup code
              </label>
              <input
                id="setup-code"
                name="setup-code"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="ABCD-EFGH"
                value={setupCode}
                onChange={(e) => {
                  setSetupCode(e.target.value);
                  storeSetupCode(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-lg bg-plex-gray border border-gray-600 text-white tracking-widest uppercase focus:outline-none focus:ring-2 focus:ring-plex-orange"
              />
              <p className="mt-1 text-xs text-gray-400">
                Printed in the server log when Drovie first starts: run <code>docker logs drovie</code> to see it.
              </p>
            </div>
          )}
          <Button
            type="button"
            onClick={handlePlexOAuth}
            disabled={oauthLoading || callbackLoading || loading}
            className="w-full bg-plex-orange hover:bg-plex-orange/90 text-white font-semibold py-3"
          >
            {callbackLoading ? (
              'Completing authentication...'
            ) : oauthLoading ? (
              'Redirecting to Plex...'
            ) : 'Sign in with Plex'}
          </Button>

          {/* Remember Me checkbox - available for both OAuth and password login */}
          <div className="flex items-center">
            <input
              id="remember-me"
              name="remember-me"
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              disabled={loading || oauthLoading || callbackLoading}
              className="h-4 w-4 text-plex-orange focus:ring-plex-orange border-gray-300 rounded bg-plex-gray"
            />
            <label htmlFor="remember-me" className="ml-2 block text-sm text-gray-300">
              Remember me for 30 days
            </label>
          </div>

          {(oauthError || callbackError) && (
            <div className="bg-red-900/50 border border-red-600 rounded-lg p-3">
              <p className="text-sm text-red-300">{oauthError || callbackError}</p>
            </div>
          )}

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-600" />
            </div>
            <div className="relative flex justify-center">
              <button
                type="button"
                onClick={() => setShowPasswordForm(!showPasswordForm)}
                className="px-4 py-2 bg-plex-black text-sm text-gray-400 hover:text-plex-orange transition-colors"
              >
                {showPasswordForm ? 'Hide password login' : 'Use password instead'}
              </button>
            </div>
          </div>
        </div>

        {/* Manual login form - only show if toggled on */}
        {showPasswordForm && (
          <form className="mt-6 space-y-6" onSubmit={handleSubmit}>
          <div className="space-y-4">
            <Input
              label="Username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter your Plex username"
              autoComplete="username"
              required
              disabled={loading}
            />
            <Input
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your Plex password"
              autoComplete="current-password"
              required
              disabled={loading}
            />
          </div>

          {error && (
            <div className="bg-red-900/50 border border-red-600 rounded-lg p-3 space-y-2">
              <p className="text-sm text-red-300">{error}</p>
              <p className="text-xs text-gray-400">
                Having trouble logging in?{' '}
                <a 
                  href="https://plex.tv/forgot" 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="text-plex-orange hover:text-plex-orange/80 underline"
                >
                  Reset your password on the Plex website
                </a>
              </p>
            </div>
          )}

          <Button
            type="submit"
            className="w-full"
            disabled={loading || !username.trim() || !password.trim()}
          >
            {loading ? 'Signing in...' : 'Sign in'}
          </Button>
          </form>
        )}

        <LegalLinks className="pt-2" />
      </div>
    </div>
  );
};