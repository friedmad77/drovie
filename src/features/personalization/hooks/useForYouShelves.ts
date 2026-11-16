import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../authentication/AuthContext';
import { getForYouShelves } from '../services/tasteApi';
import type { ForYouResponse } from '../types';

interface UseForYouShelvesResult {
  data: ForYouResponse | null;
  loading: boolean;
  error: string | null;
  refresh: (options?: { force?: boolean }) => Promise<void>;
}

/**
 * The last shelves fetched, so Home shows them at once when you come back to it
 * rather than a skeleton that reflows the page (PLX-309). Keyed by user and
 * limit; every mount still refetches and replaces it.
 */
let lastFetched: { key: string; data: ForYouResponse } | null = null;

export function useForYouShelves(limit = 10): UseForYouShelvesResult {
  const { isAuthenticated, loading: authLoading, user } = useAuth();
  const cacheKey = `${user?.id ?? ''}:${limit}`;
  const cached = user && lastFetched?.key === cacheKey ? lastFetched.data : null;
  const [data, setData] = useState<ForYouResponse | null>(cached);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);

  const fetchShelves = useCallback(async (options: { force?: boolean } = {}) => {
    if (authLoading || !isAuthenticated) {
      setLoading(false);
      return;
    }
    // Revalidate quietly behind shelves we can already show; a forced refresh
    // still shows its spinner.
    const quiet = !options.force && lastFetched?.key === cacheKey;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const response = await getForYouShelves(limit, options);
      lastFetched = { key: cacheKey, data: response };
      setData(response);
    } catch (err) {
      console.error('[useForYouShelves] fetch failed:', err);
      setError(err instanceof Error ? err.message : 'Failed to load personalized shelves');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [authLoading, isAuthenticated, limit, cacheKey]);

  useEffect(() => {
    fetchShelves();
  }, [fetchShelves]);

  return { data, loading, error, refresh: fetchShelves };
}
