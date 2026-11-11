import { useState, useEffect } from 'react';
import { appUrl } from '../../../shared/utils/basePath';

export type LoginDesign = 'default' | 'posters';

interface UseLoginDesignReturn {
  loginDesign: LoginDesign;
  loading: boolean;
  error: string | null;
}

/**
 * Hook to fetch the configured login page design from public settings
 * This is used on the login page before authentication
 */
export const useLoginDesign = (): UseLoginDesignReturn => {
  const [loginDesign, setLoginDesign] = useState<LoginDesign>('default');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchDesign = async () => {
      try {
        const response = await fetch(appUrl('api/settings/public-ui'));

        if (!response.ok) {
          throw new Error('Failed to fetch login design setting');
        }

        const data = await response.json();
        const design = data.login_page_design as LoginDesign;

        if (design === 'default' || design === 'posters') {
          setLoginDesign(design);
        }
      } catch (err) {
        // Fall back to default on error - don't block the login page
        console.error('Error fetching login design:', err);
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        setLoading(false);
      }
    };

    fetchDesign();
  }, []);

  return { loginDesign, loading, error };
};

export default useLoginDesign;
