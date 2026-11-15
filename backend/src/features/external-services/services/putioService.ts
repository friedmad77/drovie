import settingsService from '../../admin/services/settingsService';
import { createServiceLogger } from '../../../utils/logger';
import { normalizeToPercent, clampPercent } from '../../../shared/utils/progressNormalization';

const logger = createServiceLogger('PutIO');

export class PutioTransferAlreadyExistsError extends Error {
  constructor(message: string, public existingTransferId: number) {
    super(message);
    this.name = 'PutioTransferAlreadyExistsError';
  }
}

/**
 * Full list of put.io transfer statuses, matching the official put.io SDK
 * (putdotio/putio-sdk-typescript). The put.io API emits more states than
 * the legacy four-variant type captured; in particular `COMPLETING` is
 * the post-download "Finishing" phase during which `completion_percent`
 * progresses from 0 → 100 while `percent_done` stays at 100.
 */
export type PutioTransferStatus =
  | 'WAITING'
  | 'PREPARING_DOWNLOAD'
  | 'IN_QUEUE'
  | 'DOWNLOADING'
  | 'WAITING_FOR_COMPLETE_QUEUE'
  | 'WAITING_FOR_DOWNLOADER'
  | 'COMPLETING'
  | 'STOPPING'
  | 'SEEDING'
  | 'COMPLETED'
  | 'ERROR'
  | 'PREPARING_SEED';

export interface PutioTransfer {
  id: number;
  name: string;
  size: number;
  status: PutioTransferStatus;
  down_speed: number;
  up_speed: number;
  downloaded: number;
  uploaded: number;
  /**
   * Percent 0–100 of the DOWNLOADING phase. Stays at 100 after the
   * download finishes, while `completion_percent` runs the next phase.
   */
  percent_done: number;
  /**
   * Percent 0–100 of the COMPLETING phase (post-download processing on
   * put.io's side). Independent of `percent_done` — this is the value
   * that drives the "Finishing" progress in clients.
   */
  completion_percent?: number;
  created_at: string;
  current_ratio: number;
  availability: number;
  source: string;
  status_message?: string;
  error_message?: string;
  // Additional fields from actual put.io response
  file_id?: number;
  finished_at?: string;
  hash?: string;
  tracker?: string;
  type?: string;
}

export interface PutioFile {
  id: number;
  name: string;
  size: number;
  content_type: string;
  created_at: string;
  parent_id: number;
  is_mp4_available: boolean;
  is_shared: boolean;
  screenshot?: string;
  opensubtitles_hash?: string;
  crc32?: string;
  file_type: 'FOLDER' | 'VIDEO' | 'AUDIO' | 'IMAGE' | 'ARCHIVE' | 'PDF' | 'TEXT' | 'UNKNOWN';
}

export interface PutioApiResponse<T> {
  status: 'OK' | 'ERROR';
  response?: T;
  error?: string;
  error_type?: string;
  extra?: {
    existing_id?: number;
  };
  // Some endpoints return data directly in the response object
  transfer?: PutioTransfer;
  transfers?: PutioTransfer[];
  files?: PutioFile[];
}

export interface PutioFolderRef {
  id: number;
  /** Empty for the account root. */
  name: string;
}

export interface PutioFolderListing {
  /** The folder that was listed. */
  folder: PutioFolderRef;
  /** From the root down to `folder`, root excluded; empty for the root. */
  path: PutioFolderRef[];
  /** Its subfolders, sorted by name. */
  folders: PutioFolderRef[];
}

export interface PutioTransferResponse {
  transfer: PutioTransfer;
}

export interface PutioTransfersResponse {
  transfers: PutioTransfer[];
  parent: PutioFile;
}

export interface PutioFilesResponse {
  files: PutioFile[];
  parent: PutioFile;
}

class PutioService {
  private baseUrl = 'https://api.put.io/v2';

