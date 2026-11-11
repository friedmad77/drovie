import React from 'react';
import { Film } from './icons';

interface ScreenerBadgeProps {
  /** Optional extra classes for layout/positioning */
  className?: string;
  /** Compact rendering for dense grid contexts */
  size?: 'sm' | 'md';
}

/**
 * Read-only badge indicating a request's acquired copy is a lower-quality
 * screener. Shown to all users to set expectations. Admins set the underlying
 * flag via the More Actions menu; this component never mutates anything.
 */
export const ScreenerBadge: React.FC<ScreenerBadgeProps> = ({ className = '', size = 'md' }) => {
  const iconSize = size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3';
  const textSize = size === 'sm' ? 'text-[10px]' : 'text-xs';

  return (
    <div
      className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-purple-900/50 border border-purple-600 text-purple-300 font-medium ${textSize} ${className}`}
      title="Lower-quality screener copy — a better release may replace it later"
    >
      <Film className={iconSize} />
      <span>Screener</span>
    </div>
  );
};

ScreenerBadge.displayName = 'ScreenerBadge';
