import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { TMDBIcon, Play, Check, Drama, Clock, X, Search } from '../../../shared/components/ui/icons';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { Episode } from '../../../shared/types';
import { Skeleton } from '../../../shared/components/ui/Skeleton';
import { WatchedIndicator } from '../../../shared/components/ui/WatchedIndicator';
import { CircularProgress } from '../../../shared/components/ui/CircularProgress';
import { TorrentSearchModal } from '../../../shared/components/modals/TorrentSearchModal';
import { useEpisodeWatchStatus } from '../hooks/useEpisodeWatchStatus';
import { useTVShowRequests } from '../../../shared/contexts/TVShowRequestContext';
import { useEpisodeRequests } from '../../../features/tv-shows/hooks/useEpisodeRequests';
import { useDownloadingEpisodes } from '../contexts/DownloadingEpisodesContext';
import { useAuth } from '../../authentication/AuthContext';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useDetailsDrawer, createEntryId } from '../../../shared/contexts/DetailsDrawerContext';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { getEpisodeCountdownText } from '../../../shared/utils/dateUtils';
import { getTransferStageCaption } from '../../../shared/utils/transferStageCaptions';
import { deriveCardProgress } from '../../../shared/utils/transferCardProgress';
import { apiClient } from '../../../shared/utils/apiClient';
import { ConfirmationModal } from '../../../shared/components/modals/ConfirmationModal';
import { formatEpisodeLabel } from '../../../shared/utils/tvShowTransformers';

interface EpisodeListProps {
  episodes: Episode[];
  loading?: boolean;
  error?: string;
  seasonNumber: number;
  tvShowId: number;
  onEpisodeSelect?: (season: number, episode: number, selected: boolean) => void;
  selectedEpisodes?: number[];
}

// Individual Episode Card component to use hooks
interface EpisodeCardProps {
  episode: Episode;
  isSelected: boolean;
  onEpisodeSelect?: (season: number, episode: number, selected: boolean) => void;
  tvShowId: number;
  seasonNumber: number;
}

