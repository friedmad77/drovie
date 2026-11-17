import React, { useState } from 'react';
import { TMDBIcon, Drama, Check, Download, X, Play } from '../../../shared/components/ui/icons';
import { RottenTomatoesIcon } from '../../../shared/components/ui/RottenTomatoesIcon';
import { TVShow } from '../../../shared/types';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { PlexAvailabilityBadge, EarmarkWanted } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { useShowReadySources } from '../contexts/DownloadingEpisodesContext';
import { WatchedIndicator } from '../../../shared/components/ui/WatchedIndicator';
import { CardThumbs } from '../../personalization/components/CardThumbs';
import { useCardTasteActions } from '../../personalization/hooks/useCardTasteActions';
import { useCachedTVShowEnrichment } from '../../../features/tv-shows/hooks/useCachedTVShowEnrichment';
import { useTVShowWatchStatus } from '../../../features/tv-shows/hooks/useTVShowWatchStatus';
import { useAuth } from '../../authentication/AuthContext';
import { useTVShowRequests } from '../../../shared/contexts/TVShowRequestContext';
import { isShowCurrentlyAiring, getShowAvailabilityStatus } from '../../../shared/utils/seasonUtils';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { REQUEST_STATUS_LABELS } from '../../../shared/utils/requestStatusLabels';

interface TVShowCardProps {
  tvShow: TVShow;
  onClick?: () => void;
  listPosition?: number;
  /**
   * When true, render the TV show status badge (Airing/Returning/Ended)
   * on the poster image (bottom-right) instead of in the details row.
   * Intended for use in the Search Drawer.
   */
  showStatusBadgeOnPoster?: boolean;
  /**
   * When true, hides the hover-only card actions menu overlay.
   * Intended for compact contexts like the Search Drawer.
   */
  hideCardActionsMenu?: boolean;
  /**
   * When true, hides the season/episode count display.
   */
  hideSeasonEpisodeCount?: boolean;
  /** Whether to show play button overlay on hover (desktop only) */
  showPlayButton?: boolean;
  /** Callback when play button is clicked */
  onPlayClick?: (tvShow: TVShow) => void;
}

