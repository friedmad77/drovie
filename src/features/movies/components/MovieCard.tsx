import React, { useState, useCallback } from 'react';
import { TMDBIcon, Clock, Film, Loader2, X, Download, Plus, Check, Play } from '../../../shared/components/ui/icons';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { Button } from '../../../shared/components/ui/Button';
import { RottenTomatoesIcon } from '../../../shared/components/ui/RottenTomatoesIcon';
import { Movie } from '../../../shared/types';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useAuth } from '../../authentication/AuthContext';
import { useUI } from '../../../shared/contexts/UIContext';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { useCachedEnrichment } from '../../../features/movies/hooks/useCachedEnrichment';
import { useDownloadingMovies } from '../../../features/movies/contexts/DownloadingMoviesContext';
import { useBatchedMovieWatchStatus } from '../../../features/movies/hooks/useBatchedMovieWatchStatus';
import { CircularProgress } from '../../../shared/components/ui/CircularProgress';
import { PlexAvailabilityBadge, EarmarkWanted } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { WatchedIndicator } from '../../../shared/components/ui/WatchedIndicator';
import { WatchProgressBar } from '../../../shared/components/ui/WatchProgressBar';
import { CardActionsMenu } from '../../../shared/components/ui/CardActionsMenu';
import { CardThumbs } from '../../personalization/components/CardThumbs';
import { useCardTasteActions } from '../../personalization/hooks/useCardTasteActions';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { getTransferStageCaption } from '../../../shared/utils/transferStageCaptions';
import { deriveCardProgress } from '../../../shared/utils/transferCardProgress';
import { apiClient } from '../../../shared/utils/apiClient';
import { REQUEST_STATUS_LABELS } from '../../../shared/utils/requestStatusLabels';
import { requestFailureMessage } from '../../../shared/utils/requestFailureMessage';

interface MovieCardProps {
  movie: Movie;
  onClick?: () => void;
  showGenres?: boolean;
  showRating?: boolean;
  /**
   * When true, render Rotten Tomatoes before TMDB in the ratings row.
   * (Used by search result cards to place RT left of TMDB.)
   */
  preferRottenTomatoesLeft?: boolean;
  onRequestMovie?: () => Promise<void>;
  onCancelRequest?: () => Promise<void>;
  listPosition?: number;
  /**
   * When true, hides the hover-only card actions menu overlay.
   * Intended for contexts like pinned lists on the discover page.
   */
  hideCardActionsMenu?: boolean;
  /**
   * When true, hides the bottom request button area (Request / Already Requested / On Plex).
   * Defaults to mirroring hideCardActionsMenu for backward compatibility.
   */
  hideRequestButton?: boolean;
}