const EpisodeCard: React.FC<EpisodeCardProps> = ({
  episode,
  isSelected,
  onEpisodeSelect,
  tvShowId,
  seasonNumber
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const watchStatus = useEpisodeWatchStatus(episode);

  // Calculate watch progress
  const hasWatchProgress = watchStatus.viewOffset && watchStatus.duration && watchStatus.duration > 0;
  const progressPercent = hasWatchProgress && watchStatus.viewOffset && watchStatus.duration
    ? Math.min((watchStatus.viewOffset / watchStatus.duration) * 100, 100)
    : 0;
  const isPartiallyWatched = hasWatchProgress && progressPercent >= 1 && progressPercent < 95;

  const { isEpisodeRequested, removeEpisodeFromRequest, requests } = useTVShowRequests();
  const { episodeRequests, refetch: refetchEpisodeRequests } = useEpisodeRequests();
  const { downloadingEpisodes, forceRefresh } = useDownloadingEpisodes();
  const { user } = useAuth();
  const [isCanceling, setIsCanceling] = useState(false);
  const [isCancelingDownload, setIsCancelingDownload] = useState(false);
  const [showCancelDownloadConfirm, setShowCancelDownloadConfirm] = useState(false);
  const [showTorrentSearch, setShowTorrentSearch] = useState(false);
  const { openDrawer } = useDetailsDrawer();
  const [isHovered, setIsHovered] = useState(false);
  const [showPlayer, setShowPlayer] = useState(false);
  const [isPlayButtonHovered, setIsPlayButtonHovered] = useState(false);

  // Viewport detection for mobile drawer vs desktop dropdown
  const { isMobile, isTablet } = useViewportDetection();
  const useBottomDrawer = isMobile || isTablet;

  // Menu state
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isDrawerAnimating, setIsDrawerAnimating] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 });
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Handle menu drawer open with animation (mobile/tablet)
  const openMenuDrawer = () => {
    setIsMenuOpen(true);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIsDrawerAnimating(true);
      });
    });
  };

  // Handle menu drawer close with animation (mobile/tablet)
  const closeMenuDrawer = () => {
    setIsDrawerAnimating(false);
    setTimeout(() => {
      setIsMenuOpen(false);
    }, 300);
  };

  // Calculate dropdown position (desktop)
  const calculateMenuPosition = () => {
    if (menuButtonRef.current) {
      const rect = menuButtonRef.current.getBoundingClientRect();
      setMenuPosition({
        top: rect.bottom + 8,
        left: rect.right - 192 // 192px is w-48 (12rem)
      });
    }
  };

  // Toggle menu based on viewport
  const toggleMenu = () => {
    if (useBottomDrawer) {
      if (isMenuOpen) {
        closeMenuDrawer();
      } else {
        openMenuDrawer();
      }
    } else {
      if (!isMenuOpen) {
        calculateMenuPosition();
      }
      setIsMenuOpen(!isMenuOpen);
    }
  };

  // Close menu when clicking outside or scrolling
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        menuButtonRef.current &&
        !menuButtonRef.current.contains(event.target as Node)
      ) {
        if (useBottomDrawer) {
          closeMenuDrawer();
        } else {
          setIsMenuOpen(false);
        }
      }
    };

    const handleScroll = () => {
      if (!useBottomDrawer) {
        setIsMenuOpen(false);
      }
    };

    if (isMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      if (!useBottomDrawer) {
        window.addEventListener('scroll', handleScroll, true);
      }
      window.addEventListener('resize', handleScroll);

      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
        window.removeEventListener('scroll', handleScroll, true);
        window.removeEventListener('resize', handleScroll);
      };
    }
  }, [isMenuOpen, useBottomDrawer]);

  // Check if this episode is already requested
  const isRequested = isEpisodeRequested(tvShowId, seasonNumber, episode.episode_number);

  // Check if this episode is currently being downloaded
  const downloadingEpisode = downloadingEpisodes.find(de =>
    de.tmdbId === tvShowId &&
    de.seasonNumber === seasonNumber &&
    de.episodeNumber === episode.episode_number
  );
  const isDownloading = !!downloadingEpisode;
  const downloadProgress = downloadingEpisode?.putioTransfer.progress || 0;
  const transferStatus = downloadingEpisode?.putioTransfer.status;
  // Ring value and completion flag both follow whichever system is actually
  // moving bytes: put.io during the put.io stages, the putio-plex-processor
  // during the final mile. Reading them off put.io alone is what used to draw a
  // green checkmark for up to 30 minutes before the file existed on the server.
  // See shared/utils/transferCardProgress.ts for the rules and the guarantee
  // that a transfer with no stage renders exactly as it always did.
  // `isDownloaded` drives only the ring's checkmark here: unlike the poster
  // cards, an episode row has no "Downloaded" badge.
  const { displayProgress, indeterminate, isDownloaded: transferComplete, plexMissing } = deriveCardProgress({
    status: transferStatus,
    progress: downloadingEpisode?.putioTransfer.progress,
    completionProgress: downloadingEpisode?.putioTransfer.completionProgress,
    stage: downloadingEpisode?.putioTransfer.stage,
    localProgress: downloadingEpisode?.putioTransfer.localProgress,
    plexMissing: downloadingEpisode?.putioTransfer.plexMissing,
  });
  // Whether put.io itself is finished — the question "is there still a put.io
  // transfer worth cancelling?", which is NOT the same question as "is the file
  // on the server?". Kept separate so that teaching the ring about the final
  // mile does not quietly hand admins a cancel button over a copy already in
  // progress on the media share.
  const isPutioComplete = isDownloading && transferStatus !== 'COMPLETING' && (
    downloadProgress >= 100 ||
    transferStatus === 'COMPLETED' ||
    (transferStatus === 'SEEDING' && downloadProgress >= 100)
  );
  // Caption for the "final mile" (put.io COMPLETED → file on the media share →
  // indexed by Plex). Null for the put.io stages and for any transfer with no
  // stage, which keeps the pre-existing rendering byte-for-byte.
  const stageCaption = getTransferStageCaption(downloadingEpisode?.putioTransfer.stage, {
    started: downloadingEpisode?.putioTransfer.localProgress != null,
    plexMissing,
  });

  // Check if the current user requested this episode
  // First check show-level requests (legacy)
  const userRequestedEpisodeFromShowRequest = user && requests.find(request =>
    request.tvshow.id === tvShowId &&
    request.requestedBy === user.username &&
    request.status !== 'rejected' &&
    request.requestedEpisodes &&
    request.requestedEpisodes[seasonNumber] &&
    request.requestedEpisodes[seasonNumber].includes(episode.episode_number)
  );

  // Also check episode-level requests (new system)
  const userRequestedEpisodeFromEpisodeRequest = user && episodeRequests.find(episodeRequest =>
    episodeRequest.tvshow.id === tvShowId &&
    episodeRequest.seasonNumber === seasonNumber &&
    episodeRequest.episodeNumber === episode.episode_number &&
    episodeRequest.requestedBy === user.username &&
    episodeRequest.status !== 'rejected'
  );

  // Admin lookup: find any episode request regardless of who requested it
  const adminEpisodeRequest = user?.isAdmin && !userRequestedEpisodeFromEpisodeRequest
    ? episodeRequests.find(episodeRequest =>
        episodeRequest.tvshow.id === tvShowId &&
        episodeRequest.seasonNumber === seasonNumber &&
        episodeRequest.episodeNumber === episode.episode_number &&
        episodeRequest.status !== 'rejected'
      )
    : null;

  const effectiveEpisodeRequest = userRequestedEpisodeFromEpisodeRequest || adminEpisodeRequest;

  const userRequestedEpisode = userRequestedEpisodeFromShowRequest || userRequestedEpisodeFromEpisodeRequest;
  // Only show cancel button for episode-level requests (new system)
  // Show-level requests can't have individual episodes cancelled
  const canCancelRequest = (userRequestedEpisodeFromEpisodeRequest && user) || !!adminEpisodeRequest;
  // Cancel goes through put.io; a Sonarr download is stopped by deleting the request.
  const canCancelDownload = !!(user?.isAdmin && isDownloading && (!isPutioComplete || plexMissing) && downloadingEpisode && downloadingEpisode.provider !== 'sonarr');
  
  // Find episode request with torrent availability data
  const episodeRequestWithTorrentData = episodeRequests.find(episodeRequest =>
    episodeRequest.tvshow.id === tvShowId &&
    episodeRequest.seasonNumber === seasonNumber &&
    episodeRequest.episodeNumber === episode.episode_number &&
    episodeRequest.status === 'wanted' &&
    (episodeRequest.torrent_count !== null && episodeRequest.torrent_count !== undefined)
  ) || (effectiveEpisodeRequest && effectiveEpisodeRequest.torrent_count !== null && effectiveEpisodeRequest.torrent_count !== undefined ? effectiveEpisodeRequest : null);
  
  const handleCancelRequest = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if ((!userRequestedEpisode && !adminEpisodeRequest) || !user || isCanceling) return;

    setIsCanceling(true);
    try {
      // Only handle episode-level requests (new system)
      // Show-level requests (legacy) are not supported for individual episode cancellation
      if (effectiveEpisodeRequest) {
        // Episode-level request - delete the individual episode request
        await removeEpisodeFromRequest(effectiveEpisodeRequest.id.toString(), seasonNumber, episode.episode_number);

        // Refresh episode requests to update UI immediately
        await refetchEpisodeRequests();
      } else if (userRequestedEpisodeFromShowRequest) {
        // Legacy show-level request - can't delete individual episodes from these
        console.warn('Cannot cancel individual episodes from show-level requests. User must cancel entire show request.');
        // TODO: Show user message that they need to cancel the entire show request
      }
    } catch (error) {
      console.error('Failed to cancel episode request:', error);
    } finally {
      setIsCanceling(false);
    }
  };

  const handleCancelDownload = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user?.isAdmin || !downloadingEpisode || isCancelingDownload) return;
    setShowCancelDownloadConfirm(true);
  };

  const handleConfirmCancelDownload = async () => {
    if (!downloadingEpisode) return;
    try {
      setIsCancelingDownload(true);
      await apiClient.cancelDownload(String(downloadingEpisode.id));
      await refetchEpisodeRequests();
      await forceRefresh();
    } catch (error) {
      console.error('Failed to cancel download:', error);
    } finally {
      setIsCancelingDownload(false);
      setShowCancelDownloadConfirm(false);
    }
  };
  
  const formatAirDate = (dateString?: string): string => {
    if (!dateString) return 'TBA';
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return 'TBA';
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    } catch {
      return 'TBA';
    }
  };

  const formatRuntime = (runtime?: number | null): string => {
    if (!runtime) return '';
    return `${runtime}m`;
  };

  // Helper function to check if episode is upcoming (not yet aired)
  const isEpisodeUpcoming = (airDate: string | null): boolean => {
    if (!airDate) return false;
    const today = new Date();
    const episodeDate = new Date(airDate);
    return episodeDate > today;
  };

  const isAvailableOnPlex = episode.isAvailableOnPlex;
  const isUpcoming = isEpisodeUpcoming(episode.air_date);
  const stillUrl = episode.still_path
    ? `https://image.tmdb.org/t/p/w300${episode.still_path}`
    : null;

  // Compute desktop detection from existing viewport hook
  const isDesktop = !isMobile && !isTablet;
  const showPlayOverlay = isDesktop && isAvailableOnPlex && isHovered;

  // Determine if episode can be selected (not on Plex and not already requested)
  const canSelect = !isAvailableOnPlex && !isRequested;

  // Navigate to episode details (only for available episodes on Plex)
  const handleEpisodeDetails = (e: React.MouseEvent) => {
    e.stopPropagation();

    // Only navigate to details if episode is available on Plex
    // Unavailable episodes keep selection behavior for requesting
    if (!isAvailableOnPlex) return;

    if (useBottomDrawer) {
      // Mobile/tablet: Open drawer
      openDrawer({
        id: createEntryId('episode', tvShowId, seasonNumber, episode.episode_number),
        type: 'episode',
        contentId: tvShowId,
        seasonNumber,
        episodeNumber: episode.episode_number,
        data: null, // Will be loaded by EpisodeDetailsContent
        title: formatEpisodeLabel(seasonNumber, episode.episode_number),
      }, location.pathname);
    } else {
      // Desktop: Navigate to page
      navigate(`/tv/${tvShowId}/season/${seasonNumber}/episode/${episode.episode_number}`);
    }
  };

  const handlePlayEpisode = (e: React.MouseEvent) => {
    e.stopPropagation();

    if (!isAvailableOnPlex || !watchStatus.plexRatingKey) return;

    setShowPlayer(true);
  };

  const handleCardTouch = (e: React.MouseEvent) => {
    if (isAvailableOnPlex) {
      handleEpisodeDetails(e);
    } else if (canSelect && onEpisodeSelect) {
      onEpisodeSelect(seasonNumber, episode.episode_number, !isSelected);
    }
  };

  return (
    <>
      {/* Horizontal Row Layout - shown on all screens */}
      <div
        className="flex group"
        onClick={handleCardTouch}
        role={isAvailableOnPlex ? 'button' : undefined}
      >
        <div className={`flex w-full items-start transition-all duration-200 ${
          isAvailableOnPlex
            ? 'opacity-60 cursor-pointer'
            : isRequested
            ? 'opacity-90'
            : isSelected
            ? ''
            : 'cursor-pointer'
        }`}>
          {/* Thumbnail with Episode Badge - dynamic width based on viewport */}
          <div
            className={`relative flex-shrink-0 w-[30%] min-w-[120px] max-w-[200px] lg:min-w-[160px] lg:max-w-[240px] aspect-[16/10] rounded-lg overflow-hidden ${
              isAvailableOnPlex ? 'cursor-pointer' : ''
            }`}
            onClick={isAvailableOnPlex ? handleEpisodeDetails : undefined}
            onMouseEnter={isDesktop && isAvailableOnPlex ? () => setIsHovered(true) : undefined}
            onMouseLeave={isDesktop && isAvailableOnPlex ? () => setIsHovered(false) : undefined}
          >
            {stillUrl ? (
              <img
                src={stillUrl}
                alt={episode.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-plex-gray flex items-center justify-center">
                <Drama className="w-8 h-8 text-gray-500" />
              </div>
            )}

            {/* Download progress indicator */}
            {isDownloading && !isAvailableOnPlex && isRequested && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/60 z-15">
                <CircularProgress
                  progress={displayProgress}
                  indeterminate={indeterminate}
                  complete={transferComplete}
                  warning={plexMissing}
                  status={transferStatus}
                  isStalled={downloadingEpisode?.putioTransfer.isStalled ?? false}
                  size={50}
                  strokeWidth={3}
                  className="drop-shadow-lg"
                />
                {/* With no caption this column has a single centred child, so
                    the ring lands exactly where `items-center justify-center`
                    put it. Smaller than the poster cards' caption: the still
                    thumbnail is only ~75px tall at its narrowest. */}
                {stageCaption && (
                  <span
                    data-testid="card-stage-caption"
                    className="px-1 text-center text-[9px] leading-tight text-gray-200 drop-shadow-lg"
                  >
                    {stageCaption}
                  </span>
                )}
              </div>
            )}

            {/* Desktop play overlay - appears on hover for available episodes */}
            {showPlayOverlay && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/60 z-10">
                <button
                  onClick={(e) => {
                    e.stopPropagation(); // Don't trigger handleEpisodeDetails
                    handlePlayEpisode(e);
                  }}
                  onMouseEnter={() => setIsPlayButtonHovered(true)}
                  onMouseLeave={() => setIsPlayButtonHovered(false)}
                  disabled={!watchStatus.plexRatingKey}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed ${
                    isPlayButtonHovered
                      ? 'bg-plex-orange'
                      : 'bg-transparent ring-2 ring-inset ring-white'
                  }`}
                  aria-label="Play episode"
                >
                  <Play
                    className={`w-5 h-5 ml-0.5 transition-colors duration-200 ${
                      isPlayButtonHovered ? 'text-black' : 'text-white'
                    }`}
                    fill="currentColor"
                  />
                </button>
              </div>
            )}

            {/* Episode Number Badge - positioned in top-right with status indicator */}
            <div className="absolute top-1.5 right-1.5 z-[5]">
              <div className={`flex items-center space-x-1 px-1.5 py-0.5 rounded-md font-bold text-xs md:text-sm shadow-lg ${
                isSelected && !isAvailableOnPlex && !isRequested
                  ? 'bg-plex-orange/90 text-black'
                  : isRequested && !isAvailableOnPlex
                  ? 'bg-yellow-900/80 text-yellow-300 border border-yellow-600/50'
                  : isAvailableOnPlex
                  ? 'bg-green-900/80 text-green-300 border border-green-600/50'
                  : 'bg-black/80 text-white'
              }`}>
                {isSelected && !isAvailableOnPlex && !isRequested && (
                  <Check className="w-3 h-3 md:w-3.5 md:h-3.5" />
                )}
                {isRequested && !isAvailableOnPlex && (
                  <Clock className="w-3 h-3 md:w-3.5 md:h-3.5" />
                )}
                {isAvailableOnPlex && (
                  <Check className="w-3 h-3 md:w-3.5 md:h-3.5" />
                )}
                <span>E{episode.episode_number}</span>
              </div>
            </div>

            {/* Watched indicator - top right (for fully watched episodes, only if available on Plex) */}
            {isAvailableOnPlex && watchStatus.isWatched && (
              <WatchedIndicator
                isEpisodeWatched={watchStatus.isWatched}
                className="absolute top-1.5 right-12 z-[5]"
                size="small"
              />
            )}

            {/* Progress bar for partially watched episodes */}
            {isPartiallyWatched && !watchStatus.isWatched && (
              <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/30 z-[5]">
                <div
                  className="h-full bg-plex-orange"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            )}
          </div>

          {/* Episode Metadata */}
          <div className="flex-1 pl-3 md:pl-4 py-1 min-w-0">
            {/* Title */}
            <h4 className={`font-semibold text-sm md:text-base leading-tight truncate ${
              isAvailableOnPlex ? 'text-gray-400' : 'text-white'
            }`} title={episode.name}>
              {episode.name}
            </h4>

            {/* Air Date, Runtime, and Rating */}
            <div className={`flex items-center flex-wrap gap-x-2 text-xs md:text-sm mt-0.5 ${
              isAvailableOnPlex ? 'text-gray-500' : 'text-gray-400'
            }`}>
              <span className={`flex items-center gap-1 ${isUpcoming && !isAvailableOnPlex ? 'text-blue-400 font-medium' : ''}`}>
                {isUpcoming && !isAvailableOnPlex && getEpisodeCountdownText(episode.air_date) && (
                  <Clock className="w-3 h-3 md:w-3.5 md:h-3.5" />
                )}
                {isUpcoming && !isAvailableOnPlex && getEpisodeCountdownText(episode.air_date)
                  ? getEpisodeCountdownText(episode.air_date)
                  : formatAirDate(episode.air_date)
                }
              </span>
              {episode.runtime && (
                <>
                  <span className="text-gray-600">•</span>
                  <span>{formatRuntime(episode.runtime)}</span>
                </>
              )}
              {isValidTmdbRating(episode.vote_average) && (
                <>
                  <span className="text-gray-600">•</span>
                  <span className="flex items-center gap-1">
                    <TMDBIcon className="w-4 h-4 md:w-5 md:h-5" />
                    <span className={isAvailableOnPlex ? '' : 'text-white'}>{formatTmdbRatingAsPercentage(episode.vote_average)}</span>
                  </span>
                </>
              )}
            </div>

            {/* Description - truncated to 2 lines */}
            {episode.overview && (
              <p className={`text-xs md:text-sm mt-1 line-clamp-2 ${
                isAvailableOnPlex ? 'text-gray-500' : 'text-gray-400'
              }`}>
                {episode.overview}
              </p>
            )}
          </div>

          {/* Right section: Checkbox + More button */}
          <div className="flex-shrink-0 pl-2 md:pl-3 self-center flex items-center space-x-2">
            {/* Selection Checkbox */}
            {onEpisodeSelect && !isAvailableOnPlex && (
              <div
                className={`w-6 h-6 md:w-7 md:h-7 rounded-md border-2 flex items-center justify-center transition-all duration-200 shadow-lg ${
                  isRequested
                    ? 'bg-plex-orange/40 border-transparent cursor-not-allowed'
                    : isSelected
                    ? 'bg-plex-orange border-plex-orange'
                    : 'bg-black/30 border-gray-500 hover:border-gray-400'
                }`}
                title={isRequested ? 'Already requested' : isSelected ? 'Selected - click to deselect' : 'Click to select for request'}
              >
                {(isRequested || isSelected) && (
                  <Check className={`w-3.5 h-3.5 md:w-4 md:h-4 ${isRequested ? 'text-black/50' : 'text-black'}`} />
                )}
              </div>
            )}

            {/* More Actions Button - only show when there are actions */}
            {(canCancelRequest || canCancelDownload || (user?.isAdmin && isRequested && effectiveEpisodeRequest)) && !isAvailableOnPlex && (
              <button
                ref={menuButtonRef}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMenu();
                }}
                className="w-6 h-6 md:w-7 md:h-7 flex items-center justify-center text-gray-400 hover:text-white transition-colors"
                title="More actions"
              >
                {/* Vertical three dots */}
                <div className="flex flex-col items-center justify-center space-y-0.5">
                  <div className="w-1 h-1 bg-current rounded-full"></div>
                  <div className="w-1 h-1 bg-current rounded-full"></div>
                  <div className="w-1 h-1 bg-current rounded-full"></div>
                </div>
              </button>
            )}
          </div>
        </div>

        {/* Mobile/Tablet: Bottom Drawer */}
        {isMenuOpen && useBottomDrawer && createPortal(
          <div className="fixed inset-0 z-[9999]">
            {/* Backdrop */}
            <div
              className={`absolute inset-0 bg-black/60 transition-opacity duration-300 ${
                isDrawerAnimating ? 'opacity-100' : 'opacity-0'
              }`}
              onClick={closeMenuDrawer}
            />
            {/* Drawer */}
            <div
              ref={menuRef}
              className={`drawer-content absolute bottom-0 left-0 right-0 bg-gray-900 rounded-t-2xl shadow-2xl transform transition-transform duration-300 ease-out ${
                isDrawerAnimating ? 'translate-y-0' : 'translate-y-full'
              }`}
            >
              {/* Handle bar */}
              <div className="flex justify-center pt-3 pb-2">
                <div className="w-10 h-1 bg-gray-600 rounded-full" />
              </div>

              {/* Episode info header */}
              <div className="px-4 pb-3 border-b border-gray-700">
                <p className="text-white font-medium text-sm">Episode {episode.episode_number}</p>
                <p className="text-gray-400 text-xs truncate">{episode.name}</p>
              </div>

              {/* Actions */}
              <div className="px-4 pb-8 pt-3">
                {/* Cancel Download */}
                {canCancelDownload && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCancelDownload(e);
                      closeMenuDrawer();
                    }}
                    disabled={isCancelingDownload}
                    className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-red-300 bg-red-900/20 hover:bg-red-900/40 disabled:opacity-50"
                  >
                    {isCancelingDownload ? (
                      <div className="w-5 h-5 border-2 border-red-300 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                    ) : (
                      <X className="w-5 h-5 flex-shrink-0" />
                    )}
                    <span>{isCancelingDownload ? 'Canceling Download...' : 'Cancel Download'}</span>
                  </button>
                )}

                {/* Cancel Request */}
                {canCancelRequest && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCancelRequest(e);
                      closeMenuDrawer();
                    }}
                    disabled={isCanceling}
                    className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-red-300 bg-red-900/20 hover:bg-red-900/40 disabled:opacity-50"
                  >
                    {isCanceling ? (
                      <div className="w-5 h-5 border-2 border-red-300 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                    ) : (
                      <X className="w-5 h-5 flex-shrink-0" />
                    )}
                    <span>{isCanceling ? 'Canceling...' : 'Cancel Request'}</span>
                  </button>
                )}

                {/* Admin Torrent Search */}
                {user?.isAdmin && isRequested && effectiveEpisodeRequest && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowTorrentSearch(true);
                      closeMenuDrawer();
                    }}
                    className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-orange-300 bg-orange-900/20 hover:bg-orange-900/40"
                  >
                    <Search className="w-5 h-5 flex-shrink-0" />
                    <span>Search Torrents</span>
                  </button>
                )}
              </div>
              {/* Safe area padding for devices with home indicator */}
              <div className="h-safe-area-inset-bottom" />
            </div>
          </div>,
          document.body
        )}

        {/* Desktop: Floating Dropdown Menu */}
        {isMenuOpen && !useBottomDrawer && createPortal(
          <div
            ref={menuRef}
            className="fixed w-48 bg-gray-800 border border-gray-600 rounded-lg shadow-xl z-[9999]"
            style={{
              top: menuPosition.top,
              left: menuPosition.left
            }}
          >
            <div className="py-2">
              {/* Cancel Download */}
              {canCancelDownload && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCancelDownload(e);
                    setIsMenuOpen(false);
                  }}
                  disabled={isCancelingDownload}
                  className="w-full px-4 py-3 flex items-center space-x-3 text-left text-sm transition-colors text-red-300 hover:bg-red-900/30 hover:text-red-200 disabled:opacity-50"
                >
                  {isCancelingDownload ? (
                    <div className="w-4 h-4 border-2 border-red-300 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                  ) : (
                    <X className="w-4 h-4 flex-shrink-0" />
                  )}
                  <span>{isCancelingDownload ? 'Canceling Download...' : 'Cancel Download'}</span>
                </button>
              )}

              {/* Cancel Request */}
              {canCancelRequest && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCancelRequest(e);
                    setIsMenuOpen(false);
                  }}
                  disabled={isCanceling}
                  className="w-full px-4 py-3 flex items-center space-x-3 text-left text-sm transition-colors text-red-300 hover:bg-red-900/30 hover:text-red-200 disabled:opacity-50"
                >
                  {isCanceling ? (
                    <div className="w-4 h-4 border-2 border-red-300 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                  ) : (
                    <X className="w-4 h-4 flex-shrink-0" />
                  )}
                  <span>{isCanceling ? 'Canceling...' : 'Cancel Request'}</span>
                </button>
              )}

              {/* Admin Torrent Search */}
              {user?.isAdmin && isRequested && effectiveEpisodeRequest && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowTorrentSearch(true);
                    setIsMenuOpen(false);
                  }}
                  className="w-full px-4 py-3 flex items-center space-x-3 text-left text-sm transition-colors text-gray-300 hover:bg-gray-700 hover:text-white"
                >
                  <Search className="w-4 h-4 flex-shrink-0" />
                  <span>Search Torrents</span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}

        {/* Torrent Search Modal */}
        {user?.isAdmin && isRequested && !isAvailableOnPlex && effectiveEpisodeRequest && (
          <TorrentSearchModal
            isOpen={showTorrentSearch}
            onClose={() => setShowTorrentSearch(false)}
            requestId={effectiveEpisodeRequest.id.toString()}
            movieTitle={effectiveEpisodeRequest.tvshow.name}
            episodeData={{
              showName: effectiveEpisodeRequest.tvshow.name,
              season: seasonNumber,
              episode: episode.episode_number
            }}
            onDownloadStart={() => {}}
            torrentAvailability={
              episodeRequestWithTorrentData ? {
                count: episodeRequestWithTorrentData.torrent_count ?? 0,
                bestQuality: episodeRequestWithTorrentData.torrent_best_quality ?? null,
                bestSeeders: episodeRequestWithTorrentData.torrent_best_seeders ?? 0,
                healthScore: episodeRequestWithTorrentData.torrent_health_score ?? 0,
                lastChecked: episodeRequestWithTorrentData.torrent_last_checked ?? new Date()
              } : undefined
            }
          />
        )}

        {/* Episode player modal - rendered via portal to escape drawer context */}
        {watchStatus.plexRatingKey && createPortal(
          <PlexPlayerModal
            isOpen={showPlayer}
            onClose={() => {
              setShowPlayer(false);
            }}
            ratingKey={watchStatus.plexRatingKey}
            title={`${formatEpisodeLabel(seasonNumber, episode.episode_number)} - ${episode.name}`}
          />,
          document.body
        )}

        <ConfirmationModal
          isOpen={showCancelDownloadConfirm}
          onClose={() => setShowCancelDownloadConfirm(false)}
          onConfirm={handleConfirmCancelDownload}
          title="Cancel Download"
          message={`Cancel download for ${formatEpisodeLabel(seasonNumber, episode.episode_number)}${episode.name ? ` "${episode.name}"` : ''}? The episode will return to wanted status.`}
          confirmText="Cancel Download"
          cancelText="Keep Downloading"
          type="warning"
          isLoading={isCancelingDownload}
        />
      </div>
    </>
  );
};

export const EpisodeList: React.FC<EpisodeListProps> = ({
  episodes,
  loading = false,
  error,
  seasonNumber,
  tvShowId,
  onEpisodeSelect,
  selectedEpisodes = []
}) => {
  if (loading) {
    return (
      <div className="flex flex-col divide-y divide-white/10">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex w-full items-start py-3 first:pt-0 last:pb-0">
            {/* Thumbnail skeleton - dynamic width */}
            <div className="relative flex-shrink-0 w-[30%] min-w-[120px] max-w-[200px] lg:min-w-[160px] lg:max-w-[240px] aspect-[16/10] rounded-lg overflow-hidden">
              <Skeleton className="w-full h-full" variant="rectangular" />
              {/* Episode badge skeleton - top right */}
              <div className="absolute top-1.5 right-1.5">
                <Skeleton className="w-10 h-5 rounded-md" variant="rectangular" />
              </div>
            </div>

            {/* Metadata skeleton */}
            <div className="flex-1 pl-3 md:pl-4 py-1">
              <Skeleton className="h-4 md:h-5 w-3/4 mb-1" variant="text" />
              <Skeleton className="h-3 md:h-4 w-24 mb-2" variant="text" />
              <Skeleton className="h-3 md:h-4 w-full mb-1" variant="text" />
              <Skeleton className="h-3 md:h-4 w-2/3" variant="text" />
            </div>

            {/* Checkbox skeleton */}
            <div className="flex-shrink-0 pl-2 md:pl-3">
              <Skeleton className="w-6 h-6 md:w-7 md:h-7 rounded-md" variant="rectangular" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-center">
        <p className="text-red-400 text-sm">{error}</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-2 text-plex-orange hover:text-plex-orange-light text-sm underline"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!episodes.length) {
    return (
      <div className="p-6 text-center">
        <Play className="w-8 h-8 text-gray-500 mx-auto mb-2" />
        <p className="text-gray-400 text-sm">No episodes available</p>
      </div>
    );
  }

  // Sort episodes descending (newest episodes first)
  const sortedEpisodesDesc = [...episodes].sort((a, b) => b.episode_number - a.episode_number);

  return (
    <div className="flex flex-col divide-y divide-white/10">
      {sortedEpisodesDesc.map((episode) => {
        const isSelected = selectedEpisodes.includes(episode.episode_number);

        return (
          <div key={episode.episode_number} className="py-3 first:pt-0 last:pb-0">
            <EpisodeCard
              episode={episode}
              isSelected={isSelected}
              onEpisodeSelect={onEpisodeSelect}
              tvShowId={tvShowId}
              seasonNumber={seasonNumber}
            />
          </div>
        );
      })}
    </div>
  );
};