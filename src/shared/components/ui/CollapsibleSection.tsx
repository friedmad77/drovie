import React, { useState, useCallback, useEffect, ReactNode } from 'react';
import { ChevronDownIcon, ChevronUpIcon } from '@heroicons/react/24/outline';

interface CollapsibleSectionProps {
  id: string;
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  count?: number;
  countText?: string;
  defaultExpanded?: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Collapsible section component for mobile homepage
 *
 * Features:
 * - Accordion-style expand/collapse behavior
 * - LocalStorage persistence of expanded state
 * - Touch-optimized header (min 44px height)
 * - Smooth animations
 * - Accessible keyboard navigation
 */
export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  id,
  title,
  icon: Icon,
  count,
  countText,
  defaultExpanded = false,
  children,
  className = ''
}) => {
  const storageKey = `mobile-section-${id}-expanded`;

  // Load initial state from localStorage or use default
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    if (typeof window === 'undefined') return defaultExpanded;
    const stored = localStorage.getItem(storageKey);
    return stored !== null ? stored === 'true' : defaultExpanded;
  });

  // Save expanded state to localStorage
  useEffect(() => {
    localStorage.setItem(storageKey, String(isExpanded));
  }, [isExpanded, storageKey]);

  const toggleExpanded = useCallback(() => {
    setIsExpanded(prev => !prev);
  }, []);

  // Keyboard accessibility
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleExpanded();
    }
  }, [toggleExpanded]);

  return (
    <div className={`${className}`}>
      {/* Collapsible header - min 44px touch target */}
      <button
        onClick={toggleExpanded}
        onKeyDown={handleKeyDown}
        className="w-full min-h-[44px] flex items-center justify-between px-4 py-3 bg-plex-dark/50 border border-plex-gray rounded-lg hover:bg-plex-dark/70 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-plex-orange"
        aria-expanded={isExpanded}
        aria-controls={`section-${id}-content`}
      >
        <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
          {Icon && <Icon className="h-5 w-5 text-plex-orange flex-shrink-0" />}
          <h2 className="text-base sm:text-lg font-bold text-white truncate">{title}</h2>
          {(count !== undefined || countText) && (
            <span className="bg-plex-orange/20 text-plex-orange px-1.5 sm:px-2 py-0.5 rounded text-xs sm:text-sm font-medium flex-shrink-0">
              {countText || `${count}`}
            </span>
          )}
        </div>
        <div className="flex items-center space-x-2">
          {isExpanded ? (
            <ChevronUpIcon className="h-5 w-5 text-gray-400" />
          ) : (
            <ChevronDownIcon className="h-5 w-5 text-gray-400" />
          )}
        </div>
      </button>

      {/* Collapsible content */}
      <div
        id={`section-${id}-content`}
        className={`transition-all duration-300 ease-in-out overflow-hidden ${
          isExpanded ? 'max-h-[10000px] opacity-100 mt-4' : 'max-h-0 opacity-0'
        }`}
        aria-hidden={!isExpanded}
      >
        <div className={isExpanded ? '' : 'pointer-events-none'}>
          {children}
        </div>
      </div>
    </div>
  );
};
