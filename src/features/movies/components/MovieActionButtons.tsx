import React, { useState } from 'react';
import { TrailerIcon } from '../../../shared/components/ui/TrailerIcon';
import { MoreActionsMenu } from '../../../shared/components/ui/MoreActionsMenu';
import { Tooltip } from '../../../shared/components/ui/Tooltip';
import { TorrentSearchModal } from '../../../shared/components/modals/TorrentSearchModal';
import { Flag, FlagFilled, CheckCircleWatched, CheckCircleUnwatched, Bookmark, BookmarkFilled } from '../../../shared/components/ui/icons';
import type { ExplicitMark } from '../../personalization/types';
import { DetailTasteButtons } from '../../personalization/components/DetailTasteButtons';
import { MovieRequest } from '../../../shared/utils/apiTypes';
import { User } from '../../authentication/AuthContext';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useDownloadingMovies } from '../contexts/DownloadingMoviesContext';
import { apiClient } from '../../../shared/utils/apiClient';

interface MovieActionButtonsProps {
  user: User | null;
  movieId: string;
  movieTitle: string;
  movieYear?: number;
  imdbId?: string;
  isBlocked: boolean;
  userRequest?: MovieRequest;
  anyMovieRequest?: MovieRequest;
  isAvailable: boolean;
  isTorrentSearchEnabled?: boolean;
  onPlayTrailer: () => void;
  onBlockMovie: () => void;
  onUnblockMovie: () => void;
  onRejectRequest: () => void;
  onMarkUnavailable: () => void;
  onDownloadStart?: (transferData: { id: number; status: string; progress: number }) => void;
  onRefreshPlexAvailability?: () => Promise<void>;
  isRefreshingPlex?: boolean;
  // Deletion scoring actions
  plexRatingKey?: string;
  onFlagForDeletion?: () => void;
  onDeleteFromPlex?: () => void;
  isFlaggedForDeletion?: boolean;
  // Watch status toggle - for marking movies as watched/unwatched
  isWatched?: boolean;
  isTogglingWatched?: boolean;
  onToggleWatched?: () => void;
  // Watchlist toggle
  isOnWatchlist?: boolean;
  isTogglingWatchlist?: boolean;
  onToggleWatchlist?: () => void;
  // Explicit like / dislike taste signals
  likeMark?: ExplicitMark;
  isMarkPending?: boolean;
  onToggleLike?: () => void;
  onToggleDislike?: () => void;
}

