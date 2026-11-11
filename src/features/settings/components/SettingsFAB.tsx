import React from 'react';
import { Settings } from '../../../shared/components/ui/icons';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';

interface SettingsFABProps {
  onClick: () => void;
  badgeCount?: number;
}

/**
 * Floating Action Button for mobile navigation
 * Shows active section badge count
 */
export const SettingsFAB: React.FC<SettingsFABProps> = ({
  onClick,
  badgeCount = 0
}) => {
  const { isMobile, isTablet } = useViewportDetection();

  // Only show on mobile/tablet
  if (!isMobile && !isTablet) {
    return null;
  }

  return (
    <button
      onClick={onClick}
      className="fixed bottom-6 right-6 z-50 w-14 h-14 bg-blue-600 hover:bg-blue-700 rounded-full shadow-lg flex items-center justify-center text-white transition-all duration-200 hover:scale-110 active:scale-95"
      aria-label="Open settings"
    >
      <Settings className="h-6 w-6" />
      {badgeCount > 0 && (
        <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center text-xs font-bold">
          {badgeCount > 9 ? '9+' : badgeCount}
        </span>
      )}
    </button>
  );
};
