import React from 'react';
import { X, ChevronLeft } from '../ui/icons';

interface DetailsDrawerHeaderProps {
  title?: string;
  showBackButton: boolean;
  onBack: () => void;
  onClose: () => void;
}

/**
 * DetailsDrawerHeader - Header bar for the details drawer.
 *
 * Shows:
 * - Back button (when not at root of navigation stack)
 * - Title (current content title)
 * - Close button (always visible)
 */
export const DetailsDrawerHeader: React.FC<DetailsDrawerHeaderProps> = ({
  title,
  showBackButton,
  onBack,
  onClose,
}) => {
  return (
    <div className="flex items-center justify-between px-4 py-2 border-b border-white/10 bg-plex-dark/80 backdrop-blur-sm">
      {/* Left side: Back button or spacer */}
      <div className="w-10 flex items-center">
        {showBackButton && (
          <button
            onClick={onBack}
            className="p-2 -ml-2 rounded-full hover:bg-white/10 active:bg-white/20 transition-colors"
            aria-label="Go back"
          >
            <ChevronLeft className="w-6 h-6 text-white" />
          </button>
        )}
      </div>

      {/* Center: Title */}
      <div className="flex-1 text-center min-w-0 px-2">
        {title && (
          <h2 className="text-white font-medium text-sm truncate">
            {title}
          </h2>
        )}
      </div>

      {/* Right side: Close button */}
      <div className="w-10 flex items-center justify-end">
        <button
          onClick={onClose}
          className="p-2 -mr-2 rounded-full hover:bg-white/10 active:bg-white/20 transition-colors"
          aria-label="Close drawer"
        >
          <X className="w-6 h-6 text-white" />
        </button>
      </div>
    </div>
  );
};

DetailsDrawerHeader.displayName = 'DetailsDrawerHeader';
