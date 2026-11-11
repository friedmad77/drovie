import { useEffect, useState } from 'react';
import { apiClient } from '../utils/apiClient';
import type { Capabilities } from '../types/capabilities';

/** Settings can change while the app is open, so an answer is reused for a minute, not forever. */
const TTL_MS = 60_000;

let cached: { value: Capabilities; at: number } | null = null;
let inflight: Promise<Capabilities | null> | null = null;
const listeners = new Set<(value: Capabilities) => void>();

function load(): Promise<Capabilities | null> {
  if (!inflight) {
    inflight = apiClient
      .getCapabilities()
      .then((value) => {
        cached = { value, at: Date.now() };
        listeners.forEach((listener) => listener(value));
        return value;
      })
      .catch((error) => {
        // Unknown is not "off": callers keep their normal behaviour when this fails.
        console.warn('[useCapabilities] Could not load integration status:', error);
        return null;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Drop the cached answer, e.g. after an admin saves integration settings. */
export function invalidateCapabilities(): void {
  cached = null;
}

/**
 * Which optional integrations are set up, or null while loading or if the
 * check failed. Treat null as "unknown" and only show a "not set up" prompt
 * on an explicit false.
 */
export function useCapabilities(): Capabilities | null {
  const [value, setValue] = useState<Capabilities | null>(cached?.value ?? null);

  useEffect(() => {
    listeners.add(setValue);
    if (!cached || Date.now() - cached.at > TTL_MS) {
      void load();
    } else {
      setValue(cached.value);
    }
    return () => {
      listeners.delete(setValue);
    };
  }, []);

  return value;
}

/** Test hook: forget everything between tests. */
export function __resetCapabilitiesForTests(): void {
  cached = null;
  inflight = null;
  listeners.clear();
}
