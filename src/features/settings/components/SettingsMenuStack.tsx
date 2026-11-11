import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ChevronRight, ChevronLeft, ChevronDown, Search } from '../../../shared/components/ui/icons';
import { categories, CategoryId, SectionId, Category } from '../config/categories';
import { getSettingsForSection } from '../utils/settingsGrouping';
import { Setting } from '../../../shared/types/settings';
import * as Icons from '../../../shared/components/ui/icons';
import { useSetupReminders } from '../../../shared/hooks/useSetupReminders';
import { ReminderDot } from '../../../shared/components/ui/ReminderDot';
import { categoryHasReminder, remindersForSection } from '../../../shared/utils/setupPaths';

type StackView = 'categories' | 'sections';

interface SettingsMenuStackProps {
  settings: Setting[];
  isExpanded: boolean;
  sidebarCollapsed?: boolean;
  onClose?: () => void;
}

/**
 * Settings menu with navigation stack pattern and slide transitions.
 * Replaces the expandable tree navigation with iOS-style drill-down.
 */
export const SettingsMenuStack: React.FC<SettingsMenuStackProps> = ({
  settings,
  isExpanded,
  sidebarCollapsed = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onClose: _onClose
}) => {
  const location = useLocation();
  const params = useParams<{ category?: string; section?: string }>();
  // Only admins reach the settings menu.
  const { reminders } = useSetupReminders(true);

  // Stack state
  const [currentView, setCurrentView] = useState<StackView>('categories');
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [transitionDirection, setTransitionDirection] = useState<'forward' | 'backward'>('forward');

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ categoryId: CategoryId; sectionId: SectionId }>>([]);

  // Ref for focus management
  const containerRef = useRef<HTMLDivElement>(null);

  // Get icon component by name
  const getIconComponent = (iconName: string | undefined) => {
    if (!iconName) return null;
    const IconComponent = (Icons as Record<string, React.ComponentType<{ className?: string }>>)[iconName];
    return IconComponent || null;
  };

  // Check if on a settings page and sync state
  useEffect(() => {
    if (params.category && params.section) {
      const category = categories.find(c => c.id === params.category);
      if (category) {
        setSelectedCategory(category);
        setCurrentView('sections');
      }
    }
  }, [params.category, params.section]);

  // Handle category click - navigate to sections with slide animation
  const handleCategoryClick = useCallback((category: Category) => {
    if (isTransitioning) return;

    setTransitionDirection('forward');
    setIsTransitioning(true);
    setSelectedCategory(category);

    // Start transition, then switch view
    setTimeout(() => {
      setCurrentView('sections');
      setIsTransitioning(false);
    }, 250);
  }, [isTransitioning]);

  // Handle back button - navigate to categories with reverse slide
  const handleBackClick = useCallback(() => {
    if (isTransitioning) return;

    setTransitionDirection('backward');
    setIsTransitioning(true);

    setTimeout(() => {
      setCurrentView('categories');
      setSelectedCategory(null);
      setIsTransitioning(false);
    }, 250);
  }, [isTransitioning]);

  // Search functionality
  const handleSearch = useCallback((query: string) => {
    setSearchQuery(query);
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }

    const queryLower = query.toLowerCase();
    const results: Array<{ categoryId: CategoryId; sectionId: SectionId }> = [];

    categories.forEach(category => {
      category.sections.forEach(section => {
        const sectionSettings = getSettingsForSection(settings, section.id);
        const shouldShow = sectionSettings.length > 0 ||
          section.id === 'plex_sync' ||
          section.id === 'push_notifications' ||
          section.id === 'notification_templates' ||
          section.id === 'login_security' ||
          section.id === 'cache_management' ||
          section.id === 'monitoring';

        if (!shouldShow) return;

        if (
          category.name.toLowerCase().includes(queryLower) ||
          section.name.toLowerCase().includes(queryLower) ||
          section.description?.toLowerCase().includes(queryLower)
        ) {
          results.push({ categoryId: category.id, sectionId: section.id });
        }
      });
    });

    setSearchResults(results);
  }, [settings]);

  // Handle search result click - instant jump to section
  const handleSearchResultClick = useCallback((categoryId: CategoryId) => {
    const category = categories.find(c => c.id === categoryId);
    if (category) {
      setSelectedCategory(category);
      setCurrentView('sections');
      setSearchQuery('');
      setSearchResults([]);
    }
  }, []);

  // Check if section is active
  const isSectionActive = useCallback((categoryId: CategoryId, sectionId: SectionId) => {
    const expectedPath = `/settings/${categoryId}/${sectionId}`;
    return location.pathname === expectedPath || location.pathname.endsWith(expectedPath);
  }, [location.pathname]);

  // Check if category contains active section
  const categoryContainsActiveSection = useCallback((categoryId: CategoryId) => {
    return location.pathname.includes(`/settings/${categoryId}/`);
  }, [location.pathname]);

  // Get the category ID that contains the active section
  const getActiveSectionCategoryId = useCallback((): CategoryId | null => {
    for (const category of categories) {
      if (location.pathname.includes(`/settings/${category.id}/`)) {
        return category.id;
      }
    }
    return null;
  }, [location.pathname]);

  // Auto-transition to show the active section's category when sidebar collapses
  useEffect(() => {
    if (sidebarCollapsed) {
      const activeCategoryId = getActiveSectionCategoryId();
      if (activeCategoryId) {
        const activeCategory = categories.find(c => c.id === activeCategoryId);
        if (activeCategory) {
          // Always show the sections view for the category containing the active section
          setSelectedCategory(activeCategory);
          setCurrentView('sections');
        }
      }
    }
  }, [sidebarCollapsed, getActiveSectionCategoryId]);

  // Get visible sections for a category
  const getVisibleSections = useCallback((category: Category) => {
    return category.sections.filter(section => {
      const sectionSettings = getSettingsForSection(settings, section.id);
      return sectionSettings.length > 0 ||
        section.id === 'plex_sync' ||
        section.id === 'push_notifications' ||
        section.id === 'notification_templates' ||
        section.id === 'login_security' ||
        section.id === 'cache_management' ||
        section.id === 'monitoring';
    });
  }, [settings]);

  // Focus trap when expanded
  useEffect(() => {
    if (!isExpanded) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && containerRef.current) {
        const focusableElements = containerRef.current.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        const firstElement = focusableElements[0] as HTMLElement;
        const lastElement = focusableElements[focusableElements.length - 1] as HTMLElement;

        if (e.shiftKey && document.activeElement === firstElement) {
          e.preventDefault();
          lastElement?.focus();
        } else if (!e.shiftKey && document.activeElement === lastElement) {
          e.preventDefault();
          firstElement?.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isExpanded]);

  if (!isExpanded) {
    return null;
  }

  // Render search results
  const renderSearchResults = () => {
    if (!searchQuery.trim() || searchResults.length === 0) return null;

    return (
      <div className="space-y-1">
        {searchResults.map(({ categoryId, sectionId }) => {
          const category = categories.find(c => c.id === categoryId);
          const section = category?.sections.find(s => s.id === sectionId);
          if (!category || !section) return null;

          const isActive = isSectionActive(categoryId, sectionId);
          const IconComponent = getIconComponent(section.icon);

          return (
            <Link
              key={`${categoryId}-${sectionId}`}
              to={`/settings/${categoryId}/${sectionId}`}
              onClick={() => handleSearchResultClick(categoryId)}
              className={`flex items-center px-4 py-2 text-sm rounded-md transition-colors ${
                isActive
                  ? 'bg-plex-orange/20 text-plex-orange border-l-2 border-plex-orange'
                  : 'text-gray-300 hover:bg-gray-800 hover:text-white'
              }`}
            >
              {IconComponent && <IconComponent className="h-6 w-6 mr-3 flex-shrink-0" />}
              <div className="min-w-0">
                <div className="truncate">{section.name}</div>
                <div className="text-xs text-gray-500 truncate">{category.name}</div>
              </div>
            </Link>
          );
        })}
      </div>
    );
  };

  // Render categories view
  const renderCategoriesView = () => (
    <div
      className={`space-y-1 transition-transform duration-250 ease-out ${
        isTransitioning && transitionDirection === 'forward'
          ? '-translate-x-full'
          : isTransitioning && transitionDirection === 'backward'
          ? 'translate-x-full'
          : 'translate-x-0'
      }`}
    >
      {categories.map((category) => {
        const visibleSections = getVisibleSections(category);
        if (visibleSections.length === 0) return null;

        const hasActiveSection = categoryContainsActiveSection(category.id);
        const IconComponent = getIconComponent(category.icon);

        return (
          <button
            key={category.id}
            onClick={() => handleCategoryClick(category)}
            className={`relative w-full flex items-center px-4 py-3 text-left transition-all duration-200 group ${
              hasActiveSection
                ? 'text-plex-orange'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            {/* Selection indicator for category with active section - offset by px-2 container padding, +1px inset */}
            {hasActiveSection && (
              <div className="absolute -left-[7px] top-0 bottom-0 w-1 bg-plex-orange rounded-r" />
            )}
            <div className="flex items-center min-w-0">
              {/* Icon with optional chevron */}
              <div className="flex-shrink-0 flex flex-col items-center">
                <span className="relative">
                  {IconComponent && (
                    <IconComponent className={`h-6 w-6 transition-all duration-200 ${
                      hasActiveSection ? 'drop-shadow-[0_0_8px_rgba(229,160,13,0.5)]' : ''
                    }`} />
                  )}
                  {categoryHasReminder(reminders, category.id) && (
                    <ReminderDot label="Has a skipped setup step" className="absolute -top-0.5 -right-0.5" />
                  )}
                </span>
                {/* Downward chevron when category has active section (collapsed) */}
                {hasActiveSection && sidebarCollapsed && (
                  <ChevronDown className="h-3 w-3 text-plex-orange -mt-0.5" />
                )}
              </div>
              {/* Text with fade transition */}
              <span className={`ml-3 truncate font-medium whitespace-nowrap transition-opacity duration-300 ${
                sidebarCollapsed ? 'opacity-0' : 'opacity-100'
              }`}>
                {category.name}
              </span>
            </div>
            {/* Chevron right - fades out when collapsed */}
            <ChevronRight className={`h-4 w-4 flex-shrink-0 ml-auto transition-opacity duration-300 ${
              sidebarCollapsed ? 'opacity-0' : 'opacity-100'
            } ${hasActiveSection ? 'text-plex-orange' : 'text-gray-400'}`} />
          </button>
        );
      })}
    </div>
  );

  // Render sections view
  const renderSectionsView = () => {
    if (!selectedCategory) return null;

    const visibleSections = getVisibleSections(selectedCategory);
    const CategoryIcon = getIconComponent(selectedCategory.icon);

    return (
      <div
        className={`transition-transform duration-250 ease-out ${
          isTransitioning && transitionDirection === 'forward'
            ? 'translate-x-full'
            : isTransitioning && transitionDirection === 'backward'
            ? '-translate-x-full'
            : 'translate-x-0'
        }`}
      >
        {/* Back button with category icon/name */}
        <button
          onClick={handleBackClick}
          className="w-full flex items-center px-4 py-3 text-left transition-all duration-200 text-white hover:text-gray-300 group mb-2"
        >
          {/* Show category icon with down chevron when collapsed, chevron + icon when expanded */}
          <div className="flex-shrink-0 flex items-center">
            {sidebarCollapsed ? (
              <div className="flex flex-col items-center">
                {CategoryIcon && <CategoryIcon className="h-6 w-6 transition-all duration-200" />}
                <ChevronDown className="h-3 w-3 -mt-0.5" />
              </div>
            ) : (
              <ChevronLeft className="h-4 w-4 mr-2" />
            )}
          </div>
          {/* Text with fade transition */}
          <span className={`font-medium truncate whitespace-nowrap transition-opacity duration-300 ${
            sidebarCollapsed ? 'opacity-0' : 'opacity-100'
          }`}>
            {selectedCategory.name}
          </span>
        </button>

        {/* Sections list */}
        <div className="space-y-1">
          {visibleSections.map((section) => {
            const isActive = isSectionActive(selectedCategory.id, section.id);
            const IconComponent = getIconComponent(section.icon);

            return (
              <Link
                key={section.id}
                to={`/settings/${selectedCategory.id}/${section.id}`}
                className={`relative flex items-center px-4 py-3 transition-all duration-200 ${
                  isActive
                    ? 'text-plex-orange'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                {/* Left border indicator for active - offset by px-2 container padding, +1px inset */}
                {isActive && (
                  <div className="absolute -left-[7px] top-0 bottom-0 w-1 bg-plex-orange rounded-r" />
                )}
                <div className="relative flex-shrink-0">
                  {IconComponent && (
                    <IconComponent className={`h-6 w-6 transition-all duration-200 ${
                      isActive ? 'text-plex-orange drop-shadow-[0_0_8px_rgba(229,160,13,0.5)]' : ''
                    }`} />
                  )}
                  {remindersForSection(reminders, selectedCategory.id, section.id).length > 0 && (
                    <ReminderDot label="Skipped setup step" className="absolute -top-0.5 -right-0.5" />
                  )}
                </div>
                {/* Text with fade transition */}
                <span className={`ml-3 font-medium truncate whitespace-nowrap transition-opacity duration-300 ${
                  sidebarCollapsed ? 'opacity-0' : 'opacity-100'
                } ${isActive ? 'text-plex-orange' : ''}`}>{section.name}</span>
              </Link>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className="flex flex-col h-full overflow-hidden"
    >
      {/* Search Box - both views always rendered, controlled by opacity */}
      <div className="flex-shrink-0 py-3 px-4 relative h-[52px]">
        {/* Collapsed: icon centered using inset-x-0 - fades in */}
        <div className={`absolute inset-0 flex items-center justify-center transition-opacity duration-300 ${
          sidebarCollapsed ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}>
          <Search className="w-6 h-6 text-gray-400" />
        </div>
        {/* Expanded: search input with icon inside - fades out */}
        <div className={`relative transition-opacity duration-300 ${
          sidebarCollapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}>
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => handleSearch(e.target.value)}
            placeholder="Search settings..."
            className="w-full pl-10 pr-4 py-2 text-sm bg-gray-800/50 border border-gray-700 rounded-md text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-plex-orange focus:border-plex-orange"
          />
        </div>
      </div>

      {/* Content area with overflow handling */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-2">
        {searchQuery.trim() && !sidebarCollapsed ? (
          renderSearchResults()
        ) : (
          <div className="relative">
            {currentView === 'categories' && renderCategoriesView()}
            {currentView === 'sections' && renderSectionsView()}
          </div>
        )}
      </div>
    </div>
  );
};

SettingsMenuStack.displayName = 'SettingsMenuStack';

export default SettingsMenuStack;
