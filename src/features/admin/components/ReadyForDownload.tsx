import React, { useState, useRef, useCallback } from 'react';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { TMDBIcon, Download, Filter1, Filter2, Filter3, Filter4, Filter5, Filter6, Filter7, Filter8, Filter9Plus, CalendarClock } from '../../../shared/components/ui/icons';
import { RottenTomatoesIcon } from '../../../shared/components/ui/RottenTomatoesIcon';
import { SignalStrength } from '../../../shared/components/ui/SignalStrength';
import { CircularProgress } from '../../../shared/components/ui/CircularProgress';
import { DevelopmentBadge } from '../../../shared/components/ui/DevelopmentBadge';
import { TorrentSearchModal } from '../../../shared/components/modals/TorrentSearchModal';
import { CardActionsMenu } from '../../../shared/components/ui/CardActionsMenu';
import { ConfirmationModal } from '../../../shared/components/modals/ConfirmationModal';
import { Movie, TVShow } from '../../../shared/types';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useAuth } from '../../authentication/AuthContext';
import { useDownloadingMovies, broadcastDownloadingMoviesRefresh } from '../../../features/movies/contexts/DownloadingMoviesContext';
import { useSettings } from '../../../shared/contexts/SettingsContext';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { useCachedEnrichment } from '../../../features/movies/hooks/useCachedEnrichment';
import { useCachedTVShowEnrichment } from '../../../features/tv-shows/hooks/useCachedTVShowEnrichment';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useHorizontalScroll } from '../../../shared/hooks/useHorizontalScroll';
import { REQUEST_CARD_GRID, REQUEST_CARD_SHELF } from '../../../shared/components/ui/mediaGridClasses';
import { MovieRequest } from '../../../shared/utils/apiTypes';
import { extractYear, getEpisodeCountdownText } from '../../../shared/utils/dateUtils';
import { useEpisodeRequests, EpisodeRequest } from '../../../features/tv-shows/hooks/useEpisodeRequests';
import { useDownloadingEpisodes, broadcastDownloadingEpisodesRefresh } from '../../tv-shows/contexts/DownloadingEpisodesContext';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';
import { apiClient } from '../../../shared/utils/apiClient';
import { formatEpisodeLabel } from '../../../shared/utils/tvShowTransformers';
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

// Helper functions for status display (matching movie request styling)
const getStatusIcon = (status: string) => {
  switch (status) {
    case 'wanted':
      return <Download className="h-2.5 w-2.5" />; // Match movie styling
    case 'acquiring':
      return <Download className="h-2.5 w-2.5" />;
    default:
      return <Download className="h-2.5 w-2.5" />;
  }
};

const getStatusColor = (status: string) => {
  switch (status) {
    case 'wanted':
      return 'bg-green-900/50 border border-green-600 text-green-300'; // Match movie "Ready" styling
    case 'acquiring':
      return 'bg-blue-900/50 text-blue-300 border border-blue-600';
    default:
      return 'bg-gray-900/50 text-gray-300 border border-gray-600';
  }
};

const getStatusText = (status: string) => {
  switch (status) {
    case 'wanted':
      return 'Ready'; // Match movie text
    case 'acquiring':
      return 'Downloading';
    default:
      return 'Unknown';
  }
};

interface ReadyForDownloadProps {
  title?: string;
  /** 'grid' on the Requests › Queue page; 'shelf' (default) scrolls sideways. */
  layout?: 'shelf' | 'grid';
}

// Consolidated Episode Group Interface (matching UserRequests pattern)
interface ConsolidatedEpisodeGroup {
  id: string; // unique identifier for the group (TV show ID)
  tvShow: TVShow;
  episodes: EpisodeRequest[];
  totalEpisodes: number;
  isExpanded: boolean;
}

// Component to display each episode request
interface EpisodeRequestCardProps {
  request: EpisodeRequest;
  onTVShowClick: (tvShow: TVShow, seasonNumber: number) => void;
  onCancelDownload?: (episodeIds: string[], label: string) => void;
}

