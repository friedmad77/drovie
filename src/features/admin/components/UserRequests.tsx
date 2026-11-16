import React, { useState, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { ChevronRight, List, X, TMDBIcon, Clock, Download, Check, RefreshCw, Filter1, Filter2, Filter3, Filter4, Filter5, Filter6, Filter7, Filter8, Filter9Plus, PersonRaisedHand, CalendarClock, PlusOne } from '../../../shared/components/ui/icons';
import { RottenTomatoesIcon } from '../../../shared/components/ui/RottenTomatoesIcon';

import { CircularProgress } from '../../../shared/components/ui/CircularProgress';
import { DevelopmentBadge } from '../../../shared/components/ui/DevelopmentBadge';
import { Movie, MovieRequest, TVShow } from '../../../shared/types';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useTVShowRequests } from '../../../shared/contexts/TVShowRequestContext';
import { useAuth } from '../../authentication/AuthContext';
import { useUserRequests } from '../../user/hooks/useUserRequests';
import { useDownloadingMovies } from '../../../features/movies/contexts/DownloadingMoviesContext';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { useCachedEnrichment } from '../../../features/movies/hooks/useCachedEnrichment';
import { useCachedTVShowEnrichment } from '../../../features/tv-shows/hooks/useCachedTVShowEnrichment';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { useHorizontalScroll } from '../../../shared/hooks/useHorizontalScroll';
import { formatReleaseDateShort, getEpisodeCountdownText } from '../../../shared/utils/dateUtils';
import { useEpisodeRequests } from '../../../features/tv-shows/hooks/useEpisodeRequests';
import { useDownloadingEpisodes } from '../../../features/tv-shows/contexts/DownloadingEpisodesContext';
import { usePlexAvailabilityEvents } from '../../../shared/hooks/usePlexAvailabilityEvents';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';
import { CardActionsMenu } from '../../../shared/components/ui/CardActionsMenu';
import { EarmarkWanted } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { ConfirmationModal } from '../../../shared/components/modals/ConfirmationModal';
import { useUI } from '../../../shared/contexts/UIContext';
import { apiClient } from '../../../shared/utils/apiClient';
import { formatEpisodeLabel } from '../../../shared/utils/tvShowTransformers';
import { transferBadgeClasses, transferBadgeText } from '../../../shared/utils/transferBadge';
import { deriveCardProgress } from '../../../shared/utils/transferCardProgress';
import { getTransferStageCaption } from '../../../shared/utils/transferStageCaptions';
import { useFollows } from '../../../shared/contexts/FollowsContext';
import { TrackedShowCard } from './TrackedShowCard';
import { scheduleUnfollowWithUndo } from '../../../shared/components/follows/UndoToastHelpers';
import { REQUEST_STATUS_LABELS, requestStatusLabel } from '../../../shared/utils/requestStatusLabels';
import { ShelfRowSkeleton } from '../../../shared/components/ui/ShelfSkeleton';
import { EmptyState } from '../../../shared/components/ui/EmptyState';

interface UserRequestsProps {
  title?: string;
}

interface InteractiveScrollbarProps {
  scrollPosition: number;
  scrollbarWidth: number;
  onScroll: (position: number) => void;
}

