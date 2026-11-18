import { useCallback, useEffect, useState } from 'react';

export interface SetupStatus {
  /** An owner exists (claimed through the first Plex sign-in, or an older install). */
  claimed: boolean;
  /** The owner finished the first-run wizard. */
  completed: boolean;
  /** Claiming needs the one-time code from the server log (PLX-396). */
  setupCodeRequired: boolean;
}

/**
 * Public first-run state from `GET /api/setup/status`. While it loads, or if
 * it fails, `status` is null and callers render the normal app: a failed
 * status check must never lock anyone out.
 */
export function useSetupStatus() {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/setup/status', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json() as SetupStatus;
      setStatus({ claimed: !!data.claimed, completed: !!data.completed, setupCodeRequired: !!data.setupCodeRequired });
    } catch {
      setStatus(null);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { status, loaded, refresh };
}
