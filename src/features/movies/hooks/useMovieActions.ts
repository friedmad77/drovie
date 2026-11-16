import { useState, useCallback, useEffect } from 'react';
import { Movie } from '../../../shared/types';
import { MovieRequest } from '../../../shared/utils/apiTypes';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useAuth } from '../../authentication/AuthContext';
import { useUI } from '../../../shared/contexts/UIContext';
import { api } from '../../../shared/utils/api';
import { requestFailureMessage } from '../../../shared/utils/requestFailureMessage';

export interface UseMovieActionsProps {
  movie: Movie | null;
  movieId?: number;
  /** Initial blocked status from GraphQL query - avoids separate REST call */
  initialIsBlocked?: boolean;
  /** Callback when manual Plex check finds the movie - used to re-fetch details */
  onPlexAvailabilityChanged?: () => void;
}

export interface UseMovieActionsReturn {
  // States
  notes: string;
  isSubmitting: boolean;
  error: string | null;
  showSuccess: boolean;
  isCancelingRequest: boolean;
  isBlocked: boolean;
  isBlockingMovie: boolean;
  blockReason: string;
  showBlockDialog: boolean;
  showTrailerModal: boolean;
  isRefreshingPlex: boolean;

  // Setters
  setNotes: (notes: string) => void;
  setError: (error: string | null) => void;
  setShowSuccess: (show: boolean) => void;
  setShowBlockDialog: (show: boolean) => void;
  setBlockReason: (reason: string) => void;
  setShowTrailerModal: (show: boolean) => void;

  // Actions
  handleSubmitRequest: (e: React.FormEvent) => Promise<void>;
  handleCancelRequest: (userRequest: MovieRequest) => Promise<void>;
  handleBlockMovie: () => Promise<void>;
  handleUnblockMovie: () => Promise<void>;
  checkBlockedStatus: () => Promise<void>;
  handleRefreshPlexAvailability: () => Promise<void>;

  // Request data
  isRequestedByAnyone: boolean;
  userRequest: MovieRequest | null;
  anyMovieRequest: MovieRequest | null;
}

