import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_WIGGLE_MS = 600;

// Triggers a single-shot CSS animation class on a named target. The
// double-rAF restart lets rapid re-fires re-run the animation from 0.
// Holds a mounted ref so that a late setWiggle after the component
// unmounts is a no-op (no stale-state warning).
export function useWiggle<K extends string>(durationMs: number = DEFAULT_WIGGLE_MS) {
  const [active, setActive] = useState<K | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const fire = useCallback((key: K) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setActive(null);
    requestAnimationFrame(() => {
      if (!mountedRef.current) return;
      requestAnimationFrame(() => {
        if (!mountedRef.current) return;
        setActive(key);
      });
    });
    timerRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      setActive(null);
    }, durationMs);
  }, [durationMs]);

  return { active, fire };
}
