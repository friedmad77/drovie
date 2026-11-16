import React, { useState, useCallback } from 'react';
import { TMDBIcon, Clock, Film, Loader2, X, Download, Plus, Check } from './icons';
import { Button } from './Button';
import { RottenTomatoesIcon } from './RottenTomatoesIcon';
import { Movie } from '../../types';
import { useRequests } from '../../contexts/RequestContext';
import { useAuth } from '../../../features/authentication/AuthContext';
import { useUI } from '../../contexts/UIContext';
import { FadeInPoster } from './FadeInPoster';
import { useCachedEnrichment } from '../../../features/movies/hooks/useCachedEnrichment';
import { useDownloadingMovies } from '../../../features/movies/contexts/DownloadingMoviesContext';
import { useBatchedMovieWatchStatus } from '../../../features/movies/hooks/useBatchedMovieWatchStatus';
import { CircularProgress } from './CircularProgress';
import { PlexAvailabilityBadge, EarmarkWanted } from './PlexAvailabilityBadge';
import { WatchedIndicator } from './WatchedIndicator';
import { WatchProgressBar } from './WatchProgressBar';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../utils/ratingUtils';
import { getTransferStageCaption } from '../../utils/transferStageCaptions';
import { deriveCardProgress } from '../../utils/transferCardProgress';
import { REQUEST_STATUS_LABELS } from '../../utils/requestStatusLabels';
import { requestFailureMessage } from '../../utils/requestFailureMessage';

interface MobileMovieCardProps {
  movie: Movie;
  onClick?: () => void;
  onRequestMovie?: () => Promise<void>;
  onCancelRequest?: () => Promise<void>;
  /**
   * When true, hides the bottom request button area.
   */
  hideRequestButton?: boolean;
}

/**
 * Mobile-optimized movie card component
 *
 * Key differences from desktop MovieCard:
 * - Larger touch targets (min 44x44px for buttons)
 * - Simplified metadata (only title, year, compact ratings)
 * - Reduced visual complexity
 * - Better spacing for thumb navigation
 * - Optimized for vertical grid layouts
 */