// Component to display consolidated episode group with expand/collapse functionality
interface ConsolidatedEpisodeCardProps {
  group: ConsolidatedEpisodeGroup;
  onToggleExpansion: (groupId: string) => void;
  onTVShowClick: (tvShow: TVShow, seasonNumber: number) => void;
  onCancelDownload?: (episodeIds: string[], label: string) => void;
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

// Component to display each movie request with enrichment
interface MovieRequestCardProps {
  request: MovieRequest;
  onMovieClick: (movie: Movie) => void;
  fetchRequests: () => void;
}

const MovieRequestCard: React.FC<MovieRequestCardProps> = ({ request, onMovieClick, fetchRequests }) => {
  const { enrichedMovie, elementRef } = useCachedEnrichment(request.movie);
  const { downloadingMovies } = useDownloadingMovies();
  const { user } = useAuth();
  const { isTorrentSearchEnabled } = useSettings();
  const [showTorrentSearch, setShowTorrentSearch] = useState(false);
  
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
  // for the put.io stages and for any transfer with no stage.
  const stageCaption = getTransferStageCaption(downloadingMovie?.putioTransfer.stage, {
    started: downloadingMovie?.putioTransfer.localProgress != null,
    plexMissing,
  });

  const handleDownloadStart = () => {
    // Refresh requests to update status and show progress indicators
    fetchRequests();

    // Broadcast refresh to all useDownloadingMovies instances globally
    broadcastDownloadingMoviesRefresh();
  };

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
          
          {/* Status badge with integrated torrent availability */}
          <div className="absolute top-2 right-2 z-10">
            <div className={`px-2 py-0.5 rounded text-xs font-bold flex items-center space-x-1 shadow-lg ${
              isDownloaded || isDownloading
                ? transferBadgeClasses({ isDownloaded, isStalled, plexMissing })
                : 'bg-green-900/50 border border-green-600 text-green-300'
            }`}>
              <Download className="h-2.5 w-2.5" />
              <span>{isDownloaded || isDownloading ? transferBadgeText({ isDownloaded, isStalled, plexMissing }) : 'Ready'}</span>
              
              {/* Show torrent count - only for ready (not downloading) movies with count > 0 */}
              {!isDownloading && request.torrentAvailability && request.torrentAvailability.count > 0 && (
                <div className="ml-2 flex items-center space-x-1">
                  <div className="w-px h-3 bg-green-500/50"></div>
                  <SignalStrength
                    strength={request.torrentAvailability.healthScore}
                    count={request.torrentAvailability.count}
                    size="sm"
                  />
                </div>
              )}
            </div>
          </div>
          
          {/* Dark gradient for better overlay visibility */}
          <div className="card-gradient-overlay-strong"></div>

          {/* Download progress indicator */}
          {isDownloading && (
            <div
              data-testid="card-progress-ring"
              className="absolute inset-0 z-0 flex flex-col items-center justify-center gap-2 bg-black/60 pointer-events-none"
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
                {(() => {
                  const date = new Date(request.requestedAt);
                  const offsetMinutes = new Date().getTimezoneOffset();
                  const localDate = new Date(date.getTime() - (offsetMinutes * 60 * 1000));
                  return localDate.toLocaleDateString('en-US', { 
                    month: 'short', 
                    day: 'numeric', 
                    year: 'numeric'
                  });
                })()}
              </div>
            </div>
          </div>

          {/* Bottom right - Card actions menu */}
          <div className="absolute bottom-2 right-2 z-[20] opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
            <CardActionsMenu
              onTorrentSearch={user?.isAdmin && isTorrentSearchEnabled && !isDownloading ? () => setShowTorrentSearch(true) : undefined}
              canTorrentSearch={!!(user?.isAdmin && isTorrentSearchEnabled && !isDownloading)}
              isLoading={false}
            />
          </div>

      </div>

      {/* Movie details outside the card - no background or border */}
      <div className="pt-2 space-y-1">
        <h3 className="text-white font-medium text-sm truncate" title={enrichedMovie.title}>
          {enrichedMovie.title}
        </h3>
        <div className="flex items-center space-x-2 text-xs text-gray-400">
          {(enrichedMovie.release_date || request.movie.release_date) && (
            <span>{extractYear(enrichedMovie.release_date || request.movie.release_date)}</span>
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

      {/* Torrent Search Modal */}
      <TorrentSearchModal
        isOpen={showTorrentSearch}
        onClose={() => setShowTorrentSearch(false)}
        requestId={String(request.id)}
        movieTitle={enrichedMovie.title}
        movieYear={(request.movie.release_date || enrichedMovie.release_date) ? (request.movie.release_date || enrichedMovie.release_date || '').substring(0, 4) : undefined}
        imdbId={enrichedMovie.imdb_id}
        onDownloadStart={handleDownloadStart}
        torrentAvailability={request.torrentAvailability}
      />
    </div>
  );
};

// Component to display consolidated episode group with expand/collapse functionality
const ConsolidatedEpisodeCard: React.FC<ConsolidatedEpisodeCardProps> = ({
  group,
  onToggleExpansion,
  onTVShowClick,
  onCancelDownload,
}) => {
  const { enrichedTVShow, elementRef} = useCachedTVShowEnrichment(group.tvShow);
  const { downloadingEpisodes } = useDownloadingEpisodes();
  const expandedRef = React.useRef<HTMLDivElement>(null);

  // Handle clicks outside to collapse
  React.useEffect(() => {
    if (!group.isExpanded) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;

      // Don't collapse if clicking on another collapsed group card
      const isClickingAnotherGroup = target.closest('[data-collapsed-group="true"]');

      // Don't collapse if clicking inside a modal or portaled menu (both are portaled to document.body)
      const isClickingModal = target.closest('[role="dialog"]') || target.closest('.fixed.inset-0');
      const isClickingPortaledMenu = target.closest('[data-card-actions-menu]');

      if (expandedRef.current && !expandedRef.current.contains(target) && !isClickingAnotherGroup && !isClickingModal && !isClickingPortaledMenu) {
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

  // Use show poster as default
  const posterPath = enrichedTVShow?.poster_path || group.tvShow?.poster_path || null;

  // Get summary information about the episodes
  const wantedCount = group.episodes.filter(ep => ep.status === 'wanted').length;
  const acquiringCount = group.episodes.filter(ep => ep.status === 'acquiring').length;

  // Get overall status for the group (prioritize wanted > acquiring)
  const overallStatus = wantedCount > 0 ? 'wanted' : 'acquiring';

  // Aggregate torrent availability for the group
  const aggregatedTorrentInfo = React.useMemo(() => {
    const episodesWithTorrents = group.episodes.filter(ep => ep.torrent_count && ep.torrent_count > 0);

    if (episodesWithTorrents.length === 0) {
      return {
        totalTorrents: 0,
        averageHealth: 0,
        hasAnyTorrents: false,
        episodesWithTorrents: 0,
        totalEpisodes: group.episodes.length
      };
    }

    const totalTorrents = episodesWithTorrents.reduce((sum, ep) => sum + (ep.torrent_count || 0), 0);
    const averageHealth = Math.round(
      episodesWithTorrents.reduce((sum, ep) => sum + (ep.torrent_health_score || 0), 0) / episodesWithTorrents.length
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

  // Format date - m/d/yy format
  const formatDate = (date: Date | string) => {
    const d = new Date(date);
    const offsetMinutes = new Date().getTimezoneOffset();
    const localDate = new Date(d.getTime() - (offsetMinutes * 60 * 1000));
    return localDate.toLocaleDateString('en-US', {
      month: 'numeric',
      day: 'numeric',
      year: '2-digit'
    });
  };

  // Calculate aggregate download progress for episodes in this group
  const aggregatedProgress = React.useMemo(() => {
    const downloadingInGroup = group.episodes
      .map(ep => {
        // Use Number() to ensure consistent type comparison - IDs may come as strings or numbers
        return downloadingEpisodes.find(de =>
          Number(de.tmdbId) === Number(group.tvShow.id) &&
          Number(de.seasonNumber) === Number(ep.seasonNumber) &&
          Number(de.episodeNumber) === Number(ep.episodeNumber)
        );
      })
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
    // (deriveCardProgress also absorbs the string-vs-number coercion put.io's
    // '100.00' used to need here.)
    const perEpisode = downloadingInGroup.map(de => deriveCardProgress({
      status: de.putioTransfer.status,
      progress: Number(de.putioTransfer.progress),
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
    // group is stalled. If any episode is still making progress the aggregate
    // average will keep advancing, so an amber spinner would contradict the
    // visible motion.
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

  const showAggregatedStall = aggregatedProgress.isDownloading && aggregatedProgress.isAllStalled;

  if (group.isExpanded) {
    // Expanded view: show container with individual episode cards
    return (
      <div ref={elementRef} className="flex-shrink-0" data-expanded>
        <div
          ref={expandedRef}
          className="border-2 border-green-600/40 rounded-lg p-2 bg-white/10 backdrop-blur-xl backdrop-saturate-200 shadow-2xl shadow-black/60 ring-1 ring-white/20 transform transition-all duration-300 ease-out animate-in fade-in-0 slide-in-from-top-2"
        >
          <div className="flex gap-3 overflow-x-auto scrollbar-hide py-2 px-1">
            {group.episodes.map((request) => (
              <EpisodeRequestCard
                key={`episode-${request.id}`}
                request={request}
                onTVShowClick={onTVShowClick}
                onCancelDownload={onCancelDownload}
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
      <div className="relative">
        {/* Third layer (furthest back) */}
        <div className="absolute top-2 left-2 right-[-4px] bottom-[-4px] rounded-lg border-2 border-green-600/20 bg-plex-dark/60 -z-10 transition-all duration-300 lg:group-hover:top-4 lg:group-hover:left-4 lg:group-hover:right-[-8px] lg:group-hover:bottom-[-8px] lg:group-hover:border-green-600/30"></div>
        {/* Second layer (middle) */}
        <div className="absolute top-1 left-1 right-[-2px] bottom-[-2px] rounded-lg border-2 border-green-600/30 bg-plex-dark/80 -z-5 transition-all duration-300 lg:group-hover:top-2 lg:group-hover:left-2 lg:group-hover:right-[-4px] lg:group-hover:bottom-[-4px] lg:group-hover:border-green-600/40"></div>

        {/* Main poster card (front layer) */}
        <div className="relative overflow-hidden rounded-lg border-2 border-green-600/40 shadow-lg bg-plex-dark lg:hover:border-green-500 transition-all duration-300 lg:group-hover:translate-y-[-1px] lg:group-hover:shadow-2xl">
          <FadeInPoster
            posterPath={posterPath}
            alt={enrichedTVShow?.name || group.tvShow.name}
            className="w-full aspect-[2/3] object-contain"
            fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
          />

          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200"></div>

          {/* Download progress indicator for collapsed group */}
          {aggregatedProgress.isDownloading && (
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

          {/* Special consolidated status badge */}
          <div className="absolute top-2 right-2 z-10">
            <div className={`flex items-center px-2 py-1 rounded text-xs font-medium border-2 border-green-600/60 ${
              showAggregatedStall ? 'bg-amber-900/50 text-amber-300' : getStatusColor(overallStatus)
            }`}>
              {getStatusIcon(overallStatus)}
              <span className="ml-1">{showAggregatedStall ? 'Stalled' : getStatusText(overallStatus)}</span>
              {/* Show aggregated torrent count */}
              {aggregatedTorrentInfo.hasAnyTorrents && aggregatedTorrentInfo.totalTorrents > 0 && (
                <div className="ml-2 flex items-center space-x-1">
                  <div className="w-px h-3 bg-green-500/50"></div>
                  <SignalStrength
                    strength={aggregatedTorrentInfo.averageHealth}
                    count={aggregatedTorrentInfo.totalTorrents}
                    size="sm"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Expand indicator - Filter icon showing stack depth */}
          <div className="absolute bottom-2 left-2 z-5">
            <div className="bg-black/80 text-white p-1.5 rounded">
              {React.createElement(getEpisodeCountIcon(group.totalEpisodes), {
                className: "h-5 w-5 transition-transform duration-500 group-hover:scale-110"
              })}
            </div>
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
            const epReq = ep as EpisodeRequest;
            if (!epReq.episodeAirDate) return earliest;
            if (!earliest || !earliest.episodeAirDate) return epReq;
            return new Date(epReq.episodeAirDate) < new Date(earliest.episodeAirDate) ? epReq : earliest;
          }, group.episodes[0] as EpisodeRequest);

          return (
            <div className="text-gray-300 text-xs truncate" title={earliestEpisode.episodeTitle || `Episode ${earliestEpisode.episodeNumber}`}>
              {earliestEpisode.episodeTitle || `Episode ${earliestEpisode.episodeNumber}`}
            </div>
          );
        })()}

        {/* Line 3: Air date of earliest airing episode */}
        {group.episodes && group.episodes.length > 0 && (() => {
          // Find the earliest airing episode
          const earliestEpisode = group.episodes.reduce((earliest, ep) => {
            const epReq = ep as EpisodeRequest;
            if (!epReq.episodeAirDate) return earliest;
            if (!earliest || !earliest.episodeAirDate) return epReq;
            return new Date(epReq.episodeAirDate) < new Date(earliest.episodeAirDate) ? epReq : earliest;
          }, group.episodes[0] as EpisodeRequest);

          if (!earliestEpisode.episodeAirDate) return null;

          // Check if upcoming
          const isUpcoming = new Date(earliestEpisode.episodeAirDate) > new Date();
          const countdown = isUpcoming ? getEpisodeCountdownText(earliestEpisode.episodeAirDate) : null;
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

const EpisodeRequestCard: React.FC<EpisodeRequestCardProps> = ({ request, onTVShowClick, onCancelDownload }) => {
  const { enrichedTVShow, elementRef } = useCachedTVShowEnrichment(request.tvshow);
  const { downloadingEpisodes } = useDownloadingEpisodes();
  const { user } = useAuth();
  const { isTorrentSearchEnabled } = useSettings();
  const [showTorrentSearch, setShowTorrentSearch] = useState(false);

  // Check if this episode is currently being downloaded
  // Use Number() to ensure consistent type comparison - IDs may come as strings or numbers
  const downloadingEpisode = downloadingEpisodes.find(de =>
    Number(de.tmdbId) === Number(request.tvshow.id) &&
    Number(de.seasonNumber) === Number(request.seasonNumber) &&
    Number(de.episodeNumber) === Number(request.episodeNumber)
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

  // Get episode details from the season data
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

  // Format date function - m/d/yy format for Ready for Download
  const formatDate = (date: Date | string) => {
    const d = new Date(date);
    const offsetMinutes = new Date().getTimezoneOffset();
    const localDate = new Date(d.getTime() - (offsetMinutes * 60 * 1000));
    return localDate.toLocaleDateString('en-US', {
      month: 'numeric',
      day: 'numeric',
      year: '2-digit'
    });
  };

  // Format episode air date
  const formatEpisodeDate = (airDate: string | null): string | null => {
    if (!airDate) return null;

    if (isEpisodeUpcoming(airDate)) {
      const countdown = getEpisodeCountdownText(airDate);
      if (countdown) return countdown;
    }

    // Use m/d/yy format for past dates or when countdown fails
    const d = new Date(airDate);
    return d.toLocaleDateString('en-US', {
      month: 'numeric',
      day: 'numeric',
      year: '2-digit'
    });
  };

  return (
    <div
      ref={elementRef}
      className="cursor-pointer flex-shrink-0 w-36 sm:w-44"
      onClick={() => enrichedTVShow && onTVShowClick(enrichedTVShow, request.seasonNumber)}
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

          {/* Status badge - matching movie styling exactly */}
          <div className="absolute top-2 right-2 z-10">
            <div className={`px-2 py-0.5 rounded text-xs font-bold flex items-center space-x-1 shadow-lg ${
              isDownloaded || isDownloading
                ? transferBadgeClasses({ isDownloaded, isStalled, plexMissing })
                : getStatusColor(request.status)
            }`}>
              {getStatusIcon(request.status)}
              <span>{isDownloaded || isDownloading ? transferBadgeText({ isDownloaded, isStalled, plexMissing }) : getStatusText(request.status)}</span>

              {/* Show torrent count - only for ready (not downloading) episodes with count > 0 */}
              {!isDownloading && request.status === 'wanted' && (request.torrent_count ?? 0) > 0 && (
                <div className="ml-2 flex items-center space-x-1">
                  <div className="w-px h-3 bg-green-500/50"></div>
                  <SignalStrength
                    strength={request.torrent_health_score ?? 0}
                    count={request.torrent_count ?? undefined}
                    size="sm"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Download progress indicator */}
          {isDownloading && (
            <div
              data-testid="card-progress-ring"
              className="absolute inset-0 z-0 flex flex-col items-center justify-center gap-2 bg-black/60 pointer-events-none"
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

          {/* Episode identifier badge */}
          <div className="absolute bottom-2 left-2 z-5">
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
                {formatDate(request.requestedAt)}
              </div>
              {request.notes && (
                <div className="text-gray-400 text-xs truncate">
                  Note: {request.notes}
                </div>
              )}
            </div>
          </div>

          {/* Bottom right - Card actions menu */}
          <div className="absolute bottom-2 right-2 z-[20] opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
            <CardActionsMenu
              onTorrentSearch={user?.isAdmin && isTorrentSearchEnabled && request.status === 'wanted' ? () => setShowTorrentSearch(true) : undefined}
              canTorrentSearch={!!(user?.isAdmin && isTorrentSearchEnabled && request.status === 'wanted')}
              onCancelDownload={request.status === 'acquiring' && onCancelDownload ? () => {
                onCancelDownload(
                  [request.id],
                  formatEpisodeLabel(request.seasonNumber, request.episodeNumber)
                );
              } : undefined}
              canCancelDownload={request.status === 'acquiring'}
              isLoading={false}
            />
          </div>

      </div>

      {/* TV Show details outside the card */}
      <div className="pt-2 space-y-1">
        {/* Line 1: Show name */}
        <h3 className="text-white font-medium text-sm truncate" title={enrichedTVShow?.name || 'TV Show'}>
          {enrichedTVShow?.name || 'TV Show'}
        </h3>

        {/* Line 2: Episode name/title */}
        <div className="text-gray-300 text-xs truncate" title={episode?.name || request.episodeTitle || `Episode ${request.episodeNumber}`}>
          {episode?.name || request.episodeTitle || `Episode ${request.episodeNumber}`}
        </div>

        {/* Line 3: Air date countdown */}
        {airDate && (
          <div className="text-gray-400 text-xs">
            {(() => {
              const dateText = formatEpisodeDate(airDate);
              if (!dateText) return null;
              const showIcon = dateText.startsWith('Airs in');
              return (
                <span className="flex items-center gap-1">
                  {showIcon && (
                    <CalendarClock className="h-[1em] w-[1em] text-gray-400" />
                  )}
                  {dateText}
                </span>
              );
            })()}
          </div>
        )}
      </div>

      {/* Torrent Search Modal for Episode */}
      <TorrentSearchModal
        isOpen={showTorrentSearch}
        onClose={() => setShowTorrentSearch(false)}
        requestId={String(request.id)}
        movieTitle={`${enrichedTVShow?.name || 'TV Show'} ${formatEpisodeLabel(request.seasonNumber, request.episodeNumber)}`}
        movieYear={enrichedTVShow?.first_air_date ? String(new Date(enrichedTVShow.first_air_date).getFullYear()) : undefined}
        imdbId={enrichedTVShow?.imdb_id}
        episodeData={{
          showName: enrichedTVShow?.name || 'TV Show',
          season: request.seasonNumber,
          episode: request.episodeNumber
        }}
        onDownloadStart={() => {
          // Broadcast refresh to all useDownloadingEpisodes instances globally
          broadcastDownloadingEpisodesRefresh();
        }}
        torrentAvailability={request.torrent_count && request.torrent_count > 0 ? {
          count: request.torrent_count,
          bestQuality: null,
          bestSeeders: 0,
          healthScore: request.torrent_health_score ?? 0,
          lastChecked: new Date()
        } : undefined}
      />
    </div>
  );
};

export const ReadyForDownload: React.FC<ReadyForDownloadProps> = ({ title = 'Ready for Download', layout = 'shelf' }) => {
  const { requests, fetchRequests } = useRequests();
  const { episodeRequests, refetch: refetchEpisodeRequests } = useEpisodeRequests();
  const { user } = useAuth();
  const { navigateToMovie, navigateToTVShow, navigateToSeason } = useDetailsNavigation();
  const { sectionRef } = useSectionDetection('ready-for-download');
  const { subscribe } = useServerEvents();

  // State for managing expanded groups
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [cancelDownloadModal, setCancelDownloadModal] = useState<{
    episodeIds: string[];
    label: string;
  } | null>(null);
  const [isCancelingDownload, setIsCancelingDownload] = useState(false);

  // Listen for server-sent request changes and refresh to stay in sync
  React.useEffect(() => {
    const unsubscribe = subscribe('request:changed', () => {
      fetchRequests();
      refetchEpisodeRequests();
    });

    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]); // fetchRequests and refetchEpisodeRequests intentionally omitted to prevent re-subscriptions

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
        fetchRequests(),
        refetchEpisodeRequests()
      ]);
    } catch (error) {
      console.error('Failed to cancel episode download:', error);
    } finally {
      setIsCancelingDownload(false);
      setCancelDownloadModal(null);
    }
  };

  // Filter for movies that have torrent availability (count > 0) OR are acquiring/downloading
  // Deduplicate by request ID to prevent React key warnings from duplicate data
  const readyMovieRequests = React.useMemo(() => {
    const filtered = requests.filter(req =>
      (req.status === 'wanted' && req.acquisitionProvider !== 'radarr' && req.torrentAvailability != null && (req.torrentAvailability.count || 0) > 0) ||
      req.status === 'acquiring'
    );

    // Deduplicate by request ID - keep the first occurrence
    const seen = new Set<string>();
    return filtered.filter(req => {
      const key = String(req.id);
      if (seen.has(key)) {
        console.warn(`[ReadyForDownload] Duplicate movie request detected: ${key} for "${req.movie.title}"`);
        return false;
      }
      seen.add(key);
      return true;
    });
  }, [requests]);

  // Filter for episodes that have torrent availability (count > 0) OR are acquiring/downloading
  // Deduplicate by request ID to prevent React key warnings from duplicate data
  const readyEpisodeRequests = React.useMemo(() => {
    const filtered = episodeRequests.filter(req =>
      (req.status === 'wanted' && req.acquisitionProvider !== 'sonarr' && req.torrent_count != null && req.torrent_count > 0) ||
      req.status === 'acquiring'
    );

    // Deduplicate by request ID - keep the first occurrence
    const seen = new Set<string>();
    return filtered.filter(req => {
      const key = String(req.id);
      if (seen.has(key)) {
        console.warn(`[ReadyForDownload] Duplicate episode request detected: ${key} for S${req.seasonNumber}E${req.episodeNumber}`);
        return false;
      }
      seen.add(key);
      return true;
    });
  }, [episodeRequests]);

  // Group episode items by TV show ID for consolidation (matching UserRequests pattern)
  const { consolidatedGroups, individualEpisodes } = React.useMemo(() => {
    // Group episodes by TV show ID
    const episodesByShow = readyEpisodeRequests.reduce((acc, episode) => {
      const showId = episode.tvshow.id.toString();
      if (!acc[showId]) {
        acc[showId] = [];
      }
      acc[showId].push(episode);
      return acc;
    }, {} as Record<string, EpisodeRequest[]>);

    const groups: ConsolidatedEpisodeGroup[] = [];
    const individual: EpisodeRequest[] = [];

    Object.entries(episodesByShow).forEach(([showId, episodes]) => {
      if (episodes.length > 1) {
        // Multiple episodes from same show - create consolidated group
        groups.push({
          id: showId,
          tvShow: episodes[0].tvshow,
          episodes: episodes.sort((a, b) => {
            // Sort by season then episode number
            if (a.seasonNumber !== b.seasonNumber) {
              return a.seasonNumber - b.seasonNumber;
            }
            return a.episodeNumber - b.episodeNumber;
          }),
          totalEpisodes: episodes.length,
          isExpanded: expandedGroups.has(showId)
        });
      } else {
        // Single episode - keep as individual
        individual.push(...episodes);
      }
    });

    return { consolidatedGroups: groups, individualEpisodes: individual };
  }, [readyEpisodeRequests, expandedGroups]);

  // Calculate total count for display and scrolling
  const episodeCount = consolidatedGroups.length + individualEpisodes.length;
  const totalReadyCount = readyMovieRequests.length + episodeCount;
  const { scrollPosition, scrollbarWidth, scrollContainerRef } = useHorizontalScroll(totalReadyCount);

  // Handle expansion toggle for episode groups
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

  // Only show this section if there are ready items and user is admin
  if (!user?.isAdmin || totalReadyCount === 0) {
    return null;
  }



  return (
    <div ref={sectionRef} className="mb-8">
        <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <Download className="h-5 w-5 sm:h-6 sm:w-6 text-green-400 flex-shrink-0" />
            <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
            <span className="bg-green-400/20 text-green-400 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-xs sm:text-sm font-medium flex-shrink-0">
              {totalReadyCount}
            </span>
            <DevelopmentBadge sectionId="ready-for-download" />
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-green-400/50 to-transparent"></div>
        </div>

        <div
          ref={scrollContainerRef}
          className={layout === 'grid' ? REQUEST_CARD_GRID : REQUEST_CARD_SHELF}
        >
          {/* Movie requests */}
          {readyMovieRequests.map((request) => (
            <MovieRequestCard
              key={`movie-${request.id}-${request.movie.id}`}
              request={request}
              onMovieClick={handleMovieClick}
              fetchRequests={fetchRequests}
            />
          ))}

          {/* Consolidated episode groups */}
          {consolidatedGroups.map((group) => (
            <ConsolidatedEpisodeCard
              key={`consolidated-${group.id}`}
              group={group}
              onTVShowClick={handleTVShowClick}
              onToggleExpansion={handleToggleExpansion}
              onCancelDownload={openCancelDownloadModal}
            />
          ))}

          {/* Individual episode requests */}
          {individualEpisodes.map((request) => (
            <EpisodeRequestCard
              key={`episode-${request.id}-${request.tvshow.id}-s${request.seasonNumber}e${request.episodeNumber}`}
              request={request}
              onTVShowClick={handleTVShowClick}
              onCancelDownload={openCancelDownloadModal}
            />
          ))}
        </div>

        {/* Interactive horizontal scrollbar */}
        {layout === 'shelf' && totalReadyCount > 0 && scrollbarWidth < 100 && (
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