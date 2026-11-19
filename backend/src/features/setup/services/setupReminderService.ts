import { pool } from '../../../shared/database/db';
import { getCapabilities } from './capabilitiesService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('SetupReminders');

/**
 * "Needs setup" reminders: a dot in the Settings menu until the thing is set
 * up or the admin dismisses it.
 *
 * Two kinds:
 *  - skipped wizard steps (appUrl, email, downloads, integrations), stored when skipped;
 *  - integrations that always want setting up until done (jackett), shown
 *    whenever they aren't configured. These need no stored entry, so they also
 *    reach installs that finished setup before the reminder existed.
 */
export const REMINDER_ITEMS = ['appUrl', 'email', 'downloads', 'integrations', 'jackett'] as const;
export type ReminderItem = typeof REMINDER_ITEMS[number];

/** Reminders shown whenever their integration isn't set up, unless dismissed. */
const STANDING_ITEMS: readonly ReminderItem[] = ['jackett'];

const SETTING_KEY = 'setup_reminders';
const DISMISSED_KEY = 'setup_reminders_dismissed';

export const isReminderItem = (value: unknown): value is ReminderItem =>
  typeof value === 'string' && (REMINDER_ITEMS as readonly string[]).includes(value);

/** A wizard step the owner can skip (standing reminders aren't steps). */
export const isSkippableStep = (value: unknown): value is ReminderItem =>
  isReminderItem(value) && !STANDING_ITEMS.includes(value);

async function readStored(key: string = SETTING_KEY): Promise<ReminderItem[]> {
  const result = await pool.query('SELECT value FROM settings WHERE key = $1', [key]);
  const raw = result.rows[0]?.value;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isReminderItem) : [];
  } catch {
    logger.warn(`Ignoring an unreadable ${key} value`);
    return [];
  }
}

async function writeStored(items: ReminderItem[], key: string = SETTING_KEY): Promise<void> {
  const description = key === DISMISSED_KEY
    ? 'Setup reminders the admin dismissed'
    : 'Setup steps the owner skipped, shown as reminders in Settings';
  await pool.query(
    `INSERT INTO settings (key, value, description, category, is_sensitive)
     VALUES ($1, $2, $3, 'setup', false)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
    [key, JSON.stringify(items), description]
  );
}

export async function addReminder(item: ReminderItem): Promise<void> {
  const stored = await readStored();
  if (!stored.includes(item)) await writeStored([...stored, item]);
}

export async function dismissReminder(item: ReminderItem): Promise<void> {
  if (STANDING_ITEMS.includes(item)) {
    const dismissed = await readStored(DISMISSED_KEY);
    if (!dismissed.includes(item)) await writeStored([...dismissed, item], DISMISSED_KEY);
    return;
  }
  const stored = await readStored();
  if (stored.includes(item)) await writeStored(stored.filter(i => i !== item));
}

/** Reminders that still apply. Anything set up later drops off by itself. */
export async function getActiveReminders(): Promise<ReminderItem[]> {
  const [stored, dismissed] = await Promise.all([readStored(), readStored(DISMISSED_KEY)]);
  const standing = STANDING_ITEMS.filter(item => !dismissed.includes(item));
  const skipped = stored.filter(item => !STANDING_ITEMS.includes(item));
  if (skipped.length === 0 && standing.length === 0) return [];
  const [caps, appUrl, providers] = await Promise.all([
    getCapabilities(),
    pool.query('SELECT value FROM settings WHERE key = $1', ['email_app_url']),
    pool.query(
      "SELECT value FROM settings WHERE key IN ('download_provider_movies', 'download_provider_tv')"
    ),
  ]);
  const appUrlSet = !!process.env.APP_URL || !!String(appUrl.rows[0]?.value ?? '').trim();
  // Downloads: done once either media type has a "Download with" other than Off.
  const downloadClientChosen = (providers.rows as Array<{ value: string | null }>)
    .some(row => !!row.value && row.value !== 'none');
  const anyIntegration = caps.torrentSearch || caps.downloads || caps.ratings
    || caps.artwork || caps.trakt || caps.aiSummaries;
  const active = skipped.filter(item => {
    if (item === 'email') return !caps.email;
    if (item === 'appUrl') return !appUrlSet;
    if (item === 'downloads') return !downloadClientChosen;
    return !anyIntegration;
  });
  // Jackett: torrent search needs its address, its key, and the switch on.
  // Not needed at all when Radarr and Sonarr download both media types: they
  // search their own indexers.
  const arrHandlesEverything = caps.downloadWith.movies === 'radarr' && caps.downloadWith.tv === 'sonarr';
  if (standing.includes('jackett') && !caps.torrentSearch && !arrHandlesEverything) active.push('jackett');
  return active;
}