const InteractiveScrollbar: React.FC<InteractiveScrollbarProps> = ({
  scrollPosition,
  scrollbarWidth,
  onScroll
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);

    if (trackRef.current) {
      const rect = trackRef.current.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const trackWidth = rect.width;
      const position = Math.max(0, Math.min(100, (clickX / trackWidth) * 100));
      onScroll(position);
    }
  }, [onScroll]);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isDragging || !trackRef.current) return;

    const rect = trackRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const trackWidth = rect.width;
    const position = Math.max(0, Math.min(100, (clickX / trackWidth) * 100));
    onScroll(position);
  }, [isDragging, onScroll]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Global mouse events for dragging
  React.useEffect(() => {
    if (isDragging) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      return () => {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [isDragging, handleMouseMove, handleMouseUp]);

  return (
    <div className="mt-2 mx-4">
      <div 
        ref={trackRef}
        className="h-1 bg-gray-900/30 rounded-full relative overflow-hidden cursor-pointer hover:bg-gray-800/40 transition-colors opacity-60 hover:opacity-80"
        onMouseDown={handleMouseDown}
      >
        <div 
          className={`h-full bg-gray-500/40 rounded-full absolute transition-all ease-out ${
            isDragging ? 'duration-0' : 'duration-150'
          } hover:bg-gray-400/60`}
          style={{ 
            width: `${scrollbarWidth}%`,
            left: `${scrollPosition * (100 - scrollbarWidth) / 100}%`
          }}
        />
      </div>
    </div>
  );
};

// Helper function to get the appropriate filter icon based on episode count
const getEpisodeCountIcon = (count: number) => {
  if (count === 1) return Filter1;
  if (count === 2) return Filter2;
  if (count === 3) return Filter3;
  if (count === 4) return Filter4;
  if (count === 5) return Filter5;
  if (count === 6) return Filter6;
  if (count === 7) return Filter7;
  if (count === 8) return Filter8;
  return Filter9Plus; // 9+ episodes
};

// Status badge helper functions for complex case that can't use shared MovieStatusBadge
const getStatusIcon = (status: string) => {
  switch (status) {
    case 'wanted':
      return <Clock className="h-3 w-3" />;
    case 'pending':
      return <Clock className="h-3 w-3" />;  // Treat pending as wanted
    case 'acquiring':
      return <Download className="h-3 w-3" />;
    case 'downloaded':
      return <Check className="h-3 w-3" />;
    case 'available':
      return <Check className="h-3 w-3" />;
    case 'rejected':
      return <X className="h-3 w-3" />;
    default:
      return <Clock className="h-3 w-3" />;
  }
};

const getStatusColor = (status: string) => {
  switch (status) {
    case 'wanted':
      return 'bg-yellow-900/50 text-yellow-300 border border-yellow-600';
    case 'pending':
      return 'bg-yellow-900/50 text-yellow-300 border border-yellow-600';  // Treat pending as wanted
    case 'acquiring':
      return 'bg-blue-900/50 text-blue-300 border border-blue-600';
    case 'downloaded':
      return 'bg-blue-900/50 text-blue-300 border border-blue-600';
    case 'available':
      return 'bg-green-900/50 text-green-300 border border-green-600';
    case 'rejected':
      return 'bg-red-900/50 text-red-300 border border-red-600';
    default:
      return 'bg-gray-900/50 text-gray-300 border border-gray-600';
  }
};

const getStatusText = (status: string) => requestStatusLabel(status);

// Component to display each user request with enrichment
interface UserRequestCardProps {
  request: MovieRequest;
  onMovieClick: (movie: Movie) => void;
  onCancelRequest: (request: MovieRequest, e: React.MouseEvent) => void;
  deletingRequests: Set<string>;
  formatDate: (date: Date | string) => string;
  isTracked?: boolean;
  onUntrack?: (tmdbId: number) => void;
}

const UserRequestCard: React.FC<UserRequestCardProps> = ({
  request,
  onMovieClick,
  onCancelRequest,
  deletingRequests,
  formatDate,
  isTracked = false,
  onUntrack,
}) => {
  const { enrichedMovie, elementRef, isEnriching } = useCachedEnrichment(request.movie);
  const { downloadingMovies } = useDownloadingMovies();

  // Fallback chain: enriched data → original request payload → skeleton/text.
  // Prevents blank titles or placeholder posters while enrichment is in flight.
  const displayTitle = enrichedMovie.title || request.movie?.title || '';
  const displayPoster = enrichedMovie.poster_path || request.movie?.poster_path || null;
  
  // Check if this movie is currently being downloaded
  const downloadingMovie = downloadingMovies.find(dm => dm.tmdbId === enrichedMovie.id);
  const isDownloading = !!downloadingMovie;
  const transferStatus = downloadingMovie?.putioTransfer.status;
  const isStalled = downloadingMovie?.putioTransfer.isStalled ?? false;
  // Admins see the same end-to-end truth as requesters: the ring and the
  // "Downloaded" badge follow whichever system is actually moving bytes, so
  // neither claims the file exists while the processor is still copying it to
  // the media share. See shared/utils/transferCardProgress.ts.
  const { displayProgress, indeterminate, isDownloaded: transferComplete, plexMissing } = deriveCardProgress({
    status: transferStatus,
    progress: downloadingMovie?.putioTransfer.progress,
    completionProgress: downloadingMovie?.putioTransfer.completionProgress,
    stage: downloadingMovie?.putioTransfer.stage,
    localProgress: downloadingMovie?.putioTransfer.localProgress,
    plexMissing: downloadingMovie?.putioTransfer.plexMissing,
  });
  const isDownloaded = isDownloading && transferComplete;
  // Explains a ring that restarts from 0 when the processor takes over. Null
  // for the put.io stages and for any transfer with no stage, which keeps the
  // pre-existing rendering byte-for-byte.
  const stageCaption = getTransferStageCaption(downloadingMovie?.putioTransfer.stage, {
    started: downloadingMovie?.putioTransfer.localProgress != null,
    plexMissing,
  });

  return (
    <div 
      ref={elementRef}
      key={request.id} 
      className="group cursor-pointer flex-shrink-0 w-36 sm:w-44"
      onClick={() => onMovieClick(enrichedMovie)}
    >
      {/* Poster image as main card container */}
      <div className="card-hover-effect">
          <FadeInPoster
            posterPath={displayPoster}
            alt={displayTitle || 'Movie'}
            className="w-full aspect-[2/3] object-contain"
            fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
            skeletonWhileMissing={isEnriching}
          />
          
          {/* Dark gradient for better overlay visibility */}
          <div className="card-gradient-overlay-strong"></div>

          {/* Download progress indicator */}
          {isDownloading && (
            <div
              data-testid="card-progress-ring"
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60"
            >
              <CircularProgress
                progress={displayProgress}
                indeterminate={indeterminate}
                complete={transferComplete}
                warning={plexMissing}
                status={transferStatus}
                isStalled={downloadingMovie?.putioTransfer.isStalled ?? false}
                size={70}
                strokeWidth={4}
                className="drop-shadow-lg"
              />
              {/* With no caption this column has a single centred child, so the
                  ring lands exactly where `items-center justify-center` put it. */}
              {stageCaption && (
                <span
                  data-testid="card-stage-caption"
                  className="px-2 text-center text-[10px] leading-tight text-gray-200 drop-shadow-lg"
                >
                  {stageCaption}
                </span>
              )}
            </div>
          )}

          {/* Wanted earmark badge */}
          {(() => {
            const displayStatus = isDownloaded ? 'downloaded' : request.status;
            if (displayStatus === 'wanted') {
              return <EarmarkWanted torrentCount={request.torrentAvailability?.count} healthScore={request.torrentAvailability?.healthScore} />;
            }
            return null;
          })()}

          {/* Tracking indicator (when card is in tracked mode) */}
          {isTracked && (
            <div
              className="absolute top-2 left-2 z-card-badge bg-plex-orange/90 text-white p-1 rounded"
              aria-label="Tracking"
            >
              <PlusOne className="w-4 h-4" />
            </div>
          )}

          {/* Status badge (non-wanted statuses) */}
          {(() => {
            const displayStatus = isDownloaded ? 'downloaded' : request.status;
            if (displayStatus === 'wanted') return null;
            const showStalled = isDownloading && isStalled && !isDownloaded;
            return (
              <div className="absolute top-2 right-2 z-10 flex flex-row items-center gap-2">
                <div className={`flex items-center px-2 py-1 rounded text-xs font-medium ${
                  showStalled ? 'bg-amber-900/50 text-amber-300 border border-amber-600' : getStatusColor(displayStatus)
                }`}>
                  {getStatusIcon(displayStatus)}
                  <span className="ml-1">{showStalled ? 'Stalled' : getStatusText(displayStatus)}</span>
                </div>
              </div>
            );
          })()}
          
          {/* Request info hover overlay */}
          <div className="absolute left-2 right-2 bottom-2 opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200">
            <div className="text-white text-xs space-y-1">
              {isTracked && request.requestedBy && (
                <div className="text-gray-200 font-medium">
                  Requested by {request.requestedBy}
                </div>
              )}
              <div className="text-gray-300">
                Requested {formatDate(request.requestedAt)}
              </div>
              {request.notes && (
                <div className="text-gray-400 text-xs truncate">
                  Note: {request.notes}
                </div>
              )}
            </div>
          </div>

          {/* Bottom right - Untrack (tracked mode) or Cancel (wanted) */}
          {isTracked ? (
            <div className="absolute bottom-2 right-2 z-20 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUntrack?.(request.movie.id);
                }}
                className="px-3 py-1 rounded bg-black/70 text-white text-xs font-medium hover:bg-black/85"
                aria-label={`Untrack ${request.movie.title}`}
              >
                Untrack
              </button>
            </div>
          ) : (
            request.status === 'wanted' && (
              <div className="absolute bottom-2 right-2 z-20 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                <CardActionsMenu
                  onCancelRequest={() => {
                    const syntheticEvent = { stopPropagation: () => {} } as React.MouseEvent;
                    onCancelRequest(request, syntheticEvent);
                  }}
                  canCancelRequest={true}
                  isLoading={deletingRequests.has(request.id)}
                />
              </div>
            )
          )}
          
      </div>
      
      {/* Movie details outside the card - no background or border */}
      <div className="pt-2 space-y-1">
        <h3 className="text-white font-medium text-sm truncate" title={displayTitle || undefined}>
          {displayTitle || (isEnriching ? (
            <span className="inline-block h-4 w-32 rounded bg-plex-gray/40 animate-pulse" aria-label="Loading title" />
          ) : 'Untitled movie')}
        </h3>
        <div className="flex items-center space-x-2 text-xs text-gray-400">
          {(enrichedMovie.release_date || request.movie.release_date) && (
            <span>{formatReleaseDateShort(enrichedMovie.release_date || request.movie.release_date)}</span>
          )}
          {(enrichedMovie.release_date || request.movie.release_date) && enrichedMovie.content_rating && <span>•</span>}
          {enrichedMovie.content_rating && (
            <span>{enrichedMovie.content_rating}</span>
          )}
        </div>
        {/* Ratings on separate line */}
        <div className="flex items-center space-x-2 text-xs">
          {isValidTmdbRating(enrichedMovie.vote_average) && (
            <div className="flex items-center space-x-1">
              <TMDBIcon className="h-6 w-6" />
              <span className="text-white">{formatTmdbRatingAsPercentage(enrichedMovie.vote_average)}</span>
            </div>
          )}
          {enrichedMovie.rotten_tomatoes?.critics_score !== undefined && (
            <div className="flex items-center space-x-1">
              <RottenTomatoesIcon score={enrichedMovie.rotten_tomatoes.critics_score} className="w-3 h-3" />
              <span className={enrichedMovie.rotten_tomatoes.critics_score >= 75 ? 'text-yellow-400' : enrichedMovie.rotten_tomatoes.critics_score >= 60 ? 'text-green-400' : 'text-red-400'}>
                {enrichedMovie.rotten_tomatoes.critics_score}%
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// Interface for individual episode request item
interface EpisodeRequestItem {
  id: string; // unique identifier for the episode card
  parentRequestId: string; // original TV show request ID
  tvShow: TVShow;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle?: string; // Episode title from API
  episodeAirDate?: string | null; // Episode air date from API
  status: string;
  requestedAt: Date;
  requestedBy: string;
  notes?: string;
  seasonPosterPath?: string; // Will be populated from enriched TV show data
  torrentAvailability?: {
    count: number;
    bestQuality: string | null;
    bestSeeders: number;
    healthScore: number; // 0-4 signal bars
    lastChecked: Date;
  };
}

// Interface for grouped episode requests for the same TV show
interface ConsolidatedEpisodeGroup {
  id: string; // unique identifier for the group (TV show ID)
  tvShow: TVShow;
  episodes: EpisodeRequestItem[];
  totalEpisodes: number;
  isExpanded: boolean;
  isAnimating?: boolean;
  type: 'consolidated-episodes';
}

// Component to display individual episode request cards
interface EpisodeRequestCardProps {
  episodeItem: EpisodeRequestItem;
  onTVShowClick: (tvShow: TVShow, seasonNumber: number) => void;
  onCancelRequest: (parentRequestId: string, seasonNumber: number, episodeNumber: number, e: React.MouseEvent) => void;
  onCancelDownload?: (episodeIds: string[], label: string) => void;
  deletingRequests: Set<string>;
  formatDate: (date: Date | string) => string;
}

const EpisodeRequestCard: React.FC<EpisodeRequestCardProps> = ({
  episodeItem,
  onTVShowClick,
  onCancelRequest,
  onCancelDownload,
  deletingRequests,
  formatDate
}) => {
  const { enrichedTVShow, elementRef, isEnriching: isEnrichingTVShow } = useCachedTVShowEnrichment(episodeItem.tvShow);
  const { downloadingEpisodes } = useDownloadingEpisodes();

  // Check if this episode is currently being downloaded
  const downloadingEpisode = downloadingEpisodes.find(de =>
    de.tmdbId === episodeItem.tvShow.id &&
    de.seasonNumber === episodeItem.seasonNumber &&
    de.episodeNumber === episodeItem.episodeNumber
  );
  const isDownloading = !!downloadingEpisode;
  const transferStatus = downloadingEpisode?.putioTransfer.status;
  const isStalled = downloadingEpisode?.putioTransfer.isStalled ?? false;
  // Same end-to-end truth as the requester-facing cards — see the movie card
  // above and shared/utils/transferCardProgress.ts.
  const { displayProgress, indeterminate, isDownloaded: transferComplete, plexMissing } = deriveCardProgress({
    status: transferStatus,
    progress: downloadingEpisode?.putioTransfer.progress,
    completionProgress: downloadingEpisode?.putioTransfer.completionProgress,
    stage: downloadingEpisode?.putioTransfer.stage,
    localProgress: downloadingEpisode?.putioTransfer.localProgress,
    plexMissing: downloadingEpisode?.putioTransfer.plexMissing,
  });
  const isDownloaded = isDownloading && transferComplete;
  const episodeStageCaption = getTransferStageCaption(downloadingEpisode?.putioTransfer.stage, {
    started: downloadingEpisode?.putioTransfer.localProgress != null,
    plexMissing,
  });

  // Get season poster from enriched TV show data
  const seasonPoster = enrichedTVShow?.seasons?.find(s => s.season_number === episodeItem.seasonNumber)?.poster_path;
  // Fallback chain: season poster -> enriched poster -> original poster -> null
  const posterPath = seasonPoster || enrichedTVShow?.poster_path || episodeItem.tvShow?.poster_path || null;
  
  // Get episode details from the season data
  const season = enrichedTVShow?.seasons?.find(s => s.season_number === episodeItem.seasonNumber);
  const episode = season?.episodes?.find(ep => ep.episode_number === episodeItem.episodeNumber);

  // Use air date from request object (preferred) or fall back to enriched data
  const airDate = episodeItem.episodeAirDate || episode?.air_date || null;

  // Check if the episode is available on Plex and update status accordingly
  // If episode is found to be available, show "available" status instead of "wanted"
  const episodeIsAvailable = episode?.isAvailableOnPlex || false;
  const actualStatus = episodeIsAvailable ? 'available' : episodeItem.status;
  
  // Format episode air date
  const formatEpisodeDate = (dateString?: string) => {
    if (!dateString) return null;
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return null;
      return date.toLocaleDateString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: '2-digit'
      });
    } catch {
      return null;
    }
  };

  // Helper function to check if episode is upcoming (not yet aired)
  const isEpisodeUpcoming = (airDate: string | null): boolean => {
    if (!airDate) return false;
    const today = new Date();
    const episodeDate = new Date(airDate);
    return episodeDate > today;
  };

  return (
    <div
      ref={elementRef}
      className="cursor-pointer flex-shrink-0 w-36 sm:w-44"
      onClick={(e) => {
        e.stopPropagation();
        if (enrichedTVShow) {
          onTVShowClick(enrichedTVShow, episodeItem.seasonNumber);
        }
      }}
    >
      {/* Poster image as main card container */}
      <div className="card-hover-effect group">
          <FadeInPoster
            posterPath={posterPath}
            alt={`${enrichedTVShow?.name || 'TV Show'} Season ${episodeItem.seasonNumber}`}
            className="w-full aspect-[2/3] object-contain"
            fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
          />
          
          {/* Dark gradient for better overlay visibility */}
          <div className="card-gradient-overlay-strong"></div>

          {/* Download progress indicator */}
          {isDownloading && !isDownloaded && episodeItem.status === 'acquiring' && (
            <div
              data-testid="card-progress-ring"
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60"
            >
              <CircularProgress
                progress={displayProgress}
                indeterminate={indeterminate}
                complete={transferComplete}
                warning={plexMissing}
                status={transferStatus}
                isStalled={downloadingEpisode?.putioTransfer.isStalled ?? false}
                size={70}
                strokeWidth={4}
                className="drop-shadow-lg"
              />
              {episodeStageCaption && (
                <span
                  data-testid="card-stage-caption"
                  className="px-2 text-center text-[10px] leading-tight text-gray-200 drop-shadow-lg"
                >
                  {episodeStageCaption}
                </span>
              )}
            </div>
          )}

          {/* Wanted earmark badge (for wanted/pending, not downloading/available) */}
          {!isDownloading && !isDownloaded && !episodeIsAvailable && (actualStatus === 'wanted' || actualStatus === 'pending') && (
            <EarmarkWanted torrentCount={episodeItem.torrentAvailability?.count} healthScore={episodeItem.torrentAvailability?.healthScore} />
          )}

          {/* Status badge (non-wanted statuses) */}
          {(isDownloading || isDownloaded || episodeIsAvailable || (actualStatus !== 'wanted' && actualStatus !== 'pending')) && (
            <div className="absolute top-2 right-2 z-10">
              <div className={`flex items-center px-2 py-1 rounded text-xs font-medium ${
                episodeIsAvailable || actualStatus === 'available'
                  ? 'bg-green-900/50 text-green-300 border border-green-600'
                  : isDownloaded || isDownloading
                  ? transferBadgeClasses({ isDownloaded, isStalled, plexMissing })
                  : getStatusColor(actualStatus)
              }`}>
                {episodeIsAvailable || actualStatus === 'available'
                  ? getStatusIcon('available')
                  : isDownloading
                    ? <Download className="h-3 w-3" />
                    : getStatusIcon(actualStatus)}
                <span className="ml-1">
                  {episodeIsAvailable || actualStatus === 'available'
                    ? REQUEST_STATUS_LABELS.available
                    : isDownloaded || isDownloading
                      ? transferBadgeText({ isDownloaded, isStalled, plexMissing })
                      : getStatusText(actualStatus)}
                </span>
              </div>
            </div>
          )}

          {/* Episode identifier badge */}
          <div className="absolute bottom-2 left-2 z-5">
            <div className="bg-black/80 text-white px-1.5 py-0.5 rounded text-xs font-bold">
              S{episodeItem.seasonNumber}E{episodeItem.episodeNumber.toString().padStart(2, '0')}
            </div>
          </div>
          
          {/* Request info hover overlay */}
          <div className="absolute left-2 right-2 bottom-2 opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200">
            <div className="text-white text-xs space-y-1">
              <div className="text-gray-300">
                Requested {formatDate(episodeItem.requestedAt)}
              </div>
              {episodeItem.notes && (
                <div className="text-gray-400 text-xs truncate">
                  Note: {episodeItem.notes}
                </div>
              )}
            </div>
          </div>

          {/* Bottom right - Card actions menu */}
          {(actualStatus === 'wanted' || actualStatus === 'pending' || actualStatus === 'acquiring') && !episodeIsAvailable && (
            <div className="absolute bottom-2 right-2 z-20 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
              <CardActionsMenu
                onCancelRequest={() => {
                  const syntheticEvent = { stopPropagation: () => {} } as React.MouseEvent;
                  onCancelRequest(episodeItem.parentRequestId, episodeItem.seasonNumber, episodeItem.episodeNumber, syntheticEvent);
                }}
                canCancelRequest={actualStatus === 'wanted' || actualStatus === 'pending'}
                onCancelDownload={actualStatus === 'acquiring' && onCancelDownload ? () => {
                  onCancelDownload(
                    [episodeItem.id],
                    formatEpisodeLabel(episodeItem.seasonNumber, episodeItem.episodeNumber)
                  );
                } : undefined}
                canCancelDownload={actualStatus === 'acquiring'}
                isLoading={deletingRequests.has(episodeItem.parentRequestId)}
              />
            </div>
          )}
          
      </div>
      
      {/* TV Show details outside the card */}
      <div className="pt-2 space-y-1">
        {/* Line 1: Show name */}
        {(() => {
          const showName = enrichedTVShow?.name || episodeItem.tvShow?.name || '';
          return (
            <h3 className="text-white font-medium text-sm truncate" title={showName || undefined}>
              {showName || (isEnrichingTVShow ? (
                <span className="inline-block h-4 w-32 rounded bg-plex-gray/40 animate-pulse" aria-label="Loading title" />
              ) : 'TV show')}
            </h3>
          );
        })()}

        {/* Line 2: Episode name */}
        <div className="text-gray-300 text-xs truncate" title={episode?.name || episodeItem.episodeTitle || `Episode ${episodeItem.episodeNumber}`}>
          {episode?.name || episodeItem.episodeTitle || `Episode ${episodeItem.episodeNumber}`}
        </div>

        {/* Line 3: Episode air date (countdown) */}
        {airDate && (
          <div className="text-gray-400 text-xs">
            {(() => {
              const airDateText = isEpisodeUpcoming(airDate) && getEpisodeCountdownText(airDate)
                ? getEpisodeCountdownText(airDate)
                : formatEpisodeDate(airDate);
              if (airDateText && String(airDateText).trim() && String(airDateText) !== '0') {
                const showIcon = String(airDateText).startsWith('Airs in');
                return (
                  <span className="flex items-center gap-1">
                    {showIcon && (
                      <CalendarClock className="h-[1em] w-[1em] text-gray-400" />
                    )}
                    {airDateText}
                  </span>
                );
              }
              return '';
            })()}
          </div>
        )}
      </div>
    </div>
  );
};

