import type {
  APIResponse,
  APIError,
  TMDBSearchResponse,
  MovieDetailsResponse,
  PersonCreditsResponse,
  MovieRequest,
  PlexMovieUrlResponse,
  PlexStatusResponse,
  PlexServerInfoResponse,
  PlexRecentlyWatchedResponse,
  PutioTransferResponse,
  TorrentSearchResponse,
  JackettIndexersResponse,
  SettingsResponse,
  SchedulerSettingsResponse,
  SchedulerStatusResponse,
  UpdatesOverview,
  ReleaseChannelName,
  PlexUser,
  AppUser,
  CreateUserFromPlexRequest,
  TVShow,
  CreateTVShowRequestBody,
  BlockedMovieResponse,
  MovieBlockedCheckResponse,
  BlockMovieRequest,
  AvailabilityCheckResponse,
  Movie,
  CastMember,
  DownloadingMovieResponse,
  BulkOperation,
  BulkOperationStartRequest,
  BulkOperationStartResponse,
  BulkOperationListResponse,
  BulkSelectionUpdateRequest,
  BulkExecuteRequest,
  BulkExecuteResponse,
  FollowedRequestsResponse,
  FollowMutationResponse
} from './apiTypes';
import type { CrewMember, Season, Episode, TVEpisodeRequest, TVShowRequest, Person } from '../types';
import type { SettingUpdate, ArrApp, ArrTestResult } from '../types/settings';
import type { Capabilities, SetupReminderItem } from '../types/capabilities';
import type { HealthReport } from '../types/healthChecks';
import { movieCoalescer, tvShowCoalescer, seasonCoalescer, searchCoalescer, getAllCoalescerMetrics } from './requestCoalescer';
import { movieCache, tvShowCache, searchCache, getAllCacheMetrics } from '../services/hierarchicalCache';

export interface PutioFolderRef {
  id: number;
  /** Empty for the account root. */
  name: string;
}

export interface PutioFolderListing {
  success: boolean;
  folder: PutioFolderRef;
  /** Root excluded; empty for the root. */
  path: PutioFolderRef[];
  folders: PutioFolderRef[];
}

// Request cache for deduplication (kept for backward compatibility)
export interface StoragePathCheck {
  library: 'movies' | 'tv' | 'other';
  path: string;
  ok: boolean;
  problem: string | null;
}

export interface StoragePathCheckResponse {
  checks: StoragePathCheck[];
  detectedCapacityGb: number | null;
}

interface CacheEntry<T = unknown> {
  data: T;
  timestamp: number;
  promise?: Promise<T>;
}

class APIClient {
  private baseURL: string;
  private cache = new Map<string, CacheEntry>();
  private pendingRequests = new Map<string, Promise<unknown>>();
  private readonly CACHE_TTL = 5 * 60 * 1000; // 5 minutes
  private readonly REQUEST_TIMEOUT = 30000; // 30 seconds
  private readonly BATCH_OPERATION_TIMEOUT = 120000; // 120 seconds for batch operations
  private onTokenExpired?: (reason?: 'expired' | 'malformed' | 'invalid') => void;
  private performanceMetrics = {
    apiCalls: 0,
    cacheHits: 0,
    cacheMisses: 0,
    coalescedRequests: 0
  };

  constructor() {
    // Use runtime hostname detection for more reliable environment detection
    // In production (served from https://), use relative URLs (empty baseURL)
    // In development (served from http://localhost:5173), use explicit backend URL
    const isDevelopment = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    this.baseURL = isDevelopment
      ? (import.meta.env.VITE_API_URL || 'http://localhost:3001')
      : (import.meta.env.VITE_API_URL || '');
  }

  // Method to set the token expired callback
  setOnTokenExpired(callback: (reason?: 'expired' | 'malformed' | 'invalid') => void): void {
    this.onTokenExpired = callback;
  }

  private getAuthHeaders(): Record<string, string> {
    const token = localStorage.getItem('authToken');
    return {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    };
  }

  private getCacheKey(method: string, url: string, body?: unknown): string {
    const bodyHash = body ? JSON.stringify(body) : '';
    return `${method}:${url}:${bodyHash}`;
  }

  private isValidCacheEntry<T>(entry: CacheEntry<T>): boolean {
    return Date.now() - entry.timestamp < this.CACHE_TTL;
  }

