import { useCallback, useState } from 'react';

export interface UseRegenerateTasteProfileResult<T> {
  regenerating: boolean;
  regenError: string | null;
  regenerate: () => Promise<void>;
  lastResult: T | null;
}

export function useRegenerateTasteProfile<T>(
  regenerateFn: () => Promise<T>,
  onSuccess?: (result: T) => void,
): UseRegenerateTasteProfileResult<T> {
  const [regenerating, setRegenerating] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<T | null>(null);

  const regenerate = useCallback(async () => {
    setRegenerating(true);
    setRegenError(null);
    try {
      const result = await regenerateFn();
      setLastResult(result);
      onSuccess?.(result);
    } catch (err) {
      console.error('[useRegenerateTasteProfile] failed:', err);
      setRegenError(err instanceof Error ? err.message : 'Failed to regenerate taste profile');
    } finally {
      setRegenerating(false);
    }
  }, [regenerateFn, onSuccess]);

  return { regenerating, regenError, regenerate, lastResult };
}
