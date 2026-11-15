import React, { useState, useCallback } from 'react';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { Settings, TMDBIcon, Clock, Download, Check, X, RefreshCw, Filter1, Filter2, Filter3, Filter4, Filter5, Filter6, Filter7, Filter8, Filter9Plus, Hourglass, CalendarClock } from '../../../shared/components/ui/icons';
import { RottenTomatoesIcon } from '../../../shared/components/ui/RottenTomatoesIcon';

import { CircularProgress } from '../../../shared/components/ui/CircularProgress';
import { DevelopmentBadge } from '../../../shared/components/ui/DevelopmentBadge';
import { Movie, TVShow } from '../../../shared/types';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useAuth } from '../../authentication/AuthContext';
import { useDownloadingMovies } from '../../../features/movies/contexts/DownloadingMoviesContext';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { useCachedEnrichment } from '../../../features/movies/hooks/useCachedEnrichment';
import { useCachedTVShowEnrichment } from '../../../features/tv-shows/hooks/useCachedTVShowEnrichment';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useHorizontalScroll } from '../../../shared/hooks/useHorizontalScroll';
import { REQUEST_CARD_GRID, REQUEST_CARD_SHELF } from '../../../shared/components/ui/mediaGridClasses';
import { MovieRequest } from '../../../shared/utils/apiTypes';
import { formatReleaseDateShort, getEpisodeCountdownText } from '../../../shared/utils/dateUtils';
import { useEpisodeRequests, EpisodeRequest } from '../../../features/tv-shows/hooks/useEpisodeRequests';
import { useDownloadingEpisodes } from '../../../features/tv-shows/contexts/DownloadingEpisodesContext';
import { useTVShowRequests } from '../../../features/tv-shows/contexts/UnifiedTVShowContext';
import { usePlexAvailabilityEvents } from '../../../shared/hooks/usePlexAvailabilityEvents';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';
import { CardActionsMenu } from '../../../shared/components/ui/CardActionsMenu';
import { EarmarkWanted } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { useSettings } from '../../../shared/contexts/SettingsContext';
import { TorrentSearchModal } from '../../../shared/components/modals/TorrentSearchModal';
import { transferBadgeClasses, transferBadgeText } from '../../../shared/utils/transferBadge';
import { deriveCardProgress } from '../../../shared/utils/transferCardProgress';
import { getTransferStageCaption } from '../../../shared/utils/transferStageCaptions';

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

// Helper functions for status display (copied from UserRequests)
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

const getStatusText = (status: string) => {
  switch (status) {
    case 'wanted':
      return 'Wanted';
    case 'pending':
      return 'Awaiting approval';  // Radarr mode: waits for an admin
    case 'acquiring':
      return 'Downloading';
    case 'downloaded':
      return 'Downloaded';
    case 'available':
      return 'Available';
    case 'rejected':
      return 'Rejected';
    default:
      return 'Unknown';
  }
};

interface PendingApprovalsProps {
  title?: string;
  /** 'grid' on the Requests › Queue page; 'shelf' (default) scrolls sideways. */
  layout?: 'shelf' | 'grid';
}

// Consolidated episode group interfaces
interface ConsolidatedEpisodeGroup {
  tvShowId: number;
  tvShow: TVShow;
  episodes: EpisodeRequest[];
  totalEpisodes: number;
  displayTitle: string;
  posterPath: string | null;
  hasAnyTorrents: boolean;
  aggregatedTorrentInfo: {
    totalTorrents: number;
    averageHealthScore: number;
    hasAnyTorrents: boolean;
    episodesWithTorrents: number;
  };
}

// Component to display each movie request with enrichment
interface MovieRequestCardProps {
  request: MovieRequest;
  onMovieClick: (movie: Movie) => void;
}

// Component to display each episode request
interface EpisodeRequestCardProps {
  request: EpisodeRequest;
  onTVShowClick: (tvShow: TVShow, seasonNumber: number) => void;
}

// Component for consolidated episode groups
interface ConsolidatedEpisodeCardProps {
  group: ConsolidatedEpisodeGroup;
  onTVShowClick: (tvShow: TVShow, seasonNumber: number) => void;
  isExpanded: boolean;
  onToggleExpansion: () => void;
}

