/**
 * Settings information architecture.
 *
 * Six groups, ordered the way a new install gets set up: who and where you
 * are, what you connect, how things get downloaded, what users see, who gets
 * told, and the machinery underneath. Each page has one job.
 *
 * A page claims settings two ways:
 * - `databaseCategories`: every setting whose `category` column matches.
 * - `keys`: specific settings, wherever they are stored. A claimed key goes
 *   only to the page that claims it, even when its category maps elsewhere
 *   (e.g. `auto_archive_after_hours` is stored under `scheduler` but belongs
 *   on General › Requests).
 */

export type CategoryId =
  | 'general'
  | 'connections'
  | 'downloads'
  | 'discover'
  | 'notifications'
  | 'system';

export type SectionId =
  // General
  | 'server'
  | 'requests'
  // Connections
  | 'plex'
  | 'metadata'
  // Downloads
  | 'indexer'
  | 'release_rules'
  | 'source_checks'
  | 'download_client'
  // Discover
  | 'shelves'
  | 'collections'
  | 'content_filters'
  | 'playback'
  // Notifications
  | 'events'
  | 'email'
  | 'push'
  | 'templates'
  | 'newsletter'
  // System
  | 'status'
  | 'background_jobs'
  | 'updates'
  | 'storage'
  | 'cache'
  | 'audit_log'
  | 'advanced';

export interface Category {
  id: CategoryId;
  name: string;
  description: string;
  icon: string;
  sections: Section[];
}

export interface Section {
  id: SectionId;
  name: string;
  description: string;
  databaseCategories: string[];
  /** Specific settings this page owns regardless of their stored category. */
  keys?: string[];
  /** The page has its own data loading and renders even with no settings rows. */
  alwaysRender?: boolean;
  icon?: string;
}

export const categories: Category[] = [
  {
    id: 'general',
    name: 'General',
    description: 'Server name, public address and request housekeeping',
    icon: 'Settings',
    sections: [
      {
        id: 'server',
        name: 'Server',
        description: 'The name people see and the address links point to',
        databaseCategories: [],
        keys: ['server_name', 'email_app_url'],
        alwaysRender: true,
        icon: 'Home',
      },
      {
        id: 'requests',
        name: 'Requests',
        description: 'Weekly request limits, and what happens to requests after they become available',
        databaseCategories: [],
        keys: ['request_limit_movies_weekly', 'request_limit_tv_weekly', 'auto_archive_after_hours'],
        icon: 'List',
      },
    ],
  },
  {
    id: 'connections',
    name: 'Connections',
    description: 'Your Plex server and the metadata services Drovie uses',
    icon: 'Play',
    sections: [
      {
        id: 'plex',
        name: 'Plex',
        description: 'Connection, library sync, request checks and instant updates',
        databaseCategories: ['plex_config', 'plex'],
        alwaysRender: true,
        icon: 'Play',
      },
      {
        id: 'metadata',
        name: 'Metadata',
        description: 'TMDB, OMDb, Fanart.tv, Trakt and AI summaries',
        databaseCategories: ['api_keys', 'api_config', 'external_apis'],
        icon: 'Film',
      },
    ],
  },
  {
    id: 'downloads',
    name: 'Downloads',
    description: 'Finding releases, choosing the right one, and downloading it',
    icon: 'Download',
    sections: [
      {
        id: 'indexer',
        name: 'Indexer',
        description: 'Jackett connection and search filters',
        databaseCategories: ['torrent_config'],
        icon: 'Search',
      },
      {
        id: 'release_rules',
        name: 'Release rules',
        description: 'Size ranges, scoring and automatic selection',
        databaseCategories: ['torrents'],
        icon: 'Settings',
      },
      {
        id: 'source_checks',
        name: 'Automatic source checks',
        description: 'Periodically look for releases of pending requests',
        databaseCategories: ['workflow_config'],
        icon: 'Clock',
      },
      {
        id: 'download_client',
        name: 'Download client',
        description: 'Radarr, Sonarr, put.io and Drovie Downloader',
        databaseCategories: ['download_provider', 'arr_config', 'putio_config'],
        icon: 'HardDrive',
      },
    ],
  },
  {
    id: 'discover',
    name: 'Discover',
    description: 'What people see when they browse',
    icon: 'Film',
    sections: [
      {
        id: 'shelves',
        name: 'Home and Discover shelves',
        description: 'Which shelves show, their order and their titles',
        databaseCategories: ['ui_features', 'homepage', 'section_config'],
        icon: 'ToggleLeft',
      },
      {
        id: 'collections',
        name: 'Collections',
        description: 'Curated movie and TV collections',
        databaseCategories: ['curated_lists', 'features'],
        icon: 'List',
      },
      {
        id: 'content_filters',
        name: 'Content filters',
        description: 'Adult content, foreign-language thresholds and blocked titles',
        databaseCategories: ['content_filtering'],
        icon: 'Shield',
      },
      {
        id: 'playback',
        name: 'Playback',
        description: 'Watch Plex titles inside the app',
        databaseCategories: ['streaming'],
        icon: 'PlayCircle',
      },
    ],
  },
  {
    id: 'notifications',
    name: 'Notifications',
    description: 'Email, push, message templates and the newsletter',
    icon: 'Mail',
    sections: [
      {
        id: 'events',
        name: 'What gets sent',
        description: 'Which events send email or push, and when',
        databaseCategories: [],
        keys: [
          'email_notify_user_on_request', 'email_notify_user_on_available',
          'email_notify_admin_on_request', 'email_notify_admin_on_torrent_available',
          'push_notification_user_request', 'push_notification_movie_available',
          'push_notification_admin_request', 'push_notification_torrent_available',
          'email_delivery_user_request', 'email_delivery_movie_available', 'email_delivery_admin_request',
        ],
        alwaysRender: true,
        icon: 'Bell',
      },
      {
        id: 'email',
        name: 'Email',
        description: 'Email provider and sender',
        databaseCategories: ['email_config'],
        icon: 'Mail',
      },
      {
        id: 'push',
        name: 'Push',
        description: 'Push to browsers and the iOS app',
        databaseCategories: ['push'],
        alwaysRender: true,
        icon: 'Smartphone',
      },
      {
        id: 'templates',
        name: 'Message templates',
        description: 'The wording of email and push messages',
        databaseCategories: ['email'],
        alwaysRender: true,
        icon: 'FileText',
      },
      {
        id: 'newsletter',
        name: 'Newsletter',
        description: 'A periodic email of recently added titles',
        databaseCategories: ['newsletter'],
        icon: 'Mail',
      },
    ],
  },
  {
    id: 'system',
    name: 'System',
    description: 'Status, background jobs, updates, storage, caching and diagnostics',
    icon: 'Shield',
    sections: [
      {
        id: 'status',
        name: 'Status',
        description: 'Whether Plex, TMDB, downloads and storage are working',
        databaseCategories: [],
        alwaysRender: true,
        icon: 'CheckCircle',
      },
      {
        id: 'background_jobs',
        name: 'Background jobs',
        description: 'The timer that checks requests, archives, sends queued email and more',
        databaseCategories: ['scheduler'],
        alwaysRender: true,
        icon: 'Clock',
      },
      {
        id: 'updates',
        name: 'Updates',
        description: 'Release channel, version pin and whether a newer Drovie is out',
        databaseCategories: [],
        keys: ['update_check_enabled'],
        alwaysRender: true,
        icon: 'Download',
      },
      {
        id: 'storage',
        name: 'Storage',
        description: 'Media folder monitoring, capacity and deletion scoring',
        databaseCategories: ['nas_config', 'storage', 'storage_management'],
        icon: 'HardDrive',
      },
      {
        id: 'cache',
        name: 'Cache',
        description: 'Cached metadata and how long it is kept',
        databaseCategories: ['cache_config'],
        alwaysRender: true,
        icon: 'HardDrive',
      },
      {
        id: 'audit_log',
        name: 'Audit log',
        description: 'Recording what users do, and for how long',
        databaseCategories: ['audit_config'],
        icon: 'Shield',
      },
      {
        id: 'advanced',
        name: 'Advanced',
        description: 'Error monitoring with Sentry',
        databaseCategories: ['monitoring'],
        alwaysRender: true,
        icon: 'AlertTriangle',
      },
    ],
  },
];

