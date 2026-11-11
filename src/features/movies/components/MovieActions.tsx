import React, { useState } from 'react';
import { Loader2, CheckCircle, AlertCircle, Ban } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { Card } from '../../../shared/components/ui/Card';
import { RejectRequestModal } from '../../../shared/components/modals/RejectRequestModal';
import { Movie } from '../../../shared/types';

interface MovieActionsProps {
  movie: Movie | null;

  // Form state
  error: string | null;
  showSuccess: boolean;
  isCancelingRequest: boolean;
  isBlockingMovie: boolean;
  blockReason: string;
  showBlockDialog: boolean;

  // Actions
  onBlockMovie: () => Promise<void>;
  onRejectRequest: (rejectionReason?: string) => Promise<void>;
  onHideBlockDialog: () => void;
  onBlockReasonChange: (reason: string) => void;
}

export const MovieActions: React.FC<MovieActionsProps> = ({
  movie,
  error,
  showSuccess,
  isCancelingRequest,
  isBlockingMovie,
  blockReason,
  showBlockDialog,
  onBlockMovie,
  onRejectRequest,
  onHideBlockDialog,
  onBlockReasonChange,
}) => {
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);

  if (!movie) return null;

  return (
    <div className="space-y-6">
      {/* Success Message */}
      {showSuccess && (
        <Card className="p-4 bg-green-900/50 border border-green-600 rounded-lg">
          <div className="flex items-center space-x-2">
            <CheckCircle className="h-4 w-4 text-green-400" />
            <span className="text-green-300 font-medium">
              {isCancelingRequest ? 'Request cancelled successfully!' : 'Request submitted successfully!'}
            </span>
          </div>
        </Card>
      )}

      {/* Error Message */}
      {error && (
        <Card className="p-4 bg-red-900/50 border border-red-600 rounded-lg">
          <div className="flex items-center space-x-2">
            <AlertCircle className="h-4 w-4 text-red-400" />
            <span className="text-red-300 text-sm">{error}</span>
          </div>
        </Card>
      )}

      {/* Submit/Cancel buttons are now rendered in MovieInfo for proper column placement */}
      {/* This section only shows status indicators that don't have actions */}

      {/* Block Movie Dialog */}
      {showBlockDialog && (
        <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-50 p-4">
          <div className="bg-white/10 backdrop-blur-2xl border border-white/20 rounded-2xl p-6 max-w-md w-full shadow-2xl">
            <h3 className="text-lg font-semibold text-white mb-4">Block Movie</h3>
            <p className="text-gray-300 mb-4">
              Are you sure you want to block "{movie?.title}" from appearing in search results?
            </p>
            
            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-300 mb-2">
                Reason (optional)
              </label>
              <textarea
                value={blockReason}
                onChange={(e) => onBlockReasonChange(e.target.value)}
                placeholder="Enter reason for blocking this movie..."
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500"
                rows={3}
              />
            </div>
            
            <div className="flex space-x-3">
              <Button
                onClick={onBlockMovie}
                disabled={isBlockingMovie}
                className="flex-1 bg-red-600 hover:bg-red-700 disabled:bg-red-800"
              >
                {isBlockingMovie ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Blocking...
                  </>
                ) : (
                  <>
                    <Ban className="h-4 w-4 mr-2" />
                    Block Movie
                  </>
                )}
              </Button>
              <Button
                onClick={onHideBlockDialog}
                variant="ghost"
                disabled={isBlockingMovie}
                className="flex-1"
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Request Modal */}
      <RejectRequestModal
        isOpen={showRejectModal}
        onClose={() => !isRejecting && setShowRejectModal(false)}
        onConfirm={async (rejectionReason: string) => {
          setIsRejecting(true);
          try {
            await onRejectRequest(rejectionReason);
            setShowRejectModal(false);
          } catch (error) {
            console.error('Error rejecting request:', error);
          } finally {
            setIsRejecting(false);
          }
        }}
        movieTitle={movie.title}
        isRejecting={isRejecting}
      />
    </div>
  );
};