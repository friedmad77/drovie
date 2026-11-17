import React from 'react';
import { Clock, Download, Check, X } from '../../../shared/components/ui/icons';
import { SignalStrength } from '../../../shared/components/ui/SignalStrength';
import { ScreenerBadge } from '../../../shared/components/ui/ScreenerBadge';
import { MovieRequest } from '../../../shared/utils/apiTypes';
import { REQUEST_STATUS_LABELS } from '../../../shared/utils/requestStatusLabels';
import { ReadyBadge } from '../../../shared/components/ui/ReadyBadge';
import { movieReadySources } from '../../../shared/utils/readySources';

export interface StatusDisplayConfig {
  color: string;
  icon: React.ReactNode;
  text: string;
  textColor: string;
}

/*
 * Icon Sizing Strategy (Context-Based):
 * - Movie Details (large context): h-4 w-4 (MovieStatusDisplay, MovieActions)
 * - Request Cards (medium context): h-3 w-3 (UserRequests)  
 * - Movie Grids (compact context): h-2.5 w-2.5 (MovieStatusBadge, MovieCard badges)
 */

interface MovieStatusDisplayProps {
  isAvailable: boolean;
  userRequest?: MovieRequest;
  anyMovieRequest?: MovieRequest;
  isRequestedByAnyone: boolean;
  className?: string;
}