export const useMovieActions = ({
  movie,
  movieId,
  initialIsBlocked = false,
  onPlexAvailabilityChanged
}: UseMovieActionsProps): UseMovieActionsReturn => {
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [isCancelingRequest, setIsCancelingRequest] = useState(false);
  // Use initial value from GraphQL query, can be updated by checkBlockedStatus or block/unblock actions
  const [isBlocked, setIsBlocked] = useState(initialIsBlocked);
  const [isBlockingMovie, setIsBlockingMovie] = useState(false);
  const [blockReason, setBlockReason] = useState('');
  const [showBlockDialog, setShowBlockDialog] = useState(false);
  const [showTrailerModal, setShowTrailerModal] = useState(false);
  const [isRefreshingPlex, setIsRefreshingPlex] = useState(false);

  const { isMovieRequestedByAnyone, addRequestWithAvailability, requests, updateRequestStatus } = useRequests();
  const { user } = useAuth();
  const { modals: { openProcessingModal, updateProcessingModal }, toast: { showToast } } = useUI();

  // Sync isBlocked state when initialIsBlocked prop changes (e.g., when navigating between movies)
  useEffect(() => {
    setIsBlocked(initialIsBlocked);
  }, [initialIsBlocked]);

  const isRequestedByAnyone = movieId ? isMovieRequestedByAnyone(movieId) : false;

  // Find the user's request for this movie (only active requests, not rejected)
  const userRequest = user && movieId ? requests.find(request => 
    request.movie.id === movieId && 
    request.requestedBy === user.username &&
    request.status !== 'rejected'
  ) : null;

  // Find any request for this movie (for admin controls)
  const anyMovieRequest = movieId ? requests.find(request => 
    request.movie.id === movieId && 
    request.status !== 'rejected'
  ) : null;

  const handleSubmitRequest = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!movie) return;
    
    // Initialize processing modal
    openProcessingModal(
      movie.title,
      movie.poster_path && movie.poster_path !== 'undefined' ? movie.poster_path : undefined
    );
    updateProcessingModal({
      steps: [
        { id: 'create', label: 'Creating request...', status: 'pending' },
        { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
      ],
      torrentAvailability: undefined,
      isComplete: false
    });
    setIsSubmitting(true);
    setError(null);
    
    try {
      await addRequestWithAvailability(
        movie, 
        notes.trim() || undefined, 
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
      
      // Clear form
      setNotes('');
      
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit request. Please try again.');
      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating request...', status: 'error', errorMessage: requestFailureMessage(err) },
          { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
        ],
        isComplete: true
      });
    } finally {
      setIsSubmitting(false);
    }
  }, [movie, notes, addRequestWithAvailability, openProcessingModal, updateProcessingModal]);

  const handleCancelRequest = useCallback(async (userRequest: MovieRequest) => {
    if (!userRequest || !user) return;

    try {
      setIsCancelingRequest(true);
      setError(null);

      // Update the request status to 'rejected' (cancelled) with reason
      await updateRequestStatus(userRequest.id, 'rejected', 'Cancelled by user');
      
      setShowSuccess(true);
      
      // Hide success message after showing it
      setTimeout(() => {
        setShowSuccess(false);
      }, 3000);
      
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel request. Please try again.');
    } finally {
      setIsCancelingRequest(false);
    }
  }, [user, updateRequestStatus]);

  const checkBlockedStatus = useCallback(async () => {
    if (!movieId) return;
    
    try {
      const data = await api.checkMovieBlocked(movieId);
      setIsBlocked(data.blocked);
    } catch (error) {
      console.error('Error checking blocked status:', error);
    }
  }, [movieId]);

  const handleBlockMovie = useCallback(async () => {
    if (!movieId || !user?.isAdmin) return;
    
    setIsBlockingMovie(true);
    try {
      const data = await api.blockMovie(movieId, blockReason.trim() || undefined);
      setIsBlocked(true);
      setShowBlockDialog(false);
      setBlockReason('');
      showToast(data.message || 'Movie blocked successfully', 'success');
    } catch (error) {
      console.error('Error blocking movie:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to block movie';
      showToast(errorMessage, 'error');
    } finally {
      setIsBlockingMovie(false);
    }
  }, [movieId, user?.isAdmin, blockReason, showToast]);

  const handleUnblockMovie = useCallback(async () => {
    if (!movieId || !user?.isAdmin) return;

    setIsBlockingMovie(true);
    try {
      const data = await api.unblockMovie(movieId);
      setIsBlocked(false);
      showToast(data.message || 'Movie unblocked successfully', 'success');
    } catch (error) {
      console.error('Error unblocking movie:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to unblock movie';
      showToast(errorMessage, 'error');
    } finally {
      setIsBlockingMovie(false);
    }
  }, [movieId, user?.isAdmin, showToast]);


  const handleRefreshPlexAvailability = useCallback(async () => {
    if (!user?.isAdmin || !movie) return;
    
    setIsRefreshingPlex(true);
    setError(null);
    
    try {
      let result;
      
      if (anyMovieRequest?.id) {
        // If there's a request, use the request-specific endpoint
        result = await api.checkPlexAvailability(Number(anyMovieRequest.id));
      } else {
        // If no request, use the movie-specific endpoint
        result = await api.checkMovieInPlex(movie.id, movie.title);
      }
      
      if (result.success) {
        showToast(result.message || 'Plex availability checked', result.isAvailable ? 'success' : 'info');

        // Update movie cache and re-fetch details so UI reflects the new availability
        if (movie?.id) {
          window.dispatchEvent(new CustomEvent('movieAvailabilityUpdate', {
            detail: { movieId: movie.id, isAvailable: result.isAvailable }
          }));
        }
        if (onPlexAvailabilityChanged) {
          onPlexAvailabilityChanged();
        }
      }
    } catch (error) {
      console.error('Error refreshing Plex availability:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to refresh Plex availability';
      showToast(errorMessage, 'error');
    } finally {
      setIsRefreshingPlex(false);
    }
  }, [user?.isAdmin, movie, anyMovieRequest?.id, onPlexAvailabilityChanged, showToast]);

  return {
    // States
    notes,
    isSubmitting,
    error,
    showSuccess,
    isCancelingRequest,
    isBlocked,
    isBlockingMovie,
    blockReason,
    showBlockDialog,
    showTrailerModal,
    isRefreshingPlex,

    // Setters
    setNotes,
    setError,
    setShowSuccess,
    setShowBlockDialog,
    setBlockReason,
    setShowTrailerModal,

    // Actions
    handleSubmitRequest,
    handleCancelRequest,
    handleBlockMovie,
    handleUnblockMovie,
    checkBlockedStatus,
    handleRefreshPlexAvailability,

    // Request data
    isRequestedByAnyone,
    userRequest: userRequest || null,
    anyMovieRequest: anyMovieRequest || null
  };
};