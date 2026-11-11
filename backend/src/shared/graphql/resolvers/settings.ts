/**
 * Settings GraphQL Resolvers
 *
 * Implements queries and mutations for application settings.
 * Migrates functionality from REST /api/settings endpoints.
 */

import { GraphQLContext } from '../context';
import settingsService, { Setting } from '../../../features/admin/services/settingsService';

// ============================================
// Helper Functions
// ============================================

/**
 * Map database category to GraphQL enum value
 */
function mapCategoryToEnum(category: string): string {
  const categoryMap: Record<string, string> = {
    'ui_features': 'UI_FEATURES',
    'api_keys': 'API_KEYS',
    'plex_config': 'PLEX_CONFIG',
    'torrent_config': 'TORRENT_CONFIG',
    'email_config': 'EMAIL_CONFIG',
    'putio_config': 'PUTIO_CONFIG',
    'content_filtering': 'CONTENT_FILTERING',
    'section_config': 'SECTION_CONFIG',
    'feature_flags': 'FEATURE_FLAGS',
    'external_apis': 'EXTERNAL_APIS',
    'scheduler_settings': 'SCHEDULER_SETTINGS',
    'general': 'GENERAL',
  };
  return categoryMap[category] || 'GENERAL';
}

/**
 * Map GraphQL enum to database category
 */
function mapEnumToCategory(enumValue: string): string {
  return enumValue.toLowerCase();
}

/**
 * Mask sensitive setting value
 */
function maskValue(setting: Setting): string | null {
  if (setting.is_sensitive && setting.value) {
    return '••••••••';
  }
  return setting.value;
}

/**
 * Transform database setting to GraphQL type
 */
function transformSetting(setting: Setting): {
  id: string;
  key: string;
  value: string | null;
  description: string | null;
  category: string;
  isSensitive: boolean;
  createdAt: Date;
  updatedAt: Date;
} {
  return {
    id: setting.id.toString(),
    key: setting.key,
    value: maskValue(setting),
    description: setting.description,
    category: mapCategoryToEnum(setting.category),
    isSensitive: setting.is_sensitive,
    createdAt: setting.created_at,
    updatedAt: setting.updated_at,
  };
}

/**
 * Parse section configuration from settings
 */
function parseSectionConfig(settings: Setting[]): {
  sectionOrder: string[];
  sectionTitles: { sectionId: string; title: string }[];
  sectionEnabled: { sectionId: string; enabled: boolean }[];
} {
  const orderSetting = settings.find(s => s.key === 'homepage_section_order');
  const sectionOrder = orderSetting?.value
    ? JSON.parse(orderSetting.value)
    : [];

  // Find all section title settings
  const sectionTitles = settings
    .filter(s => s.key.startsWith('section_title_'))
    .map(s => ({
      sectionId: s.key.replace('section_title_', ''),
      title: s.value || '',
    }));

  // Find all enable settings and map to section IDs
  const enableKeyToSectionId: Record<string, string> = {
    'enable_request_statistics': 'request-stats',
    'enable_trending_movies': 'featured-movies',
    'enable_in_theaters': 'in-theaters',
    'enable_streaming_movies': 'streaming',
    'enable_streaming_tv_shows': 'streaming-tv',
    'enable_recently_added': 'recently-added',
    'enable_recently_added_tv_shows': 'recently-added-tv',
    'enable_featured_tv_shows': 'featured-tv',
  };

  const sectionEnabled = settings
    .filter(s => Object.keys(enableKeyToSectionId).includes(s.key))
    .map(s => ({
      sectionId: enableKeyToSectionId[s.key],
      enabled: s.value === 'true',
    }));

  return { sectionOrder, sectionTitles, sectionEnabled };
}

// ============================================
// Query Resolvers
// ============================================

const settingsQueryResolvers = {
  /**
   * Get all settings (admin only)
   */
  settings: async (
    _parent: unknown,
    args: { category?: string; keys?: string[] },
    context: GraphQLContext
  ) => {
    context.requireAdmin();

    let settings = await settingsService.getAllSettings();

    // Filter by category if provided
    if (args.category) {
      const dbCategory = mapEnumToCategory(args.category);
      settings = settings.filter(s => s.category === dbCategory);
    }

    // Filter by keys if provided
    if (args.keys && args.keys.length > 0) {
      settings = settings.filter(s => args.keys!.includes(s.key));
    }

    return settings.map(transformSetting);
  },

  /**
   * Get a single setting by key (admin only)
   */
  setting: async (
    _parent: unknown,
    args: { key: string },
    context: GraphQLContext
  ) => {
    context.requireAdmin();

    const setting = await settingsService.getSetting(args.key);
    if (!setting) return null;

    return transformSetting(setting);
  },

  /**
   * Get public settings for authenticated users
   */
  publicSettings: async (
    _parent: unknown,
    _args: unknown,
    context: GraphQLContext
  ) => {
    context.requireAuth();

    const settings = await settingsService.getPublicSettings();
    const settingsMap = new Map(settings.map(s => [s.key, s.value]));

    // Parse section config
    const sectionConfig = parseSectionConfig(settings);

    // Helper to get boolean value
    const getBool = (key: string, defaultVal = false): boolean => {
      const val = settingsMap.get(key);
      return val === 'true' ? true : val === 'false' ? false : defaultVal;
    };

    return {
      enableRequestStatistics: getBool('enable_request_statistics', true),
      enableTrendingMovies: getBool('enable_trending_movies', true),
      enableFeaturedTVShows: getBool('enable_featured_tv_shows', true),
      enableInTheaters: getBool('enable_in_theaters', true),
      enableStreamingMovies: getBool('enable_streaming_movies', true),
      enableStreamingTVShows: getBool('enable_streaming_tv_shows', true),
      enableRecentlyAddedTVShows: getBool('enable_recently_added_tv_shows', true),
      enableRecentlyAdded: getBool('enable_recently_added', true),
      enableTorrentSearch: getBool('enable_torrent_search', false),
      curatedListsEnabled: getBool('curated_lists_enabled', true),
      enableCuratedListsPromo: getBool('enable_curated_lists_promo', true),
      showRelatedMovies: getBool('show_related_movies', true),
      tvShowsEnabled: getBool('feature_tv_shows_enabled', true),
      sectionConfig,
    };
  },

  /**
   * Get section configuration (admin only)
   */
  sectionConfig: async (
    _parent: unknown,
    _args: unknown,
    context: GraphQLContext
  ) => {
    context.requireAdmin();

    const settings = await settingsService.getAllSettings();
    return parseSectionConfig(settings);
  },
};