export const MovieStatusDisplay: React.FC<MovieStatusDisplayProps> = ({
  isAvailable,
  userRequest,
  anyMovieRequest,
  isRequestedByAnyone,
  className = ""
}) => {
  const getStatusConfig = (): StatusDisplayConfig | null => {
    if (isAvailable) {
      return {
        color: 'bg-green-900/50 border border-green-600',
        icon: <Check className="h-4 w-4 text-green-400" />,
        text: 'Available on Plex',
        textColor: 'text-green-300'
      };
    }

    if (userRequest) {
      // User's own request - show specific status
      switch (userRequest.status) {
        case 'pending':
          return {
            color: 'bg-gray-800/70 border border-gray-500',
            icon: <Clock className="h-4 w-4 text-gray-300" />,
            text: REQUEST_STATUS_LABELS.pending,
            textColor: 'text-gray-200'
          };
        case 'wanted':
          return {
            color: 'bg-yellow-900/50 border border-yellow-600',
            icon: <Clock className="h-4 w-4 text-yellow-400" />,
            text: REQUEST_STATUS_LABELS.wanted,
            textColor: 'text-yellow-300'
          };
        case 'acquiring':
          return {
            color: 'bg-blue-900/50 border border-blue-600',
            icon: <Download className="h-4 w-4 text-blue-400" />,
            text: REQUEST_STATUS_LABELS.acquiring,
            textColor: 'text-blue-300'
          };
        case 'available':
          return {
            color: 'bg-green-900/50 border border-green-600',
            icon: <Check className="h-4 w-4 text-green-400" />,
            text: REQUEST_STATUS_LABELS.available,
            textColor: 'text-green-300'
          };
        case 'downloaded':
          return {
            color: 'bg-blue-900/50 border border-blue-600',
            icon: <Check className="h-4 w-4 text-blue-400" />,
            text: REQUEST_STATUS_LABELS.downloaded,
            textColor: 'text-blue-300'
          };
        case 'rejected':
          return {
            color: 'bg-red-900/50 border border-red-600',
            icon: <X className="h-4 w-4 text-red-400" />,
            text: REQUEST_STATUS_LABELS.rejected,
            textColor: 'text-red-300'
          };
      }
    }

    if (anyMovieRequest) {
      // Someone else requested it - show the actual status
      switch (anyMovieRequest.status) {
        case 'pending':
          return {
            color: 'bg-gray-800/70 border border-gray-500',
            icon: <Clock className="h-4 w-4 text-gray-300" />,
            text: REQUEST_STATUS_LABELS.pending,
            textColor: 'text-gray-200'
          };
        case 'wanted':
          return {
            color: 'bg-yellow-900/50 border border-yellow-600',
            icon: <Clock className="h-4 w-4 text-yellow-400" />,
            text: REQUEST_STATUS_LABELS.wanted,
            textColor: 'text-yellow-300'
          };
        case 'acquiring':
          return {
            color: 'bg-blue-900/50 border border-blue-600',
            icon: <Download className="h-4 w-4 text-blue-400" />,
            text: REQUEST_STATUS_LABELS.acquiring,
            textColor: 'text-blue-300'
          };
        case 'available':
          return {
            color: 'bg-green-900/50 border border-green-600',
            icon: <Check className="h-4 w-4 text-green-400" />,
            text: REQUEST_STATUS_LABELS.available,
            textColor: 'text-green-300'
          };
        case 'downloaded':
          return {
            color: 'bg-blue-900/50 border border-blue-600',
            icon: <Check className="h-4 w-4 text-blue-400" />,
            text: REQUEST_STATUS_LABELS.downloaded,
            textColor: 'text-blue-300'
          };
        case 'rejected':
          return {
            color: 'bg-red-900/50 border border-red-600',
            icon: <X className="h-4 w-4 text-red-400" />,
            text: REQUEST_STATUS_LABELS.rejected,
            textColor: 'text-red-300'
          };
        default:
          // Fallback for any other status
          return {
            color: 'bg-blue-900/50 border border-blue-600',
            icon: <Clock className="h-4 w-4 text-blue-400" />,
            text: 'Requested',
            textColor: 'text-blue-300'
          };
      }
    }

    if (isRequestedByAnyone) {
      // Legacy fallback - someone else requested it (without request object)
      return {
        color: 'bg-blue-900/50 border border-blue-600',
        icon: <Clock className="h-4 w-4 text-blue-400" />,
        text: 'Requested',
        textColor: 'text-blue-300'
      };
    }

    // Not requested
    return {
      color: 'bg-gray-700/50 border border-gray-600',
      icon: null,
      text: 'Not Requested',
      textColor: 'text-gray-300'
    };
  };

  const statusConfig = getStatusConfig();

  if (!statusConfig) return null;

  // Check if we should show torrent availability within the status badge.
  // A screener flag only exists on a request, so it renders alongside the status
  // badge below — no separate no-status path is needed (getStatusConfig never
  // returns null once a request/availability is present).
  const currentRequest = userRequest || anyMovieRequest;
  const isScreener = currentRequest?.isScreener === true;
  const shouldShowTorrentAvailability = currentRequest?.torrentAvailability && currentRequest?.status === 'wanted';
  // Wanted with a source found: the same Ready pill as every card (PLX-356), not
  // "Approved" plus a count.
  const readySources = !isAvailable && currentRequest ? movieReadySources(currentRequest) : null;

  if (readySources) {
    return (
      <div className={`flex items-center gap-1.5 ${className}`}>
        {isScreener && <ScreenerBadge />}
        <ReadyBadge count={readySources.count} healthScore={readySources.healthScore} className="py-1" />
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      {isScreener && <ScreenerBadge />}
      <div className={`flex items-center space-x-1.5 px-2 py-1 ${statusConfig.color} rounded`}>
        {statusConfig.icon && React.cloneElement(statusConfig.icon as React.ReactElement, { className: 'h-3 w-3' })}
        <span className={`${statusConfig.textColor} text-xs font-medium`}>
          {statusConfig.text}
        </span>
        
        {/* Merge torrent availability into status badge - only show if count > 0 */}
        {shouldShowTorrentAvailability && (currentRequest.torrentAvailability?.count || 0) > 0 && (
          <div className="ml-1.5 flex items-center space-x-1">
            <div className="w-px h-3 bg-yellow-500/50"></div>
            <SignalStrength
              strength={currentRequest.torrentAvailability?.healthScore || 0}
              count={currentRequest.torrentAvailability?.count || 0}
              size="sm"
            />
          </div>
        )}
      </div>
    </div>
  );
};