/**
 * Pre-reorganization URLs (`/settings/<category>/<section>`), kept so old
 * links, bookmarks and the setup wizard's prompts still land somewhere.
 */
export const LEGACY_SECTION_ROUTES: Record<string, { category: CategoryId; section: SectionId }> = {
  homepage_management: { category: 'discover', section: 'shelves' },
  feature_flags: { category: 'discover', section: 'shelves' },
  curated_lists: { category: 'discover', section: 'collections' },
  content_filtering: { category: 'discover', section: 'content_filters' },
  in_app_streaming: { category: 'discover', section: 'playback' },
  plex_server: { category: 'connections', section: 'plex' },
  plex_sync: { category: 'connections', section: 'plex' },
  jackett: { category: 'downloads', section: 'indexer' },
  putio: { category: 'downloads', section: 'download_client' },
  external_apis: { category: 'connections', section: 'metadata' },
  torrent_scoring: { category: 'downloads', section: 'release_rules' },
  torrent_availability: { category: 'downloads', section: 'source_checks' },
  cache_management: { category: 'system', section: 'cache' },
  cache_config: { category: 'system', section: 'cache' },
  scheduler: { category: 'system', section: 'background_jobs' },
  email_notifications: { category: 'notifications', section: 'email' },
  push_notifications: { category: 'notifications', section: 'push' },
  notification_templates: { category: 'notifications', section: 'templates' },
  security_audit: { category: 'system', section: 'audit_log' },
  monitoring: { category: 'system', section: 'advanced' },
  storage_management: { category: 'system', section: 'storage' },
  nas_config: { category: 'system', section: 'storage' },
};

/** The settings URL for a page. */
export const sectionPath = (category: CategoryId, section: SectionId): string =>
  `/settings/${category}/${section}`;

export const getCategoryById = (id: CategoryId): Category | undefined =>
  categories.find(cat => cat.id === id);

export const getSectionById = (sectionId: SectionId): Section | undefined => {
  for (const category of categories) {
    const section = category.sections.find(s => s.id === sectionId);
    if (section) return section;
  }
  return undefined;
};

export const getCategoryForSection = (sectionId: SectionId): Category | undefined =>
  categories.find(cat => cat.sections.some(s => s.id === sectionId));

/** The page that owns a setting: an explicit key claim first, then its stored category. */
export const getSectionForSetting = (key: string, dbCategory: string): SectionId | undefined => {
  for (const category of categories) {
    for (const section of category.sections) {
      if (section.keys?.includes(key)) return section.id;
    }
  }
  return getSectionForDatabaseCategory(dbCategory);
};

export const getSectionForDatabaseCategory = (dbCategory: string): SectionId | undefined => {
  for (const category of categories) {
    for (const section of category.sections) {
      if (section.databaseCategories.includes(dbCategory)) {
        return section.id;
      }
    }
  }
  return undefined;
};

export const getDatabaseCategoriesForSection = (sectionId: SectionId): string[] =>
  getSectionById(sectionId)?.databaseCategories || [];

export const isDatabaseCategoryInSection = (dbCategory: string, sectionId: SectionId): boolean =>
  getSectionById(sectionId)?.databaseCategories.includes(dbCategory) || false;