  private async fetchWithTimeout(url: string, options: RequestInit, timeout?: number): Promise<Response> {
    const controller = new AbortController();
    const actualTimeout = timeout || this.REQUEST_TIMEOUT;
    const timeoutId = setTimeout(() => controller.abort(), actualTimeout);

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      return response;
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Request timeout');
      }
      throw error;
    }
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT',
    endpoint: string,
    options: {
      body?: unknown;
      headers?: Record<string, string>;
      cache?: boolean;
      retries?: number;
      timeout?: number;
    } = {}
  ): Promise<T> {
    const {
      body,
      headers = {},
      cache = method === 'GET',
      retries = 1,
      timeout
    } = options;

    const url = `${this.baseURL}${endpoint}`;
    const cacheKey = this.getCacheKey(method, url, body);

    // Check cache first for GET requests
    if (cache && method === 'GET') {
      const cached = this.cache.get(cacheKey);
      if (cached && this.isValidCacheEntry(cached)) {
        return cached.data as T;
      }
    }

    // Check for pending identical requests
    const pendingKey = `${method}:${url}:${JSON.stringify(body)}`;
    if (this.pendingRequests.has(pendingKey)) {
      return this.pendingRequests.get(pendingKey)! as Promise<T>;
    }

    const requestPromise = this.executeRequest<T>(method, url, body, headers, retries, timeout);

    // Store pending request for deduplication
    this.pendingRequests.set(pendingKey, requestPromise);

    try {
      const result = await requestPromise;
      
      // Cache successful GET responses
      if (cache && method === 'GET') {
        this.cache.set(cacheKey, {
          data: result,
          timestamp: Date.now()
        });
      }

      return result;
    } finally {
      // Clean up pending request
      this.pendingRequests.delete(pendingKey);
    }
  }

  private async executeRequest<T>(
    method: string,
    url: string,
    body: unknown,
    headers: Record<string, string>,
    retries: number,
    timeout?: number
  ): Promise<T> {
    const requestOptions: RequestInit = {
      method,
      headers: {
        ...this.getAuthHeaders(),
        ...headers,
      },
    };

    if (body && method !== 'GET') {
      requestOptions.body = JSON.stringify(body);
    }

    let lastError: Error;

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const response = await this.fetchWithTimeout(url, requestOptions, timeout);

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));

          // Handle JWT expiration specifically
          if (response.status === 401 || response.status === 403) {
            // Determine the specific error type from the error message
            let errorReason: 'expired' | 'malformed' | 'invalid' = 'invalid';
            const errorMsg = errorData.error?.toLowerCase() || '';

            if (errorMsg.includes('jwt expired') || errorMsg.includes('expired')) {
              errorReason = 'expired';
            } else if (errorMsg.includes('jwt malformed') || errorMsg.includes('malformed')) {
              errorReason = 'malformed';
            }

            console.log('[APIClient] 401/403 detected:', {
              url,
              method,
              status: response.status,
              error: errorData.error,
              errorReason,
              attempt,
              hasToken: !!localStorage.getItem('authToken')
            });

            if (attempt === 0) {
              // Try to refresh the token automatically
              const refreshed = await this.attemptTokenRefresh();
              if (refreshed) {
                // Update headers with new token and retry
                requestOptions.headers = {
                  ...this.getAuthHeaders(),
                  ...headers,
                };
                continue; // Retry with new token
              } else {
                // Token refresh failed, notify about expiration with specific reason
                console.log('[APIClient] Token refresh failed, calling onTokenExpired');
                this.onTokenExpired?.(errorReason);
              }
            } else {
              // Already attempted refresh, notify user
              console.log('[APIClient] Already attempted refresh, calling onTokenExpired');
              this.onTokenExpired?.(errorReason);
            }
          }

          const error: APIError = {
            error: errorData.error || `HTTP ${response.status}: ${response.statusText}`,
            status: response.status,
            details: errorData
          };

          // Don't retry client errors (4xx)
          if (response.status >= 400 && response.status < 500) {
            throw error;
          }

          throw error;
        }

        const data = await response.json();
        return data;
      } catch (error) {
        // Preserve API error details
        if (error && typeof error === 'object' && 'error' in error && 'status' in error) {
          const apiError = error as APIError;
          lastError = new Error(apiError.error);
          (lastError as Error & { status?: number; details?: Record<string, unknown> }).status = apiError.status;
          (lastError as Error & { status?: number; details?: Record<string, unknown> }).details = apiError.details;
        } else {
          lastError = error instanceof Error ? error : new Error('Unknown error');
        }

        // Don't retry on client errors or last attempt
        if (attempt === retries || (error as APIError).status && (error as APIError).status! < 500) {
          break;
        }

        // Exponential backoff
        const delay = Math.min(1000 * Math.pow(2, attempt), 5000);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }

    throw lastError!;
  }

  private async attemptTokenRefresh(): Promise<boolean> {
    try {
      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) {
        return false;
      }

      const response = await fetch(`${this.baseURL}/api/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refreshToken }),
      });

      if (response.ok) {
        const data = await response.json();
        localStorage.setItem('authToken', data.token);
        if (data.refreshToken) {
          localStorage.setItem('refreshToken', data.refreshToken);
        }
        console.log('Token refreshed successfully');
        return true;
      } else {
        console.log('Token refresh failed, clearing tokens');
        localStorage.removeItem('authToken');
        localStorage.removeItem('refreshToken');
        return false;
      }
    } catch (error) {
      console.error('Token refresh error:', error);
      localStorage.removeItem('authToken');
      localStorage.removeItem('refreshToken');
      return false;
    }
  }

  // Cache management
  clearLocalCache(): void {
    this.cache.clear();
  }

  invalidateCache(pattern?: string): void {
    if (!pattern) {
      this.clearLocalCache();
      return;
    }

    for (const [key] of this.cache) {
      if (key.includes(pattern)) {
        this.cache.delete(key);
      }
    }
  }

  // Movie API Methods
  async searchMovies(query: string, page: number = 1, sortBy?: string, sortOrder?: string): Promise<TMDBSearchResponse> {
    const params = new URLSearchParams({
      query,
      page: page.toString()
    });

    if (sortBy) params.append('sort_by', sortBy);
    if (sortOrder) params.append('sort_order', sortOrder);

    const cacheKey = `search:${query}:${page}:${sortBy || ''}:${sortOrder || ''}`;

    // Check hierarchical cache first
    const cached = await searchCache.get(cacheKey);
    if (cached) {
      // Bypass cache if cached result has 0 results and query is 4+ characters
      // This allows the backend fallback logic to run for queries like "sisu"
      const hasZeroResults = cached && (cached as TMDBSearchResponse).results?.length === 0;
      const shouldBypassCache = hasZeroResults && query.length >= 4;
      
      if (!shouldBypassCache) {
        console.debug('[APIClient] Search cache hit:', cacheKey);
        return cached as TMDBSearchResponse;
      } else {
        console.debug('[APIClient] Bypassing cache for empty result, query length >= 4:', cacheKey);
      }
    }

    // Use coalescing for the actual request
    const result = await searchCoalescer.coalesce(
      cacheKey,
      () => this.request<TMDBSearchResponse>('GET', `/api/movies/search?${params.toString()}`)
    );

    // Store in hierarchical cache
    await searchCache.set(cacheKey, result);

    return result as TMDBSearchResponse;
  }

  async searchMoviesFast(query: string, page: number = 1): Promise<TMDBSearchResponse> {
    const cacheKey = `search-fast:${query}:${page}`;

    // Check hierarchical cache first
    const cached = await searchCache.get(cacheKey);
    if (cached) {
      // Bypass cache if cached result has 0 results and query is 4+ characters
      // This allows the backend fallback logic to run for queries like "sisu"
      const hasZeroResults = cached && (cached as TMDBSearchResponse).results?.length === 0;
      const shouldBypassCache = hasZeroResults && query.length >= 4;
      
      if (!shouldBypassCache) {
        console.debug('[APIClient] Fast search cache hit:', cacheKey);
        return cached as TMDBSearchResponse;
      } else {
        console.debug('[APIClient] Bypassing cache for empty result, query length >= 4:', cacheKey);
      }
    }

    // Use coalescing for the actual request
    const result = await searchCoalescer.coalesce(
      cacheKey,
      () => this.request<TMDBSearchResponse>('GET', `/api/movies/search/fast?query=${encodeURIComponent(query)}&page=${page}`)
    );

    // Store in hierarchical cache
    await searchCache.set(cacheKey, result);

    return result as TMDBSearchResponse;
  }

  async discoverMovies(params: Record<string, string | number | boolean>): Promise<TMDBSearchResponse> {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== null && value !== undefined && value !== '') {
        searchParams.append(key, value.toString());
      }
    });
    return this.request<TMDBSearchResponse>('GET', `/api/movies/discover?${searchParams.toString()}`);
  }

  async searchPeople(query: string, page: number = 1): Promise<TMDBSearchResponse> {
    return this.request<TMDBSearchResponse>('GET', `/api/movies/search/person?query=${encodeURIComponent(query)}&page=${page}`);
  }

  async searchCompanies(query: string, page: number = 1): Promise<TMDBSearchResponse> {
    return this.request<TMDBSearchResponse>('GET', `/api/movies/search/company?query=${encodeURIComponent(query)}&page=${page}`);
  }

  async getPopularPeople(refresh: boolean = false): Promise<Person[]> {
    const params = refresh ? '?refresh=true' : '';
    return this.request<Person[]>('GET', `/api/movies/person/popular${params}`);
  }

  async getMovie(id: number): Promise<MovieDetailsResponse> {
    const cacheKey = `movie:${id}`;

    // Check hierarchical cache first
    const cached = await movieCache.get(cacheKey);
    if (cached) {
      console.debug('[APIClient] Movie cache hit:', cacheKey);
      return cached as MovieDetailsResponse;
    }

    // Use coalescing for the actual request
    const result = await movieCoalescer.coalesce(
      cacheKey,
      () => this.request<MovieDetailsResponse>('GET', `/api/movies/${id}`)
    );

    // Store in hierarchical cache
    await movieCache.set(cacheKey, result);

    return result as MovieDetailsResponse;
  }

  async getMovieCredits(id: number): Promise<{ cast: CastMember[]; crew: CrewMember[] }> {
    const cacheKey = `movie-credits:${id}`;

    // Check hierarchical cache first
    const cached = await movieCache.get(cacheKey);
    if (cached) {
      console.debug('[APIClient] Movie credits cache hit:', cacheKey);
      return cached as { cast: CastMember[]; crew: CrewMember[] };
    }

    // Use coalescing for the actual request
    const result = await movieCoalescer.coalesce(
      cacheKey,
      () => this.request<{ cast: CastMember[]; crew: CrewMember[] }>('GET', `/api/movies/${id}/credits`)
    );

    // Store in hierarchical cache
    await movieCache.set(cacheKey, result);

    return result as { cast: CastMember[]; crew: CrewMember[] };
  }

  async enrichMovie(movieId: number): Promise<MovieDetailsResponse> {
    return this.request<MovieDetailsResponse>('GET', `/api/movies/enrich/${movieId}`);
  }

  async getRottenTomatoesRatings(movieId: number): Promise<{ movieId: number; rotten_tomatoes?: { critics_score?: number; audience_score?: number } }> {
    return this.request<{ movieId: number; rotten_tomatoes?: { critics_score?: number; audience_score?: number } }>('GET', `/api/movies/enrich/${movieId}/rotten-tomatoes`);
  }

  async getPersonMovieCredits(personId: number, job?: string): Promise<PersonCreditsResponse> {
    const params = job ? `?job=${encodeURIComponent(job)}` : '';
    return this.request<PersonCreditsResponse>('GET', `/api/movies/person/${personId}/credits${params}`);
  }

  async getPersonMovieCreditsFast(personId: number, job?: string): Promise<PersonCreditsResponse> {
    const params = job ? `?job=${encodeURIComponent(job)}` : '';
    return this.request<PersonCreditsResponse>('GET', `/api/movies/person/${personId}/credits/fast${params}`);
  }

  async getPersonTVShowCreditsFast(personId: number): Promise<{ results: TVShow[] }> {
    return this.request<{ results: TVShow[] }>('GET', `/api/movies/person/${personId}/tv-credits/fast`);
  }

  async checkMovieBlocked(movieId: number): Promise<MovieBlockedCheckResponse> {
    return this.request<MovieBlockedCheckResponse>('GET', `/api/movies/${movieId}/blocked`);
  }

  async blockMovie(movieId: number, data: BlockMovieRequest): Promise<APIResponse> {
    return this.request<APIResponse>('POST', `/api/movies/${movieId}/block`, { body: data, cache: false });
  }

  async unblockMovie(movieId: number): Promise<APIResponse> {
    return this.request<APIResponse>('DELETE', `/api/movies/${movieId}/block`, { cache: false });
  }

  async getBlockedMovies(): Promise<BlockedMovieResponse[]> {
    return this.request<BlockedMovieResponse[]>('GET', '/api/movies/blocked/list', { cache: false });
  }

  // Request Management API Methods
  async getRequests(): Promise<MovieRequest[]> {
    return this.request<MovieRequest[]>('GET', '/api/movie-requests', { cache: false });
  }

  async getRequestsByQuery(params: Record<string, string | number>): Promise<{ requests: MovieRequest[] }> {
    const queryString = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
    return this.request<{ requests: MovieRequest[] }>('GET', `/api/movie-requests?${queryString}`, { cache: false });
  }

  async createRequest(movie: Movie, notes?: string, checkAvailability: boolean = true): Promise<MovieRequest> {
    this.invalidateCache('/api/movie-requests');
    return this.request<MovieRequest>('POST', '/api/movie-requests', {
      body: { movie, notes, checkAvailability },
      cache: false
    });
  }

  async updateRequestStatus(id: string, status: string, rejectionReason?: string): Promise<MovieRequest> {
    this.invalidateCache('/api/movie-requests');
    return this.request<MovieRequest>('PATCH', `/api/movie-requests/${id}/status`, {
      body: { status, rejectionReason },
      cache: false
    });
  }

  /** Admin: approve a pending movie request; Drovie sends it to Radarr. */
  async approveMovieRequest(id: string): Promise<{ requestId: string; status: 'wanted'; radarrMovieId: number; alreadyInRadarr: boolean }> {
    this.invalidateCache('/api/movie-requests');
    return this.request('POST', `/api/movie-requests/${id}/approve`, {
      body: {},
      cache: false,
      retries: 0
    });
  }

  async updateRequestScreener(id: string, isScreener: boolean): Promise<{ message: string; isScreener: boolean }> {
    this.invalidateCache('/api/movie-requests');
    return this.request<{ message: string; isScreener: boolean }>('PATCH', `/api/movie-requests/${id}/screener`, {
      body: { isScreener },
      cache: false
    });
  }

  async deleteRequest(id: string): Promise<APIResponse> {
    this.invalidateCache('/api/movie-requests');
    return this.request<APIResponse>('DELETE', `/api/movie-requests/${id}`, { cache: false });
  }

  async getUserRequests(username: string): Promise<MovieRequest[]> {
    return this.request<MovieRequest[]>('GET', `/api/movie-requests/user/${username}`, { cache: false });
  }

  async updateRequestNotes(requestId: string, notes: string): Promise<MovieRequest> {
    this.invalidateCache('/api/movie-requests');
    return this.request<MovieRequest>('PATCH', `/api/movie-requests/${requestId}/notes`, {
      body: { notes },
      cache: false
    });
  }

  // Follows API methods
  async getTrackedRequests(): Promise<FollowedRequestsResponse> {
    return this.request<FollowedRequestsResponse>('GET', '/api/follows/requests', { cache: false });
  }

  async follow(contentType: 'movie' | 'show', mediaId: number): Promise<FollowMutationResponse> {
    return this.request<FollowMutationResponse>(
      'POST',
      `/api/follows/${contentType}/${mediaId}`,
      { cache: false }
    );
  }

  async unfollow(contentType: 'movie' | 'show', mediaId: number): Promise<FollowMutationResponse> {
    return this.request<FollowMutationResponse>(
      'DELETE',
      `/api/follows/${contentType}/${mediaId}`,
      { cache: false }
    );
  }

  async getDownloadingMovies(): Promise<DownloadingMovieResponse[]> {
    return this.request<DownloadingMovieResponse[]>('GET', '/api/movie-requests/downloading', { cache: false });
  }

  async syncPutioTransfers(): Promise<{status: string; message: string; results: unknown[]}> {
    return this.request<{status: string; message: string; results: unknown[]}>('POST', '/api/putio/sync', { cache: false });
  }

  // Plex API Methods
  async getPlexMovieUrl(title: string, year?: string): Promise<PlexMovieUrlResponse> {
    const params = new URLSearchParams({ title });
    if (year) params.append('year', year);
    return this.request<PlexMovieUrlResponse>('GET', `/api/plex/movie-url?${params.toString()}`);
  }

  async getPlexTVShowUrl(title: string, year?: string): Promise<PlexMovieUrlResponse> {
    const params = new URLSearchParams({ title });
    if (year) params.append('year', year);
    return this.request<PlexMovieUrlResponse>('GET', `/api/plex/tvshow-url?${params.toString()}`);
  }

  async getPlexTVSeasonUrl(title: string, seasonNumber: number, year?: string): Promise<PlexMovieUrlResponse> {
    const params = new URLSearchParams({
      title,
      season: seasonNumber.toString()
    });
    if (year) params.append('year', year);
    return this.request<PlexMovieUrlResponse>('GET', `/api/plex/tvseason-url?${params.toString()}`);
  }

  async getPlexStatus(): Promise<PlexStatusResponse> {
    return this.request<PlexStatusResponse>('GET', '/api/plex/status');
  }

  async getPlexServerInfo(): Promise<PlexServerInfoResponse> {
    return this.request<PlexServerInfoResponse>('GET', '/api/plex/server-info');
  }

  async getRecentlyWatched(limit: number = 8): Promise<PlexRecentlyWatchedResponse> {
    return this.request<PlexRecentlyWatchedResponse>('GET', `/api/plex/recently-watched?limit=${limit}`);
  }


  // Putio API Methods
  async getPutioTransfer(transferId: number): Promise<PutioTransferResponse> {
    return this.request<PutioTransferResponse>('GET', `/api/putio/transfers/${transferId}`, { cache: false });
  }

  async cancelDownload(requestId: string): Promise<{ status: string; message: string }> {
    return this.request<{ status: string; message: string }>('POST', `/api/putio/requests/${requestId}/cancel`, { cache: false });
  }

  // Torrent API Methods
  async searchTorrents(query: string, options?: {
    year?: number;
    imdbId?: string;
    contentType?: 'movie' | 'episode' | 'season';
    showName?: string;
    season?: number;
    episode?: number;
    excludeTerms?: string[];
  }): Promise<TorrentSearchResponse> {
    const params = new URLSearchParams({ query });

    if (options?.year) params.append('year', options.year.toString());
    if (options?.imdbId) params.append('imdbId', options.imdbId);
    if (options?.contentType) params.append('contentType', options.contentType);
    if (options?.showName) params.append('showName', options.showName);
    if (options?.season) params.append('season', options.season.toString());
    if (options?.episode) params.append('episode', options.episode.toString());
    if (options?.excludeTerms) params.append('excludeTerms', options.excludeTerms.join(','));

    return this.request<TorrentSearchResponse>('GET', `/api/torrents/search?${params}`);
  }

  async getJackettIndexers(): Promise<JackettIndexersResponse> {
    return this.request<JackettIndexersResponse>('GET', '/api/torrents/indexers');
  }

  // Settings API Methods
  async getSettings(): Promise<SettingsResponse> {
    return this.request<SettingsResponse>('GET', '/api/settings');
  }

  async updateSettings(settings: SettingUpdate[]): Promise<SettingsResponse> {
    this.invalidateCache('/api/settings');
    return this.request<SettingsResponse>('PUT', '/api/settings', {
      body: settings,
      cache: false
    });
  }

  async getSchedulerSettings(): Promise<SchedulerSettingsResponse> {
    return this.request<SchedulerSettingsResponse>('GET', '/api/settings/scheduler');
  }

  async updateSchedulerSettings(settings: { enabled: boolean; interval_minutes: number }): Promise<SchedulerSettingsResponse> {
    this.invalidateCache('/api/settings');
    return this.request<SchedulerSettingsResponse>('PUT', '/api/settings/scheduler', {
      body: settings,
      cache: false
    });
  }

  /** Check that the Storage page's folders exist inside the container and can be read. Saves nothing. */
  async checkStoragePaths(paths: { moviesPath: string; tvPath: string; otherPath?: string }): Promise<StoragePathCheckResponse> {
    return this.request<StoragePathCheckResponse>('POST', '/api/nas-storage/check-paths', { body: paths, cache: false });
  }

  async getSchedulerStatus(): Promise<SchedulerStatusResponse> {
    return this.request<SchedulerStatusResponse>('GET', '/api/settings/scheduler/status', { cache: false });
  }

  async triggerSchedulerCheck(): Promise<APIResponse> {
    return this.request<APIResponse>('POST', '/api/settings/scheduler/check', { cache: false });
  }

  // Updates (PLX-367, PLX-371)
  async getUpdates(): Promise<UpdatesOverview> {
    return this.request<UpdatesOverview>('GET', '/api/updates', { cache: false });
  }

  async checkForUpdates(): Promise<UpdatesOverview> {
    return this.request<UpdatesOverview>('POST', '/api/updates/check', { cache: false });
  }

  async saveDesiredVersion(desired: { channel: ReleaseChannelName | null; pin: string | null }): Promise<UpdatesOverview> {
    return this.request<UpdatesOverview>('PUT', '/api/updates/desired', { body: desired, cache: false });
  }

  // User Administration API Methods
  async getPlexUsers(): Promise<PlexUser[]> {
    return this.request<PlexUser[]>('GET', '/api/users/plex-users', { cache: false });
  }

  async getAppUsers(): Promise<AppUser[]> {
    return this.request<AppUser[]>('GET', '/api/users', { cache: false });
  }

  async createUserFromPlex(userData: CreateUserFromPlexRequest): Promise<AppUser> {
    this.invalidateCache('/api/users');
    return this.request<AppUser>('POST', '/api/users/create-from-plex', {
      body: userData,
      cache: false
    });
  }

  async deleteUser(userId: string): Promise<APIResponse> {
    this.invalidateCache('/api/users');
    return this.request<APIResponse>('DELETE', `/api/users/${userId}`, { cache: false });
  }

  // TV Show API Methods
  async searchTVShows(query: string, page: number = 1): Promise<TMDBSearchResponse> {
    return this.request<TMDBSearchResponse>('GET', `/api/tv/search?query=${encodeURIComponent(query)}&page=${page}`);
  }


  async getTVShowSeason(id: number, seasonNumber: number): Promise<Season> {
    const cacheKey = `tv-season:${id}:${seasonNumber}`;

    // Check hierarchical cache first
    const cached = await tvShowCache.get(cacheKey);
    if (cached) {
      console.debug('[APIClient] TV season cache hit:', cacheKey);
      return cached as Season;
    }

    // Use coalescing for the actual request
    const result = await seasonCoalescer.coalesce(
      cacheKey,
      () => this.request<Season>('GET', `/api/tv/${id}/season/${seasonNumber}`)
    );

    // Store in hierarchical cache
    await tvShowCache.set(cacheKey, result);

    return result as Season;
  }

  async getTVShowEpisode(id: number, seasonNumber: number, episodeNumber: number): Promise<Episode> {
    const cacheKey = `tv-episode:${id}:${seasonNumber}:${episodeNumber}`;

    // Check hierarchical cache first
    const cached = await tvShowCache.get(cacheKey);
    if (cached) {
      console.debug('[APIClient] TV episode cache hit:', cacheKey);
      return cached as Episode;
    }

    // Use coalescing for the actual request
    const result = await tvShowCoalescer.coalesce(
      cacheKey,
      () => this.request<Episode>('GET', `/api/tv/${id}/season/${seasonNumber}/episode/${episodeNumber}`)
    );

    // Store in hierarchical cache
    await tvShowCache.set(cacheKey, result);

    return result as Episode;
  }

  async enrichTVShow(tvShowId: number): Promise<TVShow> {
    return this.request<TVShow>('GET', `/api/tv/enrich/${tvShowId}`);
  }

  async getTVShowRequests(): Promise<TVShowRequest[]> {
    // Enable caching with our hierarchical cache
    const cacheKey = 'tv-show-requests';

    // Check hierarchical cache first
    const cached = await tvShowCache.get(cacheKey);
    if (cached) {
      console.debug('[APIClient] TV show requests cache hit');
      return cached as TVShowRequest[];
    }

    // Use request with caching enabled
    const result = await this.request<TVShowRequest[]>('GET', '/api/tv-requests', { cache: true });

    // Store in hierarchical cache with shorter TTL for requests (2 minutes)
    await tvShowCache.set(cacheKey, result);

    return result;
  }

  /** Approve pending episode requests: Drovie sends each show's episodes to Sonarr. */
  async approveEpisodeRequests(requestIds: Array<number | string>): Promise<{
    shows: Array<{ showTitle: string; tmdbId: number; requestIds: string[]; error?: string; wholeSeasons?: number[] }>;
  }> {
    this.invalidateCache('/api/tv-requests');
    return this.request('POST', '/api/tv-requests/episodes/approve', {
      body: { requestIds },
      cache: false,
      retries: 0
    });
  }

  async declineEpisodeRequests(requestIds: Array<number | string>, reason: string): Promise<{ declined: string[] }> {
    this.invalidateCache('/api/tv-requests');
    return this.request('POST', '/api/tv-requests/episodes/decline', {
      body: { requestIds, reason },
      cache: false,
      retries: 0
    });
  }

  async getTVEpisodeRequests(): Promise<TVEpisodeRequest[]> {
    // Don't cache episode requests as we need fresh availability data
    return this.request<TVEpisodeRequest[]>('GET', '/api/tv-requests/episodes', { cache: false });
  }

  /** The caller's requests that reached Plex since they last opened Requests (non-admin badge). */
  async getUnseenAvailableCount(): Promise<{ count: number }> {
    return this.request<{ count: number }>('GET', '/api/movie-requests/unseen-available-count', { cache: false });
  }

  /** The caller opened their Requests page; clears getUnseenAvailableCount. */
  async markRequestsSeen(): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('POST', '/api/movie-requests/seen', { cache: false });
  }

  async createTVShowRequest(requestData: Partial<CreateTVShowRequestBody>): Promise<TVShowRequest> {
    this.invalidateCache('/api/tv-requests');
    // Invalidate hierarchical cache too
    await tvShowCache.invalidate('tv-show-requests');
    return this.request<TVShowRequest>('POST', '/api/tv-requests', {
      body: requestData,
      cache: false
    });
  }

  async updateTVShowRequestStatus(id: string, status: string): Promise<{
    id: string;
    status: string;
    episodesUpdated: number;
    approvedAt: string | null;
    rejectedAt: string | null;
    availableAt: string | null;
    updatedAt: string;
  }> {
    this.invalidateCache('/api/tv-requests');
    // Invalidate hierarchical cache too
    await tvShowCache.invalidate('tv-show-requests');
    return this.request('PATCH', `/api/tv-requests/${id}/status`, {
      body: { status },
      cache: false
    });
  }

  async updateTVShowRequest(id: string, updates: Partial<{
    requestedSeasons?: number[] | 'all';
    requestedEpisodes?: { [seasonNumber: number]: number[] };
    notes?: string;
  }>): Promise<{ message: string; episodesUpdated: number }> {
    this.invalidateCache('/api/tv-requests');
    return this.request('PATCH', `/api/tv-requests/${id}`, {
      body: updates,
      cache: false
    });
  }

  async deleteTVShowRequest(id: string): Promise<APIResponse> {
    this.invalidateCache('/api/tv-requests');
    return this.request<APIResponse>('DELETE', `/api/tv-requests/${id}`, { cache: false });
  }

  async deleteEpisodeRequest(requestId: string): Promise<APIResponse> {
    this.invalidateCache('/api/tv-requests');
    return this.request<APIResponse>('DELETE', `/api/tv-requests/episodes/${requestId}`, { cache: false });
  }

  // Availability API Methods
  async checkMovieAvailability(movieId: number): Promise<AvailabilityCheckResponse> {
    return this.request<AvailabilityCheckResponse>('GET', `/api/availability/movie/${movieId}`, { cache: false });
  }

  // Watch Status API Methods
  async getMovieWatchStatus(tmdbId: number): Promise<{ tmdbId: number; isWatched: boolean; lastViewedAt?: number; viewCount?: number; plexRatingKey?: string }> {
    return this.request('GET', `/api/movies/watch-status/movie/${tmdbId}`, { cache: false });
  }

  async getBatchMovieWatchStatus(tmdbIds: number[], refresh = false): Promise<{ results: Array<{ tmdbId: number; isWatched: boolean; lastViewedAt?: number; viewCount?: number; plexRatingKey?: string; viewOffset?: number; duration?: number }> }> {
    return this.request('POST', '/api/movies/watch-status/batch', {
      body: { tmdbIds, refresh },
      cache: false
    });
  }

  async getEpisodeWatchStatus(ratingKey: string): Promise<{ ratingKey: string; isWatched: boolean; lastViewedAt?: number; viewCount?: number }> {
    return this.request('GET', `/api/movies/watch-status/episode/${ratingKey}`, { cache: false });
  }

  async setEpisodeWatchStatus(ratingKey: string, watched: boolean): Promise<{ success: boolean; ratingKey: string; isWatched: boolean }> {
    return this.request('POST', `/api/tv/watch-status/episode/${ratingKey}`, {
      body: { watched },
      cache: false
    });
  }

  async setMovieWatchStatus(tmdbId: number, watched: boolean): Promise<{ success: boolean; tmdbId: number; ratingKey: string; isWatched: boolean }> {
    return this.request('POST', `/api/movies/watch-status/movie/${tmdbId}`, {
      body: { watched },
      cache: false
    });
  }

  // Settings Page Specific API Methods
  async getJackettStatus(): Promise<APIResponse> {
    return this.request<APIResponse>('GET', '/api/torrents/status', { cache: false });
  }

  /** Which optional integrations are set up (booleans only). See useCapabilities. */
  async getCapabilities(): Promise<Capabilities> {
    return this.request<Capabilities>('GET', '/api/capabilities', { cache: false });
  }

  /** Skipped setup steps and integrations that still need setting up (admin only). */
  async getSetupReminders(): Promise<{ reminders: SetupReminderItem[] }> {
    return this.request<{ reminders: SetupReminderItem[] }>('GET', '/api/capabilities/reminders', { cache: false });
  }

  /** Admin health checks (PLX-295). `refresh` runs every check now instead of returning the last timed run. */
  async getHealthChecks(refresh = false): Promise<HealthReport> {
    return this.request<HealthReport>('GET', `/api/health-checks${refresh ? '?refresh=true' : ''}`, { cache: false });
  }

  async dismissSetupReminder(item: SetupReminderItem): Promise<{ reminders: SetupReminderItem[] }> {
    return this.request<{ reminders: SetupReminderItem[] }>('POST', `/api/capabilities/reminders/${item}/dismiss`, { body: {} });
  }

  async getPutioStatus(): Promise<APIResponse> {
    return this.request<APIResponse>('GET', '/api/putio/status', { cache: false });
  }

  async getPlexAvailabilityStatus(): Promise<APIResponse> {
    return this.request<APIResponse>('GET', '/api/plex/status', { cache: false });
  }

  async triggerManualTorrentCheck(): Promise<APIResponse> {
    return this.request<APIResponse>('POST', '/api/availability/check-all', { cache: false });
  }

  async getTorrentAvailabilityCheckPreview(): Promise<{requests: Array<{id: string, title: string, year?: number, posterPath?: string, status: string, requestedBy: string, tmdbId?: number}>, total: number}> {
    return this.request<{requests: Array<{id: string, title: string, year?: number, posterPath?: string, status: string, requestedBy: string, tmdbId?: number}>, total: number}>('GET', '/api/availability/check-all/preview', { cache: false });
  }

  async triggerTorrentAvailabilityCheck(): Promise<{message: string, checkedCount: number, updatedCount: number, results: Array<{id: string, title: string, year?: number, status: string, errorMessage?: string, torrentCount?: number, bestQuality?: string | null, bestSeeders?: number, healthScore?: number, posterPath?: string}>}> {
    return this.request<{message: string, checkedCount: number, updatedCount: number, results: Array<{id: string, title: string, year?: number, status: string, errorMessage?: string, torrentCount?: number, bestQuality?: string | null, bestSeeders?: number, healthScore?: number, posterPath?: string}>}>('POST', '/api/availability/check-all/detailed', {
      cache: false,
      timeout: this.BATCH_OPERATION_TIMEOUT // Use extended timeout for batch operations
    });
  }

  async triggerPlexAvailabilityCheck(): Promise<{message: string, checkedCount: number, updatedCount: number, results: Array<{id: string, title: string, year?: number, status: string, errorMessage?: string, previousStatus?: string, newStatus?: string, posterPath?: string}>}> {
    return this.request<{message: string, checkedCount: number, updatedCount: number, results: Array<{id: string, title: string, year?: number, status: string, errorMessage?: string, previousStatus?: string, newStatus?: string, posterPath?: string}>}>('POST', '/api/plex/check-availability', {
      cache: false,
      timeout: this.BATCH_OPERATION_TIMEOUT // Use extended timeout for batch operations
    });
  }

  async getPlexAvailabilityCheckPreview(): Promise<{requests: Array<{id: string, title: string, year?: number, posterPath?: string, status: string, requestedBy: string, tmdbId?: number}>, total: number}> {
    return this.request<{requests: Array<{id: string, title: string, year?: number, posterPath?: string, status: string, requestedBy: string, tmdbId?: number}>, total: number}>('GET', '/api/plex/check-availability/preview', { cache: false });
  }

  async testJackett(data?: { url: string; apiKey: string }): Promise<APIResponse> {
    return this.request<APIResponse>('POST', '/api/torrents/test', { 
      body: data,
      cache: false 
    });
  }

  async testEmail(data?: { email: string }): Promise<APIResponse> {
    return this.request<APIResponse>('POST', '/api/settings/email/test', {
      body: data ? { toEmail: data.email } : undefined,
      cache: false
    });
  }

  async testSmtpEmail(data: { email: string; name?: string }): Promise<APIResponse> {
    return this.request<APIResponse>('POST', '/api/settings/smtp/test', {
      body: { toEmail: data.email, toName: data.name },
      cache: false
    });
  }

  async testResendEmail(data: { email: string; name?: string; templates?: string[] }): Promise<APIResponse> {
    return this.request<APIResponse>('POST', '/api/settings/resend/test', {
      body: { toEmail: data.email, toName: data.name, templates: data.templates },
      cache: false
    });
  }

  async getResendDomains(): Promise<{ domains: string[] }> {
    return this.request<{ domains: string[] }>('GET', '/api/settings/resend/domains', {
      cache: false
    });
  }

  async getEmailProvider(): Promise<{ provider: string; isConfigured: boolean; providerName: string }> {
    return this.request<{ provider: string; isConfigured: boolean; providerName: string }>('GET', '/api/settings/email/provider', {
      cache: false
    });
  }

  async clearEmailProviderCache(): Promise<APIResponse> {
    return this.request<APIResponse>('POST', '/api/settings/email/clear-cache', {
      cache: false
    });
  }

  async exportEmailTemplates(): Promise<{
    templates: Record<string, { name: string; description: string; subject: string | null; bodyText: string | null; bodyHtml: string | null }>;
    variables: string[];
    note: string;
  }> {
    return this.request('GET', '/api/settings/email/export-templates', { cache: false });
  }

  async clearCache(): Promise<APIResponse> {
    return this.request<APIResponse>('POST', '/api/settings/cache/clear', { cache: false });
  }

  async getCacheStats(): Promise<APIResponse> {
    return this.request<APIResponse>('GET', '/api/settings/cache/stats', { cache: false });
  }

  async testPlex(): Promise<APIResponse> {
    return this.request<APIResponse>('POST', '/api/plex/test', { cache: false });
  }


  /** The folders inside a put.io folder (0 is the root), for the folder picker. */
  async browsePutioFolders(parentId: number, oauthToken?: string): Promise<PutioFolderListing> {
    return this.request<PutioFolderListing>('POST', '/api/putio/folders/browse', {
      body: oauthToken ? { parentId, oauthToken } : { parentId },
      cache: false,
    });
  }

  /** Creates a put.io folder for the folder picker. Saving it is up to the form. */
  async createPutioFolder(name: string, parentId: number, oauthToken?: string): Promise<{ success: boolean; folder: PutioFolderRef }> {
    return this.request<{ success: boolean; folder: PutioFolderRef }>('POST', '/api/putio/folders', {
      body: oauthToken ? { name, parentId, oauthToken } : { name, parentId },
      cache: false,
    });
  }

  /** One live check of Drovie Downloader's status service, at `url` or the address Drovie uses now. */
  async testProcessorStatus(url?: string): Promise<{
    reachable: boolean;
    url?: string;
    reason?: string;
    state?: string;
    schedule?: string | null;
    message: string;
  }> {
    return this.request('POST', '/api/processor/test', { body: url ? { url } : {}, cache: false });
  }

  async testPutio(data?: { oauthToken: string }): Promise<APIResponse> {
    return this.request<APIResponse>('POST', '/api/putio/test', { 
      body: data,
      cache: false 
    });
  }

  /**
   * Connects to Radarr or Sonarr and returns its version and the options for
   * the settings pickers. Unsaved `url` / `apiKey` are tried when given;
   * otherwise the saved ones.
   */
  async testArr(app: ArrApp, data: { url?: string; apiKey?: string } = {}): Promise<ArrTestResult> {
    return this.request<ArrTestResult>('POST', `/api/arr/${app}/test`, {
      body: data,
      cache: false,
      retries: 0
    });
  }

  // Generic HTTP methods for direct use
  async get<T = unknown>(endpoint: string, options: { cache?: boolean } = {}): Promise<T> {
    return this.request<T>('GET', endpoint, options);
  }

  async post<T = unknown>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>('POST', endpoint, { body: data });
  }

  async put<T = unknown>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>('PUT', endpoint, { body: data });
  }

  async patch<T = unknown>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>('PATCH', endpoint, { body: data });
  }

  async delete<T = unknown>(endpoint: string): Promise<T> {
    return this.request<T>('DELETE', endpoint);
  }

  // Performance Monitoring Methods
  getPerformanceMetrics() {
    const totalRequests = this.performanceMetrics.apiCalls;
    const cacheRequests = this.performanceMetrics.cacheHits + this.performanceMetrics.cacheMisses;

    return {
      ...this.performanceMetrics,
      cacheHitRate: cacheRequests > 0
        ? (this.performanceMetrics.cacheHits / cacheRequests) * 100
        : 0,
      coalescingRate: totalRequests > 0
        ? (this.performanceMetrics.coalescedRequests / totalRequests) * 100
        : 0
    };
  }

  getAllPerformanceMetrics() {
    return {
      apiClient: this.getPerformanceMetrics(),
      coalescers: getAllCoalescerMetrics(),
      caches: getAllCacheMetrics()
    };
  }

  resetPerformanceMetrics() {
    this.performanceMetrics = {
      apiCalls: 0,
      cacheHits: 0,
      cacheMisses: 0,
      coalescedRequests: 0
    };

    // Reset coalescer metrics
    movieCoalescer.resetMetrics();
    tvShowCoalescer.resetMetrics();
    seasonCoalescer.resetMetrics();
    searchCoalescer.resetMetrics();

    console.log('[APIClient] Performance metrics reset');
  }

  // Method to log performance summary
  logPerformanceSummary() {
    const metrics = this.getAllPerformanceMetrics();

    console.group('%c[Performance Summary]', 'color: #4ade80; font-weight: bold; font-size: 14px');

    console.log('%cAPI Client:', 'color: #60a5fa; font-weight: bold', {
      'Total API Calls': metrics.apiClient.apiCalls,
      'Cache Hits': metrics.apiClient.cacheHits,
      'Cache Misses': metrics.apiClient.cacheMisses,
      'Cache Hit Rate': isNaN(metrics.apiClient.cacheHitRate) ? 'N/A' : `${metrics.apiClient.cacheHitRate.toFixed(2)}%`,
      'Coalesced Requests': metrics.apiClient.coalescedRequests,
      'Coalescing Rate': isNaN(metrics.apiClient.coalescingRate) ? 'N/A' : `${metrics.apiClient.coalescingRate.toFixed(2)}%`
    });

    console.log('%cRequest Coalescers:', 'color: #60a5fa; font-weight: bold', {
      'Movie': `${isNaN(metrics.coalescers.movie.coalescingRate) ? 0 : metrics.coalescers.movie.coalescingRate.toFixed(2)}% (${metrics.coalescers.movie.coalescedRequests}/${metrics.coalescers.movie.totalRequests})`,
      'TV Show': `${isNaN(metrics.coalescers.tvShow.coalescingRate) ? 0 : metrics.coalescers.tvShow.coalescingRate.toFixed(2)}% (${metrics.coalescers.tvShow.coalescedRequests}/${metrics.coalescers.tvShow.totalRequests})`,
      'Season': `${isNaN(metrics.coalescers.season.coalescingRate) ? 0 : metrics.coalescers.season.coalescingRate.toFixed(2)}% (${metrics.coalescers.season.coalescedRequests}/${metrics.coalescers.season.totalRequests})`,
      'Search': `${isNaN(metrics.coalescers.search.coalescingRate) ? 0 : metrics.coalescers.search.coalescingRate.toFixed(2)}% (${metrics.coalescers.search.coalescedRequests}/${metrics.coalescers.search.totalRequests})`
    });

    console.log('%cHierarchical Caches:', 'color: #60a5fa; font-weight: bold', {
      'Movie Cache': `${isNaN(metrics.caches.movie.hitRate) ? 0 : metrics.caches.movie.hitRate.toFixed(2)}% hit rate (${metrics.caches.movie.hits.total} hits, ${metrics.caches.movie.misses} misses)`,
      'TV Cache': `${isNaN(metrics.caches.tvShow.hitRate) ? 0 : metrics.caches.tvShow.hitRate.toFixed(2)}% hit rate (${metrics.caches.tvShow.hits.total} hits, ${metrics.caches.tvShow.misses} misses)`,
      'Search Cache': `${isNaN(metrics.caches.search.hitRate) ? 0 : metrics.caches.search.hitRate.toFixed(2)}% hit rate (${metrics.caches.search.hits.total} hits, ${metrics.caches.search.misses} misses)`
    });

    // Calculate overall efficiency
    const efficiency = (
      (isNaN(metrics.apiClient.cacheHitRate) ? 0 : metrics.apiClient.cacheHitRate) * 0.5 +
      (isNaN(metrics.apiClient.coalescingRate) ? 0 : metrics.apiClient.coalescingRate) * 0.3 +
      Object.values(metrics.caches).reduce((acc, c) => acc + (isNaN(c.hitRate) ? 0 : c.hitRate), 0) / Object.keys(metrics.caches).length * 0.2
    );

    console.log('%cOverall Efficiency:', 'color: #f59e0b; font-weight: bold',
      `${efficiency.toFixed(2)}% ${efficiency >= 70 ? '🟢 Excellent' : efficiency >= 40 ? '🟡 Good' : '🔴 Needs Improvement'}`
    );

    console.log('%cTip:', 'color: #94a3b8', 'Use the app for a few minutes to see meaningful metrics. Visit pages multiple times to test cache effectiveness.');

    console.groupEnd();
  }

  // ==================== Bulk Torrent Search ====================

  /**
   * Start a new bulk torrent search operation
   */
  async startBulkSearch(data: BulkOperationStartRequest): Promise<BulkOperationStartResponse> {
    return this.request<BulkOperationStartResponse>('POST', '/api/torrents/bulk/start', {
      body: data,
    });
  }

  /**
   * Get the status and results of a bulk search operation
   */
  async getBulkOperation(operationId: string): Promise<BulkOperation> {
    // Disable caching - operation status changes frequently during search/transfer
    return this.request<BulkOperation>('GET', `/api/torrents/bulk/${operationId}`, { cache: false });
  }

  /**
   * Update the torrent selection for a specific request
   */
  async updateBulkSelection(
    operationId: string,
    data: BulkSelectionUpdateRequest
  ): Promise<{ success: boolean; message: string }> {
    return this.request('PATCH', `/api/torrents/bulk/${operationId}/selection`, {
      body: data,
    });
  }

  /**
   * Update season pack torrent selection for a TV show grouping
   */
  async updateSeasonPackSelection(
    operationId: string,
    groupingKey: string,
    torrentIndex: number
  ): Promise<{ success: boolean; message: string }> {
    return this.request('PATCH', `/api/torrents/bulk/${operationId}/season-pack-selection`, {
      body: { groupingKey, torrentIndex },
    });
  }

  /**
   * Toggle execution mode for a TV show grouping (season pack vs individual episodes)
   */
  async updateGroupingMode(
    operationId: string,
    groupingKey: string,
    mode: 'season_pack' | 'individual'
  ): Promise<{ success: boolean; message: string }> {
    return this.request('PATCH', `/api/torrents/bulk/${operationId}/grouping-mode`, {
      body: { groupingKey, mode },
    });
  }

  /**
   * Execute the bulk operation (send selected torrents to Put.io)
   */
  async executeBulkOperation(
    operationId: string,
    data: BulkExecuteRequest
  ): Promise<BulkExecuteResponse> {
    return this.request<BulkExecuteResponse>('POST', `/api/torrents/bulk/${operationId}/execute`, {
      body: data,
    });
  }

  /**
   * Get history of bulk search operations with pagination
   */
  async getBulkOperationHistory(params?: {
    page?: number;
    limit?: number;
    status?: string;
  }): Promise<BulkOperationListResponse> {
    const queryParams = new URLSearchParams();
    if (params?.page) queryParams.append('page', params.page.toString());
    if (params?.limit) queryParams.append('limit', params.limit.toString());
    if (params?.status) queryParams.append('status', params.status);

    const url = `/api/torrents/bulk${queryParams.toString() ? `?${queryParams.toString()}` : ''}`;
    // Disable caching - operation statuses change frequently
    return this.request<BulkOperationListResponse>('GET', url, { cache: false });
  }

  /**
   * Cancel a bulk search operation
   */
  async cancelBulkOperation(operationId: string): Promise<{ success: boolean; message: string }> {
    return this.request('DELETE', `/api/torrents/bulk/${operationId}`);
  }

  // ============================================
  // Storage Management / Deletion Candidates API
  // ============================================

  /**
   * Get media scores with filters (unified endpoint for deletion/upgrade candidates)
   */
  async getDeletionCandidates(params?: {
    mediaType?: 'movie' | 'tv' | 'all';
    category?: 'all' | 'deletion' | 'upgrade' | 'marked-deletion' | 'marked-upgrade' | 'neither';
    minScore?: number;
    maxScore?: number;
    quality?: string;
    sortBy?: 'score' | 'title' | 'year' | 'fileSize' | 'lastWatched';
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
    recalculationStartTime?: string; // ISO timestamp to filter by last_calculated
  }): Promise<{
    items: Array<{
      id: number;
      mediaType: 'movie' | 'tv';
      plexRatingKey: string;
      tmdbId: number | null;
      title: string;
      year: number | null;
      finalScore: number;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      scoreBreakdown: any;
      isUpgradeCandidate: boolean;
      markedForDeletion: boolean;
      markedForUpgrade: boolean;
      markedAt: string | null;
      lastCalculated: string;
      fileSize: number | null;
    }>;
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  }> {
    const queryParams = new URLSearchParams();
    if (params?.mediaType) queryParams.append('mediaType', params.mediaType);
    if (params?.category) queryParams.append('category', params.category);
    if (params?.minScore !== undefined) queryParams.append('minScore', params.minScore.toString());
    if (params?.maxScore !== undefined) queryParams.append('maxScore', params.maxScore.toString());
    if (params?.quality) queryParams.append('quality', params.quality);
    if (params?.sortBy) queryParams.append('sortBy', params.sortBy);
    if (params?.sortOrder) queryParams.append('sortOrder', params.sortOrder);
    if (params?.page) queryParams.append('page', params.page.toString());
    if (params?.limit) queryParams.append('limit', params.limit.toString());
    if (params?.recalculationStartTime) queryParams.append('recalculationStartTime', params.recalculationStartTime);

    const url = `/api/storage/deletion-candidates${queryParams.toString() ? `?${queryParams.toString()}` : ''}`;
    return this.request('GET', url, { cache: false });
  }

  /**
   * Mark or unmark media items for deletion or upgrade
   */
  async markMedia(items: Array<{
    id: number;
    action: 'mark-deletion' | 'unmark-deletion' | 'mark-upgrade' | 'unmark-upgrade';
  }>): Promise<{
    results: Array<{ id: number; success: boolean; error?: string }>;
    summary: { total: number; success: number; failed: number };
  }> {
    return this.request('POST', '/api/storage/mark-media', { body: { items } });
  }

  /**
   * Flag or unflag media for deletion by Plex rating key
   * Creates a minimal score record if one doesn't exist
   */
  async flagByRatingKey(params: {
    plexRatingKey: string;
    mediaType: 'movie' | 'tv';
    title: string;
    action: 'mark' | 'unmark';
  }): Promise<{
    success: boolean;
    id: number;
    created: boolean;
    markedForDeletion: boolean;
  }> {
    return this.request('POST', '/api/storage/flag-by-ratingkey', { body: params });
  }

  /**
   * Flag or unflag media for deletion by TMDB ID
   * Backend looks up the Plex rating key and creates a score record if needed
   */
  async flagByTmdbId(params: {
    tmdbId: number;
    mediaType: 'movie' | 'tv';
    title: string;
    action: 'mark' | 'unmark';
  }): Promise<{
    success: boolean;
    id: number;
    plexRatingKey: string;
    created: boolean;
    markedForDeletion: boolean;
  }> {
    return this.request('POST', '/api/storage/flag-by-tmdb', { body: params });
  }

  /**
   * Get media details by Plex rating key (for items without TMDB ID)
   */
  async getPlexMediaDetails(
    plexRatingKey: string,
    mediaType: 'movie' | 'tv'
  ): Promise<{
    plexRatingKey: string;
    mediaType: 'movie' | 'tv';
    tmdbId: number | null;
    title: string;
    year: number | null;
    fileSize: number | null;
    finalScore: number | null;
    scoreBreakdown: Record<string, unknown> | null;
    isUpgradeCandidate: boolean;
    markedForDeletion: boolean;
    markedForUpgrade: boolean;
    markedAt: string | null;
    lastCalculated: string | null;
    scoreId: number | null;
    viewCount: number;
    lastViewedAt: number | null;
    videoQuality: string | null;
    rottenTomatoesCritics: number | null;
    rottenTomatoesAudience: number | null;
    tmdbRating: number | null;
  }> {
    return this.request('GET', `/api/storage/media/${encodeURIComponent(plexRatingKey)}?mediaType=${mediaType}`, {
      cache: false
    });
  }

  /**
   * Get media scores summary counts
   */
  async getMediaScoresSummary(): Promise<{
    total: number;
    deletionCandidates: number;
    upgradeCandidates: number;
    markedForDeletion: number;
    markedForUpgrade: number;
    neither: number;
  }> {
    return this.request('GET', '/api/storage/media-scores/summary', { cache: false });
  }

  /**
   * Get upgrade candidates (high ratings, low quality)
   */
  async getUpgradeCandidates(params?: {
    page?: number;
    limit?: number;
    recalculationStartTime?: string; // ISO timestamp to filter by last_calculated
  }): Promise<{
    items: Array<{
      id: number;
      mediaType: 'movie' | 'tv';
      plexRatingKey: string;
      tmdbId: number | null;
      title: string;
      year: number | null;
      finalScore: number;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      scoreBreakdown: any;
      lastCalculated: string;
    }>;
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  }> {
    const queryParams = new URLSearchParams();
    if (params?.page) queryParams.append('page', params.page.toString());
    if (params?.limit) queryParams.append('limit', params.limit.toString());
    if (params?.recalculationStartTime) queryParams.append('recalculationStartTime', params.recalculationStartTime);

    const url = `/api/storage/upgrade-candidates${queryParams.toString() ? `?${queryParams.toString()}` : ''}`;
    return this.request('GET', url, { cache: false });
  }

  /**
   * Get detailed score breakdown for a specific media item
   */
  async getScoreBreakdown(ratingKey: string, mediaType: 'movie' | 'tv' = 'movie'): Promise<{
    id: number;
    mediaType: 'movie' | 'tv';
    plexRatingKey: string;
    tmdbId: number | null;
    title: string;
    year: number | null;
    finalScore: number;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    scoreBreakdown: any;
    isUpgradeCandidate: boolean;
    markedForDeletion: boolean;
    lastCalculated: string;
  }> {
    return this.request('GET', `/api/storage/scores/${ratingKey}?mediaType=${mediaType}`, { cache: false });
  }

  /**
   * Get deletion score info by TMDB ID
   */
  async getScoreByTmdbId(tmdbId: number, mediaType: 'movie' | 'tv' = 'movie'): Promise<{
    id: number;
    mediaType: 'movie' | 'tv';
    plexRatingKey: string;
    tmdbId: number | null;
    title: string;
    year: number | null;
    finalScore: number;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    scoreBreakdown: any;
    isUpgradeCandidate: boolean;
    markedForDeletion: boolean;
    lastCalculated: string;
  }> {
    return this.request('GET', `/api/storage/scores/by-tmdb/${tmdbId}?mediaType=${mediaType}`, { cache: false });
  }

  /**
   * Manually trigger score recalculation
   */
  async recalculateScores(): Promise<{ message: string; status: string }> {
    return this.request<{ message: string; status: string }>('POST', '/api/storage/recalculate-scores');
  }

  async getRecalculationProgress(): Promise<{
    isCalculating: boolean;
    phase: 'movies' | 'tv' | 'complete' | 'idle';
    current: number;
    total: number;
    moviesProcessed: number;
    moviesTotal: number;
    tvShowsProcessed: number;
    tvShowsTotal: number;
  }> {
    return this.request<{
      isCalculating: boolean;
      phase: 'movies' | 'tv' | 'complete' | 'idle';
      current: number;
      total: number;
      moviesProcessed: number;
      moviesTotal: number;
      tvShowsProcessed: number;
      tvShowsTotal: number;
    }>('GET', '/api/storage/recalculation-progress', { cache: false });
  }

  async cancelRecalculation(): Promise<{ message: string; status: string }> {
    return this.request<{ message: string; status: string }>('POST', '/api/storage/cancel-recalculation');
  }

  /**
   * Delete media via Plex API (batch operation)
   */
  async deleteMedia(items: Array<{ plexRatingKey: string; mediaType: 'movie' | 'tv'; title: string }>): Promise<{
    message: string;
    results: Array<{
      plexRatingKey: string;
      title: string;
      success: boolean;
      error?: string;
    }>;
    summary: {
      total: number;
      success: number;
      failed: number;
    };
  }> {
    return this.request('POST', '/api/storage/delete-media', {
      body: { items },
      cache: false
    });
  }

  /**
   * Get failed deletion items for manual retry
   */
  async getFailedDeletions(): Promise<Array<{
    id: number;
    mediaType: 'movie' | 'tv';
    plexRatingKey: string;
    title: string;
    errorMessage: string | null;
    failedAt: string;
    retryCount: number;
    lastRetryAt: string | null;
  }>> {
    return this.request('GET', '/api/storage/failed-deletions', { cache: false });
  }

  /**
   * Retry a failed deletion
   */
  async retryDeletion(id: number): Promise<{ message: string; success: boolean }> {
    return this.request('POST', `/api/storage/retry-deletion/${id}`);
  }

  /**
   * Get current scoring weights configuration
   */
  async getScoringConfig(): Promise<{
    ratingWeight: number;
    watchWeight: number;
    qualityWeight: number;
    listWeight: number;
    requestDecayDays: number;
  }> {
    return this.request('GET', '/api/storage/scoring-config', { cache: false });
  }

  /**
   * Update scoring weights configuration
   */
  async updateScoringConfig(weights: {
    ratingWeight: number;
    watchWeight: number;
    qualityWeight: number;
    listWeight: number;
    requestDecayDays: number;
  }): Promise<{
    message: string;
    weights: typeof weights;
  }> {
    return this.request('PUT', '/api/storage/scoring-config', {
      body: weights,
      cache: false
    });
  }
}

// Create singleton instance
export const apiClient = new APIClient();

// Export the instance as default for backward compatibility
export default apiClient;