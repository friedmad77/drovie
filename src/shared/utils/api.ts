import { apiClient } from './apiClient';
import type { SettingUpdate } from '../types/settings';
import type { FederatedSearchResponse } from '../../features/search/unified/types';
import { invalidateCapabilities } from '../hooks/useCapabilities';
import { refreshSetupReminders } from '../hooks/useSetupReminders';

// Legacy API interface for backward compatibility
// All methods now use the new APIClient internally
const API_BASE_URL = import.meta.env.PROD ? (import.meta.env.VITE_API_URL || '') : '';

const getAuthHeaders = () => {
  const token = localStorage.getItem('authToken');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
  };
};

export const api = {
  // Movie search using TMDB
  searchMovies: async (query: string, page: number = 1, sortBy?: string, sortOrder?: string) => {
    const data = await apiClient.searchMovies(query, page, sortBy, sortOrder);
    return data;
  },

  // Discover movies with advanced filtering
  discoverMovies: async (params: Record<string, string | number | boolean>) => {
    const data = await apiClient.discoverMovies(params);
    return data;
  },

  // Search for people (directors, actors)
  searchPeople: async (query: string, page: number = 1) => {
    const url = `${API_BASE_URL}/api/movies/search/person?query=${encodeURIComponent(query)}&page=${page}`;
    const response = await fetch(url);
    if (!response.ok) {
      console.error('❌ TMDB People Search API Error:', response.status, response.statusText);
      throw new Error('Failed to search people');
    }
    const data = await response.json();
    return data;
  },

  // Search for companies (studios)
  searchCompanies: async (query: string, page: number = 1) => {
    const url = `${API_BASE_URL}/api/movies/search/company?query=${encodeURIComponent(query)}&page=${page}`;
    const response = await fetch(url);
    if (!response.ok) {
      console.error('❌ TMDB Company Search API Error:', response.status, response.statusText);
      throw new Error('Failed to search companies');
    }
    const data = await response.json();
    return data;
  },

  // Fast person movie credits - returns basic movie data without enrichment
  getPersonMovieCreditsFast: async (personId: number, job?: string) => {
    const params = new URLSearchParams();
    if (job) {
      params.append('job', job);
    }
    const queryString = params.toString();
    const url = `${API_BASE_URL}/api/movies/person/${personId}/credits/fast${queryString ? `?${queryString}` : ''}`;
    
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error('❌ TMDB Fast Person Credits API Error:', response.status, response.statusText);
      throw new Error('Failed to get person movie credits');
    }
    const data = await response.json();
    return data;
  },

  // Fast person TV show credits - returns basic TV show data without enrichment
  getPersonTVShowCreditsFast: async (personId: number) => {
    const url = `${API_BASE_URL}/api/movies/person/${personId}/tv-credits/fast`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error('❌ TMDB Fast Person TV Show Credits API Error:', response.status, response.statusText);
      throw new Error('Failed to get person TV show credits');
    }
    const data = await response.json();
    return data;
  },

  // Get movie credits for a person (with enrichment - SLOW)
  getPersonMovieCredits: async (personId: number, job?: string) => {
    const params = new URLSearchParams();
    if (job) {
      params.append('job', job);
    }
    const queryString = params.toString();
    const url = `${API_BASE_URL}/api/movies/person/${personId}/credits${queryString ? `?${queryString}` : ''}`;
    const response = await fetch(url);
    if (!response.ok) {
      console.error('❌ TMDB Person Credits API Error:', response.status, response.statusText);
      throw new Error('Failed to get person movie credits');
    }
    const data = await response.json();
    return data;
  },

  // Federated search across movies, TV and people (/api/search). Optional
  // Bearer: with a token the results carry the user's isRequested overlay.
  searchAll: async (query: string, page: number = 1, signal?: AbortSignal) => {
    const url = `${API_BASE_URL}/api/search?query=${encodeURIComponent(query)}&page=${page}`;
    const response = await fetch(url, { headers: getAuthHeaders(), signal });
    if (!response.ok) {
      throw new Error(response.status >= 500 ? 'Search is unavailable right now' : 'Search failed');
    }
    return response.json() as Promise<FederatedSearchResponse>;
  },

  // Fast search - returns basic movie data quickly
  searchMoviesFast: async (query: string, page: number = 1) => {
    const url = `${API_BASE_URL}/api/movies/search/fast?query=${encodeURIComponent(query)}&page=${page}`;
    const response = await fetch(url);
    if (!response.ok) {
      console.error('❌ TMDB Fast Search API Error:', response.status, response.statusText);
      throw new Error('Failed to search movies');
    }
    const data = await response.json();
    return data;
  },

  // Enrich movie with Plex/RT data (immediate, without RT ratings)
  enrichMovie: async (movieId: number) => {
    return apiClient.enrichMovie(movieId);
  },

  // Fetch Rotten Tomatoes ratings separately (non-blocking)
  getRottenTomatoesRatings: async (movieId: number) => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/movies/enrich/${movieId}/rotten-tomatoes`, {
        headers: getAuthHeaders(),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return await response.json();
    } catch (error) {
      console.warn('Failed to fetch Rotten Tomatoes ratings:', error);
      return { movieId, rotten_tomatoes: undefined };
    }
  },

  // Get movie details
  getMovie: async (id: number) => {
    const data = await apiClient.getMovie(id);
    return data;
  },

  // Get movie credits (cast and crew)
  getMovieCredits: async (id: number) => {
    return apiClient.getMovieCredits(id);
  },

  // Get person details by TMDB ID
  getPerson: async (id: number, include: string[] = ['bio', 'credits', 'images']) => {
    const includeParam = include.join(',');
    const url = `${API_BASE_URL}/api/movies/person/${id}?include=${encodeURIComponent(includeParam)}`;
    const response = await fetch(url, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      console.error('❌ TMDB Person API Error:', response.status, response.statusText);
      throw new Error('Failed to get person details');
    }
    return response.json();
  },

  // Get enriched credits for a person (with accurate TV episode air dates)
  getEnrichedCredits: async (personId: number, birthYear?: number | null) => {
    const params = new URLSearchParams();
    if (birthYear) {
      params.append('birthYear', birthYear.toString());
    }
    const queryString = params.toString();
    const url = `${API_BASE_URL}/api/movies/person/${personId}/enriched-credits${queryString ? `?${queryString}` : ''}`;
    const response = await fetch(url, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      console.error('❌ Enriched Credits API Error:', response.status, response.statusText);
      throw new Error('Failed to get enriched credits');
    }
    return response.json();
  },

  // Request management
  getRequests: async () => {
    const response = await fetch(`${API_BASE_URL}/api/movie-requests`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      if (response.status === 401) {
        throw new Error('Unauthorized - please log in again');
      }
      throw new Error(`Failed to fetch requests: ${response.status} ${response.statusText}`);
    }
    return response.json();
  },

  createRequest: async (movie: { id: number; title: string; overview: string; poster_path: string | null; release_date: string; vote_average: number; genre_ids: number[]; isAvailableOnPlex?: boolean }, notes?: string, checkAvailability: boolean = true) => {
    const response = await fetch(`${API_BASE_URL}/api/movie-requests`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ movie, notes, checkAvailability }),
    });
    if (!response.ok) {
      throw new Error('Failed to create request');
    }
    return response.json();
  },

  updateRequestStatus: async (id: string, status: string, rejectionReason?: string) => {
    const body: { status: string; rejectionReason?: string } = { status };
    if (rejectionReason) {
      body.rejectionReason = rejectionReason;
    }
    
    const response = await fetch(`${API_BASE_URL}/api/movie-requests/${id}/status`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error('Failed to update request status');
    }
    return response.json();
  },

  deleteRequest: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/api/movie-requests/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to delete request');
    }
    return response.json();
  },

  // Get requests for a specific user
  async getUserRequests(username: string) {
    const response = await fetch(`${API_BASE_URL}/api/movie-requests/user/${username}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to fetch user requests');
    }
    return response.json();
  },

  // Fetch requests that became available on Plex since the user's last acknowledgement.
  // Pass { preview: true } to bypass the watermark and get the last 3 available
  // requests for design/QA purposes.
  async getNewlyAvailableRequests(options: { preview?: boolean } = {}) {
    const qs = options.preview ? '?preview=1' : '';
    const response = await fetch(`${API_BASE_URL}/api/movie-requests/newly-available${qs}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to fetch newly available requests');
    }
    return response.json();
  },

  // Advance the watermark so the current batch is not shown to the user again.
  async acknowledgeNewlyAvailable() {
    const response = await fetch(`${API_BASE_URL}/api/movie-requests/newly-available/ack`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to acknowledge newly available requests');
    }
    return response.json();
  },

  // Update request notes
  async updateRequestNotes(requestId: string, notes: string) {
    const response = await fetch(`${API_BASE_URL}/api/movie-requests/${requestId}/notes`, {
      method: 'PATCH',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ notes }),
    });
    if (!response.ok) {
      throw new Error('Failed to update request notes');
    }
    return response.json();
  },

  // Plex-related endpoints
  async getRecentlyWatched(limit: number = 8) {
    const response = await fetch(`${API_BASE_URL}/api/plex/recently-watched?limit=${limit}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to fetch recently watched movies');
    }
    return response.json();
  },

  async getPlexStatus() {
    const response = await fetch(`${API_BASE_URL}/api/plex/status`);
    if (!response.ok) {
      throw new Error('Failed to check Plex status');
    }
    return response.json();
  },

  // Batch check Plex availability for multiple items
  async checkPlexAvailabilityBatch(items: Array<{ id: number; title: string; mediaType: 'movie' | 'tv'; year?: number }>) {
    const response = await fetch(`${API_BASE_URL}/api/plex-availability/check-batch`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ items }),
    });
    if (!response.ok) {
      throw new Error('Failed to check Plex availability');
    }
    return response.json() as Promise<{
      results: Record<string, { isAvailable: boolean; mediaType: 'movie' | 'tv' }>;
    }>;
  },

  // TV Show API functions
  searchTVShows: async (query: string, page: number = 1) => {
    const url = `${API_BASE_URL}/api/tv/search?query=${encodeURIComponent(query)}&page=${page}`;
    const response = await fetch(url);
    if (!response.ok) {
      console.error('❌ TMDB TV Search API Error:', response.status, response.statusText);
      throw new Error('Failed to search TV shows');
    }
    const data = await response.json();
    return data;
  },

  // Get TV show details (uses enriched endpoint which includes Plex availability)
  getTVShow: async (id: number) => {
    const url = `${API_BASE_URL}/api/tv/enrich/${id}`;
    const response = await fetch(url, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      console.error('❌ TMDB TV Show API Error:', response.status, response.statusText);
      throw new Error('Failed to get TV show details');
    }
    const data = await response.json();
    return data;
  },

  // Alias for enriched TV show data
  enrichTVShow: async (id: number) => {
    return api.getTVShow(id);
  },


  // TV Show Request API functions
  getTVShowRequests: async () => {
    return apiClient.getTVShowRequests();
  },

  createTVShowRequest: async (requestData: {
    tmdbId: number;
    showTitle: string;
    showOverview?: string;
    posterPath?: string;
    backdropPath?: string;
    firstAirDate?: string;
    voteAverage?: number;
    genreIds?: number[];
    numberOfSeasons?: number;
    numberOfEpisodes?: number;
    imdbId?: string;
    contentRating?: string;
    requestedSeasons?: number[];
    requestedEpisodes?: Record<string, number[] | 'all'>;
    notes?: string;
  }) => {
    return apiClient.createTVShowRequest(requestData);
  },

  updateTVShowRequestStatus: async (id: string, status: string) => {
    return apiClient.updateTVShowRequestStatus(id, status);
  },

  updateTVShowRequest: async (id: string, updates: Partial<{
    requestedSeasons?: number[] | 'all';
    requestedEpisodes?: { [seasonNumber: number]: number[] };
    notes?: string;
  }>) => {
    return apiClient.updateTVShowRequest(id, updates);
  },

  deleteTVShowRequest: async (id: string) => {
    return apiClient.deleteTVShowRequest(id);
  },

  // New API methods for previously direct fetch calls
  
  // Plex movie URL for Play button
  getPlexMovieUrl: async (title: string, year?: string) => {
    return apiClient.getPlexMovieUrl(title, year);
  },

  // Movie blocking
  checkMovieBlocked: async (movieId: number) => {
    return apiClient.checkMovieBlocked(movieId);
  },

  blockMovie: async (movieId: number, reason?: string) => {
    return apiClient.blockMovie(movieId, { reason });
  },

  unblockMovie: async (movieId: number) => {
    return apiClient.unblockMovie(movieId);
  },

  getBlockedMovies: async () => {
    return apiClient.getBlockedMovies();
  },

  // Putio transfers
  getPutioTransfer: async (transferId: number) => {
    return apiClient.getPutioTransfer(transferId);
  },

  // Torrent search
  searchTorrents: async (query: string) => {
    return apiClient.searchTorrents(query);
  },

  getJackettIndexers: async () => {
    return apiClient.getJackettIndexers();
  },

  // Settings
  getSettings: async () => {
    return apiClient.getSettings();
  },

  updateSettings: async (settings: SettingUpdate[]) => {
    const result = await apiClient.updateSettings(settings);
    // An integration may have just been switched on or off.
    invalidateCapabilities();
    // ...which may also clear a "needs setup" reminder dot.
    refreshSetupReminders();
    return result;
  },

  getSchedulerSettings: async () => {
    return apiClient.getSchedulerSettings();
  },

  updateSchedulerSettings: async (settings: { enabled: boolean; interval_minutes: number }) => {
    return apiClient.updateSchedulerSettings(settings);
  },

  getSchedulerStatus: async () => {
    return apiClient.getSchedulerStatus();
  },

  triggerSchedulerCheck: async () => {
    return apiClient.triggerSchedulerCheck();
  },

  // User administration
  getPlexUsers: async () => {
    return apiClient.getPlexUsers();
  },

  getAppUsers: async () => {
    return apiClient.getAppUsers();
  },

  createUserFromPlex: async (userData: {
    plexId: string;
    username: string;
    title: string;
    email?: string;
    thumb?: string;
  }) => {
    return apiClient.createUserFromPlex(userData);
  },

  deleteUser: async (userId: string) => {
    return apiClient.deleteUser(userId);
  },

  // Availability checking
  checkMovieAvailability: async (movieId: number) => {
    return apiClient.checkMovieAvailability(movieId);
  },

  // Settings page specific methods
  getJackettStatus: async () => {
    return apiClient.getJackettStatus();
  },

  getPutioStatus: async () => {
    return apiClient.getPutioStatus();
  },

  getPlexAvailabilityStatus: async () => {
    return apiClient.getPlexAvailabilityStatus();
  },

  triggerManualTorrentCheck: async () => {
    return apiClient.triggerManualTorrentCheck();
  },

  getTorrentAvailabilityCheckPreview: async () => {
    return apiClient.getTorrentAvailabilityCheckPreview();
  },

  triggerTorrentAvailabilityCheck: async () => {
    return apiClient.triggerTorrentAvailabilityCheck();
  },

  triggerPlexAvailabilityCheck: async () => {
    return apiClient.triggerPlexAvailabilityCheck();
  },

  getPlexAvailabilityCheckPreview: async () => {
    return apiClient.getPlexAvailabilityCheckPreview();
  },

  testJackett: async (data?: { url: string; apiKey: string }) => {
    return apiClient.testJackett(data);
  },

  testEmail: async (data?: { email: string }) => {
    return apiClient.testEmail(data);
  },

  testSmtpEmail: async (data: { email: string; name?: string }) => {
    return apiClient.testSmtpEmail(data);
  },

  testResendEmail: async (data: { email: string; name?: string; templates?: string[] }) => {
    return apiClient.testResendEmail(data);
  },

  generateWebhookApiKey: async () => {
    const response = await fetch(`${API_BASE_URL}/api/settings/webhook/generate-key`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });

    if (!response.ok) {
      throw new Error('Failed to generate webhook API key');
    }

    return response.json();
  },

  getWebhookLogs: async (params?: { limit?: number; offset?: number }) => {
    const queryParams = new URLSearchParams();
    if (params?.limit) queryParams.append('limit', params.limit.toString());
    if (params?.offset) queryParams.append('offset', params.offset.toString());

    const response = await fetch(`${API_BASE_URL}/api/settings/webhook/logs?${queryParams}`, {
      method: 'GET',
      headers: getAuthHeaders(),
    });

    if (!response.ok) {
      throw new Error('Failed to fetch webhook logs');
    }

    return response.json();
  },

  clearCache: async () => {
    return apiClient.clearCache();
  },

  getCacheStats: async () => {
    return apiClient.getCacheStats();
  },

  testPlex: async () => {
    return apiClient.testPlex();
  },

  refreshPlexAvailability: async () => {
    return apiClient.triggerPlexAvailabilityCheck();
  },

  checkPlexAvailability: async (requestId: number) => {
    const response = await fetch(`${API_BASE_URL}/api/plex-availability/check/${requestId}`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    
    if (!response.ok) {
      throw new Error(`Failed to check Plex availability: ${response.status}`);
    }
    
    return response.json();
  },

  checkMovieInPlex: async (tmdbId: number, title: string) => {
    const response = await fetch(`${API_BASE_URL}/api/plex-availability/check-movie/${tmdbId}`, {
      method: 'POST',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title }),
    });
    
    if (!response.ok) {
      throw new Error(`Failed to check movie in Plex: ${response.status}`);
    }
    
    return response.json();
  },

  testPutio: async (data?: { oauthToken: string }) => {
    return apiClient.testPutio(data);
  },

  // Curated Lists API
  getLists: async (admin = false) => {
    const url = admin 
      ? `${API_BASE_URL}/api/lists?admin=true`
      : `${API_BASE_URL}/api/lists`;
    const response = await fetch(url, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to fetch curated lists');
    }
    return response.json();
  },

  getList: async (listId: number) => {
    const response = await fetch(`${API_BASE_URL}/api/lists/${listId}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to fetch list details');
    }
    return response.json();
  },

  getListMovies: async (listId: number, page: number = 1) => {
    // Use /items endpoint (backward-compatible - /movies redirects to /items)
    const response = await fetch(`${API_BASE_URL}/api/lists/${listId}/items?page=${page}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to fetch list items');
    }
    return response.json();
  },

  getListItems: async (listId: number, page: number = 1, refresh: boolean = false) => {
    const params = new URLSearchParams({ page: String(page) });
    if (refresh) {
      params.append('refresh', 'true');
    }
    const response = await fetch(`${API_BASE_URL}/api/lists/${listId}/items?${params}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to fetch list items');
    }
    return response.json();
  },

  getListsByMedia: async (tmdbId: number, mediaType: 'movie' | 'tv') => {
    const params = new URLSearchParams({
      tmdb_id: String(tmdbId),
      media_type: mediaType
    });
    const response = await fetch(`${API_BASE_URL}/api/lists/by-media?${params}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to fetch lists containing this media');
    }
    return response.json();
  },

  syncList: async (listId: number) => {
    const response = await fetch(`${API_BASE_URL}/api/lists/${listId}/sync`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to sync list');
    }
    return response.json();
  },

  syncAllLists: async () => {
    const response = await fetch(`${API_BASE_URL}/api/lists/sync`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to sync all lists');
    }
    return response.json();
  },

  toggleListPin: async (listId: number, isPinned: boolean): Promise<{ success: boolean; is_pinned: boolean; pinned_at: string | null }> => {
    const response = await fetch(`${API_BASE_URL}/api/lists/${listId}/pin`, {
      method: 'PATCH',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ is_pinned: isPinned }),
    });
    if (!response.ok) {
      throw new Error('Failed to toggle list pin status');
    }
    return response.json();
  },

  getPinnedLists: async () => {
    const response = await fetch(`${API_BASE_URL}/api/lists/pinned`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to fetch pinned lists');
    }
    return response.json();
  },

  testTraktConnection: async () => {
    const response = await fetch(`${API_BASE_URL}/api/lists/test/connection`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to test Trakt connection');
    }
    return response.json();
  },

  getPopularLists: async (type: string = 'movies', source: string = 'trakt') => {
    const response = await fetch(`${API_BASE_URL}/api/lists/popular?type=${encodeURIComponent(type)}&source=${encodeURIComponent(source)}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to fetch popular lists');
    }
    return response.json();
  },

  searchLists: async (query: string, type: string = 'movies', source: string = 'trakt') => {
    const response = await fetch(`${API_BASE_URL}/api/lists/search?q=${encodeURIComponent(query)}&type=${encodeURIComponent(type)}&source=${encodeURIComponent(source)}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to search lists');
    }
    return response.json();
  },

  parseTraktInput: async (input: string) => {
    const response = await fetch(`${API_BASE_URL}/api/lists/parse-trakt`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ input }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to parse Trakt input');
    }
    return response.json();
  },

  createList: async (listData: {
    name: string;
    description: string;
    category: string;
    source_type: 'trakt' | 'tmdb';
    trakt_slug?: string;
    tmdb_list_id?: number;
    is_active?: boolean;
  }) => {
    const response = await fetch(`${API_BASE_URL}/api/lists`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(listData),
    });
    if (!response.ok) {
      try {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to create list');
      } catch {
        throw new Error('Failed to create list');
      }
    }
    return response.json();
  },

  updateList: async (listId: number, listData: {
    name?: string;
    description?: string;
    category?: string;
    source_type?: 'trakt' | 'tmdb';
    trakt_slug?: string | null;
    tmdb_list_id?: number | null;
    is_active?: boolean;
    sync_interval_hours?: number | null;
  }) => {
    const response = await fetch(`${API_BASE_URL}/api/lists/${listId}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(listData),
    });
    if (!response.ok) {
      throw new Error('Failed to update list');
    }
    return response.json();
  },

  deleteList: async (listId: number) => {
    const response = await fetch(`${API_BASE_URL}/api/lists/${listId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error('Failed to delete list');
    }
    return response.json();
  },

  // Generic HTTP methods for convenience
  get: async (endpoint: string) => {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch ${endpoint}`);
    }
    return response.json();
  },

  post: async (endpoint: string, data?: unknown) => {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: data ? JSON.stringify(data) : undefined,
    });
    if (!response.ok) {
      throw new Error(`Failed to post to ${endpoint}`);
    }
    return response.json();
  },

  put: async (endpoint: string, data?: unknown) => {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: data ? JSON.stringify(data) : undefined,
    });
    if (!response.ok) {
      throw new Error(`Failed to put to ${endpoint}`);
    }
    return response.json();
  },

  patch: async (endpoint: string, data?: unknown) => {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: data ? JSON.stringify(data) : undefined,
    });
    if (!response.ok) {
      throw new Error(`Failed to patch ${endpoint}`);
    }
    return response.json();
  },

  delete: async (endpoint: string) => {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error(`Failed to delete ${endpoint}`);
    }
    return response.json();
  },
};

// Export the API client directly for advanced usage
export { apiClient };