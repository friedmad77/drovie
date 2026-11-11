/**
 * Settings GraphQL Operations
 *
 * Defines queries and mutations for the settings feature.
 * These are processed by codegen to generate typed SDK methods.
 */

import { gql } from '../../../shared/graphql';

// ============================================
// Queries
// ============================================

/**
 * Get public settings for UI rendering (authenticated users)
 */
export const PUBLIC_SETTINGS_QUERY = gql`
  query PublicSettings {
    publicSettings {
      enableRequestStatistics
      enableTrendingMovies
      enableFeaturedTVShows
      enableInTheaters
      enableStreamingMovies
      enableStreamingTVShows
      enableRecentlyAddedTVShows
      enableRecentlyAdded
      enableTorrentSearch
      curatedListsEnabled
      enableCuratedListsPromo
      showRelatedMovies
      tvShowsEnabled
      sectionConfig {
        sectionOrder
        sectionTitles {
          sectionId
          title
        }
        sectionEnabled {
          sectionId
          enabled
        }
      }
    }
  }
`;

/**
 * Get all settings (admin only)
 */
export const ALL_SETTINGS_QUERY = gql`
  query AllSettings($category: SettingCategory, $keys: [String!]) {
    settings(category: $category, keys: $keys) {
      id
      key
      value
      description
      category
      isSensitive
      createdAt
      updatedAt
    }
  }
`;

/**
 * Get a single setting by key (admin only)
 */
export const SETTING_QUERY = gql`
  query Setting($key: String!) {
    setting(key: $key) {
      id
      key
      value
      description
      category
      isSensitive
      createdAt
      updatedAt
    }
  }
`;

/**
 * Get section configuration (admin only)
 */
export const SECTION_CONFIG_QUERY = gql`
  query SectionConfig {
    sectionConfig {
      sectionOrder
      sectionTitles {
        sectionId
        title
      }
      sectionEnabled {
        sectionId
        enabled
      }
    }
  }
`;

// ============================================
// Mutations
// ============================================

/**
 * Update a single setting (admin only)
 */
export const UPDATE_SETTING_MUTATION = gql`
  mutation UpdateSetting($key: String!, $value: String!) {
    updateSetting(key: $key, value: $value) {
      success
      errors {
        message
        field
        code
      }
      setting {
        id
        key
        value
        description
        category
        isSensitive
        updatedAt
      }
    }
  }
`;

/**
 * Update multiple settings in a single transaction (admin only)
 */
export const UPDATE_SETTINGS_MUTATION = gql`
  mutation UpdateSettings($input: [SettingUpdateInput!]!) {
    updateSettings(input: $input) {
      success
      errors {
        message
        field
        code
      }
      settings {
        id
        key
        value
        description
        category
        isSensitive
        updatedAt
      }
      updatedCount
    }
  }
`;

/**
 * Update section configuration (admin only)
 */
export const UPDATE_SECTION_CONFIG_MUTATION = gql`
  mutation UpdateSectionConfig($input: SectionConfigInput!) {
    updateSectionConfig(input: $input) {
      success
      errors {
        message
        field
        code
      }
      sectionConfig {
        sectionOrder
        sectionTitles {
          sectionId
          title
        }
        sectionEnabled {
          sectionId
          enabled
        }
      }
    }
  }
`;
