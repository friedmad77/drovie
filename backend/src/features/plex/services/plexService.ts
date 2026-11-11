import configHelper from '../../../shared/utils/configHelper';
import {
  PlexLibrary
} from '../../../shared/types/index';
import { createServiceLogger } from '../../../utils/logger';
import { plexFetch } from './plexHttpClient';
import plexWatchlistService, { type WatchlistItem } from './plexWatchlistService';
import plexAuthService from './plexAuthService';
import plexStreamingService from './plexStreamingService';
import plexLibraryService from './plexLibraryService';
import plexSearchService from './plexSearchService';

// Re-export domain types from plexUtils for backward compatibility
export type {
  PlexMovie,
  PlexTVShow,
  PlexSeason,
  PlexEpisode,
  TVShowAvailability,
  ContinueWatchingItem
} from './plexUtils';

import type {
  PlexMovie,
  PlexTVShow,
  PlexSeason,
  PlexEpisode,
  TVShowAvailability,
  ContinueWatchingItem
} from './plexUtils';

// Re-export WatchlistItem from the extracted service for backward compatibility
export type { WatchlistItem } from './plexWatchlistService';

class PlexService {
  private baseUrl: string | null = null;
  private token: string | null = null;
  private logger = createServiceLogger('Plex');

  async initialize(): Promise<boolean> {
    try {
      // Use configHelper which falls back to environment variables
      this.baseUrl = await configHelper.getPlexServerUrl();
      this.token = await configHelper.getPlexToken();

      return !!(this.baseUrl && this.token);
    } catch (error) {
      this.logger.error('Failed to initialize Plex service:', error);
      return false;
    }
  }

  async testConnection(): Promise<boolean> {
    if (!await this.initialize()) {
      return false;
    }

    try {
      const response = await plexFetch(`${this.baseUrl}?X-Plex-Token=${this.token}`, {
        signal: AbortSignal.timeout(10000)
      });
      return response.ok;
    } catch (error) {
      this.logger.error('Plex connection test failed:', error);
      return false;
    }
  }

  async getPlexServerUrl(): Promise<string | null> {
    return this.baseUrl;
  }

  async hasPlexToken(): Promise<boolean> {
    return !!this.token;
  }

  /**
   * Get Plex server configuration (URL and token)
   * Used by proxy endpoints to fetch images from Plex
   */
  async getPlexConfig(): Promise<{ serverUrl: string | null; token: string | null }> {
    await this.initialize();
    return {
      serverUrl: this.baseUrl,
      token: this.token
    };
  }

  async getServerMachineId(): Promise<string | null> {
    return plexAuthService.getServerMachineId();
  }

  /**
   * Get the server-scoped access token for a shared user.
   * @deprecated Use plexAuthService.getSharedUserServerToken() directly
   */
  async getSharedUserServerToken(plexUserId: string | number): Promise<string | null> {
    return plexAuthService.getSharedUserServerToken(plexUserId);
  }

  async isConfigured(): Promise<boolean> {
    return await this.initialize();
  }

  // ============================================
  // Library Methods (delegated to plexLibraryService)
  // ============================================

  /** @deprecated Use plexLibraryService.getLibraries() directly */
  async getLibraries(): Promise<PlexLibrary[]> {
    return plexLibraryService.getLibraries();
  }

  /** @deprecated Use plexLibraryService.getMoviesFromLibrary() directly */
  async getMoviesFromLibrary(libraryKey: string, recentOnly: boolean = true): Promise<PlexMovie[]> {
    return plexLibraryService.getMoviesFromLibrary(libraryKey, recentOnly);
  }

  /** @deprecated Use plexLibraryService.getRecentlyAddedMovies() directly */
  async getRecentlyAddedMovies(limit?: number): Promise<PlexMovie[]> {
    return plexLibraryService.getRecentlyAddedMovies(limit);
  }

  /** @deprecated Use plexLibraryService.getRecentlyAddedTVShows() directly */
  async getRecentlyAddedTVShows(limit?: number): Promise<PlexTVShow[]> {
    return plexLibraryService.getRecentlyAddedTVShows(limit);
  }

