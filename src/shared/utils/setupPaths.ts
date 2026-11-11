/** Where each integration is set up on the Settings page. */
export const SETUP_PATHS = {
  torrentSearch: '/settings/integrations/jackett',
  downloads: '/settings/integrations/putio',
  externalApis: '/settings/integrations/external_apis',
  plexSync: '/settings/integrations/plex_sync',
  email: '/settings/notifications/email_notifications',
} as const;
