import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, X, Search } from './icons';
import { Input } from './Input';

interface Option {
  id: number | string;
  name: string;
  label?: string;
}

interface MultiSelectProps {
  options: Option[];
  selectedValues: (number | string)[];
  onChange: (values: (number | string)[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  onSearch?: (query: string) => void;
  loading?: boolean;
  disabled?: boolean;
  label?: string;
}

export const MultiSelect: React.FC<MultiSelectProps> = ({
  options,
  selectedValues,
  onChange,
  placeholder = "Select options...",
  searchPlaceholder = "Search...",
  onSearch,
  loading = false,
  disabled = false,
  label
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (onSearch) {
      const timeoutId = setTimeout(() => {
        onSearch(searchQuery);
      }, 300);
      return () => clearTimeout(timeoutId);
    }
  }, [searchQuery, onSearch]);

  const handleToggleOption = (value: number | string) => {
    if (selectedValues.includes(value)) {
      onChange(selectedValues.filter(v => v !== value));
    } else {
      onChange([...selectedValues, value]);
    }
  };

  const handleRemoveOption = (value: number | string) => {
    onChange(selectedValues.filter(v => v !== value));
  };

  const getSelectedOptions = () => {
    return options.filter(option => selectedValues.includes(option.id));
  };

  const getDisplayText = () => {
    const selected = getSelectedOptions();
    if (selected.length === 0) return placeholder;
    if (selected.length === 1) return selected[0].name;
    return `${selected.length} selected`;
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {label && (
        <label className="block text-sm font-medium text-gray-300 mb-2">
          {label}
        </label>
      )}
      
      {/* Selected Items Display */}
      {selectedValues.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-2">
          {getSelectedOptions().map((option) => (
            <span
              key={option.id}
              className="inline-flex items-center space-x-1 px-2 py-1 text-xs bg-plex-orange text-plex-black rounded"
            >
              <span>{option.name}</span>
              <button
                onClick={() => handleRemoveOption(option.id)}
                className="hover:bg-plex-black/20 rounded-full p-0.5"
                disabled={disabled}
              >
                <X className="h-2 w-2" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Dropdown Trigger */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        disabled={disabled}
        className={`w-full flex items-center justify-between px-3 py-2 text-sm border rounded-md transition-colors duration-200 ${
          disabled 
            ? 'bg-gray-700 border-gray-600 text-gray-400 cursor-not-allowed'
            : 'bg-plex-black border-plex-gray-light text-gray-300 hover:bg-plex-gray-light hover:text-white'
        }`}
      >
        <span>{getDisplayText()}</span>
        <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Dropdown */}
      {isOpen && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-plex-black border border-plex-gray-light rounded-md shadow-lg z-50 max-h-64 overflow-hidden">
          {/* Search Input */}
          {onSearch && (
            <div className="p-3 border-b border-plex-gray-light">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
                <Input
                  type="text"
                  placeholder={searchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 text-sm bg-plex-gray border-plex-gray-light"
                />
              </div>
            </div>
          )}

          {/* Options List */}
          <div className="max-h-40 overflow-y-auto">
            {loading ? (
              <div className="p-3 text-center text-gray-400">
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-plex-orange mx-auto"></div>
                <span className="text-xs mt-1">Loading...</span>
              </div>
            ) : options.length === 0 ? (
              <div className="p-3 text-center text-gray-400 text-sm">
                {searchQuery ? 'No results found' : 'No options available'}
              </div>
            ) : (
              options.map((option) => (
                <label
                  key={option.id}
                  className="flex items-center space-x-2 p-2 hover:bg-plex-gray-light cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedValues.includes(option.id)}
                    onChange={() => handleToggleOption(option.id)}
                    className="rounded border-plex-gray-light bg-plex-gray text-plex-orange focus:ring-plex-orange focus:ring-offset-0"
                  />
                  <span className="text-sm text-white">{option.name}</span>
                </label>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};