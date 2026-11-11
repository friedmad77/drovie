import React from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { AlertCircle, X, Trash2 } from '../../../shared/components/ui/icons';

interface DeletionItem {
  id: number;
  title: string;
  year: number | null;
  mediaType: 'movie' | 'tv';
  plexRatingKey: string;
}

interface DeletionConfirmModalProps {
  items: DeletionItem[];
  onConfirm: () => void;
  onCancel: () => void;
  isDeleting: boolean;
}

export const DeletionConfirmModal: React.FC<DeletionConfirmModalProps> = ({
  items,
  onConfirm,
  onCancel,
  isDeleting
}) => {
  const itemCount = items.length;
  const isLargeBatch = itemCount > 10;

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <Card className="max-w-2xl w-full bg-plex-dark border-red-600">
        <div className="p-6">
          {/* Header */}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center space-x-3">
              <div className="p-2 bg-red-900/20 rounded-lg">
                <AlertCircle className="h-6 w-6 text-red-400" />
              </div>
              <div>
                <h3 className="text-xl font-semibold text-white">Confirm Deletion</h3>
                <p className="text-sm text-gray-400">This action cannot be undone</p>
              </div>
            </div>
            <Button
              onClick={onCancel}
              variant="ghost"
              className="text-gray-400 hover:text-white"
              disabled={isDeleting}
            >
              <X className="h-5 w-5" />
            </Button>
          </div>

          {/* Warning for large batches */}
          {isLargeBatch && (
            <div className="mb-4 p-4 bg-yellow-900/20 border border-yellow-600/50 rounded-lg">
              <div className="flex items-start space-x-2">
                <AlertCircle className="h-5 w-5 text-yellow-400 mt-0.5" />
                <div>
                  <p className="text-yellow-400 font-medium">Large Batch Detected</p>
                  <p className="text-sm text-yellow-300/80 mt-1">
                    You are about to delete {itemCount} items. This is a large batch operation.
                    Please verify all selected items are correct before proceeding.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Items List */}
          <div className="mb-4">
            <p className="text-white font-medium mb-2">
              You are about to delete {itemCount} item{itemCount !== 1 ? 's' : ''}:
            </p>
            <div className="max-h-64 overflow-y-auto bg-plex-gray rounded-lg p-3 space-y-2">
              {items.slice(0, 20).map((item) => (
                <div key={item.id} className="text-sm text-gray-300">
                  • {item.title}
                  {item.year && <span className="text-gray-500"> ({item.year})</span>}
                  <span className="text-gray-500 ml-2">[{item.mediaType}]</span>
                </div>
              ))}
              {items.length > 20 && (
                <div className="text-sm text-gray-500 italic">
                  ... and {items.length - 20} more items
                </div>
              )}
            </div>
          </div>

          {/* Warning Message */}
          <div className="mb-6 p-4 bg-red-900/20 border border-red-600/50 rounded-lg">
            <p className="text-red-400 text-sm">
              <strong>Warning:</strong> This will permanently delete the selected media files from your Plex server.
              This action cannot be undone. Make sure you have backups if needed.
            </p>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end space-x-3">
            <Button
              onClick={onCancel}
              variant="secondary"
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              onClick={onConfirm}
              variant="secondary"
              className="bg-red-600 hover:bg-red-700 text-white border-red-600"
              disabled={isDeleting}
            >
              {isDeleting ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                  Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete {itemCount} Item{itemCount !== 1 ? 's' : ''}
                </>
              )}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
};