  private async makeRequest<T>(
    endpoint: string,
    method: 'GET' | 'POST' | 'DELETE' = 'GET',
    data?: Record<string, unknown>,
    /** Use this token instead of the saved one (the settings page's Test, before saving). */
    tokenOverride?: string
  ): Promise<PutioApiResponse<T>> {
    const saved = await settingsService.getPutioConfig();
    const config = tokenOverride ? { ...saved, oauthToken: tokenOverride } : saved;

    if (!config.oauthToken) {
      throw new Error('Put.io service unavailable: OAuth token not configured');
    }

    const url = `${this.baseUrl}${endpoint}`;
    const headers: Record<string, string> = {
      'Authorization': `Bearer ${config.oauthToken}`,
      'Content-Type': 'application/json',
    };

    const options: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(config.timeout),
    };

    if (data && method === 'POST') {
      options.body = JSON.stringify(data);
    }

    try {
      const response = await fetch(url, options);
      
      // Always try to parse JSON response first, even for error status codes
      const result = await response.json() as PutioApiResponse<T>;
      
      // If HTTP status is not OK but we got a JSON response, return it
      // The calling code will check result.status
      if (!response.ok && result.status === 'ERROR') {
        return result;
      }
      
      // If HTTP status is not OK and we don't have a proper put.io error response
      if (!response.ok) {
        throw new Error(`put.io API error: ${response.status} - ${response.statusText}`);
      }

      return result;
    } catch (error) {
      logger.error('put.io API request failed:', error);

      // Provide more specific error messages based on error type
      if (error instanceof TypeError && error.message.includes('fetch')) {
        throw new Error('Put.io service unavailable: Network connection failed');
      } else if (error instanceof SyntaxError) {
        logger.error('put.io API returned non-JSON response:', error);
        throw new Error('Put.io service error: Invalid response format');
      } else if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Put.io service timeout: Request took too long to respond');
      }

