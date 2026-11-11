/**
 * Settings Grouping Utilities
 * 
 * Helper functions to group settings by the new category-based structure
 */

import { Setting } from '../../../shared/types/settings';
import { 
  categories, 
  SectionId, 
  CategoryId,
  getSectionForDatabaseCategory,
  getCategoryForSection,
  getDatabaseCategoriesForSection
} from '../config/categories';

/**
 * Groups settings by the new section structure
 */
export const groupSettingsBySection = (settings: Setting[]): Record<SectionId, Setting[]> => {
  const grouped: Record<string, Setting[]> = {};
  
  // Initialize all sections with empty arrays
  categories.forEach(category => {
    category.sections.forEach(section => {
      grouped[section.id] = [];
    });
  });

  // Group settings by matching database category to section
  settings.forEach(setting => {
    const sectionId = getSectionForDatabaseCategory(setting.category);
    if (sectionId) {
      if (!grouped[sectionId]) {
        grouped[sectionId] = [];
      }
      grouped[sectionId].push(setting);
    }
  });

  return grouped as Record<SectionId, Setting[]>;
};

/**
 * Groups settings by category
 */
export const groupSettingsByCategory = (settings: Setting[]): Record<CategoryId, Setting[]> => {
  const grouped: Record<string, Setting[]> = {};
  
  // Initialize all categories with empty arrays
  categories.forEach(category => {
    grouped[category.id] = [];
  });

  // Group settings by category
  settings.forEach(setting => {
    const sectionId = getSectionForDatabaseCategory(setting.category);
    if (sectionId) {
      const category = getCategoryForSection(sectionId);
      if (category) {
        if (!grouped[category.id]) {
          grouped[category.id] = [];
        }
        grouped[category.id].push(setting);
      }
    }
  });

  return grouped as Record<CategoryId, Setting[]>;
};

/**
 * Gets all settings for a specific section
 */
export const getSettingsForSection = (settings: Setting[], sectionId: SectionId): Setting[] => {
  const dbCategories = getDatabaseCategoriesForSection(sectionId);
  return settings.filter(setting => dbCategories.includes(setting.category));
};

/**
 * Gets all settings for a specific category
 */
export const getSettingsForCategory = (settings: Setting[], categoryId: CategoryId): Setting[] => {
  const category = categories.find(c => c.id === categoryId);
  if (!category) return [];

  const sectionIds = category.sections.map(s => s.id);
  const allSettings: Setting[] = [];
  
  sectionIds.forEach(sectionId => {
    allSettings.push(...getSettingsForSection(settings, sectionId));
  });

  return allSettings;
};

/**
 * Gets the count of settings for a section
 */
export const getSectionSettingsCount = (settings: Setting[], sectionId: SectionId): number => {
  return getSettingsForSection(settings, sectionId).length;
};

/**
 * Gets the count of settings for a category
 */
export const getCategorySettingsCount = (settings: Setting[], categoryId: CategoryId): number => {
  return getSettingsForCategory(settings, categoryId).length;
};