// Component to display consolidated episode group with expand/collapse functionality
interface ConsolidatedEpisodeCardProps {
  group: ConsolidatedEpisodeGroup;
  onToggleExpansion: (groupId: string) => void;
  onTVShowClick: (tvShow: TVShow, seasonNumber: number) => void;
  onCancelRequest: (parentRequestId: string, seasonNumber: number, episodeNumber: number, e: React.MouseEvent) => void;
  onCancelDownload?: (episodeIds: string[], label: string) => void;
  deletingRequests: Set<string>;
  formatDate: (date: Date | string) => string;
}

const ConsolidatedEpisodeCard: React.FC<ConsolidatedEpisodeCardProps> = ({
  group,
  onToggleExpansion,
  onTVShowClick,
  onCancelRequest,
  onCancelDownload,
  deletingRequests,
  formatDate
}) => {
  const { enrichedTVShow, elementRef } = useCachedTVShowEnrichment(group.tvShow);
  const { downloadingEpisodes } = useDownloadingEpisodes();
  const expandedRef = React.useRef<HTMLDivElement>(null);

  // Handle clicks outside to collapse
  React.useEffect(() => {
    if (!group.isExpanded) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;

      // Don't collapse if clicking on another collapsed group card
      const isClickingAnotherGroup = target.closest('[data-collapsed-group="true"]');

      if (expandedRef.current && !expandedRef.current.contains(target) && !isClickingAnotherGroup) {
        onToggleExpansion(group.id);
      }
    };

    // Add listener on next tick to avoid immediate collapse
    const timeoutId = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 0);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [group.isExpanded, group.id, onToggleExpansion]);

  // Handle clicks for expanding/collapsing
  const handleContainerClick = useCallback(() => {
    // Collapse when clicking anywhere in the container
    onToggleExpansion(group.id);
  }, [group.id, onToggleExpansion]);

  // Use show poster as default, fallback to first episode's season poster if available
  const posterPath = enrichedTVShow?.poster_path || group.tvShow?.poster_path || null;

  // Get summary information about the episodes
  const wantedCount = group.episodes.filter(ep => ep.status === 'wanted' || ep.status === 'pending').length;
  const availableCount = group.episodes.filter(ep => ep.status === 'available').length;
  const acquiringCount = group.episodes.filter(ep => ep.status === 'acquiring').length;

  // Get overall status for the group (prioritize wanted > acquiring > available)
  const overallStatus = wantedCount > 0 ? 'wanted' : acquiringCount > 0 ? 'acquiring' : 'available';

  // Aggregate torrent availability for the group
  const aggregatedTorrentInfo = React.useMemo(() => {
    const episodesWithTorrents = group.episodes.filter(ep => ep.torrentAvailability && ep.torrentAvailability.count > 0);

    if (episodesWithTorrents.length === 0) {
      return {
        totalTorrents: 0,
        averageHealth: 0,
        hasAnyTorrents: false
      };
    }

    const totalTorrents = episodesWithTorrents.reduce((sum, ep) => sum + (ep.torrentAvailability?.count || 0), 0);
    const averageHealth = Math.round(
      episodesWithTorrents.reduce((sum, ep) => sum + (ep.torrentAvailability?.healthScore || 0), 0) / episodesWithTorrents.length
    );

    return {
      totalTorrents,
      averageHealth,
      hasAnyTorrents: true,
      episodesWithTorrents: episodesWithTorrents.length,
      totalEpisodes: group.episodes.length
    };
  }, [group.episodes]);

  // Get earliest request date
  const earliestRequestDate = group.episodes.reduce((earliest, ep) => {
    const epDate = new Date(ep.requestedAt);
    return epDate < earliest ? epDate : earliest;
  }, new Date(group.episodes[0]?.requestedAt || new Date()));

  // Calculate aggregate download progress for episodes in this group
  const aggregatedProgress = React.useMemo(() => {
    const downloadingInGroup = group.episodes
      .map(ep =>
        downloadingEpisodes.find(de =>
          de.tmdbId === group.tvShow.id &&
          de.seasonNumber === ep.seasonNumber &&
          de.episodeNumber === ep.episodeNumber
        )
      )
      .filter((de): de is NonNullable<typeof de> => de !== undefined);

    if (downloadingInGroup.length === 0) {
      return {
        isDownloading: false,
        averageProgress: 0,
        downloadingCount: 0,
        isAllStalled: false,
        indeterminate: false,
        allComplete: false,
        plexMissing: false
      };
    }

    // Average the same per-episode value each episode card would draw, so the
    // group ring cannot disagree with the cards inside it once expanded.
    const perEpisode = downloadingInGroup.map(de => deriveCardProgress({
      status: de.putioTransfer.status,
      progress: de.putioTransfer.progress,
      completionProgress: de.putioTransfer.completionProgress,
      stage: de.putioTransfer.stage,
      localProgress: de.putioTransfer.localProgress,
      plexMissing: de.putioTransfer.plexMissing,
    }));
    // Episodes in an unmeasured stage (the cron window, or the copy to the
    // media share) contribute no number. Averaging only the rest does not
    // rescue the reading, it biases it in whichever direction the unmeasured
    // episodes happened to fall: one episode at plex_scan beside one still
    // copying would average to a confident "100%" for a group that has not
    // landed. A group containing anything unmeasured is therefore itself
    // unmeasured, and spins instead of printing a number.
    const measured = perEpisode.filter(p => !p.indeterminate);
    const averageProgress = measured.length > 0
      ? measured.reduce((sum, p) => sum + p.displayProgress, 0) / measured.length
      : 0;
    // Show stalled state only when every currently-downloading episode in the
    // group is stalled — otherwise the average is still advancing.
    const isAllStalled = downloadingInGroup.every(de => de.putioTransfer.isStalled);
    return {
      isDownloading: true,
      averageProgress,
      downloadingCount: downloadingInGroup.length,
      isAllStalled,
      indeterminate: measured.length < perEpisode.length,
      // The group is done only when every episode in it is done: an average of
      // 100 across a partially-complete group must not draw a checkmark.
      allComplete: perEpisode.every(p => p.isDownloaded),
      // Same "any" semantics as `indeterminate`: one episode Plex never picked
      // up is enough for the group to warn rather than look healthy.
      plexMissing: perEpisode.some(p => p.plexMissing)
    };
  }, [group.episodes, group.tvShow.id, downloadingEpisodes]);

  if (group.isExpanded) {
    // Expanded view: show container with individual episode cards
    return (
      <div ref={elementRef} className="flex-shrink-0">
        {/* Container for expanded episodes */}
        <div
          ref={expandedRef}
          className="border-2 border-plex-orange/40 rounded-lg p-2 bg-white/10 backdrop-blur-xl backdrop-saturate-200 shadow-2xl shadow-black/60 ring-1 ring-white/20 transform transition-all duration-300 ease-out animate-in fade-in-0 slide-in-from-top-2 cursor-pointer"
          onClick={handleContainerClick}
        >
          {/* Individual episode cards in a horizontal scroll */}
          <div className="flex gap-3 overflow-x-auto scrollbar-hide py-2 px-1">
            {group.episodes.map((episode) => (
              <EpisodeRequestCard
                key={episode.id}
                episodeItem={episode}
                onTVShowClick={onTVShowClick}
                onCancelRequest={onCancelRequest}
                deletingRequests={deletingRequests}
                formatDate={formatDate}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Collapsed view: single consolidated card with stacked effect
  return (
    <div
      ref={elementRef}
      className="group cursor-pointer flex-shrink-0 w-36 sm:w-44"
      data-collapsed-group="true"
      onClick={() => onToggleExpansion(group.id)}
    >
      {/* Stacked card effect - background layers */}
      <div className="relative">
        {/* Third layer (furthest back) - expands more on hover */}
        <div className="absolute top-2 left-2 right-[-4px] bottom-[-4px] rounded-lg border-2 border-plex-orange/20 bg-plex-dark/60 -z-10 transition-all duration-300 lg:group-hover:top-4 lg:group-hover:left-4 lg:group-hover:right-[-8px] lg:group-hover:bottom-[-8px] lg:group-hover:border-plex-orange/30"></div>
        {/* Second layer (middle) - expands slightly on hover */}
        <div className="absolute top-1 left-1 right-[-2px] bottom-[-2px] rounded-lg border-2 border-plex-orange/30 bg-plex-dark/80 -z-5 transition-all duration-300 lg:group-hover:top-2 lg:group-hover:left-2 lg:group-hover:right-[-4px] lg:group-hover:bottom-[-4px] lg:group-hover:border-plex-orange/40"></div>

        {/* Main poster card (front layer) - lifts up slightly on hover */}
        <div className="relative overflow-hidden rounded-lg border-2 border-plex-orange/40 shadow-lg bg-plex-dark lg:hover:border-plex-orange transition-all duration-300 lg:group-hover:translate-y-[-1px] lg:group-hover:shadow-2xl">
          <FadeInPoster
            posterPath={posterPath}
            alt={enrichedTVShow?.name || group.tvShow.name}
            className="w-full aspect-[2/3] object-contain"
            fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
          />

          {/* Dark gradient for better overlay visibility */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200"></div>

          {/* Download progress indicator for collapsed group */}
          {aggregatedProgress.isDownloading && overallStatus === 'acquiring' && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60">
              <CircularProgress
                progress={aggregatedProgress.averageProgress}
                indeterminate={aggregatedProgress.indeterminate}
                complete={aggregatedProgress.allComplete}
                warning={aggregatedProgress.plexMissing}
                isStalled={aggregatedProgress.isAllStalled}
                size={70}
                strokeWidth={4}
                className="drop-shadow-lg"
              />
            </div>
          )}

          {/* Wanted earmark badge (for wanted status) */}
          {overallStatus === 'wanted' && (
            <EarmarkWanted torrentCount={aggregatedTorrentInfo.totalTorrents > 0 ? aggregatedTorrentInfo.totalTorrents : undefined} healthScore={aggregatedTorrentInfo.averageHealth} />
          )}

          {/* Status badge (non-wanted statuses) */}
          {overallStatus !== 'wanted' && (
            <div className="absolute top-2 right-2 z-10 flex flex-row items-center gap-2">
              <div className={`flex items-center px-2 py-1 rounded text-xs font-medium ${getStatusColor(overallStatus)} border-2 border-plex-orange/60`}>
                {getStatusIcon(overallStatus)}
                <span className="ml-1">{getStatusText(overallStatus)}</span>
              </div>
            </div>
          )}

          {/* Expand indicator - Filter icon showing stack depth */}
          <div className="absolute bottom-2 left-2 z-5">
            <div className="bg-black/80 text-white p-1.5 rounded">
              {React.createElement(getEpisodeCountIcon(group.totalEpisodes), {
                className: "h-5 w-5 transition-transform duration-500 group-hover:scale-110"
              })}
            </div>
          </div>

          {/* Bottom right - Card actions menu */}
          <div className="absolute bottom-2 right-2 z-20 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
            <CardActionsMenu
              onCancelRequest={(() => {
                // Check if there are any wanted/pending episodes that can be cancelled
                // Episodes with status 'available' are already on Plex and shouldn't be cancelled
                const cancelableEpisodes = group.episodes.filter(
                  ep => ep.status === 'wanted' || ep.status === 'pending'
                );

                if (cancelableEpisodes.length === 0) {
                  return undefined;
                }

                return () => {
                  // Cancel all cancelable episodes
                  cancelableEpisodes.forEach(ep => {
                    const syntheticEvent = { stopPropagation: () => {} } as React.MouseEvent;
                    onCancelRequest(ep.parentRequestId || ep.id, ep.seasonNumber, ep.episodeNumber, syntheticEvent);
                  });
                };
              })()}
              canCancelRequest={(() => {
                const cancelableEpisodes = group.episodes.filter(
                  ep => ep.status === 'wanted' || ep.status === 'pending'
                );
                return cancelableEpisodes.length > 0;
              })()}
              onCancelDownload={(() => {
                if (!onCancelDownload) return undefined;
                const acquiringEpisodes = group.episodes.filter(ep => ep.status === 'acquiring');
                if (acquiringEpisodes.length === 0) return undefined;
                return () => {
                  onCancelDownload(
                    acquiringEpisodes.map(ep => ep.id),
                    `${acquiringEpisodes.length} episode${acquiringEpisodes.length > 1 ? 's' : ''}`
                  );
                };
              })()}
              canCancelDownload={!!onCancelDownload && group.episodes.some(ep => ep.status === 'acquiring')}
              isLoading={group.episodes.some(ep => deletingRequests.has(ep.parentRequestId || ep.id))}
            />
          </div>

          {/* Request info hover overlay */}
          <div className="absolute left-2 right-2 bottom-12 opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200">
            <div className="text-white text-xs space-y-1">
              <div className="text-gray-300">
                First requested {formatDate(earliestRequestDate)}
              </div>
              {aggregatedProgress.isDownloading && (
                <div className="text-blue-300">
                  {aggregatedProgress.downloadingCount} downloading
                  {/* Nothing in the group is measured right now, so there is no
                      percentage to print — "(0%)" would be a made-up reading. */}
                  {!aggregatedProgress.indeterminate &&
                    ` (${Math.round(aggregatedProgress.averageProgress)}%)`}
                </div>
              )}
              {acquiringCount > 0 && !aggregatedProgress.isDownloading && (
                <div className="text-blue-300">
                  {acquiringCount} downloading
                </div>
              )}
              {availableCount > 0 && (
                <div className="text-green-300">
                  {availableCount} available
                </div>
              )}
              {aggregatedTorrentInfo.hasAnyTorrents && (
                <div className="text-gray-300">
                  {aggregatedTorrentInfo.episodesWithTorrents}/{group.totalEpisodes} episodes have torrents
                </div>
              )}
            </div>
          </div>

        </div>
      </div>

      {/* TV Show details outside the card */}
      <div className="pt-2 space-y-1">
        {/* Line 1: Show name */}
        <h3 className="text-white font-medium text-sm truncate" title={enrichedTVShow?.name || group.tvShow.name}>
          {enrichedTVShow?.name || group.tvShow.name}
        </h3>

        {/* Line 2: Earliest/next episode name */}
        {group.episodes && group.episodes.length > 0 && (() => {
          // Find the earliest airing episode
          const earliestEpisode = group.episodes.reduce((earliest, ep) => {
            if (!ep.episodeAirDate) return earliest;
            if (!earliest || !earliest.episodeAirDate) return ep;
            return new Date(ep.episodeAirDate) < new Date(earliest.episodeAirDate) ? ep : earliest;
          }, group.episodes[0]);

          return (
            <div className="text-gray-300 text-xs truncate" title={earliestEpisode.episodeTitle}>
              {earliestEpisode.episodeTitle}
            </div>
          );
        })()}

        {/* Line 3: Air date of earliest airing episode */}
        {group.episodes && group.episodes.length > 0 && (() => {
          // Find the earliest airing episode
          const earliestEpisode = group.episodes.reduce((earliest, ep) => {
            if (!ep.episodeAirDate) return earliest;
            if (!earliest || !earliest.episodeAirDate) return ep;
            return new Date(ep.episodeAirDate) < new Date(earliest.episodeAirDate) ? ep : earliest;
          }, group.episodes[0]);

          if (!earliestEpisode.episodeAirDate) return null;

          const countdown = getEpisodeCountdownText(earliestEpisode.episodeAirDate);
          const showIcon = countdown && countdown.startsWith('Airs in');
          return (
            <div className="text-gray-400 text-xs">
              {countdown ? (
                <span className="flex items-center gap-1">
                  {showIcon && (
                    <CalendarClock className="h-[1em] w-[1em] text-gray-400" />
                  )}
                  {countdown}
                </span>
              ) : (() => {
                const d = new Date(earliestEpisode.episodeAirDate);
                return d.toLocaleDateString('en-US', {
                  month: 'numeric',
                  day: 'numeric',
                  year: '2-digit'
                });
              })()}
            </div>
          );
        })()}
      </div>
    </div>
  );
};

export const UserRequests: React.FC<UserRequestsProps> = ({ title = 'Your Requests' }) => {
  const { deleteRequest, requests } = useRequests();
  const { removeEpisodeFromRequest, fetchTVShowRequests, requests: tvShowRequests } = useTVShowRequests();
  const { episodeRequests, hasLoaded: episodesLoaded, refetch: refetchEpisodeRequests } = useEpisodeRequests();
  const { user } = useAuth();
  const { activeRequests, hasLoaded: moviesLoaded, refetch: refetchUserRequests } = useUserRequests();
  const { navigateToMovie, navigateToTVShow, navigateToSeason } = useDetailsNavigation();
  const [deletingRequests, setDeletingRequests] = useState<Set<string>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [cancelDownloadModal, setCancelDownloadModal] = useState<{
    episodeIds: string[];
    label: string;
  } | null>(null);
  const [isCancelingDownload, setIsCancelingDownload] = useState(false);
  const { subscribe } = useServerEvents();
  const { toast } = useUI();
  const {
    trackedMovies,
    trackedShows,
    isLoading: trackedLoading,
    unfollow,
    refetchTracked,
    optimisticRemoveMovie,
    optimisticReinsertMovie,
    optimisticRemoveShow,
    optimisticReinsertShow,
    registerPendingUntrack,
  } = useFollows();

  // Shared Untrack-with-Undo handler. The card row paths (movie + show) only differ in
  // the contentType literal, which optimistic mutators to call, and how to access the title;
  // everything else (5s delay, error reinsertion, Undo toast wiring) is identical.
  const handleUntrack = useCallback(
    <T extends { id: string }>(opts: {
      contentType: 'movie' | 'show';
      tmdbId: number;
      title: string;
      optimisticRemove: () => { row: T; index: number } | null;
      optimisticReinsert: (row: T, index?: number) => void;
    }) => {
      const { contentType, tmdbId, title, optimisticRemove, optimisticReinsert } = opts;
      // Capture the row + its index before scheduling — reinsert in the same slot on
      // revert/error so the user's list position is preserved.
      const captured = optimisticRemove();
      if (!captured) return; // Row was already gone — nothing to commit/undo.
      const { row, index } = captured;
      const handle = scheduleUnfollowWithUndo({
        delayMs: 5000,
        commit: () => {
          // skipOptimisticAdjust: optimisticRemove* already decremented the id set + count,
          // so unfollow() must not double-decrement. On API error we reinsert ourselves.
          unfollow(contentType, tmdbId, { skipOptimisticAdjust: true }).catch(() => {
            toast.showToast(`Failed to untrack ${title}`, 'error');
            optimisticReinsert(row, index);
          });
        },
        revert: () => optimisticReinsert(row, index),
      });
      // Register so a re-follow during the undo window can cancel the deferred unfollow
      // (otherwise the follow gets clobbered by a delayed DELETE — see review #5).
      registerPendingUntrack(contentType, tmdbId, handle);
      toast.showToast(`Untracked ${title}`, 'success', 5000, {
        label: 'Undo',
        onClick: () => handle.undo(),
      });
    },
    [unfollow, toast, registerPendingUntrack]
  );

  // Get user's episode requests using the new endpoint (excluding archived, rejected, and available)
  // Note: 'available' status means the episode is already on Plex, so it's fulfilled (not active)
  const userEpisodeRequests = episodeRequests.filter(request =>
    user && request.requestedBy === user.username &&
    request.status !== 'rejected' &&
    request.status !== 'available' &&
    !request.archivedAt
  );

  // Convert EpisodeRequest to EpisodeRequestItem format
  const episodeItems = React.useMemo(() => {
    return userEpisodeRequests.map(request => {
      const episodeItem: EpisodeRequestItem = {
        id: request.id,
        parentRequestId: request.id, // Use same ID for both since we have individual requests now
        tvShow: request.tvshow,
        seasonNumber: request.seasonNumber,
        episodeNumber: request.episodeNumber,
        episodeTitle: request.episodeTitle,
        episodeAirDate: request.episodeAirDate,
        status: request.status,
        requestedAt: request.requestedAt,
        requestedBy: request.requestedBy,
        notes: request.notes,
        // Convert episode-specific torrent data to the expected format
        torrentAvailability: (request.torrent_count !== null && request.torrent_count !== undefined) ? {
          count: request.torrent_count,
          bestQuality: request.torrent_best_quality ?? null,
          bestSeeders: request.torrent_best_seeders || 0,
          healthScore: request.torrent_health_score || 0,
          lastChecked: request.torrent_last_checked || new Date()
        } : undefined
      };
      return episodeItem;
    });
  }, [userEpisodeRequests]);

  // Group episode items by TV show ID for consolidation
  const { consolidatedGroups, individualEpisodes } = React.useMemo(() => {
    // Group episodes by TV show ID
    const episodesByShow = episodeItems.reduce((acc, episode) => {
      const showId = episode.tvShow.id.toString();
      if (!acc[showId]) {
        acc[showId] = [];
      }
      acc[showId].push(episode);
      return acc;
    }, {} as Record<string, EpisodeRequestItem[]>);

    const groups: ConsolidatedEpisodeGroup[] = [];
    const individual: EpisodeRequestItem[] = [];

    Object.entries(episodesByShow).forEach(([showId, episodes]) => {
      if (episodes.length > 1) {
        // Multiple episodes from same show - create consolidated group
        groups.push({
          id: showId,
          tvShow: episodes[0].tvShow,
          episodes: episodes.sort((a, b) => {
            // Sort by season then episode number
            if (a.seasonNumber !== b.seasonNumber) {
              return a.seasonNumber - b.seasonNumber;
            }
            return a.episodeNumber - b.episodeNumber;
          }),
          totalEpisodes: episodes.length,
          isExpanded: expandedGroups.has(showId),
          type: 'consolidated-episodes'
        });
      } else {
        // Single episode - keep as individual
        individual.push(...episodes);
      }
    });

    return { consolidatedGroups: groups, individualEpisodes: individual };
  }, [episodeItems, expandedGroups]);
  
  // Filter out episode requests from activeRequests to prevent duplication with episodeItems
  // Since we now use individual episode requests, we only want movie requests here
  const movieOnlyRequests = activeRequests.filter(req => {
    // If this is an episode request (has parentRequestId), filter it out
    const isEpisodeRequest = req.id && typeof req.id === 'string' && req.id.includes('-s') && req.id.includes('e');
    if (isEpisodeRequest) {
      return false;
    }
    
    // Also filter out any requests that match TV show request IDs from our episode data
    return !userEpisodeRequests.some(episodeReq => episodeReq.id === req.id);
  });
  

  // Toggle handler for consolidated groups
  const handleToggleExpansion = useCallback((groupId: string) => {
    setExpandedGroups(prev => {
      const newSet = new Set(prev);
      if (newSet.has(groupId)) {
        // Collapse this group
        newSet.delete(groupId);
      } else {
        // Expand this group and collapse all others
        newSet.clear();
        newSet.add(groupId);
      }
      return newSet;
    });
  }, []);

  // Refresh handler for all requests
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      // Create a minimum duration promise for the animation (750ms for smooth visual feedback)
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));

      // Refresh all request types in parallel. Include tracked requests so the tracked
      // rows don't go stale after SSE / availability events (review #4).
      const refreshPromise = Promise.all([
        refetchUserRequests(),
        refetchEpisodeRequests(),
        fetchTVShowRequests(),
        refetchTracked(),
      ]);

      // Wait for both the refresh and minimum duration
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh user requests:', error);
    } finally {
      setIsRefreshing(false);
    }
  }, [refetchUserRequests, refetchEpisodeRequests, fetchTVShowRequests, refetchTracked]);

  // Listen for Plex availability changes and automatically refresh
  usePlexAvailabilityEvents((detail) => {
    if (detail.transitionedToAvailable > 0) {
      console.log(`[UserRequests] ${detail.transitionedToAvailable} items became available, refreshing...`);
      handleRefresh();
    }
  });

  // Listen for SSE request changes and automatically refresh
  React.useEffect(() => {
    const unsubscribe = subscribe('request:changed', () => {
      console.log('[UserRequests] Server event received, refreshing requests...');
      handleRefresh();
    });

    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]); // handleRefresh intentionally omitted to prevent re-subscriptions

  // Calculate total request count (should match the sticky header count)
  // Use activeRequests for movies + userEpisodeRequests for episodes to match RequestPage calculation
  const totalRequests = activeRequests.length + userEpisodeRequests.length;
  const { scrollPosition, scrollbarWidth, scrollContainerRef } = useHorizontalScroll(totalRequests, { restoreKey: 'user-requests' });

  const handleMovieClick = (movie: Movie) => {
    navigateToMovie({ movie, context: 'request' });
  };

  const handleTVShowClick = (tvShow: TVShow, seasonNumber?: number) => {
    if (seasonNumber && seasonNumber > 0) {
      // Navigate to specific season details page
      navigateToSeason({ tvShowId: tvShow.id, seasonNumber, tvShow });
    } else {
      // Navigate to main TV show page
      navigateToTVShow({ tvShow, context: 'request' });
    }
  };

  const handleCancelMovieRequest = async (request: MovieRequest, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingRequests(prev => new Set(prev).add(request.id));
    
    try {
      await deleteRequest(request.id);
    } catch (error) {
      console.error('Failed to cancel movie request:', error);
    } finally {
      setDeletingRequests(prev => {
        const newSet = new Set(prev);
        newSet.delete(request.id);
        return newSet;
      });
    }
  };

  const handleCancelTVShowRequest = async (parentRequestId: string, seasonNumber: number, episodeNumber: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingRequests(prev => new Set(prev).add(parentRequestId));

    try {
      await removeEpisodeFromRequest(parentRequestId, seasonNumber, episodeNumber);

      // Refresh all request data to update UI immediately
      await Promise.all([
        refetchEpisodeRequests(),
        refetchUserRequests(),
        fetchTVShowRequests()
      ]);
    } catch (error) {
      console.error('Failed to cancel episode request:', error);
    } finally {
      setDeletingRequests(prev => {
        const newSet = new Set(prev);
        newSet.delete(parentRequestId);
        return newSet;
      });
    }
  };

  const openCancelDownloadModal = (episodeIds: string[], label: string) => {
    setCancelDownloadModal({ episodeIds, label });
  };

  const handleConfirmCancelDownload = async () => {
    if (!cancelDownloadModal) return;
    setIsCancelingDownload(true);
    try {
      await Promise.all(
        cancelDownloadModal.episodeIds.map(id => apiClient.cancelDownload(id))
      );
      await Promise.all([
        refetchEpisodeRequests(),
        refetchUserRequests(),
        fetchTVShowRequests()
      ]);
    } catch (error) {
      console.error('Failed to cancel episode download:', error);
    } finally {
      setIsCancelingDownload(false);
      setCancelDownloadModal(null);
    }
  };




  const formatDate = (date: Date | string) => {
    const dateObj = typeof date === 'string' ? new Date(date) : date;
    const now = new Date();
    
    // Apply timezone offset to get local dates
    const offsetMinutes = now.getTimezoneOffset();
    const localRequestDate = new Date(dateObj.getTime() - (offsetMinutes * 60 * 1000));
    const localToday = new Date(now.getTime() - (offsetMinutes * 60 * 1000));
    
    // Normalize both to midnight
    localRequestDate.setHours(0, 0, 0, 0);
    localToday.setHours(0, 0, 0, 0);
    
    const daysDiff = Math.floor((localToday.getTime() - localRequestDate.getTime()) / (1000 * 60 * 60 * 24));
    
    return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(
      -daysDiff,
      'day'
    );
  };

  // Create unified request type for sorting
  type UnifiedRequest = (MovieRequest & { type: 'movie' }) | (EpisodeRequestItem & { type: 'episode' }) | (ConsolidatedEpisodeGroup & { type: 'consolidated-episodes' });

  // Combine all requests with type markers
  const allRequests: UnifiedRequest[] = [
    ...movieOnlyRequests.map(req => ({ ...req, type: 'movie' as const })),
    ...consolidatedGroups.map(group => ({ ...group, type: 'consolidated-episodes' as const })),
    ...individualEpisodes.map(req => ({ ...req, type: 'episode' as const }))
  ];
  
  // Group by status for better organization, then sort by date within each group
  // For consolidated groups, determine status by priority: wanted > acquiring > available
  const getRequestStatus = (req: UnifiedRequest): string => {
    if (req.type === 'consolidated-episodes') {
      const wantedCount = req.episodes.filter(ep => ep.status === 'wanted' || ep.status === 'pending').length;
      const acquiringCount = req.episodes.filter(ep => ep.status === 'acquiring').length;
      return wantedCount > 0 ? 'wanted' : acquiringCount > 0 ? 'acquiring' : 'available';
    }
    return req.status;
  };

  const getRequestDate = (req: UnifiedRequest): Date => {
    if (req.type === 'consolidated-episodes') {
      // Use earliest request date from episodes
      return req.episodes.reduce((earliest, ep) => {
        const epDate = new Date(ep.requestedAt);
        return epDate < earliest ? epDate : earliest;
      }, new Date(req.episodes[0]?.requestedAt || new Date()));
    }
    return new Date(req.requestedAt);
  };

  const wantedRequests = allRequests
    .filter(req => getRequestStatus(req) === 'wanted')
    .sort((a, b) => getRequestDate(b).getTime() - getRequestDate(a).getTime());

  const acquiringRequests = allRequests
    .filter(req => getRequestStatus(req) === 'acquiring')
    .sort((a, b) => getRequestDate(b).getTime() - getRequestDate(a).getTime());

  const availableRequests = allRequests
    .filter(req => getRequestStatus(req) === 'available')
    .sort((a, b) => getRequestDate(b).getTime() - getRequestDate(a).getTime());

  const rejectedRequests = allRequests
    .filter(req => getRequestStatus(req) === 'rejected')
    .sort((a, b) => getRequestDate(b).getTime() - getRequestDate(a).getTime());
  
  // Memoize the final display requests to prevent re-computation and React key conflicts
  const displayRequests = React.useMemo(() => {
    // Combine all requests in priority order
    const allCombinedRequests = [...wantedRequests, ...acquiringRequests, ...availableRequests, ...rejectedRequests];

    // Create a Map to ensure uniqueness by ID
    const uniqueRequestsMap = new Map();
    allCombinedRequests.forEach((request) => {
      const key = request.type === 'consolidated-episodes' ? `group-${request.id}` : request.id;
      if (!uniqueRequestsMap.has(key)) {
        uniqueRequestsMap.set(key, request);
      }
    });

    return Array.from(uniqueRequestsMap.values());
  }, [wantedRequests, acquiringRequests, availableRequests, rejectedRequests]);

  // Tracked rows render after the user's own rows. De-dupe movies the user has already
  // requested themselves so they don't appear twice. Use the full `requests` list (not
  // `activeRequests`, which is filtered to wanted/acquiring) so we also drop tracked rows
  // for titles the user owns in available/downloaded/rejected status (review #3).
  const trackedMoviesToRender = React.useMemo(() => {
    // `requests` is the full list from RequestContext (apiTypes MovieRequest — has no
    // archivedAt field, so no archive filter needed here; the backend already excludes
    // archived rows from its response).
    const ownMovieTmdbIds = new Set(
      requests
        .filter(r => user && r.requestedBy === user.username)
        .map(r => r.movie.id)
    );
    return trackedMovies.filter(r => !ownMovieTmdbIds.has(r.movie.id));
  }, [trackedMovies, requests, user]);
  // Same idea for shows: drop tracked show rows the user already owns at the show level.
  const trackedShowsToRender = React.useMemo(() => {
    const ownShowTmdbIds = new Set(
      tvShowRequests
        .filter(r => user && r.requestedBy === user.username && !r.archivedAt)
        .map(r => r.tvshow.id)
    );
    return trackedShows.filter(r => !ownShowTmdbIds.has(r.tvshow.id));
  }, [trackedShows, tvShowRequests, user]);

  // Only show for authenticated users
  if (!user) {
    return null;
  }

  // Nothing to show yet and a source is still loading: hold the shelf's space with
  // poster outlines rather than flashing the empty state first (PLX-322).
  const nothingToShow = totalRequests === 0 && trackedMoviesToRender.length === 0 && trackedShowsToRender.length === 0;
  if (nothingToShow && (moviesLoaded === false || episodesLoaded === false || trackedLoading)) {
    return (
      <div className="shelf-section" data-testid="user-requests-loading" aria-busy="true">
        <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0 h-6 sm:h-8">
            <PersonRaisedHand className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>
        <ShelfRowSkeleton count={8} />
      </div>
    );
  }

  // Show empty state if no own requests AND no tracked items.
  if (nothingToShow) {
    return (
      <div className="shelf-section">
        <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <List className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <Link
              to="/requests?status=wanted"
              className="group min-w-0 inline-flex items-center"
            >
              <h2 className="text-base sm:text-2xl font-bold text-white truncate group-hover:underline decoration-2 underline-offset-4 transition-all">
                {title}
              </h2>
              <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-white/70 ml-1 flex-shrink-0 transition-all duration-200 group-hover:text-white group-hover:translate-x-0.5" />
            </Link>
            <span className="bg-plex-orange/20 text-plex-orange px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-xs sm:text-sm font-medium flex-shrink-0">
              0
            </span>
            <button
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="ml-1 sm:ml-2 p-1 sm:p-1.5 rounded-lg bg-plex-gray/50 hover:bg-plex-gray/70 transition-colors disabled:opacity-50 flex-shrink-0"
              title="Refresh requests"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 sm:h-4 sm:w-4 text-plex-orange ${isRefreshing ? 'animate-spin' : ''}`}
              />
            </button>
            <DevelopmentBadge sectionId="user-requests" />
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>
        <EmptyState
          icon={List}
          message="You haven't requested anything yet. Find a movie or show and tap Request."
          action={{ label: 'Browse Discover', to: '/discover' }}
        />
      </div>
    );
  }

  return (
    <div className="shelf-section">
        <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
        <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <PersonRaisedHand className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <Link
              to="/requests?status=wanted"
              className="group min-w-0 inline-flex items-center"
            >
              <h2 className="text-base sm:text-2xl font-bold text-white truncate group-hover:underline decoration-2 underline-offset-4 transition-all">
                {title}
              </h2>
              <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-white/70 ml-1 flex-shrink-0 transition-all duration-200 group-hover:text-white group-hover:translate-x-0.5" />
            </Link>
            <span className="bg-plex-orange/20 text-plex-orange px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-xs sm:text-sm font-medium flex-shrink-0">
              {totalRequests}
            </span>
          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="ml-1 sm:ml-2 p-1 sm:p-1.5 rounded-lg bg-plex-gray/50 hover:bg-plex-gray/70 transition-colors disabled:opacity-50 flex-shrink-0"
            title="Refresh requests"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 sm:h-4 sm:w-4 text-plex-orange ${isRefreshing ? 'animate-spin' : ''}`}
            />
          </button>
          <DevelopmentBadge sectionId="user-requests" />
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
      </div>
    
      <div 
        ref={scrollContainerRef}
        className="flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pb-2 pt-1 px-1"
      >
        {displayRequests.map((request) => (
          request.type === 'movie' ? (
            <UserRequestCard
              key={`movie-${request.id}`}
              request={request}
              onMovieClick={handleMovieClick}
              onCancelRequest={handleCancelMovieRequest}
              deletingRequests={deletingRequests}
              formatDate={formatDate}
            />
          ) : request.type === 'episode' ? (
            <EpisodeRequestCard
              key={request.id}
              episodeItem={request}
              onTVShowClick={handleTVShowClick}
              onCancelRequest={handleCancelTVShowRequest}
              onCancelDownload={openCancelDownloadModal}
              deletingRequests={deletingRequests}
              formatDate={formatDate}
            />
          ) : request.type === 'consolidated-episodes' ? (
            <ConsolidatedEpisodeCard
              key={`group-${request.id}`}
              group={request}
              onToggleExpansion={handleToggleExpansion}
              onTVShowClick={handleTVShowClick}
              onCancelRequest={handleCancelTVShowRequest}
              onCancelDownload={openCancelDownloadModal}
              deletingRequests={deletingRequests}
              formatDate={formatDate}
            />
          ) : null
        ))}
        {trackedMoviesToRender.map((req) => (
          <UserRequestCard
            key={`tracked-movie-${req.id}`}
            request={req}
            onMovieClick={(movie) => navigateToMovie({ movie, context: 'request' })}
            onCancelRequest={() => { /* tracked rows have no cancel-own-request action */ }}
            deletingRequests={deletingRequests}
            formatDate={formatDate}
            isTracked
            onUntrack={(tmdbId) => handleUntrack({
              contentType: 'movie',
              tmdbId,
              title: req.movie.title,
              optimisticRemove: () => optimisticRemoveMovie(tmdbId),
              optimisticReinsert: optimisticReinsertMovie,
            })}
          />
        ))}
        {trackedShowsToRender.map((req) => (
          <TrackedShowCard
            key={`tracked-show-${req.id}`}
            request={req}
            formatDate={formatDate}
            onUntrack={(tmdbId) => handleUntrack({
              contentType: 'show',
              tmdbId,
              title: req.tvshow.name,
              optimisticRemove: () => optimisticRemoveShow(tmdbId),
              optimisticReinsert: optimisticReinsertShow,
            })}
          />
        ))}
      </div>
      
      {/* Interactive horizontal scrollbar */}
      {displayRequests.length > 0 && scrollbarWidth < 100 && (
        <InteractiveScrollbar
          scrollPosition={scrollPosition}
          scrollbarWidth={scrollbarWidth}
          onScroll={(position) => {
            if (scrollContainerRef.current) {
              const { scrollWidth, clientWidth } = scrollContainerRef.current;
              const maxScrollLeft = scrollWidth - clientWidth;
              const targetScrollLeft = (position / 100) * maxScrollLeft;
              scrollContainerRef.current.scrollLeft = targetScrollLeft;
            }
          }}
        />
      )}

      <ConfirmationModal
        isOpen={cancelDownloadModal !== null}
        onClose={() => setCancelDownloadModal(null)}
        onConfirm={handleConfirmCancelDownload}
        title="Cancel Download"
        message={`Cancel download for ${cancelDownloadModal?.label || ''}? ${(cancelDownloadModal?.episodeIds.length ?? 0) > 1 ? 'The episodes' : 'The episode'} will return to wanted status.`}
        confirmText="Cancel Download"
        cancelText="Keep Downloading"
        type="warning"
        isLoading={isCancelingDownload}
      />

    </div>
  );
};