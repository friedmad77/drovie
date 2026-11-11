/**
 * Settings Category Configuration
 * 
 * Maps 28 existing database categories to 5 logical UI categories
 * for improved information architecture and user experience.
 */

export type CategoryId = 
  | 'media_content'
  | 'integrations'
  | 'workflow_automation'
  | 'notifications'
  | 'security_system';

export type SectionId =
  // Media & Content
  | 'homepage_management'
  | 'feature_flags'
  | 'curated_lists'
  | 'content_filtering'
  | 'in_app_streaming'
  // Integrations
  | 'plex_server'
  | 'plex_sync'
  | 'jackett'
  | 'putio'
  | 'external_apis'
  // Workflow & Automation
  | 'torrent_scoring'
  | 'torrent_availability'
  | 'cache_management'
  | 'scheduler'
  // Notifications
  | 'email_notifications'
  | 'push_notifications'
  | 'notification_templates'
  | 'newsletter'
  // Security & System
  | 'security_audit'
  | 'login_security'
  | 'monitoring'
  | 'storage_management'
  | 'nas_config'
  | 'cache_config';

export interface Category {
  id: CategoryId;
  name: string;
  description: string;
  color: string;
  icon: string;
  sections: Section[];
}

export interface Section {
  id: SectionId;
  name: string;
  description?: string;
  databaseCategories: string[]; // Old database categories that map to this section
  icon?: string;
}

/**
 * Category definitions with color coding and sections
 */
