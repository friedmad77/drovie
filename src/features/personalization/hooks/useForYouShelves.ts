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

export function useForYouShelves(limit = 10): UseForYouShelvesResult {
  const { isAuthenticated, loading: authLoading } = useAuth();
  const [data, setData] = useState<ForYouResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchShelves = useCallback(async (options: { force?: boolean } = {}) => {
    if (authLoading || !isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await getForYouShelves(limit, options);
      setData(response);
    } catch (err) {
      console.error('[useForYouShelves] fetch failed:', err);
      setError(err instanceof Error ? err.message : 'Failed to load personalized shelves');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [authLoading, isAuthenticated, limit]);

  useEffect(() => {
    fetchShelves();
  }, [fetchShelves]);

  return { data, loading, error, refresh: fetchShelves };
}
