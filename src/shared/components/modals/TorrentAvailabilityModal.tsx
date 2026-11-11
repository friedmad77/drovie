import React, { useEffect } from 'react';
import { CheckCircle, Loader2, SearchIcon, X } from '../ui/icons';
import { FadeInPoster } from '../ui/FadeInPoster';

export interface TorrentCheckResult {
  id: string;
  title: string;
  year?: number;
  posterPath?: string;
  status: 'pending' | 'checking' | 'found' | 'not_found' | 'error';
  errorMessage?: string;
  torrentCount?: number;
  bestQuality?: string;
  bestSeeders?: number;
  healthScore?: number;
}

export interface TorrentAvailabilityStats {
  total: number;
  checked: number;
  found: number;
  updated: number;
  errors: number;
}

interface TorrentAvailabilityModalProps {
  isOpen: boolean;
  stats: TorrentAvailabilityStats;
  results: TorrentCheckResult[];
  isComplete: boolean;
  onClose: () => void;
}

export const TorrentAvailabilityModal: React.FC<TorrentAvailabilityModalProps> = ({
  isOpen,
  stats,
  results,
  isComplete,
  onClose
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

  const getResultIcon = (result: TorrentCheckResult) => {
    switch (result.status) {
      case 'found':
        return <CheckCircle className="h-4 w-4 text-green-400 flex-shrink-0" />;
      case 'checking':
        return <Loader2 className="h-4 w-4 text-blue-400 animate-spin flex-shrink-0" />;
      case 'error':
        return (
          <div className="h-4 w-4 rounded-full bg-red-500 flex items-center justify-center flex-shrink-0">
            <span className="text-white text-xs">!</span>
          </div>
        );
      case 'not_found':
        return <div className="h-4 w-4 rounded-full bg-gray-600 flex-shrink-0"></div>;
      default:
        return <div className="h-4 w-4 rounded-full bg-gray-700 flex-shrink-0"></div>;
    }
  };

  const getResultTextColor = (result: TorrentCheckResult) => {
    switch (result.status) {
      case 'found':
        return 'text-green-400';
      case 'checking':
        return 'text-blue-400';
      case 'error':
        return 'text-red-400';
      case 'not_found':
        return 'text-gray-400';
      default:
        return 'text-gray-500';
    }
  };

  const getResultStatusText = (result: TorrentCheckResult) => {
    switch (result.status) {
      case 'found':
        if (result.torrentCount && result.bestQuality) {
          return `${result.torrentCount} torrents found • ${result.bestQuality}${result.bestSeeders ? ` • ${result.bestSeeders} seeders` : ''}`;
        }
        return 'Torrents found';
      case 'checking':
        return 'Searching torrents...';
      case 'error':
        return result.errorMessage || 'Search failed';
      case 'not_found':
        return 'No torrents found';
      default:
        return 'Pending search';
    }
  };

  const progressPercentage = stats.total > 0 ? Math.min(100, Math.round((stats.checked / stats.total) * 100)) : 0;
  const currentlyChecking = results.find(r => r.status === 'checking');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm pointer-events-auto" onClick={isComplete ? onClose : undefined} />
      
      {/* Glass Modal */}
      <div className="relative bg-white/[0.08] border border-white/20 rounded-2xl shadow-2xl max-w-2xl w-full mx-4 max-h-[90vh] backdrop-blur-2xl pointer-events-auto overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-white/20">
          <div className="flex items-center space-x-3">
            <SearchIcon className={`h-6 w-6 ${!isComplete ? 'text-blue-400 animate-pulse' : 'text-green-400'}`} />
            <div>
              <h2 className="text-xl font-semibold text-white">
                {isComplete ? 'Torrent Availability Check Complete' : 'Checking Torrent Availability'}
              </h2>
              <p className="text-gray-400 text-sm">
                {isComplete 
                  ? `Searched ${stats.total} requests • ${stats.found} torrents found • ${stats.updated} updated`
                  : `Scanning movie requests against torrent indexers...`
                }
              </p>
            </div>
          </div>
          {isComplete && (
            <button
              onClick={onClose}
              className="p-2 text-gray-400 hover:text-white transition-colors rounded-lg hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Progress Bar */}
        {!isComplete && (
          <div className="px-6 pt-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-gray-300">
                Progress: {stats.checked} of {stats.total} searched
              </span>
              <span className="text-sm text-blue-400 font-medium">
                {progressPercentage}%
              </span>
            </div>
            <div className="w-full bg-white/20 rounded-full h-2">
              <div 
                className="bg-gradient-to-r from-blue-400 to-blue-500 h-2 rounded-full transition-all duration-300 ease-out"
                style={{ width: `${progressPercentage}%` }}
              />
            </div>
          </div>
        )}

        {/* Currently Checking */}
        {!isComplete && currentlyChecking && (
          <div className="px-6 pt-4">
            <div className="bg-white/10 border border-white/20 rounded-xl p-3 backdrop-blur-sm">
              <div className="flex items-center space-x-3">
                <Loader2 className="h-5 w-5 text-blue-400 animate-spin" />
                <div className="flex-1">
                  <p className="text-blue-400 text-sm font-medium">
                    Currently searching: {currentlyChecking.title}
                    {currentlyChecking.year && ` (${currentlyChecking.year})`}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Stats Summary */}
        {stats.total > 0 && (
          <div className="px-6 pt-4">
            <div className="grid grid-cols-4 gap-3">
              <div className="bg-white/5 rounded-lg p-3 text-center border border-white/10">
                <div className="text-lg font-semibold text-white">{stats.total}</div>
                <div className="text-xs text-gray-400">Total</div>
              </div>
              <div className="bg-white/5 rounded-lg p-3 text-center border border-white/10">
                <div className="text-lg font-semibold text-green-400">{stats.found}</div>
                <div className="text-xs text-gray-400">Found</div>
              </div>
              <div className="bg-white/5 rounded-lg p-3 text-center border border-white/10">
                <div className="text-lg font-semibold text-blue-400">{stats.updated}</div>
                <div className="text-xs text-gray-400">Updated</div>
              </div>
              <div className="bg-white/5 rounded-lg p-3 text-center border border-white/10">
                <div className="text-lg font-semibold text-red-400">{stats.errors}</div>
                <div className="text-xs text-gray-400">Errors</div>
              </div>
            </div>
          </div>
        )}

        {/* Results List */}
        <div className="flex-1 overflow-y-auto px-6 py-4 max-h-96">
          {results.length > 0 ? (
            <div className="space-y-2">
              {results.map((result) => (
                <div 
                  key={result.id} 
                  className="flex items-center space-x-3 p-3 bg-white/5 rounded-lg border border-white/10 hover:bg-white/10 transition-colors"
                >
                  {/* Movie Poster Thumbnail */}
                  <div className="w-8 h-12 rounded overflow-hidden bg-white/10 flex-shrink-0">
                    <FadeInPoster
                      posterPath={result.posterPath || null}
                      alt={result.title}
                      className="w-full h-full object-cover"
                      fallbackClassName="w-full h-full bg-white/10 flex items-center justify-center"
                    />
                  </div>
                  
                  {/* Status Icon */}
                  {getResultIcon(result)}
                  
                  {/* Movie Info */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">
                      {result.title}
                      {result.year && <span className="text-gray-400 ml-1">({result.year})</span>}
                    </p>
                    <p className={`text-xs ${getResultTextColor(result)}`}>
                      {getResultStatusText(result)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center text-gray-400 py-8">
              <SearchIcon className="h-12 w-12 mx-auto mb-3 opacity-50" />
              <p>No pending/wanted requests to check</p>
              <p className="text-sm text-gray-500 mt-2">All requests have already been processed or have other statuses</p>
            </div>
          )}
        </div>

        {/* Action Button */}
        {isComplete && (
          <div className="p-6 border-t border-white/20">
            <button
              onClick={onClose}
              className="w-full px-6 py-3 bg-gradient-to-r from-plex-orange to-orange-500 text-white rounded-xl hover:from-plex-orange/90 hover:to-orange-500/90 transition-all duration-200 font-medium shadow-lg border border-orange-400/30 backdrop-blur-sm"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
};