// Helper function to format request dates as relative time
const formatRequestDate = (date: Date | string) => {
  const requestDate = new Date(date);
  const now = new Date();
  const diffMs = now.getTime() - requestDate.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return 'today';
  if (diffDays === 1) return '1 day ago';
  if (diffDays < 30) return `${diffDays} days ago`;

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths === 1) return '1 month ago';
  if (diffMonths < 12) return `${diffMonths} months ago`;

  const diffYears = Math.floor(diffMonths / 12);
  return diffYears === 1 ? '1 year ago' : `${diffYears} years ago`;
};

const MovieRequestCard: React.FC<MovieRequestCardProps> = ({ request, onMovieClick }) => {
  const { enrichedMovie, elementRef } = useCachedEnrichment(request.movie);
  const { downloadingMovies } = useDownloadingMovies();
  const { user } = useAuth();
  const { isTorrentSearchEnabled } = useSettings();
  const [showTorrentSearch, setShowTorrentSearch] = useState(false);
  
  // Check if this movie is currently being downloaded
  const downloadingMovie = downloadingMovies.find(dm => dm.tmdbId === enrichedMovie.id);
  const isDownloading = !!downloadingMovie;
  // This card has no "Downloaded" badge — only the ring — but it still must not
  // draw a checkmark while the processor is copying the file to the media
  // share. See shared/utils/transferCardProgress.ts.
  const { displayProgress, indeterminate, isDownloaded: transferComplete, plexMissing } = deriveCardProgress({
    status: downloadingMovie?.putioTransfer.status,
    progress: downloadingMovie?.putioTransfer.progress,
    completionProgress: downloadingMovie?.putioTransfer.completionProgress,
    stage: downloadingMovie?.putioTransfer.stage,
    localProgress: downloadingMovie?.putioTransfer.localProgress,
    plexMissing: downloadingMovie?.putioTransfer.plexMissing,
  });
  const stageCaption = getTransferStageCaption(downloadingMovie?.putioTransfer.stage, {
    started: downloadingMovie?.putioTransfer.localProgress != null,
    plexMissing,
  });

  return (
    <div 
      ref={elementRef}
      className="group cursor-pointer flex-shrink-0 w-36 sm:w-44"
      onClick={() => onMovieClick(enrichedMovie)}
    >
      {/* Poster image as main card container */}
      <div className="card-hover-effect">
          <FadeInPoster
            posterPath={enrichedMovie.poster_path}
            alt={enrichedMovie.title}
            className="w-full aspect-[2/3] object-contain"
            fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
          />
          
          {/* Wanted earmark badge */}
          <EarmarkWanted torrentCount={request.torrentAvailability?.count} />
          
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
                status={downloadingMovie?.putioTransfer.status}
                isStalled={downloadingMovie?.putioTransfer.isStalled ?? false}
                size={70}
                strokeWidth={4}
                className="drop-shadow-lg"
              />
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

          {/* Request info hover overlay */}
          <div className="absolute left-2 right-2 bottom-2 opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200">
            <div className="text-white text-xs space-y-1">
              <div className="text-gray-300">
                Requested by {request.requestedBy}
              </div>
              <div className="text-gray-400">
                {formatRequestDate(request.requestedAt)}
              </div>
            </div>
          </div>

          {/* Bottom right - Card actions menu */}
          <div className="absolute bottom-2 right-2 z-20 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
            <CardActionsMenu
              onTorrentSearch={user?.isAdmin && isTorrentSearchEnabled && !isDownloading ? () => setShowTorrentSearch(true) : undefined}
              canTorrentSearch={!!(user?.isAdmin && isTorrentSearchEnabled && !isDownloading)}
              isLoading={false}
            />
          </div>

      </div>

      {/* Torrent Search Modal */}
      {user?.isAdmin && isTorrentSearchEnabled && (
        <TorrentSearchModal
          isOpen={showTorrentSearch}
          onClose={() => setShowTorrentSearch(false)}
          requestId={String(request.id)}
          movieTitle={enrichedMovie.title}
          movieYear={(request.movie.release_date || enrichedMovie.release_date) ? (request.movie.release_date || enrichedMovie.release_date || '').substring(0, 4) : undefined}
          imdbId={enrichedMovie.imdb_id}
          onDownloadStart={() => {}}
          torrentAvailability={request.torrentAvailability}
        />
      )}
      
      {/* Movie details outside the card - no background or border */}
      <div className="pt-2 space-y-1">
        <h3 className="text-white font-medium text-sm truncate" title={enrichedMovie.title}>
          {enrichedMovie.title}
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

const EpisodeRequestCard: React.FC<EpisodeRequestCardProps> = ({ request, onTVShowClick }) => {
  const { enrichedTVShow, elementRef } = useCachedTVShowEnrichment(request.tvshow);
  const { downloadingEpisodes } = useDownloadingEpisodes();

  // Check if this episode is currently being downloaded
  const downloadingEpisode = downloadingEpisodes.find(de =>
    de.tmdbId === request.tvshow.id &&
    de.seasonNumber === request.seasonNumber &&
    de.episodeNumber === request.episodeNumber
  );
  const isDownloading = !!downloadingEpisode;
  // Convert progress to number - API returns string like '100.00'
  const downloadProgress = downloadingEpisode?.putioTransfer.progress
    ? Number(downloadingEpisode.putioTransfer.progress)
    : 0;
  const transferStatus = downloadingEpisode?.putioTransfer.status;
  const isStalled = downloadingEpisode?.putioTransfer.isStalled ?? false;
  // Same end-to-end truth as the movie card above — see
  // shared/utils/transferCardProgress.ts.
  const { displayProgress, indeterminate, isDownloaded: transferComplete, plexMissing } = deriveCardProgress({
    status: transferStatus,
    progress: downloadProgress,
    completionProgress: downloadingEpisode?.putioTransfer.completionProgress,
    stage: downloadingEpisode?.putioTransfer.stage,
    localProgress: downloadingEpisode?.putioTransfer.localProgress,
    plexMissing: downloadingEpisode?.putioTransfer.plexMissing,
  });
  const isDownloaded = isDownloading && transferComplete;
  const stageCaption = getTransferStageCaption(downloadingEpisode?.putioTransfer.stage, {
    started: downloadingEpisode?.putioTransfer.localProgress != null,
    plexMissing,
  });

  // Get season poster from enriched TV show data (matching UserRequests pattern)
  const seasonPoster = enrichedTVShow?.seasons?.find(s => s.season_number === request.seasonNumber)?.poster_path;
  // Fallback chain: season poster -> enriched poster -> original poster -> null
  const posterPath = seasonPoster || enrichedTVShow?.poster_path || request.tvshow?.poster_path || null;

  // Get episode details from the season data (for vote_average)
  const season = enrichedTVShow?.seasons?.find(s => s.season_number === request.seasonNumber);
  const episode = season?.episodes?.find(ep => ep.episode_number === request.episodeNumber);

  // Use air date from request object (preferred) or fall back to enriched data
  const airDate = request.episodeAirDate || episode?.air_date || null;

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
          onTVShowClick(enrichedTVShow, request.seasonNumber);
        }
      }}
    >
      {/* Poster image as main card container (matching UserRequests exactly) */}
      <div className="card-hover-effect group">
          <FadeInPoster
            posterPath={posterPath}
            alt={`${enrichedTVShow?.name || 'TV Show'} Season ${request.seasonNumber}`}
            className="w-full aspect-[2/3] object-contain"
            fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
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
                isStalled={downloadingEpisode?.putioTransfer.isStalled ?? false}
                size={70}
                strokeWidth={4}
                className="drop-shadow-lg"
              />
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
          {!isDownloading && !isDownloaded && request.status === 'wanted' && (
            <EarmarkWanted torrentCount={request.torrent_count ?? undefined} />
          )}

          {/* Status badge (non-wanted statuses) */}
          {(isDownloading || isDownloaded || request.status !== 'wanted') && (
            <div className="absolute top-2 right-2 z-10">
              <div className={`flex items-center px-2 py-1 rounded text-xs font-medium ${
                isDownloaded || isDownloading
                  ? transferBadgeClasses({ isDownloaded, isStalled, plexMissing })
                  : getStatusColor(request.status)
              }`}>
                {isDownloading ? <Download className="h-3 w-3" /> : getStatusIcon(request.status)}
                <span className="ml-1">{isDownloaded || isDownloading ? transferBadgeText({ isDownloaded, isStalled, plexMissing }) : getStatusText(request.status)}</span>
              </div>
            </div>
          )}

          {/* Episode identifier badge */}
          <div className="absolute bottom-2 left-2 z-10 lg:group-hover:opacity-0 transition-opacity duration-200">
            <div className="bg-black/80 text-white px-1.5 py-0.5 rounded text-xs font-bold">
              S{request.seasonNumber}E{request.episodeNumber.toString().padStart(2, '0')}
            </div>
          </div>

          {/* Request info hover overlay */}
          <div className="absolute left-2 right-2 bottom-2 opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200 z-20">
            <div className="text-white text-xs space-y-1">
              <div className="text-gray-300">
                Requested by {request.requestedBy}
              </div>
              <div className="text-gray-300">
                {formatRequestDate(request.requestedAt)}
              </div>
              {request.notes && (
                <div className="text-gray-400 text-xs truncate">
                  Note: {request.notes}
                </div>
              )}
            </div>
          </div>

      </div>

      {/* TV Show details outside the card */}
      <div className="pt-2 space-y-1">
        {/* Line 1: Show name */}
        <h3 className="text-white font-medium text-sm truncate" title={enrichedTVShow?.name || request.tvshow?.name || 'TV Show'}>
          {enrichedTVShow?.name || request.tvshow?.name || 'TV Show'}
        </h3>

        {/* Line 2: Episode name/title */}
        <div className="text-gray-300 text-xs truncate" title={episode?.name || request.episodeTitle || `Episode ${request.episodeNumber}`}>
          {episode?.name || request.episodeTitle || `Episode ${request.episodeNumber}`}
        </div>

        {/* Line 3: Air date countdown */}
        {airDate && (
          <div className="text-gray-400 text-xs">
            {(() => {
              if (isEpisodeUpcoming(airDate)) {
                const countdown = getEpisodeCountdownText(airDate);
                if (countdown) {
                  const showIcon = countdown.startsWith('Airs in');
                  return (
                    <span className="flex items-center gap-1">
                      {showIcon && (
                        <CalendarClock className="h-[1em] w-[1em] text-gray-400" />
                      )}
                      {countdown}
                    </span>
                  );
                }
              }
              // Use m/d/yy format for past dates or when countdown fails
              const d = new Date(airDate);
              return d.toLocaleDateString('en-US', {
                month: 'numeric',
                day: 'numeric',
                year: '2-digit'
              });
            })()}
          </div>
        )}
      </div>
    </div>
  );
};

