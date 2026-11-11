import { useState, useEffect, useCallback, useRef } from 'react';
import { appUrl } from '../utils/basePath';

interface VersionInfo {
  version: string;
  build: string;
  hash: string;
}

interface UseVersionCheckOptions {
  checkInterval?: number; // in milliseconds, default 60000 (1 minute)
  enabled?: boolean;
}

export const useVersionCheck = (options: UseVersionCheckOptions = {}) => {
  const { checkInterval = 60000, enabled = true } = options;
  const [hasNewVersion, setHasNewVersion] = useState(false);
  const [currentVersion, setCurrentVersion] = useState<VersionInfo | null>(null);
  const [newVersion, setNewVersion] = useState<VersionInfo | null>(null);
  const currentVersionRef = useRef<VersionInfo | null>(null);

  // Fetch the current version from the server
  const checkVersion = useCallback(async () => {
    try {
      // Add cache-busting query parameter to ensure we get the latest version
      const response = await fetch(`${appUrl('version.json')}?t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
        },
      });

      if (!response.ok) {
        console.warn('[Version Check] Failed to fetch version info');
        return;
      }

      const serverVersion: VersionInfo = await response.json();

      // On first check, just store the current version
      if (!currentVersionRef.current) {
        currentVersionRef.current = serverVersion;
        setCurrentVersion(serverVersion);
        console.log('[Version Check] Initial version recorded:', serverVersion);
        return;
      }

      // Compare versions - check both build timestamp and hash
      if (
        serverVersion.build !== currentVersionRef.current.build ||
        serverVersion.hash !== currentVersionRef.current.hash
      ) {
        console.log('[Version Check] New version detected!', {
          current: currentVersionRef.current,
          new: serverVersion,
        });
        setNewVersion(serverVersion);
        setHasNewVersion(true);
      }
    } catch (error) {
      console.error('[Version Check] Error checking version:', error);
    }
  }, []);

  // Set up periodic version checking
  useEffect(() => {
    if (!enabled) return;

    // Check immediately on mount
    checkVersion();

    // Set up interval for periodic checks
    const intervalId = setInterval(checkVersion, checkInterval);

    return () => {
      clearInterval(intervalId);
    };
  }, [enabled, checkInterval, checkVersion]);

  // Force reload the application with hard refresh to clear all caches
  const reloadApp = useCallback(() => {
    // Perform a hard reload by:
    // 1. Clear service worker cache (if exists)
    // 2. Add cache-busting timestamp to URL
    // 3. Force full page reload
    // This prevents stale JavaScript from making requests to old/missing endpoints

    // Clear service worker caches if available
    if ('caches' in window) {
      caches.keys().then(names => {
        names.forEach(name => caches.delete(name));
      });
    }

    // Force hard reload by manipulating location
    // This ensures all assets are re-fetched from server
    const url = new URL(window.location.href);
    url.searchParams.set('_reload', Date.now().toString());
    window.location.href = url.toString();
  }, []);

  return {
    hasNewVersion,
    currentVersion,
    newVersion,
    reloadApp,
  };
};
