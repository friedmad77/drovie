import { useState, useCallback } from 'react';

interface UseAsyncOperationOptions {
  /**
   * Initial loading state
   * @default false
   */
  initialLoading?: boolean;
}

interface UseAsyncOperationReturn<T> {
  /** Current loading state */
  loading: boolean;
  
  /** Current error message, null if no error */
  error: string | null;
  
  /** Execute an async operation with automatic loading/error handling */
  execute: (operation: () => Promise<T>) => Promise<T>;
  
  /** Clear the current error */
  clearError: () => void;
  
  /** Manually set loading state */
  setLoading: (loading: boolean) => void;
}

/**
 * Custom hook for managing async operations with loading and error states.
 * 
 * Consolidates the common pattern of:
 * - setLoading(true)
 * - setError(null) 
 * - try/catch/finally with error handling
 * - setLoading(false)
 * 
 * This pattern was duplicated across 4+ components in the application.
 * 
 * @param options - Configuration options
 * @returns Object containing loading state, error state, and execute function
 * 
 * @example
 * ```tsx
 * const { loading, error, execute } = useAsyncOperation();
 * 
 * const fetchData = async () => {
 *   await execute(async () => {
 *     const response = await fetch('/api/data');
 *     if (!response.ok) throw new Error('Failed to fetch');
 *     const data = await response.json();
 *     setData(data);
 *   });
 * };
 * 
 * // In JSX:
 * {loading && <LoadingSpinner />}
 * {error && <ErrorMessage message={error} />}
 * ```
 */
export const useAsyncOperation = <T = unknown>(
  options: UseAsyncOperationOptions = {}
): UseAsyncOperationReturn<T> => {
  const { initialLoading = false } = options;

  const [loading, setLoading] = useState(initialLoading);
  const [error, setError] = useState<string | null>(null);

  const execute = useCallback(async (operation: () => Promise<T>): Promise<T> => {
    setLoading(true);
    setError(null);
    
    try {
      const result = await operation();
      return result;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred';
      setError(errorMessage);
      throw err; // Re-throw to allow caller to handle if needed
    } finally {
      setLoading(false);
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    loading,
    error,
    execute,
    clearError,
    setLoading
  };
};