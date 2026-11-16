import { useState, useEffect } from 'react';
import { appUrl } from '../../../shared/utils/basePath';

export interface PosterData {
  id: number;
  tmdb_id: number;
  poster_path: string;
  title: string;
  content_type: 'movie' | 'tv';
}

interface LoginPosterResponse {
  rows: PosterData[][];
  totalPosters: number;
  cachedAt: string;
  expiresAt: string;
}

interface UseLoginPostersReturn {
  posterRows: PosterData[][];
  totalPosters: number;
  loading: boolean;
  error: string | null;
}

/**
 * Hook to fetch poster data for the animated login background
 * Returns 3 rows of posters from recently requested movies/TV shows
 */
export const useLoginPosters = (): UseLoginPostersReturn => {
  const [posterRows, setPosterRows] = useState<PosterData[][]>([]);
  const [totalPosters, setTotalPosters] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchPosters = async () => {
      try {
        const response = await fetch(appUrl('api/login/posters'));

        if (!response.ok) {
          throw new Error('Failed to fetch login posters');
        }

        const data: LoginPosterResponse = await response.json();
        // A new server with no requests yet answers with four empty rows. Drop
        // them: LoginPosters waits for each rendered row's slide-off animation
        // before redirecting to Plex, and an empty row never animates, so
        // sign-in would hang on "Redirecting to Plex..." (PLX-348).
        setPosterRows((data.rows ?? []).filter((row) => row.length > 0));
        setTotalPosters(data.totalPosters);
      } catch (err) {
        console.error('Error fetching login posters:', err);
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        setLoading(false);
      }
    };

    fetchPosters();
  }, []);

  return { posterRows, totalPosters, loading, error };
};

export default useLoginPosters;
