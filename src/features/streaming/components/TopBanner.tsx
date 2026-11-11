/**
 * TopBanner component
 * Top banner for video player with clear logo and fullscreen controls
 */

import React, { useState } from 'react';
import { X } from '../../../shared/components/ui/icons';

interface TopBannerProps {
  clearLogo?: string;
  title: string;
  subtitle?: string;  // For episode title
  onClose: () => void;
}

export const TopBanner: React.FC<TopBannerProps> = ({
  clearLogo,
  title,
  subtitle,
  onClose
}) => {
  const [logoError, setLogoError] = useState(false);

  return (
    <div
      className="pb-3 sm:py-4 bg-white/5 backdrop-blur-xl border-b border-white/10 shadow-lg"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingLeft: 'max(1rem, env(safe-area-inset-left))',
        paddingRight: 'max(1rem, env(safe-area-inset-right))'
      }}
    >
      <div className="flex items-center h-10 sm:h-14">
        {/* Clear logo with text fallback for episodes */}
        <div className="flex-1 min-w-0 flex items-center h-full">
          {clearLogo && !logoError ? (
            <img
              src={clearLogo}
              alt={title}
              className="h-full max-w-[200px] sm:max-w-[350px] object-contain object-left"
              onError={() => setLogoError(true)}
            />
          ) : (
            <div className="flex flex-col min-w-0 flex-1">
              <div className="text-base sm:text-lg font-bold text-white truncate">
                {title}
              </div>
              {subtitle && (
                <div className="text-xs sm:text-sm text-gray-300 truncate">
                  {subtitle}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Close button */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="text-white/60 hover:text-white/80 transition-colors p-2 rounded-full hover:bg-white/10"
          aria-label="Close player"
        >
          <X className="w-6 h-6 sm:w-5 sm:h-5" />
        </button>
      </div>
    </div>
  );
};

TopBanner.displayName = 'TopBanner';