// ============================================
// Mutation Resolvers
// ============================================

const settingsMutationResolvers = {
  /**
   * Update a single setting (admin only)
   */
  updateSetting: async (
    _parent: unknown,
    args: { key: string; value: string },
    context: GraphQLContext
  ) => {
    context.requireAdmin();

    try {
      // Skip if value is the keep marker
      if (args.value === '__keep_existing__') {
        const existing = await settingsService.getSetting(args.key);
        return {
          success: true,
          errors: null,
          setting: existing ? transformSetting(existing) : null,
        };
      }

      const updated = await settingsService.updateSetting(args.key, args.value);
      return {
        success: true,
        errors: null,
        setting: transformSetting(updated),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        errors: [{ message, field: 'key', code: 'UPDATE_FAILED' }],
        setting: null,
      };
    }
  },

  /**
   * Update multiple settings in a transaction (admin only)
   */
  updateSettings: async (
    _parent: unknown,
    args: { input: Array<{ key: string; value: string }> },
    context: GraphQLContext
  ) => {
    context.requireAdmin();

    try {
      // Filter out keep_existing markers
      const updates = args.input.filter(u => u.value !== '__keep_existing__');

      if (updates.length === 0) {
        return {
          success: true,
          errors: null,
          settings: [],
          updatedCount: 0,
        };
      }

      const updatedSettings = await settingsService.updateMultipleSettings(updates);
      return {
        success: true,
        errors: null,
        settings: updatedSettings.map(transformSetting),
        updatedCount: updatedSettings.length,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        errors: [{ message, code: 'BATCH_UPDATE_FAILED' }],
        settings: null,
        updatedCount: 0,
      };
    }
  },

  /**
   * Update section configuration (admin only)
   */
  updateSectionConfig: async (
    _parent: unknown,
    args: {
      input: {
        sectionOrder?: string[];
        sectionTitles?: Array<{ sectionId: string; title: string }>;
        sectionEnabled?: Array<{ sectionId: string; enabled: boolean }>;
      }
    },
    context: GraphQLContext
  ) => {
    context.requireAdmin();

    try {
      const updates: Array<{ key: string; value: string }> = [];

      // Update section order
      if (args.input.sectionOrder) {
        updates.push({
          key: 'homepage_section_order',
          value: JSON.stringify(args.input.sectionOrder),
        });
      }

      // Update section titles
      if (args.input.sectionTitles) {
        for (const { sectionId, title } of args.input.sectionTitles) {
          updates.push({
            key: `section_title_${sectionId}`,
            value: title,
          });
        }
      }

      // Update section enabled states
      if (args.input.sectionEnabled) {
        const sectionIdToEnableKey: Record<string, string> = {
          'request-stats': 'enable_request_statistics',
          'featured-movies': 'enable_trending_movies',
          'in-theaters': 'enable_in_theaters',
          'streaming': 'enable_streaming_movies',
          'streaming-tv': 'enable_streaming_tv_shows',
          'recently-added': 'enable_recently_added',
          'recently-added-tv': 'enable_recently_added_tv_shows',
          'featured-tv': 'enable_featured_tv_shows',
        };

        for (const { sectionId, enabled } of args.input.sectionEnabled) {
          const key = sectionIdToEnableKey[sectionId];
          if (key) {
            updates.push({ key, value: enabled.toString() });
          }
        }
      }

      // Apply all updates
      if (updates.length > 0) {
        await settingsService.updateMultipleSettings(updates);
      }

      // Return updated config
      const allSettings = await settingsService.getAllSettings();
      return {
        success: true,
        errors: null,
        sectionConfig: parseSectionConfig(allSettings),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        errors: [{ message, code: 'SECTION_CONFIG_UPDATE_FAILED' }],
        sectionConfig: null,
      };
    }
  },
};

// ============================================
// Export Combined Resolvers
// ============================================

export const settingsResolvers = {
  Query: settingsQueryResolvers,
  Mutation: settingsMutationResolvers,
};
