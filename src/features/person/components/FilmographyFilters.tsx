/**
 * FilmographyFilters
 *
 * Filter controls for the filmography timeline.
 * Includes media type toggle and department dropdown.
 */

import React from 'react';
import { MediaTypeFilter, DepartmentFilter } from '../hooks/useFilmographyFilters';
import { Film, Tv, LayoutGrid, ChevronDown } from 'lucide-react';

interface FilmographyFiltersProps {
  mediaType: MediaTypeFilter;
  department: DepartmentFilter;
  availableDepartments: string[];
  onMediaTypeChange: (type: MediaTypeFilter) => void;
  onDepartmentChange: (dept: DepartmentFilter) => void;
  filteredCount: number;
  totalCount: number;
}

export const FilmographyFilters: React.FC<FilmographyFiltersProps> = ({
  mediaType,
  department,
  availableDepartments,
  onMediaTypeChange,
  onDepartmentChange,
  filteredCount,
  totalCount,
}) => {
  return (
    <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between mb-2">
      {/* Left side: Filters */}
      <div className="flex flex-wrap gap-2 sm:gap-3">
        {/* Media type pill buttons */}
        <div className="flex bg-gray-800/50 rounded-full p-1">
          <button
            onClick={() => onMediaTypeChange('all')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              mediaType === 'all'
                ? 'bg-plex-orange text-white'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>All</span>
          </button>
          <button
            onClick={() => onMediaTypeChange('movie')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              mediaType === 'movie'
                ? 'bg-plex-orange text-white'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <Film className="w-4 h-4" />
            <span>Movies</span>
          </button>
          <button
            onClick={() => onMediaTypeChange('tv')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              mediaType === 'tv'
                ? 'bg-plex-orange text-white'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <Tv className="w-4 h-4" />
            <span>TV</span>
          </button>
        </div>

        {/* Department dropdown */}
        {availableDepartments.length > 0 && (
          <div className="relative">
            <select
              value={department}
              onChange={(e) => onDepartmentChange(e.target.value)}
              className="appearance-none bg-gray-800/50 text-gray-300 px-4 py-2 pr-8 rounded-lg border border-gray-700 focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500 text-sm cursor-pointer"
            >
              <option value="all">All Departments</option>
              {availableDepartments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
            <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
          </div>
        )}
      </div>

      {/* Right side: Count - hidden on mobile */}
      <div className="hidden sm:block text-gray-500 text-sm">
        {filteredCount === totalCount ? (
          <span>{totalCount} credits</span>
        ) : (
          <span>
            {filteredCount} of {totalCount} credits
          </span>
        )}
      </div>
    </div>
  );
};

FilmographyFilters.displayName = 'FilmographyFilters';