export const TVShowCard: React.FC<TVShowCardProps> = ({
  tvShow,
  onClick,
  listPosition,
  showStatusBadgeOnPoster = false,
  hideCardActionsMenu = false,
  hideSeasonEpisodeCount = false,
  showPlayButton = false,
  onPlayClick
}) => {
  const [isPlayButtonHovered, setIsPlayButtonHovered] = useState(false);
  // Use hooks first (React rules of hooks - must be called in same order)
  const { enrichedTVShow, elementRef } = useCachedTVShowEnrichment(tvShow);
  const { user } = useAuth();
  const { getTVShowRequestStatus } = useTVShowRequests();
  const getShowReadySources = useShowReadySources();
  const watchStatus = useTVShowWatchStatus(enrichedTVShow);
  const tasteActions = useCardTasteActions(enrichedTVShow?.id, 'tv');

  // Early return if no tvShow data (after hooks)
  if (!tvShow) {
    console.error('TVShowCard: No tvShow prop provided');
    return (
      <div className="group flex flex-col">
        <div className="relative overflow-hidden rounded-lg border border-red-500 shadow-lg bg-red-900/20">
          <div className="aspect-[2/3] relative overflow-hidden flex items-center justify-center">
            <div className="text-center text-red-400">
              <Drama className="h-16 w-16 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">No Data</p>
            </div>
          </div>
        </div>
      </div>
    );
  }
  
  // Debug logging for Dark Winds specifically
  if (tvShow?.name === 'Dark Winds') {
    console.log('TVShowCard DEBUG for Dark Winds:', {
      userAuthenticated: !!user,
      userHasPlexToken: !!user?.hasPlexToken,
      username: user?.username,
      enrichedTVShowAvailable: !!enrichedTVShow,
      watchStatus
    });
  }
  
  const formatDate = (dateString?: string) => {
    if (!dateString) return 'Unknown';
    const year = new Date(dateString).getFullYear();
    return isNaN(year) ? 'Unknown' : year;
  };


  // Validate TV show data
  if (!enrichedTVShow || !enrichedTVShow.id || typeof enrichedTVShow.id !== 'number' || enrichedTVShow.id <= 0) {
    console.error('TVShowCard received invalid TV show data:', enrichedTVShow);
    return (
      <div className="group flex flex-col">
        <div className="relative overflow-hidden rounded-lg border border-red-500 shadow-lg bg-red-900/20">
          <div className="aspect-[2/3] relative overflow-hidden flex items-center justify-center">
            <div className="text-center text-red-400">
              <Drama className="h-16 w-16 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">Invalid TV Show</p>
              <p className="text-xs">Data Error</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Calculate show availability status (safe after validation)
  const showAvailability = getShowAvailabilityStatus(enrichedTVShow);

  // Get TV show request status
  const requestStatus = getTVShowRequestStatus(tvShow.id);

  const statusBadge = (() => {
    if (isShowCurrentlyAiring(enrichedTVShow)) {
      return (
        <span className="px-1.5 py-0.5 rounded border border-blue-600/50 bg-blue-900/20 text-blue-300">
          Airing
        </span>
      );
    }
    if (enrichedTVShow.status === 'Returning Series') {
      return (
        <span className="px-1.5 py-0.5 rounded border border-cyan-600/50 bg-cyan-900/20 text-cyan-300">
          Returning
        </span>
      );
    }
    if (enrichedTVShow.status === 'Ended') {
      return (
        <span className="px-1.5 py-0.5 rounded border border-gray-600/50 bg-gray-900/20 text-gray-300">
          Ended
        </span>
      );
    }
    return null;
  })();

  return (
    <div className="group flex flex-col" ref={elementRef}>
      {/* Poster image as main card container */}
      <div 
        className="card-hover-effect"
        onClick={onClick}
      >
        <div className="aspect-[2/3] relative overflow-hidden">
          <FadeInPoster
            posterPath={enrichedTVShow.poster_path}
            alt={enrichedTVShow.name}
            className="w-full h-full object-contain"
            skeletonWhileMissing={true}
            missingPosterFallbackDelayMs={1500}
          />

          {/* Play button overlay for Plex-available TV shows (desktop only, on hover) */}
          {showPlayButton && enrichedTVShow.isAvailableOnPlex && enrichedTVShow.plexRatingKey && (
            <div className="hidden lg:flex absolute inset-0 items-center justify-center z-[6] opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-black/40 pointer-events-none">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayClick?.(enrichedTVShow);
                }}
                onMouseEnter={() => setIsPlayButtonHovered(true)}
                onMouseLeave={() => setIsPlayButtonHovered(false)}
                className={`pointer-events-auto rounded-full p-3 transition-all duration-200 ${
                  isPlayButtonHovered
                    ? 'bg-plex-orange'
                    : 'bg-transparent ring-2 ring-inset ring-white'
                }`}
                aria-label={`Play ${enrichedTVShow.name}`}
              >
                <Play
                  className={`h-6 w-6 ml-0.5 transition-colors duration-200 ${
                    isPlayButtonHovered ? 'text-black' : 'text-white'
                  }`}
                  fill="currentColor"
                />
              </button>
            </div>
          )}

          {/* Unwatched-episode count (top left). Fully watched shows no badge:
              the grey earmark already says it (PLX-353). */}
          {!watchStatus.isFullyWatched && (
            <WatchedIndicator
              hasWatchedEpisodes={watchStatus.hasWatchedEpisodes}
              unwatchedEpisodeCount={watchStatus.unwatchedEpisodeCount}
              className="absolute top-2 left-2 z-30"
              size="medium"
            />
          )}

          {/* List position number (bottom left) */}
          {listPosition && (
            <div className="absolute bottom-2 left-2 bg-black/40 text-white/50 text-xs px-2 py-1 rounded z-25">
              #{listPosition}
            </div>
          )}

          {/* TV show status badge (bottom right) - used by Search Drawer */}
          {showStatusBadgeOnPoster && statusBadge && (
            <div className="absolute bottom-2 right-2 z-25">
              {statusBadge}
            </div>
          )}

          {/* On Plex earmark badge */}
          <PlexAvailabilityBadge
            variant="earmark"
            isWatched={!!watchStatus.isFullyWatched}
            availability={showAvailability}
            isAvailableOnPlex={!!enrichedTVShow.isAvailableOnPlex}
            isManualOverride={!!enrichedTVShow.isManualOverride}
          />

          {/* Wanted earmark badge */}
          {requestStatus === 'wanted' && !enrichedTVShow.isAvailableOnPlex && (
            <EarmarkWanted
              torrentCount={getShowReadySources(tvShow.id)?.count}
              healthScore={getShowReadySources(tvShow.id)?.healthScore}
            />
          )}

          {/* Top right badges container - horizontal layout */}
          <div className="absolute top-2 right-2 z-[5] flex flex-row items-center gap-2">

            {/* Request status badge (non-wanted statuses) */}
            {requestStatus && requestStatus !== 'available' && requestStatus !== 'wanted' && !enrichedTVShow.isAvailableOnPlex && (
              <div className={`flex items-center space-x-1 px-2 py-0.5 rounded shadow-lg ${
                requestStatus === 'downloaded' ? 'bg-blue-900/50 border border-blue-600 text-blue-300' :
                requestStatus === 'acquiring' ? 'bg-blue-900/50 border border-blue-600 text-blue-300' :
                'bg-red-900/50 border border-red-600 text-red-300'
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

          </div>

          {/* Bottom right - thumbs cluster (CardThumbs owns its reveal logic) */}
          {!hideCardActionsMenu && (
            <div className="absolute bottom-2 right-2 z-[5]">
              <CardThumbs {...tasteActions} />
            </div>
          )}

        </div>
      </div>

      {/* TV Show details outside the card */}
      <div className="pt-2 space-y-1 cursor-pointer" onClick={onClick}>
        {/* TV Show Name */}
        <h3 className="text-white font-bold text-sm leading-tight tracking-wide truncate" title={enrichedTVShow.name}>
          {enrichedTVShow.name}
        </h3>
        
        {/* Number of seasons/episodes, ratings, and optional TV show status badge */}
        <div className="flex items-center space-x-2 text-xs">
          {/* Season/Episode count display */}
          {!hideSeasonEpisodeCount && enrichedTVShow.seasons && enrichedTVShow.seasons.length > 0 && (
            <>
              <span className="text-gray-400">
                {enrichedTVShow.seasons.length > 1 ? (
                  `${enrichedTVShow.seasons.length} seasons`
                ) : (
                  enrichedTVShow.seasons[0]?.episode_count ?
                    `${enrichedTVShow.seasons[0].episode_count} episodes` :
                    '1 season'
                )}
              </span>
            </>
          )}
          
          {/* TMDB Rating */}
          {isValidTmdbRating(enrichedTVShow.vote_average) && (
            <div className="flex items-center space-x-1">
              <TMDBIcon className="h-6 w-6" />
              <span className="text-white">{formatTmdbRatingAsPercentage(enrichedTVShow.vote_average)}</span>
            </div>
          )}
          
          {/* Rotten Tomatoes Rating */}
          {enrichedTVShow.rotten_tomatoes?.critics_score !== undefined && (
            <div className="flex items-center space-x-1">
              <RottenTomatoesIcon score={enrichedTVShow.rotten_tomatoes.critics_score} className="w-3 h-3" />
              <span className={enrichedTVShow.rotten_tomatoes.critics_score >= 75 ? 'text-yellow-400' : enrichedTVShow.rotten_tomatoes.critics_score >= 60 ? 'text-green-400' : 'text-red-400'}>
                {enrichedTVShow.rotten_tomatoes.critics_score}%
              </span>
            </div>
          )}
        </div>
        
        {/* Year • Content Rating */}
        <div className="flex items-center space-x-2 text-xs text-gray-400">
          {enrichedTVShow.first_air_date && (
            <span>{formatDate(enrichedTVShow.first_air_date)}</span>
          )}
          {enrichedTVShow.first_air_date && enrichedTVShow.content_rating && (
            <span>•</span>
          )}
          {enrichedTVShow.content_rating && (
            <span>{enrichedTVShow.content_rating}</span>
          )}
        </div>
      </div>
    </div>
  );
};