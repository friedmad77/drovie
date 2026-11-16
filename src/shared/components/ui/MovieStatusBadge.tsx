import React, { useMemo } from 'react';
import { Clock, Download, Check, X } from './icons';
import { REQUEST_STATUS_LABELS } from '../../utils/requestStatusLabels';

export type MovieStatus = 'pending' | 'wanted' | 'acquiring' | 'available' | 'downloaded' | 'rejected';

interface StatusConfig {
  icon: React.ReactNode;
  bgColor: string;
  textColor: string;
  text: string;
}

interface MovieStatusBadgeProps {
  status: string | null;
  isAvailableOnPlex?: boolean;
  className?: string;
}

const STATUS_CONFIG: Record<MovieStatus, StatusConfig> = {
  // Only used while movies go through Radarr: an admin has to approve it first.
  pending: {
    icon: <Clock className="h-2.5 w-2.5 text-gray-300" />,
    bgColor: 'bg-gray-800/70 border border-gray-500',
    textColor: 'text-gray-200',
    text: REQUEST_STATUS_LABELS.pending
  },
  wanted: {
    icon: <Clock className="h-2.5 w-2.5 text-yellow-400" />,
    bgColor: 'bg-yellow-900/50 border border-yellow-600',
    textColor: 'text-yellow-300',
    text: REQUEST_STATUS_LABELS.wanted
  },
  acquiring: {
    icon: <Download className="h-2.5 w-2.5 text-blue-400" />,
    bgColor: 'bg-blue-900/50 border border-blue-600',
    textColor: 'text-blue-300',
    text: REQUEST_STATUS_LABELS.acquiring
  },
  // 'available' is handled by the earmark badge on poster cards, not a status pill
  available: null as unknown as StatusConfig,
  downloaded: {
    icon: <Check className="h-2.5 w-2.5 text-blue-400" />,
    bgColor: 'bg-blue-900/50 border border-blue-600',
    textColor: 'text-blue-300',
    text: REQUEST_STATUS_LABELS.downloaded
  },
  rejected: {
    icon: <X className="h-2.5 w-2.5 text-red-400" />,
    bgColor: 'bg-red-900/50 border border-red-600',
    textColor: 'text-red-300',
    text: REQUEST_STATUS_LABELS.rejected
  }
};

const DEFAULT_CONFIG: StatusConfig = {
  icon: <Clock className="h-2.5 w-2.5 text-gray-400" />,
  bgColor: 'bg-gray-900/50 border border-gray-600',
  textColor: 'text-gray-300',
  text: 'Unknown'
};

/**
 * Shared status badge component for movies across the application.
 * Consolidates the status icon, color, and text logic that was previously duplicated
 * across 8+ components.
 */
export const MovieStatusBadge: React.FC<MovieStatusBadgeProps> = ({
  status,
  isAvailableOnPlex = false,
  className = ''
}) => {
  const statusConfig = useMemo(() => {
    if (!status || isAvailableOnPlex) return null;
    
    // 'available' status is shown via the green earmark badge, not as a text pill
    if (status === 'available') return null;

    const config = STATUS_CONFIG[status as MovieStatus];
    if (config) return config;

    // Fallback for unknown statuses - use the status text as display text
    return {
      ...DEFAULT_CONFIG,
      text: status
    };
  }, [status, isAvailableOnPlex]);

  if (!statusConfig) return null;

  return (
    <div className={`flex items-center space-x-1 px-2 py-0.5 ${statusConfig.bgColor} rounded shadow-lg ${className}`}>
      {statusConfig.icon}
      <span className={`${statusConfig.textColor} text-xs font-medium`}>
        {statusConfig.text}
      </span>
    </div>
  );
};

// Export utility functions that use the same configuration object
// eslint-disable-next-line react-refresh/only-export-components
export const movieStatusUtils = {
  /**
   * Get the complete status configuration for a given status
   */
  getStatusConfig: (status: string): StatusConfig => {
    const config = STATUS_CONFIG[status as MovieStatus];
    if (config) return config;
    
    // Fallback for unknown statuses
    return {
      ...DEFAULT_CONFIG,
      text: status
    };
  },

  /**
   * Get just the icon for a status
   */
  getStatusIcon: (status: string) => movieStatusUtils.getStatusConfig(status).icon,

  /**
   * Get just the background color classes for a status
   */
  getStatusColor: (status: string) => movieStatusUtils.getStatusConfig(status).bgColor,

  /**
   * Get just the text for a status
   */
  getStatusText: (status: string) => movieStatusUtils.getStatusConfig(status).text,

  /**
   * Get just the text color classes for a status
   */
  getStatusTextColor: (status: string) => movieStatusUtils.getStatusConfig(status).textColor,

  /**
   * Check if a status is valid/known
   */
  isValidStatus: (status: string): status is MovieStatus => status in STATUS_CONFIG
};