  /** @deprecated Use plexLibraryService.getTVShowSeasons() directly */
  async getTVShowSeasons(showKey: string): Promise<PlexSeason[]> {
    return plexLibraryService.getTVShowSeasons(showKey);
  }

  /** @deprecated Use plexLibraryService.getSeasonEpisodes() directly */
  async getSeasonEpisodes(seasonKey: string): Promise<PlexEpisode[]> {
    return plexLibraryService.getSeasonEpisodes(seasonKey);
  }

  /** @deprecated Use plexLibraryService.getShowMetadata() directly */
  async getShowMetadata(showKey: string): Promise<PlexTVShow | null> {
    return plexLibraryService.getShowMetadata(showKey);
  }

  /** @deprecated Use plexLibraryService.getTVShowsFromLibrary() directly */
  async getTVShowsFromLibrary(libraryKey: string, recentOnly: boolean = false): Promise<PlexTVShow[]> {
    return plexLibraryService.getTVShowsFromLibrary(libraryKey, recentOnly);
  }

  /** @deprecated Use plexLibraryService.getEpisodesForShow() directly */
  async getEpisodesForShow(showRatingKey: string): Promise<PlexEpisode[]> {
    return plexLibraryService.getEpisodesForShow(showRatingKey);
  }

  // ============================================
  // Search & Availability Methods (delegated to plexSearchService)
  // ============================================

  /** @deprecated Use plexSearchService.searchMovieInLibrary() directly */
  async searchMovieInLibrary(libraryKey: string, title: string, year?: number, tmdbId?: number): Promise<PlexMovie[]> {
    return plexSearchService.searchMovieInLibrary(libraryKey, title, year, tmdbId);
  }

  /** @deprecated Use plexSearchService.searchMovieInLibraryWithDetails() directly */
  async searchMovieInLibraryWithDetails(libraryKey: string, title: string, year?: number, tmdbId?: number): Promise<{found: boolean, movies: PlexMovie[], approach?: string, probeFailed: boolean}> {
    return plexSearchService.searchMovieInLibraryWithDetails(libraryKey, title, year, tmdbId);
  }

  /** @deprecated Use plexSearchService.isMovieAvailable() directly */
  async isMovieAvailable(title: string, year?: number | string, tmdbId?: number): Promise<boolean> {
    return plexSearchService.isMovieAvailable(title, year, tmdbId);
  }

  /** @deprecated Use plexSearchService.getMovieAvailabilityWithRatingKey() directly */
  async getMovieAvailabilityWithRatingKey(title: string, year?: number | string, tmdbId?: number): Promise<{isAvailable: boolean; ratingKey?: string; libraryKey?: string; probeFailed: boolean}> {
    return plexSearchService.getMovieAvailabilityWithRatingKey(title, year, tmdbId);
  }

  /** @deprecated Use plexSearchService.searchTVShowInLibrary() directly */
  async searchTVShowInLibrary(libraryKey: string, title: string, year?: number | string): Promise<PlexTVShow[]> {
    return plexSearchService.searchTVShowInLibrary(libraryKey, title, year);
  }

  /** @deprecated Use plexSearchService.isTVShowAvailable() directly */
  async isTVShowAvailable(title: string, year?: number | string): Promise<boolean> {
    return plexSearchService.isTVShowAvailable(title, year);
  }

  /** @deprecated Use plexSearchService.getTVShowAvailability() directly */
  async getTVShowAvailability(title: string, year?: number | string): Promise<TVShowAvailability> {
    return plexSearchService.getTVShowAvailability(title, year);
  }

  /** @deprecated Use plexSearchService.getDetailedTVShowAvailability() directly */
  async getDetailedTVShowAvailability(show: PlexTVShow): Promise<TVShowAvailability> {
    return plexSearchService.getDetailedTVShowAvailability(show);
  }

  /** @deprecated Use plexSearchService.checkSpecificEpisodeAvailability() directly */
  async checkSpecificEpisodeAvailability(
    title: string,
    year: number | string | undefined,
    requestedSeasons: { [seasonNumber: number]: number[] }
  ): Promise<{ [seasonNumber: number]: { [episodeNumber: number]: boolean } }> {
    return plexSearchService.checkSpecificEpisodeAvailability(title, year, requestedSeasons);
  }