export const categories: Category[] = [
  {
    id: 'media_content',
    name: 'Media & Content',
    description: 'Homepage sections, feature flags, curated lists, and content filtering',
    color: 'blue',
    icon: 'Film',
    sections: [
      {
        id: 'homepage_management',
        name: 'Homepage Management',
        description: 'Configure homepage sections and their display order',
        databaseCategories: ['ui_features', 'homepage', 'section_config'],
        icon: 'ToggleLeft'
      },
      {
        id: 'feature_flags',
        name: 'Feature Flags',
        description: 'Enable or disable application features',
        databaseCategories: ['feature_flags'],
        icon: 'Zap'
      },
      {
        id: 'curated_lists',
        name: 'Curated Collections',
        description: 'Manage curated movie and TV show collections',
        databaseCategories: ['curated_lists', 'features'],
        icon: 'List'
      },
      {
        id: 'content_filtering',
        name: 'Content Filtering',
        description: 'Filter content based on ratings and genres',
        databaseCategories: ['content_filtering'],
        icon: 'Shield'
      },
      {
        id: 'in_app_streaming',
        name: 'In-App Streaming',
        description: 'Stream Plex content directly in the app',
        databaseCategories: ['streaming'],
        icon: 'PlayCircle'
      }
    ]
  },
  {
    id: 'integrations',
    name: 'Integrations',
    description: 'Plex, Jackett, Put.io, and third-party API configurations',
    color: 'orange',
    icon: 'Play',
    sections: [
      {
        id: 'plex_server',
        name: 'Plex Server',
        description: 'Plex Media Server connection and webhook settings',
        databaseCategories: ['plex_config'],
        icon: 'Play'
      },
      {
        id: 'plex_sync',
        name: 'Plex Library Sync',
        description: 'Automatic Plex library synchronization settings',
        databaseCategories: ['plex'],
        icon: 'Clock'
      },
      {
        id: 'jackett',
        name: 'Jackett',
        description: 'Jackett torrent indexer configuration',
        databaseCategories: ['torrent_config'],
        icon: 'Search'
      },
      {
        id: 'putio',
        name: 'Put.io',
        description: 'Put.io integration for torrent downloads',
        databaseCategories: ['putio_config'],
        icon: 'HardDrive'
      },
      {
        id: 'external_apis',
        name: '3rd Party APIs',
        description: 'TMDB, Trakt, OMDB, and Fanart API keys',
        databaseCategories: ['api_keys', 'api_config', 'external_apis'],
        icon: 'Film'
      }
    ]
  },
  {
    id: 'workflow_automation',
    name: 'Workflow & Automation',
    description: 'Torrent scoring, availability checking, and automation',
    color: 'purple',
    icon: 'Settings',
    sections: [
      {
        id: 'torrent_scoring',
        name: 'Torrent Scoring & Bulk Search',
        description: 'Configure torrent scoring algorithms and bulk search settings',
        databaseCategories: ['torrents'],
        icon: 'Settings'
      },
      {
        id: 'torrent_availability',
        name: 'Torrent Availability Checker',
        description: 'Automatic torrent availability checking configuration',
        databaseCategories: ['workflow_config'],
        icon: 'Clock'
      },
      {
        id: 'cache_management',
        name: 'Cache Management',
        description: 'Cache configuration and management',
        databaseCategories: ['cache_config'],
        icon: 'HardDrive'
      },
      {
        id: 'scheduler',
        name: 'Plex Detection Scheduler',
        description: 'Detects content on Plex, auto-updates statuses, archives old requests, and processes notifications',
        databaseCategories: ['scheduler', 'system'],
        icon: 'Clock'
      }
    ]
  },
  {
    id: 'notifications',
    name: 'Notifications',
    description: 'Email, push notifications, and notification templates',
    color: 'green',
    icon: 'Mail',
    sections: [
      {
        id: 'email_notifications',
        name: 'Email Notifications',
        description: 'Email provider configuration and notification settings',
        databaseCategories: ['email_config'],
        icon: 'Mail'
      },
      {
        id: 'push_notifications',
        name: 'Push Notifications',
        description: 'Web push notification configuration',
        databaseCategories: ['push'],
        icon: 'Smartphone'
      },
      {
        id: 'notification_templates',
        name: 'Notification Templates',
        description: 'Email and push notification message templates',
        databaseCategories: ['email'],
        icon: 'FileText'
      },
      {
        id: 'newsletter',
        name: 'Newsletter',
        description: 'Periodic email newsletter to Plex users featuring recently added content',
        databaseCategories: ['newsletter'],
        icon: 'Mail'
      }
    ]
  },
  {
    id: 'security_system',
    name: 'Security & System',
    description: 'Security, audit logging, storage, and system settings',
    color: 'red',
    icon: 'Shield',
    sections: [
      {
        id: 'security_audit',
        name: 'Security & Audit Logging',
        description: 'Audit logging and security settings',
        databaseCategories: ['audit_config'],
        icon: 'Shield'
      },
      {
        id: 'login_security',
        name: 'Login & Security',
        description: 'Login page and authentication settings',
        databaseCategories: ['login_security'],
        icon: 'Shield'
      },
      {
        id: 'monitoring',
        name: 'Error Monitoring',
        description: 'Sentry error tracking and performance monitoring configuration',
        databaseCategories: ['monitoring'],
        icon: 'AlertTriangle'
      },
      {
        id: 'storage_management',
        name: 'Storage Management',
        description: 'Storage deletion scoring and management',
        databaseCategories: ['storage_management', 'storage'],
        icon: 'HardDrive'
      },
      {
        id: 'nas_config',
        name: 'NAS Configuration',
        description: 'Network-attached storage monitoring and configuration',
        databaseCategories: ['nas_config'],
        icon: 'HardDrive'
      },
      {
        id: 'cache_config',
        name: 'Cache Configuration',
        description: 'Application cache settings',
        databaseCategories: ['cache_config', 'general'],
        icon: 'HardDrive'
      }
    ]
  }
];

/**
 * Helper function to get category by ID
 */
export const getCategoryById = (id: CategoryId): Category | undefined => {
  return categories.find(cat => cat.id === id);
};

/**
 * Helper function to get section by ID
 */
export const getSectionById = (sectionId: SectionId): Section | undefined => {
  for (const category of categories) {
    const section = category.sections.find(s => s.id === sectionId);
    if (section) return section;
  }
  return undefined;
};

/**
 * Helper function to get category for a section
 */
export const getCategoryForSection = (sectionId: SectionId): Category | undefined => {
  return categories.find(cat => cat.sections.some(s => s.id === sectionId));
};

/**
 * Helper function to map database category to new section
 */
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

/**
 * Helper function to get all database categories for a section
 */
export const getDatabaseCategoriesForSection = (sectionId: SectionId): string[] => {
  const section = getSectionById(sectionId);
  return section?.databaseCategories || [];
};

/**
 * Helper function to check if a database category belongs to a section
 */
export const isDatabaseCategoryInSection = (dbCategory: string, sectionId: SectionId): boolean => {
  const section = getSectionById(sectionId);
  return section?.databaseCategories.includes(dbCategory) || false;
};
