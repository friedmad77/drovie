import React from 'react';
import { TVShowRequest } from '../../../shared/types';
import { PlusOne } from '../../../shared/components/ui/icons';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';

interface TrackedShowCardProps {
  request: TVShowRequest;
  formatDate: (date: Date | string) => string;
  onUntrack: (tmdbId: number) => void;
}

const statusColor = (status: string): string => {
  switch (status) {
    case 'available': return 'bg-green-900/60 text-green-200';
    case 'acquiring': return 'bg-blue-900/60 text-blue-200';
    case 'wanted':
    case 'pending':  return 'bg-amber-900/60 text-amber-200';
    case 'rejected': return 'bg-red-900/60 text-red-200';
    default:         return 'bg-gray-800 text-gray-200';
  }
};

export const TrackedShowCard: React.FC<TrackedShowCardProps> = ({
  request, formatDate, onUntrack,
}) => {
  const { navigateToTVShow } = useDetailsNavigation();
  const { tvshow } = request;

  return (
    <div
      className="group cursor-pointer flex-shrink-0 w-36 sm:w-44"
      onClick={() => navigateToTVShow({ tvShow: tvshow, context: 'request' })}
    >
      <div className="card-hover-effect relative">
        <FadeInPoster
          posterPath={tvshow.poster_path ?? null}
          alt={tvshow.name}
          className="w-full aspect-[2/3] object-contain"
          fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
        />
        <div className="card-gradient-overlay-strong"></div>

        <div
          className="absolute top-2 left-2 z-card-badge bg-plex-orange/90 text-white p-1 rounded"
          aria-label="Tracking"
        >
          <PlusOne className="w-4 h-4" />
        </div>

        <div className="absolute top-2 right-2 z-card-badge flex items-center gap-2">
          <span className={`px-2 py-1 rounded text-xs font-medium ${statusColor(request.status)}`}>
            {request.status}
          </span>
        </div>

        <div className="absolute left-2 right-2 bottom-2 opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200">
          <div className="text-white text-xs space-y-1">
            {request.requestedBy && (
              <div className="text-gray-200 font-medium">Requested by {request.requestedBy}</div>
            )}
            {request.requestedAt && (
              <div className="text-gray-300">Requested {formatDate(request.requestedAt)}</div>
            )}
          </div>
        </div>

        <div className="absolute bottom-2 right-2 z-20 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onUntrack(tvshow.id);
            }}
            className="px-3 py-1 rounded bg-black/70 text-white text-xs font-medium hover:bg-black/85"
            aria-label={`Untrack ${tvshow.name}`}
          >
            Untrack
          </button>
        </div>
      </div>
      <div className="mt-2 text-sm text-white font-medium truncate">{tvshow.name}</div>
    </div>
  );
};
TrackedShowCard.displayName = 'TrackedShowCard';
