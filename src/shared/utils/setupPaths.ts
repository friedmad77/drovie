/** Where each integration is set up on the Settings page. */
export const SETUP_PATHS = {
  torrentSearch: '/settings/downloads/indexer',
  downloads: '/settings/downloads/download_client',
  externalApis: '/settings/connections/metadata',
  plexSync: '/settings/connections/plex',
  email: '/settings/notifications/email',
} as const;

/** Where each "needs setup" reminder is finished: the Settings category and section its dot points at. */
export const REMINDER_TARGETS = {
  appUrl: { category: 'general', section: 'server', label: 'Public address' },
  email: { category: 'notifications', section: 'email', label: 'Email' },
  downloads: { category: 'downloads', section: 'download_client', label: 'Downloads' },
  integrations: { category: 'connections', section: 'metadata', label: 'Extras' },
  jackett: { category: 'downloads', section: 'indexer', label: 'Jackett' },
} as const;

type ReminderItem = keyof typeof REMINDER_TARGETS;

/** True when a skipped setup step is finished somewhere in this Settings category. */
export const categoryHasReminder = (reminders: readonly ReminderItem[], category: string): boolean =>
  reminders.some((item) => REMINDER_TARGETS[item]?.category === category);

/** The skipped setup steps finished in this Settings section. */
export const remindersForSection = (
  reminders: readonly ReminderItem[],
  category: string,
  section: string
): ReminderItem[] =>
  reminders.filter((item) => REMINDER_TARGETS[item]?.category === category && REMINDER_TARGETS[item]?.section === section);

/**
 * What stays off while a setup step isn't done (PLX-303). Shown as "Not set"
 * rows on the wizard's finish screen and on the Home setup card, so both say
 * the same thing.
 */
export const REMINDER_CONSEQUENCES: Record<ReminderItem, string> = {
  appUrl: "Links in emails and notifications can't open your server.",
  email: 'Nobody gets an email when a request arrives or is ready to watch.',
  downloads: 'Requests are kept, but nothing downloads.',
  integrations: 'No ratings, artwork, Trakt lists or taste summaries.',
  jackett: "Drovie can't search your trackers for sources.",
};

/** The Settings page that finishes a reminder. */
export const reminderPath = (item: ReminderItem): string =>
  `/settings/${REMINDER_TARGETS[item].category}/${REMINDER_TARGETS[item].section}`;
