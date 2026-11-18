import { useState, useEffect, useRef } from 'react';

export interface OAuthCallbackOptions {
  maxAttempts?: number;
  pollingInterval?: number;
  onSuccess?: (authToken: string, rememberMe: boolean) => void;
  onError?: (error: Error) => void;
}

// Global processing flag to prevent multiple simultaneous OAuth callbacks
// This MUST be outside the hook to be shared across all instances
let globalProcessingFlag = false;

export const useOAuthCallback = (options: OAuthCallbackOptions = {}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const processingRef = useRef(false); // Local ref for cleanup tracking

  const {
    maxAttempts = 15,
    pollingInterval = 2000,
    onSuccess,
    onError
  } = options;

  useEffect(() => {
    const handleOAuthCallback = async () => {
      // Only process if we have the callback hash AND a stored PIN ID
      if (!window.location.hash.includes('plex-auth-callback')) {
        return;
      }

      const pinId = sessionStorage.getItem('plex_pin_id');
      if (!pinId) {
        // No PIN in storage, clean up hash and return
        window.location.hash = '';
        return;
      }

      // Prevent multiple simultaneous executions using global flag
      if (globalProcessingFlag) {
        console.log('[useOAuthCallback] Already processing globally, skipping duplicate execution');
        return;
      }

      globalProcessingFlag = true;
      processingRef.current = true;
      setLoading(true);
      setError(null);

      try {
        const rememberMeStored = sessionStorage.getItem('plex_remember_me') === 'true';

        console.log('OAuth callback detected, polling PIN status...');

        // Poll for PIN status
        let attempts = 0;
        let claimed = false;
        let authToken = null;

        while (attempts < maxAttempts && !claimed) {
          console.log(`Checking PIN status (attempt ${attempts + 1}/${maxAttempts})...`);

          const pinSecret = sessionStorage.getItem('plex_pin_secret');
          const statusResponse = await fetch(`/api/auth/plex/pin/${pinId}`, {
            headers: pinSecret ? { 'X-Drovie-Pin-Secret': pinSecret } : undefined
          });
          if (!statusResponse.ok) {
            throw new Error('Failed to check PIN status');
          }

          const statusData = await statusResponse.json();

          if (statusData.claimed && statusData.authToken) {
            console.log('PIN claimed! Completing OAuth login...');
            claimed = true;
            authToken = statusData.authToken;
            break;
          }

          // Wait before trying again
          await new Promise(resolve => setTimeout(resolve, pollingInterval));
          attempts++;
        }

        if (claimed && authToken) {
          // Complete OAuth login via callback
          if (onSuccess) {
            await onSuccess(authToken, rememberMeStored);
          }

          // Clean up
          sessionStorage.removeItem('plex_pin_id');
          sessionStorage.removeItem('plex_remember_me');
          sessionStorage.removeItem('plex_pin_secret');
          window.location.hash = ''; // Clear the hash
        } else {
          const timeoutError = new Error('Authentication timed out. The PIN was not claimed. Please try again.');
          setError(timeoutError.message);
          if (onError) {
            onError(timeoutError);
          }
        }
      } catch (err) {
        console.error('OAuth callback error:', err);
        const errorMessage = err instanceof Error ? err.message : 'Failed to complete authentication';
        setError(errorMessage);

        if (onError && err instanceof Error) {
          onError(err);
        }

        sessionStorage.removeItem('plex_pin_id');
        sessionStorage.removeItem('plex_remember_me');
        sessionStorage.removeItem('plex_pin_secret');
        window.location.hash = '';
      } finally {
        setLoading(false);
        processingRef.current = false;
        globalProcessingFlag = false; // Reset the global guard
      }
    };

    handleOAuthCallback();
  }, [maxAttempts, pollingInterval, onSuccess, onError]);

  const reset = () => {
    setError(null);
    setLoading(false);
  };

  return { loading, error, reset };
};