export const MovieCard: React.FC<MovieCardProps> = ({
  movie,
  onClick,
  onRequestMovie,
  onCancelRequest,
  listPosition,
  preferRottenTomatoesLeft = false,
  hideCardActionsMenu = false,
  hideRequestButton = hideCardActionsMenu
}) => {
  const { isMovieRequested, getMovieRequestStatus, requests, addRequestWithAvailability, deleteRequest, fetchRequests } = useRequests();
  const { user } = useAuth();
  const { state: { modals }, modals: { openProcessingModal, updateProcessingModal } } = useUI();
  const { downloadingMovies, forceRefresh } = useDownloadingMovies();
  const [isRequesting, setIsRequesting] = useState(false);
  const [isCanceling, setIsCanceling] = useState(false);
  const [isCancelingDownload, setIsCancelingDownload] = useState(false);
  const [showPlayer, setShowPlayer] = useState(false);
  const [isPlayButtonHovered, setIsPlayButtonHovered] = useState(false);
  
  // Use lazy enrichment for movie data
  const { enrichedMovie, elementRef } = useCachedEnrichment(movie);

  const tasteActions = useCardTasteActions(enrichedMovie?.id, 'movie');

  // Use optimized watch status hook
  const watchStatus = useBatchedMovieWatchStatus(enrichedMovie?.id);

  // Check if this movie is currently being downloaded
  const downloadingMovie = downloadingMovies.find(dm => dm.tmdbId === enrichedMovie.id);
  const isDownloading = !!downloadingMovie;
  const downloadProgress = downloadingMovie?.putioTransfer.progress || 0;
  const transferStatus = downloadingMovie?.putioTransfer.status;
  // Ring value and completion flag both follow whichever system is actually
  // moving bytes: put.io during the put.io stages, the putio-plex-processor
  // during the final mile. Reading them off put.io alone is what used to draw a
  // green checkmark for up to 30 minutes before the file existed on the server.
  // See shared/utils/transferCardProgress.ts for the rules and the guarantee
  // that a transfer with no stage renders exactly as it always did.
  const { displayProgress, indeterminate, isDownloaded: transferComplete, plexMissing } = deriveCardProgress({
    status: transferStatus,
    progress: downloadingMovie?.putioTransfer.progress,
    completionProgress: downloadingMovie?.putioTransfer.completionProgress,
    stage: downloadingMovie?.putioTransfer.stage,
    localProgress: downloadingMovie?.putioTransfer.localProgress,
    plexMissing: downloadingMovie?.putioTransfer.plexMissing,
  });
  const isDownloaded = isDownloading && transferComplete;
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
  const stageCaption = getTransferStageCaption(downloadingMovie?.putioTransfer.stage, {
    started: downloadingMovie?.putioTransfer.localProgress != null,
    plexMissing,
  });

  // All hooks must be called before early returns
  const isRequested = isMovieRequested(enrichedMovie.id);
  
  // Find the request for this movie (for cancel functionality)
  const movieRequest = requests.find(request => 
    request.movie.id === enrichedMovie.id && request.status !== 'rejected'
  );
  
  // Check if user can cancel this request - can't cancel fulfilled requests
  const canCancelRequest = !!(movieRequest && user && (
    user.isAdmin || movieRequest.requestedBy === user.username
  ) && !['available', 'downloaded'].includes(movieRequest.status));

  // Cancel goes through put.io; a Radarr download is stopped by deleting the request.
  const canCancelDownload = !!(user?.isAdmin && isDownloading && (!isPutioComplete || plexMissing) && downloadingMovie && downloadingMovie.provider !== 'radarr');

  const handleCancelDownload = useCallback(async () => {
    if (!user?.isAdmin || !downloadingMovie || isCancelingDownload) return;

    const confirmed = window.confirm(`Cancel download for "${downloadingMovie.title}"?`);
    if (!confirmed) return;

    try {
      setIsCancelingDownload(true);
      await apiClient.cancelDownload(String(downloadingMovie.id));
      await fetchRequests();
      await forceRefresh();
    } catch (error) {
      console.error('Failed to cancel download:', error);
    } finally {
      setIsCancelingDownload(false);
    }
  }, [user?.isAdmin, downloadingMovie, isCancelingDownload, fetchRequests, forceRefresh]);


  const handleRequestMovie = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isRequesting) return;
    
    // Show processing modal and use addRequestWithAvailability for torrent checking
    openProcessingModal(enrichedMovie.title, enrichedMovie.poster_path || undefined);
    updateProcessingModal({
      steps: [
        { id: 'create', label: 'Creating request...', status: 'pending' },
        { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
      ],
      torrentAvailability: undefined,
      isComplete: false
    });
    
    try {
      setIsRequesting(true);
      if (onRequestMovie) {
        await onRequestMovie();
      } else {
        // Use addRequestWithAvailability to get torrent availability info
        await addRequestWithAvailability(
          enrichedMovie,
          undefined, // no notes from card
          (step: string, data?: unknown) => {
            if (step === 'creating') {
              updateProcessingModal({
                steps: [
                  { id: 'create', label: 'Creating request...', status: 'processing' },
                  { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
                ]
              });
            } else if (step === 'checking-availability') {
              updateProcessingModal({
                steps: [
                  { id: 'create', label: 'Creating request...', status: 'completed' },
                  { id: 'availability', label: 'Checking torrent availability...', status: 'processing' }
                ]
              });
            } else if (step === 'completed') {
              const result = data as { count?: number; healthScore?: number; bestQuality?: string | null; bestSeeders?: number };  // The torrentAvailability data from backend
              const torrentResult = result ? {
                count: result.count || 0,
                healthScore: result.healthScore || 0,
                bestQuality: result.bestQuality || null,
                bestSeeders: result.bestSeeders || 0
              } : undefined;
              
              updateProcessingModal({
                steps: [
                  { id: 'create', label: 'Creating request...', status: 'completed' },
                  { id: 'availability', label: 'Checking torrent availability...', status: 'completed' }
                ],
                torrentAvailability: torrentResult,
                isComplete: true
              });
            }
          }
        );
      }
    } catch (error) {
      console.error('Failed to request movie:', error);
      const currentSteps = modals.processingModal.steps || [];
      updateProcessingModal({
        steps: currentSteps.map(s => ({
          ...s,
          status: s.status === 'processing' ? 'error' as const : s.status,
          errorMessage: s.status === 'processing' ? requestFailureMessage(error) : undefined
        })),
        isComplete: true
      });
    } finally {
      setIsRequesting(false);
    }
  }, [enrichedMovie, onRequestMovie, addRequestWithAvailability, isRequesting, openProcessingModal, updateProcessingModal, modals.processingModal.steps]);

  const handleCancelRequest = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCanceling || !movieRequest) return;
    
    try {
      setIsCanceling(true);
      if (onCancelRequest) {
        await onCancelRequest();
      } else {
        // Fallback to using RequestContext directly
        await deleteRequest(movieRequest.id);
      }
    } catch (error) {
      console.error('Failed to cancel request:', error);
      // Note: Error handling is done in the parent component
    } finally {
      setIsCanceling(false);
    }
  }, [isCanceling, movieRequest, onCancelRequest, deleteRequest]);
  
  const formatDate = (dateString: string) => {
    if (!dateString) return 'Unknown';
    const year = new Date(dateString).getFullYear();
    return isNaN(year) ? 'Unknown' : year;
  };

  // Validate movie data after all hooks are complete
  if (!movie || !movie.id || typeof movie.id !== 'number' || movie.id <= 0) {
    console.error('MovieCard received invalid movie data:', movie);
    return (
      <div ref={elementRef} className="group flex flex-col">
        <div className="relative overflow-hidden rounded-lg border border-red-500 shadow-lg bg-red-900/20">
          <div className="aspect-[2/3] relative overflow-hidden flex items-center justify-center">
            <div className="text-center text-red-400">
              <Film className="h-16 w-16 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">Invalid Movie</p>
              <p className="text-xs">Data Error</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={elementRef} className="group flex flex-col">
      {/* Poster image as main card container */}
      <div 
        className="card-hover-effect"
        onClick={onClick}
      >
        <div className="aspect-[2/3] relative overflow-hidden">
          <FadeInPoster
            posterPath={enrichedMovie.poster_path}
            alt={enrichedMovie.title}
            className="w-full h-full object-contain"
            skeletonWhileMissing={true}
            missingPosterFallbackDelayMs={1500}
          />

          {/* Download progress indicator - z-[1] keeps it below badges/menus at z-[5] */}
          {isDownloading && (
            <div
              data-testid="card-progress-ring"
              className="absolute inset-0 z-[1] flex flex-col items-center justify-center gap-2 bg-black/60 pointer-events-none"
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

          {/* Play button overlay for Plex-available movies (desktop only, on hover) */}
          {enrichedMovie.isAvailableOnPlex && enrichedMovie.plexRatingKey && (
            <div className="hidden lg:flex absolute inset-0 items-center justify-center z-[6] opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-black/40 pointer-events-none">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowPlayer(true);
                }}
                onMouseEnter={() => setIsPlayButtonHovered(true)}
                onMouseLeave={() => setIsPlayButtonHovered(false)}
                className={`pointer-events-auto rounded-full p-3 transition-all duration-200 ${
                  isPlayButtonHovered
                    ? 'bg-plex-orange'
                    : 'bg-transparent ring-2 ring-inset ring-white'
                }`}
                aria-label={`Play ${enrichedMovie.title}`}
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

          {/* Watched indicator badge (top left of poster) */}
          {enrichedMovie.isAvailableOnPlex && watchStatus.isWatched && (
            <WatchedIndicator
              isEpisodeWatched={watchStatus.isWatched}
              className="absolute top-2 left-2 z-[5]"
            />
          )}

          {/* Watch progress bar (bottom edge of poster) */}
          {enrichedMovie.isAvailableOnPlex && (
            <div className="absolute bottom-0 left-0 right-0 z-[5]">
              <WatchProgressBar
                viewOffset={watchStatus.viewOffset}
                duration={watchStatus.duration}
                showRemainingTime={false}
              />
            </div>
          )}

          {/* List position number (bottom left) */}
          {listPosition && (
            <div className="absolute bottom-2 left-2 bg-black/40 text-white/50 text-xs px-2 py-1 rounded z-25">
              #{listPosition}
            </div>
          )}

          {/* On Plex earmark badge */}
          <PlexAvailabilityBadge
            variant="earmark"
            isWatched={!!watchStatus.isWatched}
            isAvailableOnPlex={!!enrichedMovie.isAvailableOnPlex}
            isManualOverride={!!enrichedMovie.isManualOverride}
          />

          {/* Wanted earmark badge */}
          {(() => {
            const requestStatus = getMovieRequestStatus(enrichedMovie.id);
            const displayStatus = isDownloaded ? 'downloaded' : requestStatus;
            if (displayStatus === 'wanted' && !enrichedMovie.isAvailableOnPlex) {
              return <EarmarkWanted />;
            }
            return null;
          })()}

          {/* Top right badges container - horizontal layout */}
          <div className="absolute top-2 right-2 z-[5] flex flex-row items-center gap-2">

            {(() => {
              // Only show request status if not on Plex
              const requestStatus = getMovieRequestStatus(enrichedMovie.id);
              if (requestStatus && requestStatus !== 'available' && !enrichedMovie.isAvailableOnPlex) {
                // Override status if movie is downloaded (100% progress)
                const displayStatus = isDownloaded ? 'downloaded' : requestStatus;

                // Wanted is shown as earmark, skip the pill
                if (displayStatus === 'wanted') return null;

                return (
                  <div className={`flex items-center space-x-1 px-2 py-0.5 rounded shadow-lg ${
                    displayStatus === 'downloaded' ? 'bg-blue-900/50 border border-blue-600 text-blue-300' :
                    displayStatus === 'acquiring' ? 'bg-blue-900/50 border border-blue-600 text-blue-300' :
                    'bg-red-900/50 border border-red-600 text-red-300'
                  }`}>
                    {displayStatus === 'downloaded' && <Check className="h-2.5 w-2.5" />}
                    {displayStatus === 'acquiring' && <Download className="h-2.5 w-2.5" />}
                    {displayStatus === 'rejected' && <X className="h-2.5 w-2.5" />}
                    <span className="text-xs font-medium">
                      {displayStatus === 'downloaded' ? REQUEST_STATUS_LABELS.downloaded :
                       displayStatus === 'acquiring' ? REQUEST_STATUS_LABELS.acquiring :
                       displayStatus === 'rejected' ? REQUEST_STATUS_LABELS.rejected :
                       displayStatus}
                    </span>
                  </div>
                );
              }
              return null;
            })()}

          </div>

          {/* Bottom right - thumbs + card actions menu cluster.
              CardThumbs runs its own per-button visibility (selected mark
              persists at .8 on desktop-unhovered); the `⋮` menu still uses
              the hover-reveal wrapper. */}
          {!hideCardActionsMenu && (
            <div className="absolute bottom-2 right-2 z-[5] flex items-center gap-1">
              <CardThumbs {...tasteActions} />
              <div className="opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                <CardActionsMenu
                  onCancelDownload={canCancelDownload ? handleCancelDownload : undefined}
                  canCancelDownload={canCancelDownload}
                  onCancelRequest={canCancelRequest ? () => {
                    const syntheticEvent = { stopPropagation: () => {} } as React.MouseEvent;
                    handleCancelRequest(syntheticEvent);
                  } : undefined}
                  canCancelRequest={canCancelRequest}
                  isLoading={isCanceling || isCancelingDownload}
                />
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Movie details outside the card - no background or border */}
      <div className="pt-2 space-y-1" onClick={onClick}>
        <h3 className="text-white font-bold text-sm leading-tight tracking-wide truncate" title={enrichedMovie.title}>
          {enrichedMovie.title}
        </h3>
        <div className="flex items-center space-x-2 text-xs text-gray-400">
          {enrichedMovie.release_date && (
            <span>{formatDate(enrichedMovie.release_date)}</span>
          )}
          {enrichedMovie.release_date && enrichedMovie.content_rating && (
            <span>•</span>
          )}
          {enrichedMovie.content_rating && (
            <span>{enrichedMovie.content_rating}</span>
          )}
        </div>
        {/* Ratings on separate line */}
        <div className="flex items-center space-x-2 text-xs">
          {preferRottenTomatoesLeft ? (
            <>
              {enrichedMovie.rotten_tomatoes?.critics_score !== undefined && (
                <div className="flex items-center space-x-1">
                  <RottenTomatoesIcon score={enrichedMovie.rotten_tomatoes.critics_score} className="w-3 h-3" />
                  <span className={enrichedMovie.rotten_tomatoes.critics_score >= 75 ? 'text-yellow-400' : enrichedMovie.rotten_tomatoes.critics_score >= 60 ? 'text-green-400' : 'text-red-400'}>
                    {enrichedMovie.rotten_tomatoes.critics_score}%
                  </span>
                </div>
              )}
              {isValidTmdbRating(enrichedMovie.vote_average) && (
                <div className="flex items-center space-x-1">
                  <TMDBIcon className="h-6 w-6" />
                  <span className="text-white">{formatTmdbRatingAsPercentage(enrichedMovie.vote_average)}</span>
                </div>
              )}
            </>
          ) : (
            <>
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
            </>
          )}
        </div>
      </div>

      {/* Request buttons - optionally hidden for specific contexts */}
      {!hideRequestButton && (
        <div className="mt-2">
          {enrichedMovie.isAvailableOnPlex ? (
            <Button
              variant="secondary"
              className="w-full"
              size="sm"
              disabled
              onClick={(e) => e.stopPropagation()}
            >
              <Check className="h-4 w-4 mr-1" />
              On Plex
            </Button>
          ) : isRequested ? (
            <Button
              variant="secondary"
              className="w-full"
              size="sm"
              disabled
              onClick={(e) => e.stopPropagation()}
            >
              <Clock className="h-4 w-4 mr-2" />
              Already Requested
            </Button>
          ) : (
            <Button
              onClick={handleRequestMovie}
              disabled={isRequesting}
              className="w-full"
              size="sm"
            >
              {isRequesting ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Plus className="h-4 w-4 mr-2" />
              )}
              {isRequesting ? 'Requesting...' : 'Request'}
            </Button>
          )}
        </div>
      )}

      {/* PlexPlayerModal for playing Plex-available movies */}
      {showPlayer && enrichedMovie.plexRatingKey && (
        <PlexPlayerModal
          isOpen={showPlayer}
          ratingKey={enrichedMovie.plexRatingKey}
          title={enrichedMovie.title}
          onClose={() => setShowPlayer(false)}
        />
      )}
    </div>
  );
};