export const MobileMovieCard: React.FC<MobileMovieCardProps> = ({
  movie,
  onClick,
  onRequestMovie,
  onCancelRequest,
  hideRequestButton = false
}) => {
  const { isMovieRequested, getMovieRequestStatus, requests, addRequestWithAvailability, deleteRequest } = useRequests();
  const { user } = useAuth();
  const { modals: { openProcessingModal, updateProcessingModal } } = useUI();
  const { downloadingMovies } = useDownloadingMovies();
  const [isRequesting, setIsRequesting] = useState(false);
  const [isCanceling, setIsCanceling] = useState(false);

  // Use lazy enrichment for movie data
  const { enrichedMovie, elementRef } = useCachedEnrichment(movie);

  // Use optimized watch status hook
  const watchStatus = useBatchedMovieWatchStatus(enrichedMovie?.id);

  // Check if this movie is currently being downloaded
  const downloadingMovie = downloadingMovies.find(dm => dm.tmdbId === enrichedMovie.id);
  const isDownloading = !!downloadingMovie;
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
  // Caption for the "final mile" (put.io COMPLETED → file on the media share →
  // indexed by Plex). Null for the put.io stages and for any transfer with no
  // stage, which keeps the pre-existing rendering byte-for-byte.
  const stageCaption = getTransferStageCaption(downloadingMovie?.putioTransfer.stage, {
    started: downloadingMovie?.putioTransfer.localProgress != null,
    plexMissing,
  });

  const isRequested = isMovieRequested(enrichedMovie.id);

  // Find the request for this movie (for cancel functionality)
  const movieRequest = requests.find(request =>
    request.movie.id === enrichedMovie.id && request.status !== 'rejected'
  );

  // Check if user can cancel this request
  const canCancelRequest = movieRequest && user && (
    user.isAdmin || movieRequest.requestedBy === user.username
  ) && !['available', 'downloaded'].includes(movieRequest.status);

  const handleRequestMovie = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isRequesting) return;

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
        await addRequestWithAvailability(
          enrichedMovie,
          undefined,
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
              const result = data as { count?: number; healthScore?: number; bestQuality?: string | null; bestSeeders?: number };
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
      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating request...', status: 'error', errorMessage: requestFailureMessage(error) },
          { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
        ],
        isComplete: true
      });
    } finally {
      setIsRequesting(false);
    }
  }, [enrichedMovie, onRequestMovie, addRequestWithAvailability, isRequesting, openProcessingModal, updateProcessingModal]);

  const handleCancelRequest = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCanceling || !movieRequest) return;

    try {
      setIsCanceling(true);
      if (onCancelRequest) {
        await onCancelRequest();
      } else {
        await deleteRequest(movieRequest.id);
      }
    } catch (error) {
      console.error('Failed to cancel request:', error);
    } finally {
      setIsCanceling(false);
    }
  }, [isCanceling, movieRequest, onCancelRequest, deleteRequest]);

  const formatDate = (dateString: string) => {
    if (!dateString) return 'Unknown';
    const year = new Date(dateString).getFullYear();
    return isNaN(year) ? 'Unknown' : year;
  };

  // Validate movie data
  if (!movie || !movie.id || typeof movie.id !== 'number' || movie.id <= 0) {
    console.error('MobileMovieCard received invalid movie data:', movie);
    return (
      <div ref={elementRef} className="group flex flex-col">
        <div className="relative overflow-hidden rounded-lg border border-red-500 shadow-lg bg-red-900/20">
          <div className="aspect-[2/3] relative overflow-hidden flex items-center justify-center">
            <div className="text-center text-red-400">
              <Film className="h-16 w-16 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">Invalid Movie</p>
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
          />

          {/* Download progress indicator */}
          {isDownloading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60">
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

          {/* Top right badges - simplified for mobile */}
          <div className="absolute top-2 right-2 z-[5] flex flex-col items-end space-y-1">

            {(() => {
              const requestStatus = getMovieRequestStatus(enrichedMovie.id);
              if (requestStatus && requestStatus !== 'available' && !enrichedMovie.isAvailableOnPlex) {
                const displayStatus = isDownloaded ? 'downloaded' : requestStatus;

                // Wanted is shown as earmark, skip the pill
                if (displayStatus === 'wanted') return null;

                return (
                  <div className={`flex items-center space-x-1 px-2 py-1 rounded shadow-lg ${
                    displayStatus === 'downloaded' ? 'bg-blue-900/50 border border-blue-600 text-blue-300' :
                    displayStatus === 'acquiring' ? 'bg-blue-900/50 border border-blue-600 text-blue-300' :
                    'bg-red-900/50 border border-red-600 text-red-300'
                  }`}>
                    {displayStatus === 'downloaded' && <Check className="h-3 w-3" />}
                    {displayStatus === 'acquiring' && <Download className="h-3 w-3" />}
                    {displayStatus === 'rejected' && <X className="h-3 w-3" />}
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

        </div>
      </div>

      {/* Movie details - simplified for mobile */}
      <div className="pt-2 space-y-1" onClick={onClick}>
        <h3 className="text-white font-bold text-sm leading-tight tracking-wide truncate" title={enrichedMovie.title}>
          {enrichedMovie.title}
        </h3>

        {/* Single line: year and rating */}
        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-400">
            {enrichedMovie.release_date ? formatDate(enrichedMovie.release_date) : 'Unknown'}
          </span>

          {/* Ratings (RT left of TMDB) */}
          {(enrichedMovie.rotten_tomatoes?.critics_score !== undefined || isValidTmdbRating(enrichedMovie.vote_average)) && (
            <div className="flex items-center space-x-2 shrink-0">
              {enrichedMovie.rotten_tomatoes?.critics_score !== undefined && (
                <div className="flex items-center space-x-1">
                  <RottenTomatoesIcon score={enrichedMovie.rotten_tomatoes.critics_score} className="w-3 h-3" />
                  <span
                    className={
                      enrichedMovie.rotten_tomatoes.critics_score >= 75
                        ? 'text-yellow-400'
                        : enrichedMovie.rotten_tomatoes.critics_score >= 60
                          ? 'text-green-400'
                          : 'text-red-400'
                    }
                  >
                    {enrichedMovie.rotten_tomatoes.critics_score}%
                  </span>
                </div>
              )}

              {isValidTmdbRating(enrichedMovie.vote_average) && (
                <div className="flex items-center space-x-1">
                  <TMDBIcon className="h-4 w-4" />
                  <span className="text-white">{formatTmdbRatingAsPercentage(enrichedMovie.vote_average)}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Action button */}
      {!hideRequestButton && (
        <div className="mt-1.5">
          {enrichedMovie.isAvailableOnPlex ? (
            <Button
              variant="secondary"
              className="w-full py-1.5"
              size="sm"
              disabled
              onClick={(e) => e.stopPropagation()}
            >
              <Check className="h-3.5 w-3.5 mr-1.5" />
              On Plex
            </Button>
          ) : isRequested ? (
            canCancelRequest ? (
              <Button
                onClick={handleCancelRequest}
                disabled={isCanceling}
                variant="danger"
                className="w-full py-1.5"
                size="sm"
              >
                {isCanceling ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                ) : (
                  <X className="h-3.5 w-3.5 mr-1.5" />
                )}
                {isCanceling ? 'Canceling...' : 'Cancel'}
              </Button>
            ) : (
              <Button
                variant="secondary"
                className="w-full py-1.5"
                size="sm"
                disabled
                onClick={(e) => e.stopPropagation()}
              >
                <Clock className="h-3.5 w-3.5 mr-1.5" />
                Requested
              </Button>
            )
          ) : (
            <Button
              onClick={handleRequestMovie}
              disabled={isRequesting}
              className="w-full py-1.5"
              size="sm"
            >
              {isRequesting ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5 mr-1.5" />
              )}
              {isRequesting ? 'Requesting...' : 'Request'}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
