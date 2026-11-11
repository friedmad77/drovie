import React, { useState } from 'react';
import { X, AlertCircle, Loader2 } from '../ui/icons';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

interface RejectRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
  movieTitle: string;
  isRejecting?: boolean;
}

export const RejectRequestModal: React.FC<RejectRequestModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  movieTitle,
  isRejecting = false
}) => {
  const [reason, setReason] = useState('');

  if (!isOpen) return null;

  const handleConfirm = async () => {
    if (reason.trim()) {
      await onConfirm(reason.trim());
      setReason(''); // Clear the reason after successful rejection
    }
  };

  const handleClose = () => {
    if (!isRejecting) {
      setReason(''); // Clear the reason when closing
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-50 p-4">
      <Card className="bg-white/10 backdrop-blur-2xl border border-white/20 rounded-2xl p-6 max-w-md w-full shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center space-x-2">
            <AlertCircle className="h-5 w-5 text-red-400" />
            <h3 className="text-lg font-semibold text-white">Reject Request</h3>
          </div>
          {!isRejecting && (
            <button
              onClick={handleClose}
              className="text-gray-400 hover:text-white transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Content */}
        <div className="mb-6">
          <p className="text-gray-300 mb-4">
            Are you sure you want to reject the request for "<strong className="text-white">{movieTitle}</strong>"?
          </p>
          <p className="text-gray-400 text-sm mb-4">
            The requestor will be notified via email with the reason you provide below.
          </p>
          
          {/* Reason Input */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">
              Reason for rejection <span className="text-red-400">*</span>
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Please explain why this request cannot be fulfilled..."
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-colors"
              rows={4}
              disabled={isRejecting}
              maxLength={500}
            />
            <div className="text-right mt-1">
              <span className="text-xs text-gray-500">{reason.length}/500</span>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex space-x-3">
          <Button
            onClick={handleClose}
            variant="ghost"
            disabled={isRejecting}
            className="flex-1"
          >
            Cancel
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={isRejecting || !reason.trim()}
            className="flex-1 bg-red-600 hover:bg-red-700 disabled:bg-red-800 disabled:opacity-50"
          >
            {isRejecting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Rejecting...
              </>
            ) : (
              <>
                <X className="h-4 w-4 mr-2" />
                Reject Request
              </>
            )}
          </Button>
        </div>
      </Card>
    </div>
  );
};