import React, { useState } from 'react';
import { Search, X, History } from '../../../shared/components/ui/icons';
import type { UnifiedSearch } from './useUnifiedSearch';

export const SEARCH_PLACEHOLDER = 'Search movies, shows, or people';

interface UnifiedSearchInputProps {
  search: UnifiedSearch;
  inputRef?: React.Ref<HTMLInputElement>;
  /** Smaller variant for the sticky desktop header. */
  compact?: boolean;
  /**
   * Show recent searches in a dropdown while the empty field is focused.
   * Used where the idle state has no room of its own (the desktop pages);
   * the mobile search sheet lists recents in its body instead, like iOS.
   */
  recentsDropdown?: boolean;
  className?: string;
}

/** The single search field. One box searches movies, shows and people. */
export const UnifiedSearchInput: React.FC<UnifiedSearchInputProps> = ({
  search,
  inputRef,
  compact = false,
  recentsDropdown = false,
  className = '',
}) => {
  const [focused, setFocused] = useState(false);
  const showRecents = recentsDropdown && focused && search.query.trim() === '' && search.recents.length > 0;
  const height = compact ? 'h-[36px] text-sm' : 'h-11 text-base';

  return (
    <div className={`group relative w-full ${className}`}>
      <Search className={`absolute left-3 top-1/2 -translate-y-1/2 z-10 text-gray-400 group-focus-within:text-gray-500 pointer-events-none ${compact ? 'h-4 w-4' : 'h-5 w-5'}`} />
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label={SEARCH_PLACEHOLDER}
        placeholder={SEARCH_PLACEHOLDER}
        value={search.query}
        onChange={(e) => search.setQuery(e.target.value)}
        onFocus={() => setFocused(true)}
        // Delay so a click on a recent lands before the dropdown unmounts.
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            search.commit();
            // Dismiss the on-screen keyboard so results are visible.
            if (window.matchMedia?.('(pointer: coarse)').matches) e.currentTarget.blur();
          }
        }}
        className={`w-full ${height} ${compact ? 'pl-9' : 'pl-10'} pr-9 bg-plex-black/80 border border-plex-gray-light rounded-lg text-white placeholder-gray-500 focus:outline-none focus:bg-white focus:text-black focus:border-white focus:ring-2 focus:ring-plex-orange/40 transition-colors [&::-webkit-search-cancel-button]:hidden`}
      />
      {search.query && (
        <button
          type="button"
          onClick={search.clear}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 z-10 p-1 text-gray-400 hover:text-white group-focus-within:text-gray-500 group-focus-within:hover:text-black transition-colors"
        >
          <X className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
        </button>
      )}

      {showRecents && (
        <div className="absolute left-0 right-0 top-full mt-1 z-dropdown bg-plex-dark border border-plex-gray-light rounded-lg shadow-xl overflow-hidden">
          <div className="flex items-center justify-between px-3 pt-2 pb-1">
            <span className="text-xs font-medium uppercase tracking-wider text-gray-400">Recent searches</span>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={search.clearRecents}
              className="text-xs text-plex-orange hover:text-plex-orange-light"
            >
              Clear
            </button>
          </div>
          <ul>
            {search.recents.map((entry) => (
              <li key={entry}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => search.runRecent(entry)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm text-gray-200 hover:bg-plex-gray-light hover:text-white"
                >
                  <History className="h-4 w-4 text-gray-500 flex-shrink-0" />
                  <span className="truncate">{entry}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

UnifiedSearchInput.displayName = 'UnifiedSearchInput';
