import { useState, useEffect } from 'react';
import { useAuth } from '../../authentication/AuthContext';

/**
 * Torrent scoring weights configuration
 */
export interface ScoringWeights {
  quality: number;
  seeders: number;
  size: number;
  source: number;
  encode: number;
}

/**
 * Default scoring weights used when settings cannot be loaded
 */
const DEFAULT_WEIGHTS: ScoringWeights = {
  quality: 30,
  seeders: 25,
  size: 10,
  source: 10,
  encode: 25
};

/**
 * Custom hook for managing torrent scoring weights
 *
 * Fetches scoring weights from the public settings API and provides
 * them to components that need to display or use scoring information.
 *
 * Features:
 * - Lazy fetching (only when enabled)
 * - Graceful fallback to defaults on error
 * - Type-safe weight configuration
 *
 * @param enabled - Whether to fetch settings (defaults to true, set to false for lazy loading)
 *
 * Extracted from BulkTorrentSearch component as part of PLX-176 Phase 3 refactoring.
 */
export const useScoringWeights = (enabled: boolean = true) => {
  const { isAuthenticated, token, loading: authLoading } = useAuth();
  const [scoringWeights, setScoringWeights] = useState<ScoringWeights>(DEFAULT_WEIGHTS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasFetched, setHasFetched] = useState(false);

  useEffect(() => {
    // Only fetch when enabled, auth is complete (not loading), authenticated with valid token, and haven't fetched yet
    if (!enabled || authLoading || !isAuthenticated || !token || hasFetched) return;

    const fetchScoringWeights = async () => {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch('/api/settings/public', {
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
        });
        if (!response.ok) {
          throw new Error(`Failed to fetch settings: ${response.statusText}`);
        }

        const settings = await response.json();
        setScoringWeights({
          quality: parseInt(settings.torrent_scoring_quality_weight || '30'),
          seeders: parseInt(settings.torrent_scoring_seeders_weight || '25'),
          size: parseInt(settings.torrent_scoring_size_weight || '10'),
          source: parseInt(settings.torrent_scoring_source_weight || '10'),
          encode: parseInt(settings.torrent_scoring_encode_weight || '25')
        });
        setHasFetched(true);
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'Failed to fetch scoring weights';
        console.error('[useScoringWeights]', errorMessage, err);
        setError(errorMessage);
        // Mark as fetched to prevent retries (will use default values)
        setHasFetched(true);
      } finally {
        setLoading(false);
      }
    };

    fetchScoringWeights();
  }, [enabled, authLoading, isAuthenticated, token, hasFetched]);

  return {
    scoringWeights,
    loading,
    error
  };
};