      throw error;
    }
  }

  /** Checks a token against put.io: the saved one, or `token` when given. */
  async testConnection(token?: string): Promise<{ success: boolean, username?: string, error?: string, details?: string }> {
    try {
      const response = await this.makeRequest<{ info: { username: string } }>('/account/info', 'GET', undefined, token);
      if (response.status === 'OK') {
        const info = (response as unknown as { info?: { username?: string } }).info;
        return { success: true, username: info?.username };
      } else {
        return { 
          success: false, 
          error: 'Put.io authentication failed',
          details: response.error || 'Invalid API response'
        };
      }
    } catch (error) {
      logger.error('put.io connection test failed:', error);

      if (error instanceof Error) {
        if (error.message.includes('OAuth token not configured')) {
          return { 
            success: false, 
            error: 'Put.io not configured',
            details: 'OAuth token is missing or invalid'
          };
        } else if (error.message.includes('Network connection failed')) {
          return { 
            success: false, 
            error: 'Put.io service unreachable',
            details: 'Cannot connect to Put.io servers'
          };
        } else if (error.message.includes('timeout')) {
          return { 
            success: false, 
            error: 'Put.io service timeout',
            details: 'Put.io servers are not responding'
          };
        }
      }
      
      return { 
        success: false, 
        error: 'Put.io connection failed',
        details: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  async addTransfer(url: string, parentId?: string): Promise<PutioTransfer> {
    // Check if URL is a magnet link - use direct API for magnet links
    if (url.startsWith('magnet:')) {
      return this.addTransferByUrl(url, parentId);
    }
    
    // For torrent file URLs, download and upload the file
    try {
      return await this.addTransferByFile(url, parentId);
    } catch (error) {
      // If transfer already exists, don't fall back - just re-throw the error
      if (error instanceof PutioTransferAlreadyExistsError) {
        throw error;
      }

      logger.warn('Failed to upload torrent file, falling back to URL method:', error);
      // Fallback to URL method if file upload fails for other reasons
      return this.addTransferByUrl(url, parentId);
    }
  }


  private async addTransferByUrl(url: string, parentId?: string): Promise<PutioTransfer> {
    const config = await settingsService.getPutioConfig();
    
    const data: Record<string, unknown> = {
      url,
      parent_id: parentId || config.downloadFolder
    };

    const response = await this.makeRequest<PutioTransferResponse>('/transfers/add', 'POST', data);
    
    if (response.status !== 'OK' || !response.response) {
      // Handle the specific case where transfer already exists
      if (response.error_type === 'TRANSFER_ALREADY_ADDED' && response.extra?.existing_id) {
        throw new PutioTransferAlreadyExistsError(
          response.error || 'Transfer already exists',
          response.extra.existing_id
        );
      }
      throw new Error(`Failed to add transfer: ${response.error || 'Unknown error'}`);
    }

    return response.response.transfer;
  }

  private async addTransferByFile(url: string, parentId?: string): Promise<PutioTransfer> {
    const config = await settingsService.getPutioConfig();
    
    if (!config.oauthToken) {
      throw new Error('put.io OAuth token not configured');
    }

    // Download the torrent file
    const torrentResponse = await fetch(url, {
      signal: AbortSignal.timeout(config.timeout),
    });

    if (!torrentResponse.ok) {
      throw new Error(`Failed to download torrent file: ${torrentResponse.status} - ${torrentResponse.statusText}`);
    }

    const torrentBuffer = await torrentResponse.arrayBuffer();
    
    // Create multipart form data manually
    const boundary = '----putio-' + Math.random().toString(36).substr(2, 9);
    const formData: string[] = [];
    
    // Add parent_id field
    formData.push(`--${boundary}`);
    formData.push('Content-Disposition: form-data; name="parent_id"');
    formData.push('');
    formData.push(String(parentId || config.downloadFolder));
    
    // Add file field
    formData.push(`--${boundary}`);
    formData.push('Content-Disposition: form-data; name="file"; filename="torrent.torrent"');
    formData.push('Content-Type: application/x-bittorrent');
    formData.push('');
    
    const formDataText = formData.join('\r\n') + '\r\n';
    const formDataEnd = `\r\n--${boundary}--\r\n`;
    
    // Combine text parts with binary data
    const encoder = new TextEncoder();
    const formDataStart = encoder.encode(formDataText);
    const formDataEndBytes = encoder.encode(formDataEnd);
    
    const bodyLength = formDataStart.length + torrentBuffer.byteLength + formDataEndBytes.length;
    const body = new Uint8Array(bodyLength);
    
    body.set(formDataStart, 0);
    body.set(new Uint8Array(torrentBuffer), formDataStart.length);
    body.set(formDataEndBytes, formDataStart.length + torrentBuffer.byteLength);

    // Upload to put.io using the upload endpoint
    const uploadUrl = 'https://upload.put.io/v2/files/upload';
    const uploadResponse = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${config.oauthToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: body,
      signal: AbortSignal.timeout(config.timeout),
    });

    // Parse JSON response even for error status codes
    const result = await uploadResponse.json() as PutioApiResponse<PutioTransferResponse>;
    
    if (result.status !== 'OK') {
      // Handle the specific case where transfer already exists
      if (result.error_type === 'TRANSFER_ALREADY_ADDED' && result.extra?.existing_id) {
        throw new PutioTransferAlreadyExistsError(
          result.error || 'Transfer already exists',
          result.extra.existing_id
        );
      }
      throw new Error(`Failed to upload torrent file: ${result.error || 'Unknown error'}`);
    }

    // The upload endpoint returns transfer data directly, not nested under 'response'
    if (result.transfer) {
      return result.transfer;
    }

    // Fallback to nested response format for other endpoints
    if (result.response?.transfer) {
      return result.response.transfer;
    }

    throw new Error(`Failed to upload torrent file: No transfer data returned`);
  }

  async addTransferFromBuffer(torrentBuffer: Buffer, filename: string, parentId?: string): Promise<PutioTransfer> {
    const config = await settingsService.getPutioConfig();
    
    if (!config.oauthToken) {
      throw new Error('put.io OAuth token not configured');
    }

    logger.debug(`Uploading torrent file to Put.io: ${filename} (${torrentBuffer.length} bytes)`);
    
    // Create multipart form data manually
    const boundary = '----putio-' + Math.random().toString(36).substr(2, 9);
    const formData: string[] = [];
    
    // Add parent_id field
    formData.push(`--${boundary}`);
    formData.push('Content-Disposition: form-data; name="parent_id"');
    formData.push('');
    formData.push(String(parentId || config.downloadFolder));
    
    // Add file field
    formData.push(`--${boundary}`);
    formData.push(`Content-Disposition: form-data; name="file"; filename="${filename}"`);
    formData.push('Content-Type: application/x-bittorrent');
    formData.push('');
    
    const formDataText = formData.join('\r\n') + '\r\n';
    const formDataEnd = `\r\n--${boundary}--\r\n`;
    
    // Combine text parts with binary data
    const encoder = new TextEncoder();
    const formDataStart = encoder.encode(formDataText);
    const formDataEndBytes = encoder.encode(formDataEnd);
    
    const bodyLength = formDataStart.length + torrentBuffer.length + formDataEndBytes.length;
    const body = new Uint8Array(bodyLength);
    
    body.set(formDataStart, 0);
    body.set(torrentBuffer, formDataStart.length);
    body.set(formDataEndBytes, formDataStart.length + torrentBuffer.length);

    logger.debug(`Making request to Put.io files/upload with ${body.length} bytes`);

    const response = await fetch(`https://upload.put.io/v2/files/upload`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${config.oauthToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: body,
      signal: AbortSignal.timeout(config.timeout),
    });

    logger.debug(`Put.io response status: ${response.status} ${response.statusText}`);

    // Parse JSON response even for error status codes
    const result = await response.json() as PutioApiResponse<PutioTransferResponse>;

    logger.debug('Put.io response:', result);
    
    if (result.status !== 'OK') {
      // Handle the specific case where transfer already exists
      if (result.error_type === 'TRANSFER_ALREADY_ADDED' && result.extra?.existing_id) {
        throw new PutioTransferAlreadyExistsError(
          result.error || 'Transfer already exists',
          result.extra.existing_id
        );
      }
      throw new Error(`Failed to upload torrent file: ${result.error || 'Unknown error'}`);
    }

    // The upload endpoint returns transfer data directly, not nested under 'response'
    const transfer = result.transfer || result.response?.transfer;
    if (!transfer) {
      throw new Error(`Failed to upload torrent file: No transfer data returned`);
    }

    logger.info(`Successfully added Put.io transfer: ${transfer.id}`);
    return transfer;
  }

  async getTransfers(): Promise<PutioTransfer[]> {
    const response = await this.makeRequest<PutioTransfersResponse>('/transfers/list');
    
    if (response.status !== 'OK' || !response.response) {
      throw new Error(`Failed to get transfers: ${response.error || 'Unknown error'}`);
    }

    return response.response.transfers;
  }

  async getTransfer(transferId: number): Promise<PutioTransfer | null> {
    const response = await this.makeRequest<{ transfer: PutioTransfer }>(`/transfers/${transferId}`);

    if (response.status !== 'OK') {
      logger.error(`Failed to get transfer ${transferId}:`, {
        status: response.status,
        error: response.error,
        error_type: response.error_type
      });

      // Handle NotFound case - transfer was completed, cancelled, or doesn't exist
      if (response.error_type === 'NotFound') {
        return null;
      }

      throw new Error(`Failed to get transfer: ${response.error || 'Unknown error'}`);
    }

    // The /transfers/{id} endpoint returns transfer data directly, not nested under 'response'
    if (response.transfer) {
      return response.transfer;
    }

    // Fallback to nested response format for other endpoints
    if (response.response?.transfer) {
      return response.response.transfer;
    }

    logger.error(`No transfer data found for ${transferId}:`, response);
    throw new Error(`Failed to get transfer: No transfer data returned`);
  }

  async deleteTransfer(transferId: number): Promise<void> {
    const response = await this.makeRequest(`/transfers/cancel`, 'POST', {
      transfer_ids: [transferId]
    });
    
    if (response.status !== 'OK') {
      throw new Error(`Failed to delete transfer: ${response.error || 'Unknown error'}`);
    }
  }

  async getFiles(parentId: number = 0): Promise<PutioFile[]> {
    const response = await this.makeRequest<PutioFilesResponse>(`/files/list?parent_id=${parentId}`);
    const files = response.response?.files ?? response.files;

    if (response.status !== 'OK' || !files) {
      throw new Error(`Failed to get files: ${response.error || 'Unknown error'}`);
    }

    return files;
  }

  /**
   * The folders directly inside `parentId` (0 is the account root), plus
   * that folder's own name and its path from the root, for the settings
   * page's folder picker. put.io answers at the top level of the body
   * (`{ files, parent, breadcrumbs }`); `response.*` is accepted too, the
   * shape the rest of this file was written against.
   */
  async listFolders(parentId: number = 0, tokenOverride?: string): Promise<PutioFolderListing> {
    const response = await this.makeRequest<PutioFilesResponse & { breadcrumbs?: [number, string][] }>(
      `/files/list?parent_id=${parentId}&file_type=FOLDER&breadcrumbs=1&per_page=1000`,
      'GET',
      undefined,
      tokenOverride
    );
    const body = (response.response ?? response) as {
      files?: PutioFile[];
      parent?: PutioFile;
      breadcrumbs?: [number, string][];
    };

    if (response.status !== 'OK' || !body.files) {
      throw new Error(response.error || 'put.io did not return the folder listing');
    }

    const parent = body.parent;
    const crumbs = Array.isArray(body.breadcrumbs)
      ? body.breadcrumbs
          .filter((c): c is [number, string] => Array.isArray(c) && typeof c[0] === 'number')
          .map(([id, name]) => ({ id, name }))
      : [];
    // put.io's breadcrumbs run from the root to the parent's parent; the
    // folder itself is added here. The root is never in them.
    const path = parentId === 0
      ? []
      : [...crumbs.filter(c => c.id !== 0 && c.id !== parentId), { id: parentId, name: parent?.name ?? String(parentId) }];

    return {
      folder: { id: parentId, name: parentId === 0 ? '' : (parent?.name ?? String(parentId)) },
      path,
      folders: body.files
        .filter(f => f.file_type === 'FOLDER')
        .map(f => ({ id: f.id, name: f.name }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })),
    };
  }

  /** Creates a folder under `parentId` (0 is the account root) and returns it. */
  async createFolder(name: string, parentId: number = 0, tokenOverride?: string): Promise<PutioFile> {
    const response = await this.makeRequest<{ file: PutioFile }>('/files/create-folder', 'POST', {
      name,
      parent_id: parentId,
    }, tokenOverride);
    const file = response.response?.file ?? (response as unknown as { file?: PutioFile }).file;

    if (response.status !== 'OK' || !file) {
      throw new Error(`Failed to create folder: ${response.error || 'Unknown error'}`);
    }

    return file;
  }

  async getFile(fileId: number): Promise<PutioFile> {
    const response = await this.makeRequest<{ file: PutioFile }>(`/files/${fileId}`);
    
    if (response.status !== 'OK' || !response.response) {
      throw new Error(`Failed to get file: ${response.error || 'Unknown error'}`);
    }

    return response.response.file;
  }

  async deleteFile(fileId: number): Promise<void> {
    const response = await this.makeRequest(`/files/delete`, 'POST', {
      file_ids: [fileId]
    });
    
    if (response.status !== 'OK') {
      throw new Error(`Failed to delete file: ${response.error || 'Unknown error'}`);
    }
  }

  async getDownloadUrl(fileId: number): Promise<string> {
    const response = await this.makeRequest<{ url: string }>(`/files/${fileId}/download`);
    
    if (response.status !== 'OK' || !response.response) {
      throw new Error(`Failed to get download URL: ${response.error || 'Unknown error'}`);
    }

    return response.response.url;
  }

  async searchTransfers(query: string): Promise<PutioTransfer[]> {
    const transfers = await this.getTransfers();
    const lowerQuery = query.toLowerCase();
    
    return transfers.filter(transfer => 
      transfer.name.toLowerCase().includes(lowerQuery)
    );
  }

  async getTransferProgress(transferId: number): Promise<{
    id: number;
    name: string;
    status: string;
    percentDone: number;
    completionProgress: number | null;
    downloadSpeed: number;
    eta: number | null;
    size: number;
    downloaded: number;
  } | null> {
    const transfer = await this.getTransfer(transferId);

    // Transfer not found (completed, cancelled, or doesn't exist)
    if (!transfer) {
      return null;
    }

    const eta = transfer.down_speed > 0
      ? Math.round((transfer.size - transfer.downloaded) / transfer.down_speed)
      : null;

    // Download progress (0–100) — derived from `percent_done`, boosted by
    // a bytes-based calculation to catch cases where the percent field
    // lags. Distinct from `completion_percent`, which is the post-download
    // "Finishing" phase progress and is reported separately below.
    let percentDone = normalizeToPercent(transfer.percent_done);
    if (transfer.size > 0 && transfer.downloaded >= 0 &&
        Number.isFinite(transfer.size) && Number.isFinite(transfer.downloaded)) {
      const bytesPercentDone = (transfer.downloaded / transfer.size) * 100;
      if (Number.isFinite(bytesPercentDone)) {
        percentDone = Math.max(percentDone, bytesPercentDone);
      }
    }
    percentDone = clampPercent(percentDone);

    // Completion progress (0–100) — only meaningful during COMPLETING.
    // Passed through as null when put.io didn't include the field.
    const completionProgress = transfer.completion_percent == null
      ? null
      : normalizeToPercent(transfer.completion_percent);

    return {
      id: transfer.id,
      name: transfer.name,
      status: transfer.status,
      percentDone,
      completionProgress,
      downloadSpeed: transfer.down_speed,
      eta,
      size: transfer.size,
      downloaded: transfer.downloaded
    };
  }

  async isConfigured(): Promise<boolean> {
    return await settingsService.isPutioConfigured();
  }

  /**
   * Batch transfer operations for bulk torrent processing
   */

  /**
   * Add multiple transfers in batch with rate limiting and error handling
   * @param transfers Array of {url, parentId, metadata} objects
   * @param options Batch processing options
   * @returns Array of results with transfer data or error information
   */
  async addTransfersBatch(
    transfers: Array<{
      url: string;
      parentId?: string;
      metadata?: {
        requestId?: number;
        title?: string;
        torrentTitle?: string; // Release title, used to auto-detect screener quality
        type?: 'movie' | 'episode' | 'season';
        episodeIds?: number[]; // For season packs - all episode IDs in the pack
      };
    }>,
    options: {
      concurrency?: number;
      delayMs?: number;
      onProgress?: (completed: number, total: number, current: string) => void;
    } = {}
  ): Promise<Array<{
    success: boolean;
    transfer?: PutioTransfer;
    error?: string;
    errorType?: 'already_exists' | 'network' | 'invalid' | 'unknown';
    existingTransferId?: number;
    metadata?: Record<string, unknown>;
  }>> {
    const {
      concurrency = 3,
      delayMs = 500,
      onProgress
    } = options;

    const results: Array<{
      success: boolean;
      transfer?: PutioTransfer;
      error?: string;
      errorType?: 'already_exists' | 'network' | 'invalid' | 'unknown';
      existingTransferId?: number;
      metadata?: Record<string, unknown>;
    }> = [];

    logger.info(`Starting batch transfer of ${transfers.length} torrents (concurrency: ${concurrency})`);

    // Process transfers in batches with concurrency control
    for (let i = 0; i < transfers.length; i += concurrency) {
      const batch = transfers.slice(i, i + concurrency);

      const batchResults = await Promise.all(
        batch.map(async (item) => {
          const title = item.metadata?.title || item.url.substring(0, 50);

          try {
            logger.debug(`Adding transfer: ${title}`);
            const transfer = await this.addTransfer(item.url, item.parentId);

            return {
              success: true,
              transfer,
              metadata: item.metadata
            };
          } catch (error) {
            // Handle duplicate transfer error specifically
            if (error instanceof PutioTransferAlreadyExistsError) {
              logger.info(`Transfer already exists: ${title} (ID: ${error.existingTransferId})`);
              return {
                success: false,
                error: error.message,
                errorType: 'already_exists' as const,
                existingTransferId: error.existingTransferId,
                metadata: item.metadata
              };
            }

            // Handle other errors
            logger.error(`Failed to add transfer: ${title}`, error);

            let errorType: 'network' | 'invalid' | 'unknown' = 'unknown';
            if (error instanceof Error) {
              if (error.message.includes('Network') || error.message.includes('timeout')) {
                errorType = 'network';
              } else if (error.message.includes('Invalid') || error.message.includes('failed to download')) {
                errorType = 'invalid';
              }
            }

            return {
              success: false,
              error: error instanceof Error ? error.message : 'Unknown error',
              errorType,
              metadata: item.metadata
            };
          }
        })
      );

      results.push(...batchResults);

      // Report progress
      if (onProgress) {
        const currentTitle = batch[batch.length - 1]?.metadata?.title || 'Unknown';
        onProgress(results.length, transfers.length, currentTitle);
      }

      // Delay between batches (except for the last batch)
      if (i + concurrency < transfers.length) {
        await new Promise(resolve => setTimeout(resolve, delayMs));
      }
    }

    const successCount = results.filter(r => r.success).length;
    const duplicateCount = results.filter(r => r.errorType === 'already_exists').length;
    const errorCount = results.filter(r => !r.success && r.errorType !== 'already_exists').length;

    logger.info(`Batch transfer complete: ${successCount} successful, ${duplicateCount} duplicates, ${errorCount} errors`);

    return results;
  }

  /**
   * Get progress for multiple transfers in batch
   * @param transferIds Array of transfer IDs to check
   * @returns Map of transfer ID to progress data
   */
  async getTransferProgressBatch(
    transferIds: number[]
  ): Promise<Map<number, {
    id: number;
    name: string;
    status: string;
    percentDone: number;
    downloadSpeed: number;
    eta: number | null;
    size: number;
    downloaded: number;
  } | null>> {
    const results = new Map();

    // Process in parallel with no delay (read operations are fast)
    const progressData = await Promise.all(
      transferIds.map(async (id) => {
        try {
          const progress = await this.getTransferProgress(id);
          return { id, progress };
        } catch (error) {
          logger.error(`Failed to get progress for transfer ${id}:`, error);
          return { id, progress: null };
        }
      })
    );

    // Convert to Map
    progressData.forEach(({ id, progress }) => {
      results.set(id, progress);
    });

    return results;
  }

  /**
   * Cancel/delete multiple transfers in batch
   * @param transferIds Array of transfer IDs to cancel
   * @returns Array of results indicating success/failure for each transfer
   */
  async deleteTransfersBatch(
    transferIds: number[]
  ): Promise<Array<{
    transferId: number;
    success: boolean;
    error?: string;
  }>> {
    logger.info(`Cancelling ${transferIds.length} transfers`);

    // Put.io API supports batch cancellation
    try {
      const response = await this.makeRequest(`/transfers/cancel`, 'POST', {
        transfer_ids: transferIds
      });

      if (response.status === 'OK') {
        return transferIds.map(id => ({
          transferId: id,
          success: true
        }));
      } else {
        // If batch operation fails, fall back to individual deletions
        throw new Error(response.error || 'Batch cancellation failed');
      }
    } catch (error) {
      logger.warn('Batch cancellation failed, falling back to individual deletions:', error);

      // Fallback: Delete transfers individually
      const results = await Promise.all(
        transferIds.map(async (id) => {
          try {
            await this.deleteTransfer(id);
            return { transferId: id, success: true };
          } catch (err) {
            return {
              transferId: id,
              success: false,
              error: err instanceof Error ? err.message : 'Unknown error'
            };
          }
        })
      );

      return results;
    }
  }

}

export default new PutioService();