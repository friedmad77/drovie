import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../utils/apiClient';
import type { HealthReport } from '../types/healthChecks';

/**
 * Admin health checks (PLX-295). One shared report for every caller (the side
 * nav, Home and the Status page), refreshed every 5 minutes while anything is
 * listening, which matches how often the server re-runs its checks.
 */
const POLL_MS = 5 * 60 * 1000;

let cached: HealthReport | null = null;
let inflight: Promise<void> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<(report: HealthReport | null) => void>();

function publish(report: HealthReport): void {
  cached = report;
  listeners.forEach((listener) => listener(report));
}

function load(refresh = false): Promise<void> {
  if (!inflight || refresh) {
    const request = apiClient
      .getHealthChecks(refresh)
      .then(publish)
      // Health is a nicety: on failure show nothing rather than an error.
      .catch((error) => console.warn('[useHealthChecks] Could not load health checks:', error))
      .finally(() => {
        if (inflight === request) inflight = null;
      });
    inflight = request;
  }
  return inflight;
}

export interface HealthChecks {
  report: HealthReport | null;
  /** How many checks need attention. 0 before the first report. */
  problemCount: number;
  checking: boolean;
  /** Run every check now and show the result. */
  checkNow: () => Promise<void>;
}

/** Pass false for non-admins: they get nothing and nothing is fetched. */
export function useHealthChecks(isAdmin: boolean): HealthChecks {
  const [report, setReport] = useState<HealthReport | null>(cached);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    listeners.add(setReport);
    if (cached) setReport(cached);
    else void load();
    if (!timer) timer = setInterval(() => void load(), POLL_MS);
    return () => {
      listeners.delete(setReport);
      if (listeners.size === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, [isAdmin]);

  const checkNow = useCallback(async () => {
    setChecking(true);
    try {
      await load(true);
    } finally {
      setChecking(false);
    }
  }, []);

  const visible = isAdmin ? report : null;
  const problemCount = visible?.checks.filter((c) => c.state === 'problem').length ?? 0;
  return { report: visible, problemCount, checking, checkNow };
}

/** Test hook: forget everything between tests. */
export function __resetHealthChecksForTests(): void {
  cached = null;
  inflight = null;
  if (timer) clearInterval(timer);
  timer = null;
  listeners.clear();
}
