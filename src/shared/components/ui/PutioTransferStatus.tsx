import React from 'react';
import { Download, CheckCircle, AlertCircle, Clock, Loader2 } from './icons';
import { MovieRequest } from '../../../shared/types';

interface PutioTransferStatusProps {
  request: MovieRequest;
}

export const PutioTransferStatus: React.FC<PutioTransferStatusProps> = ({ request }) => {
  // Don't show anything if no put.io transfer
  if (!request.putioTransferId) {
    return null;
  }

  const formatSpeed = (speed: number | null): string => {
    if (!speed) return '0 B/s';
    const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
    let size = speed;
    let unitIndex = 0;
    
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    
    return `${size.toFixed(1)} ${units[unitIndex]}`;
  };

  const formatEta = (eta: number | null): string => {
    if (!eta) return 'Unknown';
    
    const hours = Math.floor(eta / 3600);
    const minutes = Math.floor((eta % 3600) / 60);
    
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    } else if (minutes > 0) {
      return `${minutes}m`;
    } else {
      return '< 1m';
    }
  };

  const getStatusIcon = () => {
    switch (request.putioTransferStatus) {
      case 'COMPLETED':
        return <CheckCircle className="w-4 h-4 text-green-400" />;
      case 'DOWNLOADING':
        return <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />;
      case 'COMPLETING':
        return <Loader2 className="w-4 h-4 text-purple-400 animate-spin" />;
      case 'SEEDING':
        return <Download className="w-4 h-4 text-orange-400" />;
      case 'ERROR':
        return <AlertCircle className="w-4 h-4 text-red-400" />;
      default:
        return <Clock className="w-4 h-4 text-gray-400" />;
    }
  };

  const getStatusColor = () => {
    switch (request.putioTransferStatus) {
      case 'COMPLETED':
        return 'text-green-400';
      case 'DOWNLOADING':
        return 'text-blue-400';
      case 'COMPLETING':
        return 'text-purple-400';
      case 'SEEDING':
        return 'text-orange-400';
      case 'ERROR':
        return 'text-red-400';
      default:
        return 'text-gray-400';
    }
  };

  const isFinalizing = request.putioTransferStatus === 'COMPLETING';
  const progress = Number(request.putioTransferProgress) || 0;
  const progressValue = isNaN(progress) ? 0 : progress;
  const completionRaw = request.putioTransferCompletionProgress;
  const completionValue = completionRaw == null || isNaN(Number(completionRaw))
    ? 0
    : Number(completionRaw);
  // During finalization put.io pins percent_done at 100 and reports
  // progress via completion_percent instead.
  const barValue = isFinalizing ? completionValue : progressValue;

  return (
    <div className="mt-3 p-3 bg-gray-800 rounded-md border border-gray-700">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          {getStatusIcon()}
          <span className={`text-sm font-medium ${getStatusColor()}`}>
            Put.io: {isFinalizing ? 'FINALIZING' : (request.putioTransferStatus || 'Unknown')}
          </span>
        </div>
        <span className="text-xs text-gray-400">
          ID: {request.putioTransferId}
        </span>
      </div>

      {/* Progress Bar */}
      <div className="mb-2">
        <div className="flex justify-between text-xs text-gray-400 mb-1">
          <span>{isFinalizing ? 'Finalizing' : 'Progress'}</span>
          <span>{barValue.toFixed(1)}%</span>
        </div>
        <div className="w-full bg-gray-700 rounded-full h-2">
          <div
            className={`h-2 rounded-full transition-all duration-300 ${
              request.putioTransferStatus === 'COMPLETED'
                ? 'bg-green-400'
                : request.putioTransferStatus === 'DOWNLOADING'
                ? 'bg-blue-400'
                : isFinalizing
                ? 'bg-purple-400'
                : 'bg-gray-500'
            }`}
            style={{ width: `${Math.min(barValue, 100)}%` }}
          />
        </div>
      </div>

      {/* Transfer Details */}
      <div className="grid grid-cols-2 gap-2 text-xs text-gray-400">
        {request.putioTransferSpeed && (
          <div>
            <span className="text-gray-500">Speed:</span>{' '}
            <span className="text-gray-300">{formatSpeed(request.putioTransferSpeed)}</span>
          </div>
        )}
        {request.putioTransferEta && request.putioTransferStatus === 'DOWNLOADING' && (
          <div>
            <span className="text-gray-500">ETA:</span>{' '}
            <span className="text-gray-300">{formatEta(request.putioTransferEta)}</span>
          </div>
        )}
        {request.putioTransferAddedAt && (
          <div>
            <span className="text-gray-500">Started:</span>{' '}
            <span className="text-gray-300">
              {new Date(request.putioTransferAddedAt).toLocaleString()}
            </span>
          </div>
        )}
        {request.putioTransferCompletedAt && (
          <div>
            <span className="text-gray-500">Completed:</span>{' '}
            <span className="text-gray-300">
              {new Date(request.putioTransferCompletedAt).toLocaleString()}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};