export const MovieActionButtons: React.FC<MovieActionButtonsProps> = ({
  user,
  movieId,
  movieTitle,
  movieYear,
  imdbId,
  isBlocked,
  userRequest,
  anyMovieRequest,
  isAvailable,
  isTorrentSearchEnabled = false,
  onPlayTrailer,
  onBlockMovie,
  onUnblockMovie,
  onRejectRequest,
  onMarkUnavailable,
  onDownloadStart,
  onRefreshPlexAvailability,
  isRefreshingPlex,
  plexRatingKey,
  onFlagForDeletion,
  onDeleteFromPlex,
  isFlaggedForDeletion = false,
  isWatched = false,
  isTogglingWatched = false,
  onToggleWatched,
  isOnWatchlist = false,
  isTogglingWatchlist = false,
  onToggleWatchlist,
  likeMark = 'none',
  isMarkPending = false,
  onToggleLike,
  onToggleDislike
}) => {
  const [showTorrentSearch, setShowTorrentSearch] = useState(false);
  const [isCancelingDownload, setIsCancelingDownload] = useState(false);
  const [isTogglingScreener, setIsTogglingScreener] = useState(false);
  const { fetchRequests, updateRequestScreener } = useRequests();

  const screenerRequest = userRequest || anyMovieRequest;
  const handleToggleScreener = async (next: boolean) => {
    if (!screenerRequest) return;
    setIsTogglingScreener(true);
    try {
      await updateRequestScreener(screenerRequest.id, next);
    } catch (error) {
      console.error('Error toggling screener flag:', error);
    } finally {
      setIsTogglingScreener(false);
    }
  };
  const { downloadingMovies, forceRefresh } = useDownloadingMovies();

  const numericMovieId = Number(movieId);
  const downloadingMovie = Number.isFinite(numericMovieId)
    ? downloadingMovies.find((movie) => movie.tmdbId === numericMovieId)
    : undefined;
  const isDownloading = !!downloadingMovie;
  const downloadProgress = downloadingMovie?.putioTransfer.progress || 0;
  const transferStatus = downloadingMovie?.putioTransfer.status;
  const isDownloaded = isDownloading && (
    downloadProgress >= 100 ||
    transferStatus === 'COMPLETED' ||
    (transferStatus === 'SEEDING' && downloadProgress >= 100)
  );
  const canCancelDownload = !!(user?.isAdmin && isDownloading && !isDownloaded && downloadingMovie);

  const handleCancelDownload = async () => {
    if (!user?.isAdmin || !downloadingMovie || isCancelingDownload) return;

    const confirmed = window.confirm(`Cancel download for "${movieTitle}"?`);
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
  };

  return (
    <div className="flex items-center justify-center lg:justify-start gap-4 lg:gap-3">
      {/* Trailer Button */}
      <>
        {/* Mobile/Tablet: Circle icon with label below */}
        <div className="flex flex-col items-center lg:hidden">
          <Tooltip content="Play Trailer" position="top">
            <button
              onClick={onPlayTrailer}
              className="flex items-center justify-center w-10 h-10 bg-white/10 backdrop-blur-xl rounded-full hover:bg-white/20 shadow-lg text-white transition-all duration-200 border border-white/20"
            >
              <TrailerIcon className="h-5 w-5" />
            </button>
          </Tooltip>
          <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">Watch Trailer</span>
        </div>
        {/* Desktop: Icon-only button */}
        <Tooltip content="Play Trailer" position="top">
          <button
            onClick={onPlayTrailer}
            className="hidden lg:flex items-center p-2 hover:bg-white/10 rounded-md text-white transition-all duration-200"
          >
            <TrailerIcon className="h-5 w-5" />
          </button>
        </Tooltip>
      </>

      {/* Watchlist Toggle Button */}
      {onToggleWatchlist && (
        <>
          {/* Mobile/Tablet: Circle icon with label below */}
          <div className="flex flex-col items-center lg:hidden">
            <Tooltip content={isOnWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'} position="top">
              <button
                onClick={onToggleWatchlist}
                disabled={isTogglingWatchlist}
                className={`flex items-center justify-center w-10 h-10 backdrop-blur-xl rounded-full shadow-lg transition-all duration-200 border ${
                  isOnWatchlist
                    ? 'bg-plex-orange/30 border-plex-orange/50 text-plex-orange hover:bg-plex-orange/40'
                    : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                } ${isTogglingWatchlist ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                {isTogglingWatchlist ? (
                  <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
                ) : isOnWatchlist ? (
                  <BookmarkFilled className="h-5 w-5" />
                ) : (
                  <Bookmark className="h-5 w-5" />
                )}
              </button>
            </Tooltip>
            <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">
              {isOnWatchlist ? 'Watchlisted' : 'Watchlist'}
            </span>
          </div>
          {/* Desktop: Icon-only button */}
          <Tooltip content={isOnWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'} position="top">
            <button
              onClick={onToggleWatchlist}
              disabled={isTogglingWatchlist}
              className={`hidden lg:flex items-center p-2 rounded-md transition-all duration-200 ${
                isOnWatchlist
                  ? 'text-plex-orange hover:text-orange-300 hover:bg-plex-orange/10'
                  : 'text-white hover:text-gray-300 hover:bg-white/10'
              } ${isTogglingWatchlist ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              {isTogglingWatchlist ? (
                <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
              ) : isOnWatchlist ? (
                <BookmarkFilled className="h-5 w-5" />
              ) : (
                <Bookmark className="h-5 w-5" />
              )}
            </button>
          </Tooltip>
        </>
      )}

      {/* Like / Dislike — explicit taste signals */}
      <DetailTasteButtons
        likeMark={likeMark}
        isMarkPending={isMarkPending}
        onToggleLike={onToggleLike}
        onToggleDislike={onToggleDislike}
      />

      {/* Mark as Watched/Unwatched Button - Only show when movie is available on Plex */}
      {isAvailable && onToggleWatched && (
        <>
          {/* Mobile/Tablet: Circle icon with label below */}
          <div className="flex flex-col items-center lg:hidden">
            <Tooltip content={isWatched ? 'Mark as Unwatched' : 'Mark as Watched'} position="top">
              <button
                onClick={onToggleWatched}
                disabled={isTogglingWatched}
                className={`flex items-center justify-center w-10 h-10 backdrop-blur-xl rounded-full shadow-lg transition-all duration-200 border disabled:opacity-50 disabled:cursor-not-allowed ${
                  isWatched
                    ? 'bg-white/20 border-white/30 text-white hover:bg-white/30'
                    : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                }`}
              >
                {isTogglingWatched ? (
                  <div className="animate-spin w-4 h-4 border-2 border-current border-t-transparent rounded-full" />
                ) : isWatched ? (
                  <CheckCircleWatched className="h-5 w-5" />
                ) : (
                  <CheckCircleUnwatched className="h-5 w-5" />
                )}
              </button>
            </Tooltip>
            <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">
              {isTogglingWatched ? 'Updating...' : isWatched ? 'Mark Unwatched' : 'Mark Watched'}
            </span>
          </div>
          {/* Desktop: Regular icon button */}
          <Tooltip content={isWatched ? 'Mark as Unwatched' : 'Mark as Watched'} position="top">
            <button
              onClick={onToggleWatched}
              disabled={isTogglingWatched}
              className={`hidden lg:block p-2 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                isWatched
                  ? 'text-white hover:text-gray-300 hover:bg-white/10'
                  : 'text-white hover:text-gray-300 hover:bg-white/10'
              }`}
            >
              {isTogglingWatched ? (
                <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
              ) : isWatched ? (
                <CheckCircleWatched className="h-5 w-5" />
              ) : (
                <CheckCircleUnwatched className="h-5 w-5" />
              )}
            </button>
          </Tooltip>
        </>
      )}

      {/* Flag for Deletion Button for Admin Users when movie is available on Plex */}
      {user?.isAdmin && isAvailable && onFlagForDeletion && (
        <>
          {/* Mobile/Tablet: Circle icon with label below */}
          <div className="flex flex-col items-center lg:hidden">
            <Tooltip content={isFlaggedForDeletion ? 'Unflag for Deletion' : 'Flag for Deletion'} position="top">
              <button
                onClick={onFlagForDeletion}
                className={`flex items-center justify-center w-10 h-10 backdrop-blur-xl rounded-full shadow-lg transition-all duration-200 border ${
                  isFlaggedForDeletion
                    ? 'bg-red-600/30 border-red-500/50 text-red-400 hover:bg-red-600/40'
                    : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                }`}
              >
                {isFlaggedForDeletion ? (
                  <FlagFilled className="h-5 w-5" />
                ) : (
                  <Flag className="h-5 w-5" />
                )}
              </button>
            </Tooltip>
            <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">
              {isFlaggedForDeletion ? 'Flagged' : 'Flag'}
            </span>
          </div>
          {/* Desktop: Regular icon button */}
          <Tooltip content={isFlaggedForDeletion ? 'Unflag for Deletion' : 'Flag for Deletion'} position="top">
            <button
              onClick={onFlagForDeletion}
              className={`hidden lg:block p-2 rounded-md transition-colors ${
                isFlaggedForDeletion
                  ? 'text-red-400 hover:text-red-300 hover:bg-red-900/30'
                  : 'text-white hover:text-gray-300 hover:bg-white/10'
              }`}
            >
              {isFlaggedForDeletion ? (
                <FlagFilled className="h-5 w-5" />
              ) : (
                <Flag className="h-5 w-5" />
              )}
            </button>
          </Tooltip>
        </>
      )}

      {/* Admin More Actions Menu */}
      {user?.isAdmin && (
        <>
          <MoreActionsMenu
            isAdmin={user?.isAdmin}
            movieId={movieId}
            movieTitle={movieTitle}
            isBlocked={isBlocked}
            hasRequest={!!(userRequest || anyMovieRequest)}
            requestId={Number((userRequest || anyMovieRequest)?.id)}
            isAvailable={isAvailable}
            onBlockMovie={onBlockMovie}
            onUnblockMovie={onUnblockMovie}
            onRejectRequest={onRejectRequest}
            onMarkUnavailable={onMarkUnavailable}
            onRefreshPlexAvailability={onRefreshPlexAvailability}
            isRefreshingPlex={isRefreshingPlex}
            onCancelDownload={canCancelDownload ? handleCancelDownload : undefined}
            canCancelDownload={canCancelDownload}
            isCancelingDownload={isCancelingDownload}
            plexRatingKey={plexRatingKey}
            onDeleteFromPlex={onDeleteFromPlex}
            isTorrentSearchEnabled={isTorrentSearchEnabled}
            onTorrentSearch={() => setShowTorrentSearch(true)}
            isScreener={screenerRequest?.isScreener === true}
            isTogglingScreener={isTogglingScreener}
            onToggleScreener={handleToggleScreener}
          />

          {/* Torrent Search Modal - opened from More Actions menu */}
          {isTorrentSearchEnabled && (
            <TorrentSearchModal
              isOpen={showTorrentSearch}
              onClose={() => setShowTorrentSearch(false)}
              requestId={String((userRequest || anyMovieRequest)?.id || '')}
              movieTitle={movieTitle}
              movieYear={movieYear ? String(movieYear) : undefined}
              imdbId={imdbId}
              onDownloadStart={onDownloadStart || (() => {})}
              torrentAvailability={(userRequest || anyMovieRequest)?.torrentAvailability}
            />
          )}
        </>
      )}
    </div>
  );
};