  /** @deprecated Use plexSearchService.getEpisodeAvailabilityWithRatingKey() directly */
  async getEpisodeAvailabilityWithRatingKey(
    showTitle: string,
    seasonNumber: number,
    episodeNumber: number,
    year?: number | string
  ): Promise<{isAvailable: boolean; ratingKey?: string; libraryKey?: string}> {
    return plexSearchService.getEpisodeAvailabilityWithRatingKey(showTitle, seasonNumber, episodeNumber, year);
  }

  /** @deprecated Use plexSearchService.getMovieDirectUrl() directly */
  async getMovieDirectUrl(title: string, year?: number | string): Promise<string | null> {
    return plexSearchService.getMovieDirectUrl(title, year);
  }

  /** @deprecated Use plexSearchService.getTVShowDirectUrl() directly */
  async getTVShowDirectUrl(title: string, year?: number | string): Promise<string | null> {
    return plexSearchService.getTVShowDirectUrl(title, year);
  }

  /** @deprecated Use plexSearchService.getTVSeasonDirectUrl() directly */
  async getTVSeasonDirectUrl(title: string, seasonNumber: number, year?: number | string): Promise<string | null> {
    return plexSearchService.getTVSeasonDirectUrl(title, seasonNumber, year);
  }

  /** @deprecated Use plexSearchService.getTVEpisodeDirectUrl() directly */
  async getTVEpisodeDirectUrl(
    title: string,
    seasonNumber: number,
    episodeNumber: number,
    year?: number | string
  ): Promise<{ url: string; episodeTitle?: string; episodeSummary?: string; episodeDuration?: number; episodeAirDate?: string } | null> {
    return plexSearchService.getTVEpisodeDirectUrl(title, seasonNumber, episodeNumber, year);
  }

  /** @deprecated Use plexSearchService.getUserMovieWatchStatus() directly */
  async getUserMovieWatchStatus(ratingKey: string, userToken: string, skipCache = false): Promise<{ isWatched: boolean; lastViewedAt?: number; viewCount?: number; viewOffset?: number; duration?: number }> {
    return plexSearchService.getUserMovieWatchStatus(ratingKey, userToken, skipCache);
  }

  /** @deprecated Use plexSearchService.getUserEpisodeWatchStatus() directly */
  async getUserEpisodeWatchStatus(ratingKey: string, userToken: string): Promise<{ isWatched: boolean; lastViewedAt?: number; viewCount?: number; viewOffset?: number; duration?: number }> {
    return plexSearchService.getUserEpisodeWatchStatus(ratingKey, userToken);
  }

  /** @deprecated Use plexSearchService.invalidateWatchStatusCache() directly */
  invalidateWatchStatusCache(ratingKey: string): void {
    return plexSearchService.invalidateWatchStatusCache(ratingKey);
  }

  /** @deprecated Use plexSearchService.getContinueWatching() directly */
  async getContinueWatching(userToken: string, limit?: number): Promise<ContinueWatchingItem[]> {
    return plexSearchService.getContinueWatching(userToken, limit);
  }

  // ============================================
  // Auth Methods (delegated to plexAuthService)
  // ============================================

  /** @deprecated Use plexAuthService.validateUserToken() directly */
  async validateUserToken(token: string): Promise<{
    id: number;
    uuid: string;
    username: string;
    title: string;
    email: string;
    thumb: string;
  } | null> {
    return plexAuthService.validateUserToken(token);
  }

  /** @deprecated Use plexAuthService.authenticateUser() directly */
  async authenticateUser(username: string, password: string): Promise<{
    user: {
      id: number;
      uuid: string;
      username: string;
      title: string;
      email: string;
      thumb: string;
      authToken?: string;
      authentication_token?: string;
    };
    authToken: string;
  } | null> {
    return plexAuthService.authenticateUser(username, password);
  }

