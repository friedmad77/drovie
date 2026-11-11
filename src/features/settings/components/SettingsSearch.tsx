import React, { useState, useEffect, useCallback } from 'react';
import { Search, X } from '../../../shared/components/ui/icons';
import { Setting } from '../../../shared/types/settings';
import { categories, Category, SectionId } from '../config/categories';

interface SearchResult {
  category: Category;
  sectionId: SectionId;
  sectionName: string;
  setting?: Setting;
  matchType: 'category' | 'section' | 'field';
  matchText: string;
}

interface SettingsSearchProps {
  settings: Setting[];
  onResultClick?: (result: SearchResult) => void;
  placeholder?: string;
}

/**
 * Service bookkeeping rows that live in the settings table but aren't settings.
 * They're written by background services and have no field in any panel, so a
 * search hit on them lands the user on a section where the value isn't shown.
 */
const INTERNAL_SETTING_KEYS = new Set([
  'plex_sync_last_run',
  'plex_sync_last_full_run'
]);

/**
 * Search component for settings with hierarchical results
 * Searches across categories, sections, and fields
 */
export const SettingsSearch: React.FC<SettingsSearchProps> = ({
  settings,
  onResultClick,
  placeholder = 'Search settings...'
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);

  // Search function
  const performSearch = useCallback((searchQuery: string) => {
    if (!searchQuery.trim()) {
      setResults([]);
      setIsOpen(false);
      return;
    }

    const queryLower = searchQuery.toLowerCase().trim();
    const searchResults: SearchResult[] = [];

    // Search categories
    categories.forEach(category => {
      if (category.name.toLowerCase().includes(queryLower) ||
          category.description.toLowerCase().includes(queryLower)) {
        category.sections.forEach(section => {
          searchResults.push({
            category,
            sectionId: section.id,
            sectionName: section.name,
            matchType: 'category',
            matchText: category.name
          });
        });
      }
    });

    // Search sections
    categories.forEach(category => {
      category.sections.forEach(section => {
        if (section.name.toLowerCase().includes(queryLower) ||
            section.description?.toLowerCase().includes(queryLower)) {
          searchResults.push({
            category,
            sectionId: section.id,
            sectionName: section.name,
            matchType: 'section',
            matchText: section.name
          });
        }
      });
    });

    // Search settings fields
    settings.forEach(setting => {
      if (INTERNAL_SETTING_KEYS.has(setting.key)) return;

      const keyMatch = setting.key.toLowerCase().includes(queryLower);
      const descMatch = setting.description?.toLowerCase().includes(queryLower);
      const valueMatch = setting.value?.toLowerCase().includes(queryLower);

      if (keyMatch || descMatch || valueMatch) {
        // Find which section this setting belongs to
        let foundSection: { category: Category; sectionId: SectionId; sectionName: string } | null = null;
        
        for (const cat of categories) {
          for (const section of cat.sections) {
            if (section.databaseCategories.includes(setting.category)) {
              foundSection = {
                category: cat,
                sectionId: section.id,
                sectionName: section.name
              };
              break;
            }
          }
          if (foundSection) break;
        }

        if (foundSection) {
          searchResults.push({
            category: foundSection.category,
            sectionId: foundSection.sectionId,
            sectionName: foundSection.sectionName,
            setting,
            matchType: 'field',
            matchText: setting.key
          });
        }
      }
    });

    // Remove duplicates (same category + section combination)
    const uniqueResults = searchResults.filter((result, index, self) =>
      index === self.findIndex(r => 
        r.category.id === result.category.id && 
        r.sectionId === result.sectionId &&
        (!result.setting || r.setting?.id === result.setting.id)
      )
    );

    setResults(uniqueResults);
    setIsOpen(uniqueResults.length > 0);
    setFocusedIndex(-1);
  }, [settings]);

  // Handle result click
  const handleResultClick = useCallback((result: SearchResult) => {
    onResultClick?.(result);
    setQuery('');
    setIsOpen(false);
    setResults([]);
  }, [onResultClick]);

  // Handle search input
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setQuery(value);
    performSearch(value);
  };

  // Handle keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd/Ctrl+K to focus search
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        const input = document.getElementById('settings-search-input');
        input?.focus();
      }

      // Escape to close
      if (e.key === 'Escape' && isOpen) {
        setQuery('');
        setIsOpen(false);
        setResults([]);
      }

      // Arrow keys for navigation
      if (isOpen && results.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setFocusedIndex(prev => 
            prev < results.length - 1 ? prev + 1 : prev
          );
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setFocusedIndex(prev => prev > 0 ? prev - 1 : -1);
        } else if (e.key === 'Enter' && focusedIndex >= 0) {
          e.preventDefault();
          handleResultClick(results[focusedIndex]);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, results, focusedIndex, handleResultClick]);

  // Highlight matching text
  const highlightText = (text: string, query: string) => {
    if (!query.trim()) return text;
    const parts = text.split(new RegExp(`(${query})`, 'gi'));
    return (
      <>
        {parts.map((part, i) => 
          part.toLowerCase() === query.toLowerCase() ? (
            <mark key={i} className="bg-yellow-500/30 text-yellow-200">
              {part}
            </mark>
          ) : (
            part
          )
        )}
      </>
    );
  };

  return (
    <div className="relative w-full">
      {/* Search Input */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-gray-400" />
        <input
          id="settings-search-input"
          type="text"
          value={query}
          onChange={handleInputChange}
          onFocus={() => query && performSearch(query)}
          placeholder={placeholder}
          className="w-full pl-10 pr-10 py-2 bg-plex-dark border border-gray-700 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        {query && (
          <button
            onClick={() => {
              setQuery('');
              setIsOpen(false);
              setResults([]);
            }}
            className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        )}
        {/* Keyboard shortcut hint */}
        <div className="absolute right-3 top-1/2 transform -translate-y-1/2 hidden sm:flex items-center space-x-1 text-xs text-gray-500">
          <kbd className="px-1.5 py-0.5 bg-gray-700 rounded">⌘</kbd>
          <kbd className="px-1.5 py-0.5 bg-gray-700 rounded">K</kbd>
        </div>
      </div>

      {/* Search Results */}
      {isOpen && results.length > 0 && (
        <div className="absolute z-50 w-full mt-2 bg-plex-dark border border-gray-700 rounded-lg shadow-xl max-h-96 overflow-y-auto">
          {results.map((result, index) => (
            <button
              key={`${result.category.id}-${result.sectionId}-${result.setting?.id || 'no-setting'}`}
              onClick={() => handleResultClick(result)}
              className={`w-full text-left px-4 py-3 hover:bg-gray-800 transition-colors ${
                index === focusedIndex ? 'bg-gray-800' : ''
              } ${
                index < results.length - 1 ? 'border-b border-gray-700' : ''
              }`}
            >
              <div className="flex items-start space-x-3">
                <div className={`flex-shrink-0 w-2 h-2 rounded-full mt-2 ${
                  result.category.color === 'blue' ? 'bg-blue-500' :
                  result.category.color === 'orange' ? 'bg-orange-500' :
                  result.category.color === 'purple' ? 'bg-purple-500' :
                  result.category.color === 'green' ? 'bg-green-500' :
                  'bg-red-500'
                }`} />
                <div className="flex-1 min-w-0">
                  <div className="text-xs text-gray-400 mb-1">
                    {result.category.name} → {result.sectionName}
                  </div>
                  <div className="text-sm text-white font-medium">
                    {result.setting 
                      ? highlightText(result.setting.key, query)
                      : highlightText(result.sectionName, query)
                    }
                  </div>
                  {result.setting?.description && (
                    <div className="text-xs text-gray-400 mt-1 line-clamp-1">
                      {highlightText(result.setting.description, query)}
                    </div>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
