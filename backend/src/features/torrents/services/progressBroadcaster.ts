import { createServiceLogger } from '../../../utils/logger';
import { sseManager } from '../../../shared/services/sseManager';

const logger = createServiceLogger('ProgressBroadcaster');

/**
 * Progress Broadcaster for Bulk Operations
 *
 * Handles all Server-Sent Events (SSE) broadcasting for bulk torrent
 * search and transfer operations, providing real-time progress updates
 * to connected clients.
 */
class ProgressBroadcaster {
  /**
   * Broadcast search progress update via SSE
   */
  broadcastSearchProgress(operationId: string, processed: number, total: number): void {
    try {
      sseManager.broadcast('bulk-search:progress', {
        operationId,
        processed,
        total,
        percentage: Math.round((processed / total) * 100)
      });
    } catch (error) {
      logger.error('Failed to broadcast search progress:', error);
    }
  }

  /**
   * Broadcast search completion event via SSE
   */
  broadcastSearchComplete(operationId: string, processed: number): void {
    try {
      sseManager.broadcast('bulk-search:complete', {
        operationId,
        processed,
        total: processed
      });
    } catch (error) {
      logger.error('Failed to broadcast search completion:', error);
    }
  }

  /**
   * Broadcast transfer progress update via SSE
   */
  broadcastTransferProgress(
    operationId: string,
    requestId: number,
    progress: {
      status: string;
      percentage?: number;
      message?: string;
    }
  ): void {
    try {
      sseManager.broadcast('bulk-transfer:progress', {
        operationId,
        requestId,
        ...progress
      });
    } catch (error) {
      logger.error('Failed to broadcast transfer progress:', error);
    }
  }

  /**
   * Broadcast transfer completion event via SSE
   */
  broadcastTransferComplete(
    operationId: string,
    successful: number,
    failed: number,
    total: number
  ): void {
    try {
      sseManager.broadcast('bulk-transfer:complete', {
        operationId,
        successful,
        failed,
        total
      });
    } catch (error) {
      logger.error('Failed to broadcast transfer completion:', error);
    }
  }

  /**
   * Broadcast transfer error event via SSE
   */
  broadcastTransferError(
    operationId: string,
    requestId: number,
    error: string
  ): void {
    try {
      sseManager.broadcast('bulk-transfer:error', {
        operationId,
        requestId,
        error
      });
    } catch (error) {
      logger.error('Failed to broadcast transfer error:', error);
    }
  }
}

// Export singleton instance
export const progressBroadcaster = new ProgressBroadcaster();
export default progressBroadcaster;
