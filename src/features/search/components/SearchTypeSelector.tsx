import React, { useCallback } from 'react';
import { ChevronDown, Film, User, Building2, Drama } from '../../../shared/components/ui/icons';
import { BottomDrawer } from '../../../shared/components/ui/BottomDrawer';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';

interface SearchTypeSelectorProps {
  searchField: 'movie' | 'person' | 'company' | 'tv';
  showDropdown: boolean;
  onSearchFieldChange: (field: 'movie' | 'person' | 'company' | 'tv') => void;
  onToggleDropdown: () => void;
  isTVShowsEnabled: boolean;
}

export const SearchTypeSelector: React.FC<SearchTypeSelectorProps> = ({
  searchField,
  showDropdown,
  onSearchFieldChange,
  onToggleDropdown,
  isTVShowsEnabled
}) => {
  const { isMobile, isTablet } = useViewportDetection();
  const useBottomDrawer = isMobile || isTablet;

  const getCurrentLabel = () => {
    switch (searchField) {
      case 'person': return 'People';
      case 'company': return 'Studios';
      default: return 'More';
    }
  };

  const getCurrentIcon = () => {
    switch (searchField) {
      case 'person': return User;
      case 'company': return Building2;
      default: return null;
    }
  };

  const CurrentIcon = getCurrentIcon();
  const isMoreActive = searchField === 'person' || searchField === 'company';

  // Handle option selection
  const handleOptionSelect = useCallback((field: 'person' | 'company') => {
    onSearchFieldChange(field);
    if (useBottomDrawer) {
      // Close drawer after selection
      setTimeout(() => {
        onToggleDropdown();
      }, 100);
    } else {
      onToggleDropdown();
    }
  }, [onSearchFieldChange, onToggleDropdown, useBottomDrawer]);

  return (
    <div className="flex items-center gap-2 w-full sm:w-auto">
      {/* Segmented Control for Movies and TV Shows */}
      <div className="flex border border-plex-gray-light rounded-md overflow-hidden h-[44px] flex-1 sm:flex-initial">
        {/* Movies Button */}
        <button
          onClick={() => onSearchFieldChange('movie')}
          className={`flex items-center justify-center space-x-2 px-4 text-sm transition-all duration-200 flex-1 sm:flex-initial sm:min-w-[100px] ${
            searchField === 'movie'
              ? 'bg-plex-orange text-plex-black font-medium'
              : 'bg-plex-dark text-gray-300 hover:bg-plex-gray-light hover:text-white'
          }`}
        >
          <Film className="h-4 w-4" />
          <span>Movies</span>
        </button>

        {/* TV Shows Button - only show if enabled */}
        {isTVShowsEnabled && (
          <>
            <div className="w-px bg-plex-gray-light" />
            <button
              onClick={() => onSearchFieldChange('tv')}
              className={`flex items-center justify-center space-x-2 px-4 text-sm transition-all duration-200 flex-1 sm:flex-initial sm:min-w-[100px] ${
                searchField === 'tv'
                  ? 'bg-plex-orange text-plex-black font-medium'
                  : 'bg-plex-dark text-gray-300 hover:bg-plex-gray-light hover:text-white'
              }`}
            >
              <Drama className="h-4 w-4" />
              <span>TV Shows</span>
            </button>
          </>
        )}
      </div>

      {/* More Dropdown for People and Studios */}
      <div className="relative">
        <button
          onClick={onToggleDropdown}
          className={`flex items-center justify-center space-x-2 px-3 text-sm rounded-md transition-all duration-200 border border-plex-gray-light h-[44px] min-w-[80px] ${
            isMoreActive
              ? 'bg-plex-orange text-plex-black font-medium'
              : 'bg-plex-dark text-gray-300 hover:bg-plex-gray-light hover:text-white'
          }`}
        >
          {CurrentIcon && <CurrentIcon className="h-4 w-4" />}
          <span>{getCurrentLabel()}</span>
          <ChevronDown className="h-3 w-3" />
        </button>

        {/* Desktop: Dropdown */}
        {showDropdown && !useBottomDrawer && (
          <div className="absolute top-full left-0 mt-1 w-32 bg-plex-dark border border-plex-gray-light rounded-md shadow-lg z-50">
            <button
              onClick={() => handleOptionSelect('person')}
              className={`w-full flex items-center space-x-2 px-3 py-2 text-sm transition-colors duration-200 rounded-t-md ${
                searchField === 'person'
                  ? 'bg-plex-orange text-plex-black font-medium'
                  : 'text-gray-300 hover:bg-plex-gray-light hover:text-white'
              }`}
            >
              <User className="h-4 w-4" />
              <span>People</span>
            </button>
            <button
              onClick={() => handleOptionSelect('company')}
              className={`w-full flex items-center space-x-2 px-3 py-2 text-sm transition-colors duration-200 rounded-b-md ${
                searchField === 'company'
                  ? 'bg-plex-orange text-plex-black font-medium'
                  : 'text-gray-300 hover:bg-plex-gray-light hover:text-white'
              }`}
            >
              <Building2 className="h-4 w-4" />
              <span>Studios</span>
            </button>
          </div>
        )}

        {/* Mobile/Tablet: Bottom Drawer */}
        <BottomDrawer
          isOpen={showDropdown && useBottomDrawer}
          onClose={onToggleDropdown}
          title="Search Type"
        >
          <div className="space-y-1">
            <button
              onClick={() => handleOptionSelect('person')}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-lg transition-colors ${
                searchField === 'person'
                  ? 'bg-plex-orange text-black'
                  : 'text-gray-300 hover:bg-plex-gray'
              }`}
            >
              <div className="flex items-center space-x-3">
                <User className="w-5 h-5" />
                <span className="font-medium">People</span>
              </div>
            </button>
            <button
              onClick={() => handleOptionSelect('company')}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-lg transition-colors ${
                searchField === 'company'
                  ? 'bg-plex-orange text-black'
                  : 'text-gray-300 hover:bg-plex-gray'
              }`}
            >
              <div className="flex items-center space-x-3">
                <Building2 className="w-5 h-5" />
                <span className="font-medium">Studios</span>
              </div>
            </button>
          </div>
        </BottomDrawer>
      </div>
    </div>
  );
};