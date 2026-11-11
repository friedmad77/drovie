import React from 'react';

interface DevelopmentBadgeProps {
  sectionId: string;
}

/**
 * Development-only badge that displays section IDs
 * Only visible when running in development mode (npm run dev)
 */
export const DevelopmentBadge: React.FC<DevelopmentBadgeProps> = ({ sectionId }) => {
  // Check if we're in development mode (Vite provides import.meta.env.DEV)
  const isDevelopment = import.meta.env.DEV;

  if (!isDevelopment) {
    return null;
  }

  return (
    <span className="bg-purple-500/20 text-purple-400 px-2 py-1 rounded text-xs font-mono border border-purple-500/30 flex-shrink-0 whitespace-nowrap">
      ID: {sectionId}
    </span>
  );
};