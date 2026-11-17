import React from 'react';
import { Check, Drama, Download, X } from '../../../shared/components/ui/icons';
import { EarmarkWanted } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { Season } from '../../../shared/types';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { WatchedIndicator } from '../../../shared/components/ui/WatchedIndicator';
import { useSeasonWatchStatus } from '../hooks/useSeasonWatchStatus';
import { useTVShowRequests } from '../../../shared/contexts/TVShowRequestContext';
import { REQUEST_STATUS_LABELS } from '../../../shared/utils/requestStatusLabels';
import { useShowReadySources } from '../contexts/DownloadingEpisodesContext';

interface SeasonCardsProps {
  tvShowId: number;
  tvShowName: string;
  seasons: Season[];
  seasonAvailability?: { [seasonNumber: number]: 'loading' | 'unavailable' | 'partial' | 'full' };
  onNavigate?: (path: string, state?: unknown) => void;
}

// Individual Season Card component to use hooks
interface SeasonCardProps {
  season: Season;
  tvShowId: number;
  availabilityState: string;
  onSeasonClick: (seasonNumber: number) => void;
}

const SeasonCard: React.FC<SeasonCardProps> = ({ season, tvShowId, availabilityState, onSeasonClick }) => {
  const watchStatus = useSeasonWatchStatus(season);
  const { getSeasonRequestStatus } = useTVShowRequests();
  const seasonReady = useShowReadySources()(tvShowId, season.season_number);
  
  // Get season request status
  const requestStatus = getSeasonRequestStatus(tvShowId, season.season_number);

  return (
    <div
      className="group flex flex-col"
      onClick={() => onSeasonClick(season.season_number)}
    >
      {/* Season Card */}
      <div className="card-hover-effect">
        {/* Season Poster */}
        <div className="aspect-[2/3] relative overflow-hidden">
          <FadeInPoster
            posterPath={season.poster_path}
            alt={season.name}
            className="w-full h-full object-contain"
          />

          {/* Watch Status Indicator - Top Left */}
          <WatchedIndicator
            isFullyWatched={watchStatus.isFullyWatched}
            hasWatchedEpisodes={watchStatus.hasWatchedEpisodes}
            unwatchedEpisodeCount={watchStatus.unwatchedEpisodeCount}
            className="absolute top-2 left-2 z-[5]"
            size="medium"
          />

          {/* Season Number Label - Bottom Left */}
          <div className="absolute bottom-2 left-2 z-10">
            <div className="bg-black/80 text-white text-xs px-2 py-1 rounded font-bold">
              {season.season_number === 0 ? 'SP' : `S${season.season_number.toString().padStart(2, '0')}`}
            </div>
          </div>

          {/* Wanted earmark badge */}
          {requestStatus === 'wanted' && availabilityState !== 'full' && (
            <EarmarkWanted torrentCount={seasonReady?.count} healthScore={seasonReady?.healthScore} />
          )}

          {/* Status Badges - Top Right */}
          <div className="absolute top-2 right-2 z-10 flex flex-col items-end space-y-1">
            {/* Request Status Badge (non-wanted statuses) */}
            {requestStatus && requestStatus !== 'available' && requestStatus !== 'wanted' && availabilityState !== 'full' && (
              <div className={`flex items-center space-x-1 px-2 py-0.5 rounded shadow-lg ${
                requestStatus === 'downloaded' ? 'bg-blue-900/50 border border-blue-600 text-blue-300' :
                requestStatus === 'acquiring' ? 'bg-blue-900/50 border border-blue-600 text-blue-300' :
                requestStatus === 'rejected' ? 'bg-red-900/50 border border-red-600 text-red-300' :
                'bg-gray-900/50 border border-gray-600 text-gray-300'
              }`}>
                {requestStatus === 'downloaded' && <Check className="h-2.5 w-2.5" />}
                {requestStatus === 'acquiring' && <Download className="h-2.5 w-2.5" />}
                {requestStatus === 'rejected' && <X className="h-2.5 w-2.5" />}
                <span className="text-xs font-medium">
                  {requestStatus === 'downloaded' ? REQUEST_STATUS_LABELS.downloaded :
                   requestStatus === 'acquiring' ? REQUEST_STATUS_LABELS.acquiring :
                   requestStatus === 'rejected' ? REQUEST_STATUS_LABELS.rejected :
                   requestStatus}
                </span>
              </div>
            )}
            
            {/* Availability Badge */}
            {availabilityState === 'full' && (
              <div className="flex items-center space-x-1 px-2 py-0.5 rounded shadow-lg bg-green-900/50 border border-green-600 text-green-300">
                <Check className="h-2.5 w-2.5" />
                <span className="text-xs font-medium">On Plex</span>
              </div>
            )}
            {availabilityState === 'partial' && (
              <div className="flex items-center space-x-1 px-2 py-0.5 rounded shadow-lg bg-yellow-900/50 border border-yellow-600 text-yellow-300">
                <span className="text-xs font-medium">◐ Partial</span>
              </div>
            )}
            {availabilityState === 'loading' && (
              <div className="flex items-center space-x-1 px-2 py-0.5 rounded shadow-lg bg-gray-900/50 border border-gray-600 text-gray-300">
                <span className="text-xs font-medium">⋯ Checking</span>
              </div>
            )}
          </div>

          {/* Hover Overlay */}
          <div className="absolute inset-0 bg-black/60 opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200"></div>
        </div>
      </div>

      {/* Season Info */}
      <div className="pt-2 space-y-1 cursor-pointer">
        {/* Season Name */}
        <div className="flex items-center justify-between">
          <h3 className="text-white font-bold text-sm leading-tight tracking-wide truncate" title={season.season_number === 0 ? 'Specials' : season.name}>
            {season.season_number === 0 ? 'Specials' : season.name}
          </h3>
        </div>
        
        {/* Episode Count and Year */}
        <div className="flex items-center space-x-2 text-xs text-gray-400">
          <span>{season.episode_count} episode{season.episode_count !== 1 ? 's' : ''}</span>
          {season.air_date && (
            <>
              <span>•</span>
              <span>{new Date(season.air_date).getFullYear()}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export const SeasonCards: React.FC<SeasonCardsProps> = ({
  tvShowId,
  tvShowName,
  seasons,
  seasonAvailability = {},
  onNavigate
}) => {
  const { navigateToSeason } = useDetailsNavigation();

  const handleSeasonClick = (seasonNumber: number) => {
    const path = `/tv/${tvShowId}/season/${seasonNumber}`;
    const state = { tvShowName, seasonNumber };

    if (onNavigate) {
      // Use custom navigation handler if provided
      onNavigate(path, state);
    } else {
      // Use viewport-aware navigation (drawer on mobile, full-page on desktop)
      const season = seasons.find(s => s.season_number === seasonNumber);
      navigateToSeason({
        tvShowId,
        seasonNumber,
        season
      });
    }
  };

  // Sort seasons by season number, with specials (season 0) at the end
  const sortedSeasons = [...seasons].sort((a, b) => {
    if (a.season_number === 0) return 1;
    if (b.season_number === 0) return -1;
    return a.season_number - b.season_number;
  });

  return (
    <div className="space-y-6 pr-4 sm:pr-6 lg:pr-8">
      <div className="flex items-center space-x-3 mb-6">
        <div className="flex items-center space-x-2">
          <Drama className="h-6 w-6 text-plex-orange" />
          <h2 className="text-2xl font-bold text-white">Seasons</h2>
          <span className="bg-plex-orange/20 text-plex-orange px-2 py-1 rounded text-sm font-medium">
            {seasons.length}
          </span>
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
        {sortedSeasons.map((season) => {
          const availabilityState = seasonAvailability[season.season_number] || 'loading';
          
          return (
            <SeasonCard
              key={season.season_number}
              season={season}
              tvShowId={tvShowId}
              availabilityState={availabilityState}
              onSeasonClick={handleSeasonClick}
            />
          );
        })}
      </div>
    </div>
  );
};