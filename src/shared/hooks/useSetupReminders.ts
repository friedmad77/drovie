import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../utils/apiClient';
import type { SetupReminderItem } from '../types/capabilities';

/**
 * Things that still need setting up: steps skipped in the wizard, and Jackett
 * while it isn't configured. They show as dots in the Settings menu until set
 * up or dismissed. Shared by every caller so the side nav, bottom nav and
 * settings menu agree.
 */
const TTL_MS = 60_000;

let cached: { value: SetupReminderItem[]; at: number } | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<(value: SetupReminderItem[]) => void>();

function publish(value: SetupReminderItem[]): void {
  cached = { value, at: Date.now() };
  listeners.forEach((listener) => listener(value));
}

function load(): Promise<void> {
  if (!inflight) {
    inflight = apiClient
      .getSetupReminders()
      .then(({ reminders }) => publish(Array.isArray(reminders) ? reminders : []))
      .catch((error) => {
        // A reminder is a nicety: on failure show no dots rather than an error.
        console.warn('[useSetupReminders] Could not load setup reminders:', error);
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Re-check reminders now, e.g. after an admin saves settings that may clear one. */
export function refreshSetupReminders(): void {
  cached = null;
  if (listeners.size > 0) void load();
}

export interface SetupReminders {
  reminders: SetupReminderItem[];
  dismiss: (item: SetupReminderItem) => Promise<void>;
}

/** Active setup reminders. Pass false for non-admins: they get none and nothing is fetched. */
export function useSetupReminders(isAdmin: boolean): SetupReminders {
  const [reminders, setReminders] = useState<SetupReminderItem[]>(cached?.value ?? []);

  useEffect(() => {
    if (!isAdmin) return;
    listeners.add(setReminders);
    if (!cached || Date.now() - cached.at > TTL_MS) {
      void load();
    } else {
      setReminders(cached.value);
    }
    return () => {
      listeners.delete(setReminders);
    };
  }, [isAdmin]);

  const dismiss = useCallback(async (item: SetupReminderItem) => {
    // Hide it straight away; the server's answer replaces this.
    publish((cached?.value ?? []).filter((i) => i !== item));
    try {
      const { reminders: next } = await apiClient.dismissSetupReminder(item);
      publish(Array.isArray(next) ? next : []);
    } catch (error) {
      console.warn('[useSetupReminders] Could not dismiss reminder:', error);
      refreshSetupReminders();
    }
  }, []);

  return { reminders: isAdmin ? reminders : [], dismiss };
}

/** Test hook: forget everything between tests. */
export function __resetSetupRemindersForTests(): void {
  cached = null;
  inflight = null;
  listeners.clear();
}
