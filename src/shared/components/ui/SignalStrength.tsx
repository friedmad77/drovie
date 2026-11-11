import React from 'react';
import { Tooltip } from './Tooltip';

interface SignalStrengthProps {
  strength: number; // 0-4 representing signal strength (used for color)
  count?: number;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Displays torrent availability as a simple count badge.
 * Only renders when count > 0.
 */
export const SignalStrength: React.FC<SignalStrengthProps> = ({
  strength,
  count,
  className = '',
  size = 'md'
}) => {
  // Safely handle invalid strength values (used for color)
  const safeStrength = typeof strength === 'number' && !isNaN(strength)
    ? Math.max(0, Math.min(4, Math.floor(strength)))
    : 0;

  // Safely handle count values
  const safeCount = typeof count === 'number' && !isNaN(count) && count >= 0
    ? count
    : 0;

  // Don't render if count is 0 or less
  if (safeCount <= 0) {
    return null;
  }

  const sizeClasses = {
    sm: 'text-xs',
    md: 'text-xs',
    lg: 'text-sm'
  };

  const getTooltipText = () => {
    if (safeStrength === 4) return 'Excellent availability';
    if (safeStrength === 3) return 'Good availability';
    if (safeStrength === 2) return 'Fair availability';
    if (safeStrength === 1) return 'Limited availability';
    return 'Low availability';
  };

  const getTextColor = () => {
    if (safeStrength >= 3) return 'text-green-400';
    if (safeStrength >= 2) return 'text-yellow-400';
    if (safeStrength >= 1) return 'text-orange-400';
    return 'text-gray-400';
  };

  return (
    <Tooltip
      content={`${getTooltipText()} (${safeCount} sources)`}
      position="top"
    >
      <span className={`font-medium ${sizeClasses[size]} ${getTextColor()} ${className}`}>
        {safeCount}
      </span>
    </Tooltip>
  );
};