  /** @deprecated Use plexAuthService.isUserAuthorizedOnServer() directly */
  async isUserAuthorizedOnServer(userInfo: {
    username: string;
    email: string;
    title: string;
    loginUsername: string;
  }): Promise<boolean> {
    return plexAuthService.isUserAuthorizedOnServer(userInfo);
  }

  /** @deprecated Use plexAuthService.getServerUsers() directly */
  async getServerUsers(): Promise<unknown[]> {
    return plexAuthService.getServerUsers();
  }

  // ============================================
  // Streaming Methods (delegated to plexStreamingService)
  // ============================================

  /** @deprecated Use plexStreamingService.createStreamSession() directly */
  async createStreamSession(ratingKey: string, options?: {
    quality?: 'auto' | '1080' | '720' | '480' | '360';
    maxBitrate?: number;
    userToken?: string;
  }) {
    return plexStreamingService.createStreamSession(ratingKey, options);
  }

  /** @deprecated Use plexStreamingService.getBifThumbnail() directly */
  async getBifThumbnail(partId: string, timeSeconds: number): Promise<Buffer | null> {
    return plexStreamingService.getBifThumbnail(partId, timeSeconds);
  }

  /** @deprecated Use plexStreamingService.stopStreamSession() directly */
  async stopStreamSession(sessionId: string, userToken?: string): Promise<boolean> {
    return plexStreamingService.stopStreamSession(sessionId, userToken);
  }

  /** @deprecated Use plexStreamingService.stopAllClientSessions() directly */
  async stopAllClientSessions(): Promise<void> {
    return plexStreamingService.stopAllClientSessions();
  }

  /** @deprecated Use plexStreamingService.updatePlaybackProgress() directly */
  async updatePlaybackProgress(ratingKey: string, timeMs: number, state: 'playing' | 'paused' | 'stopped', userToken?: string): Promise<boolean> {
    return plexStreamingService.updatePlaybackProgress(ratingKey, timeMs, state, userToken);
  }

  /** @deprecated Use plexStreamingService.sendTimelineUpdate() directly */
  async sendTimelineUpdate(
    ratingKey: string,
    timeMs: number,
    duration: number,
    state: 'playing' | 'paused' | 'stopped',
    sessionId: string,
    userToken?: string
  ): Promise<boolean> {
    return plexStreamingService.sendTimelineUpdate(ratingKey, timeMs, duration, state, sessionId, userToken);
  }

  /** @deprecated Use plexStreamingService.setWatchedStatus() directly */
  async setWatchedStatus(ratingKey: string, watched: boolean, userToken?: string): Promise<boolean> {
    return plexStreamingService.setWatchedStatus(ratingKey, watched, userToken);
  }

  /** @deprecated Use plexStreamingService.proxyStreamRequest() directly */
  async proxyStreamRequest(path: string, userToken?: string): Promise<{
    body: Buffer | null;
    contentType: string;
    status: number;
  }> {
    return plexStreamingService.proxyStreamRequest(path, userToken);
  }

  // ============================================
  // Watchlist Methods (delegated to plexWatchlistService)
  // ============================================

  /** @deprecated Use plexWatchlistService.getWatchlist() directly */
  async getWatchlist(userToken: string): Promise<WatchlistItem[]> {
    return plexWatchlistService.getWatchlist(userToken);
  }

  /** @deprecated Use plexWatchlistService.addToWatchlist() directly */
  async addToWatchlist(userToken: string, ratingKey: string): Promise<boolean> {
    return plexWatchlistService.addToWatchlist(userToken, ratingKey);
  }

  /** @deprecated Use plexWatchlistService.removeFromWatchlist() directly */
  async removeFromWatchlist(userToken: string, ratingKey: string): Promise<boolean> {
    return plexWatchlistService.removeFromWatchlist(userToken, ratingKey);
  }

  /** @deprecated Use plexWatchlistService.findDiscoverRatingKey() directly */
  async findDiscoverRatingKey(userToken: string, tmdbId: number, title: string, mediaType: 'movie' | 'show') {
    return plexWatchlistService.findDiscoverRatingKey(userToken, tmdbId, title, mediaType);
  }
}

export default new PlexService();
