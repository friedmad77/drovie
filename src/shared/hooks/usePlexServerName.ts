import { useEffect, useState } from 'react';
import { apiClient } from '../utils/apiClient';
import { useAuth } from '../../features/authentication/AuthContext';

/**
 * The friendly name of the Plex server this backend is connected to, for
 * showing in the app chrome (desktop side nav, mobile account drawer).
 *
 * Null until it loads, when signed out, and whenever the server can't be
 * reached or reports no name: callers render nothing rather than an error.
 * apiClient caches and de-duplicates the GET, so every caller shares one
 * request.
 */
export function usePlexServerName(): string | null {
  const { isAuthenticated } = useAuth();
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      setName(null);
      return;
    }
    let cancelled = false;
    apiClient
      .getPlexServerInfo()
      .then((info) => {
        if (cancelled) return;
        const trimmed = typeof info?.name === 'string' ? info.name.trim() : '';
        setName(trimmed || null);
      })
      .catch(() => {
        // A label is a nicety: an unreachable server just shows no name.
        if (!cancelled) setName(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  return name;
}