// Consolidated Episode Card component with expand/collapse functionality
const ConsolidatedEpisodeCard: React.FC<ConsolidatedEpisodeCardProps> = ({
  group,
  onTVShowClick,
  isExpanded,
  onToggleExpansion
}) => {
  const { elementRef } = useCachedTVShowEnrichment(group.tvShow);
  const expandedRef = React.useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const { isTorrentSearchEnabled } = useSettings();
  const [showTorrentSearch, setShowTorrentSearch] = useState(false);
  
  // Get the first episode for torrent search (if available)
  const firstEpisode = group.episodes[0];

  // Handle clicks outside to collapse
  React.useEffect(() => {
    if (!isExpanded) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;

      // Don't collapse if clicking on another collapsed group card
      const isClickingAnotherGroup = target.closest('[data-collapsed-group="true"]');

      if (expandedRef.current && !expandedRef.current.contains(target) && !isClickingAnotherGroup) {
        onToggleExpansion();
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
  }, [isExpanded, onToggleExpansion]);

  // Handle clicks for expanding/collapsing
  const handleContainerClick = useCallback(() => {
    // Collapse when clicking anywhere in the container
    onToggleExpansion();
  }, [onToggleExpansion]);


  const handleToggleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleExpansion();
  }, [onToggleExpansion]);

  const aggregatedTorrentInfo = group.aggregatedTorrentInfo;

  if (isExpanded) {
    // Expanded view: show container with individual episode cards
    return (
      <div ref={elementRef} className="flex-shrink-0" data-expanded>
        {/* Container for expanded episodes */}
        <div
          ref={expandedRef}
          className="border-2 border-plex-orange/40 rounded-lg p-2 bg-white/10 backdrop-blur-xl backdrop-saturate-200 shadow-2xl shadow-black/60 ring-1 ring-white/20 transform transition-all duration-300 ease-out animate-in fade-in-0 slide-in-from-top-2 cursor-pointer"
          onClick={handleContainerClick}
        >
          {/* Individual episode cards in a horizontal scroll */}
          <div className="flex gap-3 overflow-x-auto scrollbar-hide py-2 px-1">
            {group.episodes
              .sort((a, b) => {
                // Sort by season first, then episode
                if (a.seasonNumber !== b.seasonNumber) {
                  return a.seasonNumber - b.seasonNumber;
                }
                return a.episodeNumber - b.episodeNumber;
              })
              .map((episode) => (
                <EpisodeRequestCard
                  key={episode.id}
                  request={episode}
                  onTVShowClick={onTVShowClick}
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
      onClick={handleToggleClick}
    >
      {/* Stacked card effect - background layers */}
      <div className="relative">
        {/* Third layer (furthest back) - expands more on hover */}
        <div className="absolute top-2 left-2 right-[-4px] bottom-[-4px] rounded-lg border-2 border-yellow-600/20 bg-plex-dark/60 -z-10 transition-all duration-300 lg:group-hover:top-4 lg:group-hover:left-4 lg:group-hover:right-[-8px] lg:group-hover:bottom-[-8px] lg:group-hover:border-yellow-600/30"></div>
        {/* Second layer (middle) - expands slightly on hover */}
        <div className="absolute top-1 left-1 right-[-2px] bottom-[-2px] rounded-lg border-2 border-yellow-600/30 bg-plex-dark/80 -z-5 transition-all duration-300 lg:group-hover:top-2 lg:group-hover:left-2 lg:group-hover:right-[-4px] lg:group-hover:bottom-[-4px] lg:group-hover:border-yellow-600/40"></div>

        {/* Main poster card (front layer) - lifts up slightly on hover */}
        <div className="relative overflow-hidden rounded-lg border-2 border-yellow-600/40 shadow-lg bg-plex-dark lg:hover:border-yellow-600 transition-all duration-300 lg:group-hover:translate-y-[-1px] lg:group-hover:shadow-2xl">
            <FadeInPoster
              posterPath={group.posterPath}
              alt={group.displayTitle}
              className="w-full aspect-[2/3] object-contain"
              fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
            />

            {/* Wanted earmark badge */}
            <EarmarkWanted torrentCount={aggregatedTorrentInfo.hasAnyTorrents ? aggregatedTorrentInfo.totalTorrents : undefined} />

            {/* Expand icon - Filter icon showing stack depth */}
            <div className="absolute bottom-2 left-2 z-10">
              <div className="bg-black/80 text-white p-1.5 rounded">
                {React.createElement(getEpisodeCountIcon(group.totalEpisodes), {
                  className: "h-5 w-5 transition-transform duration-500 group-hover:scale-110"
                })}
              </div>
            </div>

            {/* Bottom right - Card actions menu */}
            <div className="absolute bottom-2 right-2 z-20 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
              <CardActionsMenu
                onTorrentSearch={user?.isAdmin && isTorrentSearchEnabled && firstEpisode ? () => setShowTorrentSearch(true) : undefined}
                canTorrentSearch={!!(user?.isAdmin && isTorrentSearchEnabled && firstEpisode)}
                isLoading={false}
              />
            </div>
        </div>

      </div>

      {/* Torrent Search Modal - Note: TorrentSearchModal is designed for movies, episodes may need different handling */}
      {user?.isAdmin && isTorrentSearchEnabled && firstEpisode && (
        <TorrentSearchModal
          isOpen={showTorrentSearch}
          onClose={() => setShowTorrentSearch(false)}
          requestId={String(firstEpisode.id)}
          movieTitle={firstEpisode.episodeTitle || `${group.displayTitle} S${firstEpisode.seasonNumber}E${firstEpisode.episodeNumber}`}
          onDownloadStart={() => {}}
          torrentAvailability={undefined}
          episodeData={{
            showName: group.displayTitle || group.tvShow?.name || 'TV Show',
            season: firstEpisode.seasonNumber,
            episode: firstEpisode.episodeNumber
          }}
        />
      )}

      {/* TV Show details outside the card */}
      <div className="pt-2 space-y-1">
        {/* Line 1: Show name */}
        <h3 className="text-white font-medium text-sm truncate" title={group.displayTitle || group.tvShow?.name || 'TV Show'}>
          {group.displayTitle || group.tvShow?.name || 'TV Show'}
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

export const PendingApprovals: React.FC<PendingApprovalsProps> = ({ title = 'Awaiting Availability', layout = 'shelf' }) => {
  const { requests, fetchRequests } = useRequests();
  const { episodeRequests, refetch: refetchEpisodeRequests } = useEpisodeRequests();
  const { refreshTVShowRequests } = useTVShowRequests();
  const { user } = useAuth();
  const { navigateToMovie, navigateToTVShow, navigateToSeason } = useDetailsNavigation();
  const { sectionRef } = useSectionDetection('pending-approvals');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { subscribe } = useServerEvents();

  // State for managing expanded groups
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  // Listen for Plex availability changes and refresh when movies become available
  usePlexAvailabilityEvents((detail) => {
    if (detail.transitionedToAvailable > 0) {
      console.log(`[PendingApprovals] ${detail.transitionedToAvailable} movies became available, refreshing...`);
      fetchRequests();
      refetchEpisodeRequests();
      refreshTVShowRequests();
    }
  });

  // Listen for SSE request changes and refresh to stay in sync
  React.useEffect(() => {
    const unsubscribe = subscribe('request:changed', () => {
      console.log('[PendingApprovals] Server event received, refreshing requests...');
      fetchRequests();
      refetchEpisodeRequests();
      refreshTVShowRequests();
    });

    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]); // fetchRequests, refetchEpisodeRequests, and refreshTVShowRequests intentionally omitted to prevent re-subscriptions

  // Filter for movies that DON'T have torrent availability (awaiting availability)
  // Radarr and Sonarr find their own releases, so their requests never need one.
  const pendingMovieRequests = requests.filter(req =>
    req.status === 'wanted' && req.acquisitionProvider !== 'radarr' &&
    (req.torrentAvailability == null || (req.torrentAvailability.count || 0) === 0)
  );

  // Filter for episodes that DON'T have torrent availability (awaiting availability)
  const pendingEpisodeRequests = episodeRequests.filter(req =>
    req.status === 'wanted' && req.acquisitionProvider !== 'sonarr' &&
    (req.torrent_count == null || req.torrent_count === 0)
  );

  // Group episodes by TV show
  const episodeGroups = pendingEpisodeRequests.reduce((groups, episode) => {
    const tvShowId = episode.tvshow.id;
    if (!groups[tvShowId]) {
      groups[tvShowId] = [];
    }
    groups[tvShowId].push(episode);
    return groups;
  }, {} as Record<number, EpisodeRequest[]>);

  // Create consolidated episode groups and individual episodes
  const { consolidatedGroups, individualEpisodes } = Object.entries(episodeGroups).reduce(
    (acc, [tvShowIdStr, episodes]) => {
      const tvShowId = parseInt(tvShowIdStr);

      if (episodes.length > 1) {
        // Multiple episodes - create consolidated group
        const firstEpisode = episodes[0];
        const tvShow = firstEpisode.tvshow;

        // Calculate aggregated torrent info - for pending section, there shouldn't be any torrents
        const aggregatedTorrentInfo = {
          totalTorrents: 0,
          averageHealthScore: 0,
          hasAnyTorrents: false,
          episodesWithTorrents: 0
        };

        // Get the show poster
        const posterPath = tvShow.poster_path || null;

        const group: ConsolidatedEpisodeGroup = {
          tvShowId,
          tvShow,
          episodes: episodes.sort((a, b) => {
            if (a.seasonNumber !== b.seasonNumber) {
              return a.seasonNumber - b.seasonNumber;
            }
            return a.episodeNumber - b.episodeNumber;
          }),
          totalEpisodes: episodes.length,
          displayTitle: tvShow.name || 'TV Show',
          posterPath,
          hasAnyTorrents: false,
          aggregatedTorrentInfo
        };

        acc.consolidatedGroups.push(group);
      } else {
        // Single episode - keep as individual
        acc.individualEpisodes.push(episodes[0]);
      }

      return acc;
    },
    { consolidatedGroups: [] as ConsolidatedEpisodeGroup[], individualEpisodes: [] as EpisodeRequest[] }
  );


  // Calculate total count for display and scrolling
  // Count all individual episodes (not consolidated groups)
  const totalEpisodeCount = consolidatedGroups.reduce((sum, group) => sum + group.totalEpisodes, 0) + individualEpisodes.length;
  const totalPendingCount = pendingMovieRequests.length + totalEpisodeCount;
  const { scrollPosition, scrollbarWidth, scrollContainerRef } = useHorizontalScroll(totalPendingCount);

  // Handle expansion toggle for episode groups
  const handleToggleExpansion = useCallback((tvShowId: number) => {
    const groupKey = `tv-${tvShowId}`;
    setExpandedGroups(prev => {
      const newSet = new Set(prev);
      if (newSet.has(groupKey)) {
        // Collapse this group
        newSet.delete(groupKey);
      } else {
        // Expand this group and collapse all others
        newSet.clear();
        newSet.add(groupKey);
      }
      return newSet;
    });
  }, []);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      // Create a minimum duration promise for the animation (750ms for smooth visual feedback)
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));

      // Refresh movie, episode, and TV show requests
      const refreshPromise = Promise.all([
        fetchRequests(),
        refetchEpisodeRequests(),
        refreshTVShowRequests ? refreshTVShowRequests() : Promise.resolve()
      ]);

      // Wait for both the refresh and minimum duration
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh requests:', error);
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchRequests, refetchEpisodeRequests, refreshTVShowRequests]);

  const handleMovieClick = (movie: Movie) => {
    navigateToMovie({ movie, context: 'approval' });
  };

  const handleTVShowClick = (tvShow: TVShow, seasonNumber?: number) => {
    if (seasonNumber && seasonNumber > 0) {
      // Navigate to specific season details page
      navigateToSeason({ tvShowId: tvShow.id, seasonNumber, tvShow });
    } else {
      // Navigate to TV show main page
      navigateToTVShow({ tvShow, context: 'approval' });
    }
  };




  // Only show for admins
  if (!user?.isAdmin) {
    return null;
  }

  // Show empty state if no pending requests
  if (totalPendingCount === 0) {
    return (
      <div ref={sectionRef} className="mb-8">
          <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
            <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
              <Settings className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
              <span className="bg-plex-orange/20 text-plex-orange px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-xs sm:text-sm font-medium flex-shrink-0">
                0
              </span>
              <DevelopmentBadge sectionId="pending-approvals" />
            </div>
            <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
          </div>
          <div className="text-center py-8 text-gray-400">
            <Settings className="h-12 w-12 mx-auto mb-4 text-gray-600" />
            <p>No movies or episodes awaiting approval.</p>
            <p className="text-sm mt-2">New requests will appear here for admin review.</p>
          </div>
        </div>
    );
  }

  return (
    <div ref={sectionRef} className="mb-8">
        <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <Hourglass className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
            <span className="bg-plex-orange/20 text-plex-orange px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-xs sm:text-sm font-medium flex-shrink-0">
              {totalPendingCount}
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
            <DevelopmentBadge sectionId="pending-approvals" />
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>

      <div
        ref={scrollContainerRef}
        className={layout === 'grid' ? REQUEST_CARD_GRID : REQUEST_CARD_SHELF}
      >
        {/* Movie requests */}
        {pendingMovieRequests.map((request) => (
          <MovieRequestCard
            key={`movie-${request.id}`}
            request={request}
            onMovieClick={handleMovieClick}
          />
        ))}

        {/* Consolidated episode groups */}
        {consolidatedGroups.map((group) => {
          const groupKey = `tv-${group.tvShowId}`;
          const isExpanded = expandedGroups.has(groupKey);

          return (
            <ConsolidatedEpisodeCard
              key={groupKey}
              group={group}
              onTVShowClick={handleTVShowClick}
              isExpanded={isExpanded}
              onToggleExpansion={() => handleToggleExpansion(group.tvShowId)}
            />
          );
        })}

        {/* Individual episode requests */}
        {individualEpisodes.map((request) => (
          <EpisodeRequestCard
            key={`episode-${request.id}`}
            request={request}
            onTVShowClick={handleTVShowClick}
          />
        ))}
      </div>

      {/* Horizontal scroll indicator */}
      {layout === 'shelf' && totalPendingCount > 0 && scrollbarWidth < 100 && (
        <div className="mt-3 mx-4">
          <div className="h-0.5 bg-gray-800/50 rounded-full relative overflow-hidden">
            <div 
              className="h-full bg-gray-400/60 rounded-full absolute transition-all duration-150 ease-out"
              style={{ 
                width: `${scrollbarWidth}%`,
                left: `${scrollPosition * (100 - scrollbarWidth) / 100}%`
              }}
            />
          </div>
        </div>
      )}
      </div>
  );
};