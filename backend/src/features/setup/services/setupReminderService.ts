import { pool } from '../../../shared/database/db';
import { getCapabilities } from './capabilitiesService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('SetupReminders');

/**
 * Steps an owner skipped in the setup wizard. Each stays as a reminder (a dot
 * in the Settings menu) until it is set up or the admin dismisses it.
 */
export const REMINDER_ITEMS = ['appUrl', 'email', 'integrations'] as const;
export type ReminderItem = typeof REMINDER_ITEMS[number];

const SETTING_KEY = 'setup_reminders';

export const isReminderItem = (value: unknown): value is ReminderItem =>
  typeof value === 'string' && (REMINDER_ITEMS as readonly string[]).includes(value);

async function readStored(): Promise<ReminderItem[]> {
  const result = await pool.query('SELECT value FROM settings WHERE key = $1', [SETTING_KEY]);
  const raw = result.rows[0]?.value;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isReminderItem) : [];
  } catch {
    logger.warn('Ignoring an unreadable setup_reminders value');
    return [];
  }
}

async function writeStored(items: ReminderItem[]): Promise<void> {
  await pool.query(
    `INSERT INTO settings (key, value, description, category, is_sensitive)
     VALUES ($1, $2, 'Setup steps the owner skipped, shown as reminders in Settings', 'setup', false)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
    [SETTING_KEY, JSON.stringify(items)]
  );
}

export async function addReminder(item: ReminderItem): Promise<void> {
  const stored = await readStored();
  if (!stored.includes(item)) await writeStored([...stored, item]);
}

export async function dismissReminder(item: ReminderItem): Promise<void> {
  const stored = await readStored();
  if (stored.includes(item)) await writeStored(stored.filter(i => i !== item));
}

/** Skipped steps that still aren't set up. A step set up later drops off by itself. */
export async function getActiveReminders(): Promise<ReminderItem[]> {
  const stored = await readStored();
  if (stored.length === 0) return [];
  const [caps, appUrl] = await Promise.all([
    getCapabilities(),
    pool.query('SELECT value FROM settings WHERE key = $1', ['email_app_url']),
  ]);
  const appUrlSet = !!process.env.APP_URL || !!String(appUrl.rows[0]?.value ?? '').trim();
  const anyIntegration = caps.torrentSearch || caps.downloads || caps.ratings
    || caps.artwork || caps.trakt || caps.aiSummaries;
  return stored.filter(item => {
    if (item === 'email') return !caps.email;
    if (item === 'appUrl') return !appUrlSet;
    return !anyIntegration;
  });
}
