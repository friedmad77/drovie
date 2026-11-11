import { useState, useCallback } from 'react';

interface UseSettingsTestConnectionReturn {
  /** Whether a connection test is currently running */
  testing: boolean;
  
  /** Execute a test connection with automatic loading state management */
  executeTest: (testFn: () => Promise<void>) => Promise<void>;
}

/**
 * Custom hook for managing settings test connection functionality.
 * 
 * Consolidates the common pattern of test connection buttons found across
 * settings components like PlexSettings, JackettSettings, etc.
 * 
 * Features:
 * - Automatic loading state management
 * - Error boundary with proper cleanup
 * - Consistent test button behavior
 * 
 * @example
 * ```tsx
 * const { testing, executeTest } = useSettingsTestConnection();
 * 
 * const handleTestPlex = () => {
 *   executeTest(async () => {
 *     await fetch('/api/plex/test');
 *   });
 * };
 * 
 * <Button 
 *   onClick={handleTestPlex}
 *   disabled={testing}
 *   loading={testing}
 * >
 *   Test Connection
 * </Button>
 * ```
 */
export const useSettingsTestConnection = (): UseSettingsTestConnectionReturn => {
  const [testing, setTesting] = useState(false);

  const executeTest = useCallback(async (testFn: () => Promise<void>): Promise<void> => {
    setTesting(true);
    try {
      await testFn();
    } finally {
      setTesting(false);
    }
  }, []);

  return {
    testing,
    executeTest
  };
};