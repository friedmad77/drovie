import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, ArrowUp, ArrowDown, Film, Drama, ChevronDown, SlidersHorizontal, User, Building2 } from '../../../shared/components/ui/icons';
import { BottomDrawer } from '../../../shared/components/ui/BottomDrawer';
import type { ExposedSearchState } from './MovieSearchContainer';

interface CompactHeaderSearchProps {
  state: ExposedSearchState;
  inputRef?: React.Ref<HTMLInputElement>;
  hideSortAndFilters?: boolean;
  /** When true, More (People/Studios) opens in a bottom drawer instead of dropdown. Use in mobile search drawer. */
  useDrawerForMore?: boolean;
}

/** Fixed-position dropdown rendered via portal to escape overflow-hidden containers. */
const PortalDropdown: React.FC<{
  anchorRef: React.RefObject<HTMLElement | null>;
  isOpen: boolean;
  onClose: () => void;
  align?: 'left' | 'right';
  children: React.ReactNode;
}> = ({ anchorRef, isOpen, onClose, align = 'left', children }) => {
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // Position the dropdown below the anchor button
  useEffect(() => {
    if (!isOpen || !anchorRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    setPos({
      top: rect.bottom + 4,
      left: align === 'right' ? rect.right : rect.left,
    });
  }, [isOpen, anchorRef, align]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handle = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        dropdownRef.current && !dropdownRef.current.contains(target) &&
        anchorRef.current && !anchorRef.current.contains(target)
      ) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, [isOpen, onClose, anchorRef]);

  if (!isOpen || !pos) return null;

  return createPortal(
    <div
      ref={dropdownRef}
      className="bg-plex-dark border border-plex-gray-light rounded-md shadow-lg"
      style={{
        position: 'fixed',
        top: pos.top,
        ...(align === 'right'
          ? { right: window.innerWidth - pos.left }
          : { left: pos.left }),
        zIndex: 300,
      }}
    >
      {children}
    </div>,
    document.body
  );
};

