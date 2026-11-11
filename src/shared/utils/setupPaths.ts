/** Where each integration is set up on the Settings page. */
export const SETUP_PATHS = {
  torrentSearch: '/settings/integrations/jackett',
  downloads: '/settings/integrations/putio',
  externalApis: '/settings/integrations/external_apis',
  plexSync: '/settings/integrations/plex_sync',
  email: '/settings/notifications/email_notifications',
} as const;

/** Where each skipped setup step is finished: the Settings category and section a reminder dot points at. */
export const REMINDER_TARGETS = {
  appUrl: { category: 'notifications', section: 'email_notifications', label: 'Public address' },
  email: { category: 'notifications', section: 'email_notifications', label: 'Email' },
  integrations: { category: 'integrations', section: 'external_apis', label: 'Extras' },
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
