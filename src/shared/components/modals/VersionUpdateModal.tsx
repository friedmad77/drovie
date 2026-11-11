import React, { useEffect } from 'react';
import { Button } from '../ui/Button';

interface VersionUpdateModalProps {
  isOpen: boolean;
  onReload: () => void;
}

export const VersionUpdateModal: React.FC<VersionUpdateModalProps> = ({
  isOpen,
  onReload,
}) => {
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }

    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      {/* Backdrop - not dismissible */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-md" />

      {/* Modal */}
      <div className="relative bg-white/[0.05] backdrop-blur-xl border border-white/20 rounded-lg shadow-2xl max-w-md w-full p-6">
        {/* Icon */}
        <div className="flex justify-center mb-4">
          <div className="bg-plex-orange/20 rounded-full p-3">
            <svg
              className="w-8 h-8 text-plex-orange"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
          </div>
        </div>

        {/* Title */}
        <h2 className="text-2xl font-bold text-white text-center mb-2">
          New Version Available
        </h2>

        {/* Description */}
        <p className="text-gray-300 text-center mb-6">
          A new version of PlexDrop has been deployed. Please reload the app to get the latest features and improvements.
        </p>

        {/* Action Button */}
        <div className="flex justify-center">
          <Button
            onClick={onReload}
            variant="primary"
            className="px-8 py-3 text-lg font-semibold bg-plex-orange hover:bg-plex-orange-dark transition-colors"
          >
            Reload Now
          </Button>
        </div>

        {/* Info Text */}
        <p className="text-xs text-gray-500 text-center mt-4">
          Your work will not be lost - the page will refresh automatically
        </p>
      </div>
    </div>
  );
};
