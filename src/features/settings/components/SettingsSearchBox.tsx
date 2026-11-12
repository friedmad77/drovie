import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from '../../../shared/components/ui/icons';
import { Setting } from '../../../shared/types/settings';
import { buildSearchIndex, searchSettings, searchEntryPath } from '../utils/settingsSearch';

interface SettingsSearchBoxProps {
  settings: Setting[];
}

/** Finds a setting or page by name or description and jumps to it. */
export const SettingsSearchBox: React.FC<SettingsSearchBoxProps> = ({ settings }) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const index = useMemo(() => buildSearchIndex(settings), [settings]);
  const results = useMemo(() => searchSettings(index, query), [index, query]);
  const open = query.trim().length >= 2;

  const go = (i: number) => {
    const entry = results[i];
    if (!entry) return;
    navigate(searchEntryPath(entry));
    setQuery('');
    setActive(0);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); go(active); }
    else if (e.key === 'Escape') { setQuery(''); }
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500" />
      <input
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls="settings-search-results"
        aria-label="Search settings"
        placeholder="Search settings"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setActive(0); }}
        onKeyDown={onKeyDown}
        className="w-full rounded-md border border-plex-gray-light bg-plex-gray/60 py-2 pl-9 pr-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-plex-orange"
      />
      {open && (
        <ul
          id="settings-search-results"
          role="listbox"
          className="absolute z-50 mt-1 w-full min-w-[16rem] overflow-hidden rounded-md border border-plex-gray-light bg-plex-dark shadow-xl shadow-black/50"
        >
          {results.length === 0 && (
            <li className="px-3 py-2 text-sm text-gray-400">Nothing matches &ldquo;{query.trim()}&rdquo;.</li>
          )}
          {results.map((entry, i) => (
            <li
              key={`${entry.sectionId}-${entry.key ?? 'page'}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); go(i); }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-2 ${i === active ? 'bg-plex-orange/15' : ''}`}
            >
              <p className="text-sm text-white">{entry.label}</p>
              <p className="text-xs text-gray-500">{entry.key ? entry.where : `Page in ${entry.where}`}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

SettingsSearchBox.displayName = 'SettingsSearchBox';
