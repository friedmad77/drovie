import { useEffect, useState } from 'react';
import { apiClient } from '../utils/apiClient';
import type { UpdatesOverview } from '../utils/apiTypes';
import { updateState } from '../../features/settings/utils/updates';

/**
 * Whether a newer Drovie is out on this server's channel (PLX-376). One shared
 * copy of GET /api/updates for every admin surface that marks it: the dot on
 * Settings › Updates, the server row at the bottom of the side nav, and the
 * Status page. The server asks GitHub every six hours, so re-reading it hourly
 * is plenty; the Updates page pushes its own fresh copy here after "Check now"
 * or a save, so every marker follows straight away.
 */
const POLL_MS = 60 * 60 * 1000;

let cached: UpdatesOverview | null = null;
let inflight: Promise<void> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<(data: UpdatesOverview | null) => void>();

/** Share a fresh overview (the Updates page calls this after checking or saving). */
export function publishUpdates(data: UpdatesOverview): void {
  cached = data;
  listeners.forEach((listener) => listener(data));
}

function load(): Promise<void> {
  if (!inflight) {
    // Started inside a promise so a missing or throwing client is just "nothing to mark".
    const request = Promise.resolve()
      .then(() => apiClient.getUpdates())
      .then(publishUpdates)
      // Informational only: on failure mark nothing.
      .catch((error) => console.warn('[useUpdateNotice] Could not load updates:', error))
      .finally(() => {
        if (inflight === request) inflight = null;
      });
    inflight = request;
  }
  return inflight;
}

export interface UpdateNotice {
  /** A newer build is out and this server follows a channel (a pinned server chose to stay put). */
  available: boolean;
  /** "Drovie 0.8.0" or "3 changes on nightly"; null unless `available`. */
  latest: string | null;
}

/** Pure: what the markers show for an overview. */
export function updateNoticeFor(data: UpdatesOverview | null): UpdateNotice {
  if (!data?.desired || data.desired.pin) return { available: false, latest: null };
  const state = updateState(data);
  return state.kind === 'available'
    ? { available: true, latest: state.latest }
    : { available: false, latest: null };
}

/** Pass false for non-admins: they get nothing and nothing is fetched. */
export function useUpdateNotice(isAdmin: boolean): UpdateNotice {
  const [data, setData] = useState<UpdatesOverview | null>(cached);

  useEffect(() => {
    if (!isAdmin) return;
    listeners.add(setData);
    if (cached) setData(cached);
    else void load();
    if (!timer) timer = setInterval(() => void load(), POLL_MS);
    return () => {
      listeners.delete(setData);
      if (listeners.size === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, [isAdmin]);

  return updateNoticeFor(isAdmin ? data : null);
}

/** Test hook: forget everything between tests. */
export function __resetUpdateNoticeForTests(): void {
  cached = null;
  inflight = null;
  if (timer) clearInterval(timer);
  timer = null;
  listeners.clear();
}
