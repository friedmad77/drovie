import React, { useRef, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { SlidersHorizontal, ChevronDown, X } from '../../../shared/components/ui/icons';
import { RangeSlider } from '../../../shared/components/ui/RangeSlider';
import { GENRE_MAP, JOB_ICONS, JOB_DISPLAY_NAMES } from '../../../constants/movieSearchConstants';

interface SearchFiltersProps {
  // Filter state
  selectedGenres: number[];
  yearRange: [number, number];
  ratingRange: [number, number];
  rtScoreRange: [number, number];
  selectedJob: string;
  showAdvancedFilters: boolean;
  
  // Filter actions
  onGenresChange: (genres: number[]) => void;
  onYearRangeChange: (range: [number, number]) => void;
  onRatingRangeChange: (range: [number, number]) => void;
  onRtScoreRangeChange: (range: [number, number]) => void;
  onJobChange: (job: string) => void;
  onToggleAdvancedFilters: () => void;
  onClearAllFilters: () => void;
  
  // Data
  jobMovieCounts: { [key: string]: number };
  searchField: 'movie' | 'person' | 'company' | 'tv';
  activeFilterCount: number;
  jobDropdownOpen: boolean;
  onJobDropdownToggle: () => void;
}

export const SearchFilters: React.FC<SearchFiltersProps> = ({
  selectedGenres,
  yearRange,
  ratingRange,
  rtScoreRange,
  selectedJob,
  showAdvancedFilters,
  onGenresChange,
  onYearRangeChange,
  onRatingRangeChange,
  onRtScoreRangeChange,
  onJobChange,
  onToggleAdvancedFilters,
  onClearAllFilters,
  jobMovieCounts,
  searchField,
  activeFilterCount,
  jobDropdownOpen,
  onJobDropdownToggle
}) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [portalPosition, setPortalPosition] = useState({ top: 0, left: 0, width: 0 });

  // Update portal position when showAdvancedFilters changes
  useEffect(() => {
    if (showAdvancedFilters && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const scrollY = window.scrollY || document.documentElement.scrollTop;
      setPortalPosition({
        top: rect.bottom + scrollY + 8, // 8px gap below button
        left: rect.left,
        width: Math.max(rect.width, 400) // Minimum width of 400px
      });
    }
  }, [showAdvancedFilters]);

  // Close panel when clicking outside
  useEffect(() => {
    if (!showAdvancedFilters) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        buttonRef.current &&
        !buttonRef.current.contains(target)
      ) {
        onToggleAdvancedFilters();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showAdvancedFilters, onToggleAdvancedFilters]);
  
  const getAvailableGenres = () => {
    // Return all genres from GENRE_MAP, sorted alphabetically
    return Object.entries(GENRE_MAP)
      .map(([genreId, name]) => ({
        id: parseInt(genreId),
        name,
        count: 0 // We don't need counts for all genres
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  };

  const getAvailableJobs = () => {
    // Convert job movie counts to array and sort by count (descending)
    return Object.entries(jobMovieCounts)
      .map(([job, count]) => ({
        value: job,
        label: JOB_DISPLAY_NAMES[job] || job,
        icon: JOB_ICONS[job],
        count
      }))
      .sort((a, b) => b.count - a.count);
  };

  return (
    <div className="space-y-4">
      {/* Advanced Filters Toggle */}
      <div className="flex items-center justify-between">
        <button
          ref={buttonRef}
          onClick={onToggleAdvancedFilters}
          className="flex items-center space-x-2 px-3 py-2 text-sm bg-plex-dark/50 text-gray-300 hover:bg-plex-gray-light hover:text-white rounded-md transition-colors duration-200 border border-plex-gray-light"
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>Filters</span>
          {activeFilterCount > 0 && (
            <span className="bg-plex-orange text-plex-black text-xs font-medium px-2 py-0.5 rounded">
              {activeFilterCount}
            </span>
          )}
          <ChevronDown className={`h-3 w-3 transition-transform ${showAdvancedFilters ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {/* Advanced Filters Panel - Using Portal */}
      {showAdvancedFilters && createPortal(
        <div 
          ref={panelRef}
          className="fixed bg-plex-dark/95 backdrop-blur-sm border border-plex-gray-light rounded-lg p-6 space-y-6 shadow-2xl z-[9999]"
          style={{
            top: `${portalPosition.top}px`,
            left: `${portalPosition.left}px`,
            width: `${Math.min(portalPosition.width, window.innerWidth - 32)}px`,
            maxHeight: 'calc(100vh - 100px)',
            overflowY: 'auto'
          }}
        >
          {/* Genre Filter */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-white flex items-center justify-between">
              <span>Genres</span>
              {activeFilterCount > 0 && (
                <button
                  onClick={onClearAllFilters}
                  className="text-xs text-gray-400 hover:text-white transition-colors"
                >
                  Clear All Filters
                </button>
              )}
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {getAvailableGenres().map((genre) => (
                <label key={genre.id} className="flex items-center space-x-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedGenres.includes(genre.id)}
                    onChange={(e) => {
                      if (e.target.checked) {
                        onGenresChange([...selectedGenres, genre.id]);
                      } else {
                        onGenresChange(selectedGenres.filter(id => id !== genre.id));
                      }
                    }}
                    className="w-4 h-4 text-plex-orange bg-plex-dark border-gray-600 rounded focus:ring-plex-orange focus:ring-2"
                  />
                  <span className="text-gray-300 text-xs">{genre.name}</span>
                </label>
              ))}
            </div>
            {selectedGenres.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {selectedGenres.map(genreId => {
                  const genre = getAvailableGenres().find(g => g.id === genreId);
                  return genre ? (
                    <span key={genreId} className="inline-flex items-center px-2 py-1 text-xs bg-plex-orange/20 text-plex-orange rounded">
                      {genre.name}
                      <button
                        onClick={() => onGenresChange(selectedGenres.filter(id => id !== genreId))}
                        className="ml-1 text-plex-orange hover:text-orange-300"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ) : null;
                })}
              </div>
            )}
          </div>

          {/* Job Filter for Person Search */}
          {searchField === 'person' && (
            <div className="space-y-3">
              <h4 className="text-sm font-medium text-white">Job/Role</h4>
              <div className="relative">
                <button
                  onClick={onJobDropdownToggle}
                  className="w-full flex items-center justify-between px-3 py-2 text-sm bg-plex-dark text-gray-300 hover:bg-plex-gray-light hover:text-white rounded-md transition-colors duration-200 border border-plex-gray-light"
                >
                  <span>{selectedJob ? (JOB_DISPLAY_NAMES[selectedJob] || selectedJob) : 'All Roles'}</span>
                  <ChevronDown className="h-3 w-3" />
                </button>
                
                {jobDropdownOpen && (
                  <div className="absolute top-full left-0 mt-1 w-full bg-plex-dark border border-plex-gray-light rounded-md shadow-lg z-50 max-h-60 overflow-y-auto">
                    <button
                      onClick={() => {
                        onJobChange('');
                        onJobDropdownToggle();
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 text-sm transition-colors duration-200 first:rounded-t-md ${
                        !selectedJob
                          ? 'bg-plex-orange text-plex-black font-medium'
                          : 'text-gray-300 hover:bg-plex-gray-light hover:text-white'
                      }`}
                    >
                      <span>All Roles</span>
                      <span className="text-xs opacity-70">
                        {Object.values(jobMovieCounts).reduce((sum, count) => sum + count, 0)}
                      </span>
                    </button>
                    {getAvailableJobs().map((job) => {
                      const Icon = job.icon;
                      return (
                        <button
                          key={job.value}
                          onClick={() => {
                            onJobChange(job.value);
                            onJobDropdownToggle();
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 text-sm transition-colors duration-200 last:rounded-b-md ${
                            selectedJob === job.value
                              ? 'bg-plex-orange text-plex-black font-medium'
                              : 'text-gray-300 hover:bg-plex-gray-light hover:text-white'
                          }`}
                        >
                          <div className="flex items-center space-x-2">
                            {Icon && <Icon className="h-4 w-4" />}
                            <span>{job.label}</span>
                          </div>
                          <span className="text-xs opacity-70">{job.count}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Year Range Filter */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-white">Release Year</h4>
            <RangeSlider
              min={1900}
              max={new Date().getFullYear()}
              value={yearRange}
              onChange={onYearRangeChange}
              formatValue={(value) => value.toString()}
            />
          </div>

          {/* Rating Filter */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-white">Rating (TMDb)</h4>
            <RangeSlider
              min={0}
              max={10}
              step={0.1}
              value={ratingRange}
              onChange={onRatingRangeChange}
              formatValue={(value) => value.toFixed(1)}
            />
          </div>

          {/* Rotten Tomatoes Score Filter */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-white">Rotten Tomatoes Score</h4>
            <RangeSlider
              min={0}
              max={100}
              value={rtScoreRange}
              onChange={onRtScoreRangeChange}
              formatValue={(value) => `${value}%`}
            />
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};