export const CompactHeaderSearch: React.FC<CompactHeaderSearchProps> = ({ state, inputRef, hideSortAndFilters, useDrawerForMore = false }) => {
  const [showSortDropdown, setShowSortDropdown] = useState(false);
  const [showMoreDropdown, setShowMoreDropdown] = useState(false);
  const sortBtnRef = useRef<HTMLButtonElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  const closeSortDropdown = useCallback(() => setShowSortDropdown(false), []);
  const closeMoreDropdown = useCallback(() => setShowMoreDropdown(false), []);

  const handleMoreOptionSelect = useCallback((field: 'person' | 'company') => {
    state.onSearchFieldChange(field);
    setShowMoreDropdown(false);
  }, [state]);

  const isMoreActive = state.searchField === 'person' || state.searchField === 'company';
  const MoreIcon = state.searchField === 'person' ? User : state.searchField === 'company' ? Building2 : null;

  return (
    <div className="flex items-center gap-2 w-full max-w-3xl">
      {/* Compact Search Type Selector */}
      <div className="flex border border-plex-gray-light rounded-md overflow-hidden flex-shrink-0">
        <button
          onClick={() => state.onSearchFieldChange('movie')}
          className={`flex items-center justify-center h-[34px] px-2.5 text-xs transition-all duration-200 ${
            state.searchField === 'movie'
              ? 'bg-plex-orange text-plex-black font-medium'
              : 'bg-plex-dark text-gray-300 hover:bg-plex-gray-light hover:text-white'
          }`}
        >
          <Film className="h-3.5 w-3.5" />
        </button>
        {state.isTVShowsEnabled && (
          <>
            <div className="w-px bg-plex-gray-light" />
            <button
              onClick={() => state.onSearchFieldChange('tv')}
              className={`flex items-center justify-center h-[34px] px-2.5 text-xs transition-all duration-200 ${
                state.searchField === 'tv'
                  ? 'bg-plex-orange text-plex-black font-medium'
                  : 'bg-plex-dark text-gray-300 hover:bg-plex-gray-light hover:text-white'
              }`}
            >
              <Drama className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>

      {/* More Dropdown (People / Studios) */}
      <div className="flex-shrink-0">
        <button
          ref={moreBtnRef}
          onClick={() => setShowMoreDropdown(!showMoreDropdown)}
          className={`flex items-center gap-1 h-[36px] px-2.5 rounded-md text-xs transition-all duration-200 border border-plex-gray-light ${
            isMoreActive
              ? 'bg-plex-orange text-plex-black font-medium'
              : 'bg-plex-dark text-gray-300 hover:bg-plex-gray-light hover:text-white'
          }`}
        >
          {MoreIcon ? <MoreIcon className="h-3.5 w-3.5" /> : null}
          <span>{state.searchField === 'person' ? 'People' : state.searchField === 'company' ? 'Studios' : 'More'}</span>
          <ChevronDown className="h-3 w-3" />
        </button>

        {useDrawerForMore ? (
          <BottomDrawer
            isOpen={showMoreDropdown}
            onClose={closeMoreDropdown}
            title="Search Type"
            zIndex={500}
            backdropZIndex={490}
          >
            <div className="space-y-1">
              <button
                onClick={() => handleMoreOptionSelect('person')}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-lg transition-colors ${
                  state.searchField === 'person'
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
                onClick={() => handleMoreOptionSelect('company')}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-lg transition-colors ${
                  state.searchField === 'company'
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
        ) : (
          <PortalDropdown anchorRef={moreBtnRef} isOpen={showMoreDropdown} onClose={closeMoreDropdown} align="left">
            <div className="w-32">
              <button
                onClick={() => handleMoreOptionSelect('person')}
                className={`w-full flex items-center gap-2 px-3 py-2 text-sm transition-colors duration-200 rounded-t-md ${
                  state.searchField === 'person'
                    ? 'bg-plex-orange text-plex-black font-medium'
                    : 'text-gray-300 hover:bg-plex-gray-light hover:text-white'
                }`}
              >
                <User className="h-3.5 w-3.5" />
                People
              </button>
              <button
                onClick={() => handleMoreOptionSelect('company')}
                className={`w-full flex items-center gap-2 px-3 py-2 text-sm transition-colors duration-200 rounded-b-md ${
                  state.searchField === 'company'
                    ? 'bg-plex-orange text-plex-black font-medium'
                    : 'text-gray-300 hover:bg-plex-gray-light hover:text-white'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                Studios
              </button>
            </div>
          </PortalDropdown>
        )}
      </div>

      {/* Compact Search Input */}
      <div className="relative flex-1 min-w-0">
        <Search className="absolute left-2.5 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4 z-10" />
        <input
          ref={inputRef}
          type="text"
          placeholder={
            state.searchField === 'tv' ? 'Search TV shows...' :
            state.searchField === 'movie' ? 'Search movies...' :
            state.searchField === 'person' ? 'Search people...' :
            'Search studios...'
          }
          value={state.query}
          onChange={state.onQueryChange}
          className="w-full h-[36px] pl-8 pr-8 bg-plex-black border border-plex-gray-light rounded-md text-sm text-white placeholder-gray-500 focus:outline-none focus:border-plex-orange/50 focus:ring-1 focus:ring-plex-orange/30 transition-colors"
        />
        {state.query && (
          <button
            onClick={state.onClearSearch}
            className="absolute right-2.5 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-white transition-colors z-10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Compact Sort Button with dropdown */}
      {!hideSortAndFilters && state.query.trim() && (
        <div className="flex-shrink-0">
          <button
            ref={sortBtnRef}
            onClick={() => setShowSortDropdown(!showSortDropdown)}
            className="flex items-center gap-1 h-[36px] px-2.5 bg-plex-dark border border-plex-gray-light rounded-md text-xs text-gray-300 hover:bg-plex-gray-light hover:text-white transition-colors"
            title="Sort"
          >
            {state.sortOrder === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
            <ChevronDown className="h-3 w-3" />
          </button>

          <PortalDropdown anchorRef={sortBtnRef} isOpen={showSortDropdown} onClose={closeSortDropdown} align="right">
            <div className="w-44">
              {[
                { value: 'popularity', label: 'Popularity' },
                { value: 'title', label: 'Title' },
                { value: 'release_date', label: 'Release Date' },
                { value: 'vote_average', label: 'TMDB Rating' },
                ...(state.searchField !== 'tv' ? [{ value: 'rotten_tomatoes', label: 'RT Score' }] : [])
              ].map((option) => (
                <button
                  key={option.value}
                  onClick={() => {
                    state.onSortByChange(option.value as 'popularity' | 'title' | 'release_date' | 'vote_average' | 'rotten_tomatoes');
                    setShowSortDropdown(false);
                  }}
                  className={`w-full flex items-center px-3 py-2 text-sm transition-colors duration-200 first:rounded-t-md last:rounded-b-md ${
                    state.sortBy === option.value
                      ? 'bg-plex-orange text-plex-black font-medium'
                      : 'text-gray-300 hover:bg-plex-gray-light hover:text-white'
                  }`}
                >
                  {option.label}
                </button>
              ))}
              <div className="border-t border-plex-gray-light">
                <button
                  onClick={() => {
                    state.onSortOrderToggle();
                    setShowSortDropdown(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-300 hover:bg-plex-gray-light hover:text-white transition-colors duration-200 rounded-b-md"
                >
                  {state.sortOrder === 'asc' ? (
                    <>
                      <ArrowDown className="h-3.5 w-3.5" />
                      Switch to Descending
                    </>
                  ) : (
                    <>
                      <ArrowUp className="h-3.5 w-3.5" />
                      Switch to Ascending
                    </>
                  )}
                </button>
              </div>
            </div>
          </PortalDropdown>
        </div>
      )}

      {/* Compact Filter Button */}
      {!hideSortAndFilters && state.query.trim() && (
        <button
          onClick={state.onToggleFilters}
          className="relative flex items-center justify-center h-[36px] w-[36px] flex-shrink-0 bg-plex-dark border border-plex-gray-light rounded-md text-gray-300 hover:bg-plex-gray-light hover:text-white transition-colors"
          title="Filters"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {state.activeFilterCount > 0 && (
            <span className="absolute -top-1 -right-1 w-4 h-4 bg-plex-orange text-plex-black text-[10px] font-bold rounded-full flex items-center justify-center">
              {state.activeFilterCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
};
