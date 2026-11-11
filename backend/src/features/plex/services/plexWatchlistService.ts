import { createServiceLogger } from '../../../utils/logger';
export interface WatchlistItem {
  ratingKey: string;
  title: string;
  type: 'movie' | 'show';
  year?: number;
  thumb?: string;
  art?: string;
  summary?: string;
  Guid?: Array<{ id: string }>;
}

class PlexWatchlistService {
  private logger = createServiceLogger('PlexWatchlist');

  /**
   * Get user's Plex Universal Watchlist
   */
  async getWatchlist(userToken: string): Promise<WatchlistItem[]> {
    try {
      if (!userToken) {
        this.logger.warn('No user token provided for watchlist');
        return [];
      }

      const url = 'https://discover.provider.plex.tv/library/sections/watchlist/all?includeGuids=1';
      this.logger.serviceDebug('plex', 'Fetching watchlist for user');

      const response = await fetch(url, {
        headers: {
          'Accept': 'application/json',
          'X-Plex-Token': userToken
        },
        signal: AbortSignal.timeout(30000)
      });

      if (!response.ok) {
        throw new Error(`Plex watchlist API error: ${response.status}`);
      }

      const data = await response.json() as { MediaContainer?: { Metadata?: any[] } };
      const items = data.MediaContainer?.Metadata || [];

      this.logger.info(`Retrieved ${items.length} watchlist items from Plex`);

      return items.map((item: any) => ({
        ratingKey: item.ratingKey,
        title: item.title,
        type: item.type === 'show' ? 'show' : 'movie',
        year: item.year,
        thumb: item.thumb,
        art: item.art,
        summary: item.summary,
        Guid: item.Guid
      }));
    } catch (error) {
      this.logger.error('Error fetching watchlist:', error);
      return [];
    }
  }

  /**
   * Add item to user's Plex Universal Watchlist
   */
  async addToWatchlist(userToken: string, ratingKey: string): Promise<boolean> {
    try {
      if (!userToken || !ratingKey) {
        this.logger.warn('Missing token or ratingKey for addToWatchlist');
        return false;
      }

      const url = `https://discover.provider.plex.tv/actions/addToWatchlist?ratingKey=${ratingKey}`;
      this.logger.serviceDebug('plex', `Adding ratingKey ${ratingKey} to watchlist`);

      const response = await fetch(url, {
        method: 'PUT',
        headers: {
          'Accept': 'application/json',
          'X-Plex-Token': userToken
        },
        signal: AbortSignal.timeout(15000)
      });

      if (!response.ok) {
        throw new Error(`Plex addToWatchlist API error: ${response.status}`);
      }

      this.logger.info(`Successfully added ratingKey ${ratingKey} to watchlist`);
      return true;
    } catch (error) {
      this.logger.error('Error adding to watchlist:', error);
      return false;
    }
  }

  /**
   * Remove item from user's Plex Universal Watchlist
   */
  async removeFromWatchlist(userToken: string, ratingKey: string): Promise<boolean> {
    try {
      if (!userToken || !ratingKey) {
        this.logger.warn('Missing token or ratingKey for removeFromWatchlist');
        return false;
      }

      const url = `https://discover.provider.plex.tv/actions/removeFromWatchlist?ratingKey=${ratingKey}`;
      this.logger.serviceDebug('plex', `Removing ratingKey ${ratingKey} from watchlist`);

      const response = await fetch(url, {
        method: 'PUT',
        headers: {
          'Accept': 'application/json',
          'X-Plex-Token': userToken
        },
        signal: AbortSignal.timeout(15000)
      });

      if (!response.ok) {
        throw new Error(`Plex removeFromWatchlist API error: ${response.status}`);
      }

      this.logger.info(`Successfully removed ratingKey ${ratingKey} from watchlist`);
      return true;
    } catch (error) {
      this.logger.error('Error removing from watchlist:', error);
      return false;
    }
  }

  /**
   * Find a Plex Discover ratingKey for a given TMDB ID.
   * Strategy: search by title, then fetch each candidate's metadata to verify TMDB ID.
   */
  async findDiscoverRatingKey(
    userToken: string,
    tmdbId: number,
    title: string,
    mediaType: 'movie' | 'show'
  ): Promise<{ ratingKey: string; title: string } | null> {
    try {
      if (!userToken || !tmdbId) {
        this.logger.warn('Missing token or tmdbId for findDiscoverRatingKey');
        return null;
      }

      // Step 1: Search Plex Discover by title
      const searchResults = await this.searchDiscover(userToken, title, mediaType);
      if (searchResults.length === 0) {
        this.logger.warn(`[Watchlist] No discover search results for "${title}"`);
        return null;
      }

      // Step 2: Check top candidates' metadata for TMDB ID match
      const candidates = searchResults.slice(0, 5);
      this.logger.debug(`[Watchlist] Checking ${candidates.length} candidates for tmdb://${tmdbId}`);

      for (const candidate of candidates) {
        if (!candidate.ratingKey) continue;

        const metadata = await this.getDiscoverMetadata(userToken, candidate.ratingKey);
        if (!metadata) continue;

        const guids = metadata.Guid || [];
        const guidStrings = guids.map((g: any) => g.id);

        if (guidStrings.includes(`tmdb://${tmdbId}`)) {
          this.logger.info(`[Watchlist] Matched tmdb://${tmdbId} to "${candidate.title}" (ratingKey=${candidate.ratingKey})`);
          return { ratingKey: candidate.ratingKey, title: candidate.title };
        }

        this.logger.debug(`[Watchlist] Candidate "${candidate.title}" (ratingKey=${candidate.ratingKey}) guids: ${guidStrings.join(', ')}`);
      }

      this.logger.warn(`[Watchlist] No TMDB match for tmdb://${tmdbId} ("${title}") in ${candidates.length} candidates`);
      return null;
    } catch (error) {
      this.logger.error(`Error finding discover ratingKey for tmdb://${tmdbId}:`, error);
      return null;
    }
  }

  /**
   * Search Plex Discover by title
   */
  private async searchDiscover(userToken: string, query: string, type?: 'movie' | 'show'): Promise<any[]> {
    try {
      const searchTypes = type === 'movie' ? 'movies' : type === 'show' ? 'tv' : 'movies,tv';
      const params = new URLSearchParams({
        query,
        limit: '30',
        searchTypes,
        searchProviders: 'discover',
        includeMetadata: '1'
      });
      const url = `https://discover.provider.plex.tv/library/search?${params}`;

      const response = await fetch(url, {
        headers: {
          'Accept': 'application/json',
          'X-Plex-Token': userToken
        },
        signal: AbortSignal.timeout(15000)
      });

      if (!response.ok) {
        this.logger.warn(`Plex discover search returned ${response.status} for "${query}"`);
        return [];
      }

      const data = await response.json() as any;
      const searchResults = data.MediaContainer?.SearchResults || [];
      const externalResults = searchResults.find((s: any) => s.id === 'external');
      const searchResultItems = externalResults?.SearchResult || [];
      const results = searchResultItems.map((item: any) => item.Metadata).filter(Boolean);

      this.logger.debug(`[Watchlist] Search for "${query}" returned ${results.length} results`);
      return results;
    } catch (error) {
      this.logger.error('Error searching Plex discover:', error);
      return [];
    }
  }

  /**
   * Fetch full metadata for a Plex Discover item (includes Guid array with TMDB/IMDB IDs)
   */
  private async getDiscoverMetadata(userToken: string, ratingKey: string): Promise<any | null> {
    try {
      const url = `https://discover.provider.plex.tv/library/metadata/${ratingKey}`;

      const response = await fetch(url, {
        headers: {
          'Accept': 'application/json',
          'X-Plex-Token': userToken
        },
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        this.logger.debug(`[Watchlist] Metadata lookup failed for ratingKey=${ratingKey}: ${response.status}`);
        return null;
      }

      const data = await response.json() as any;
      return data.MediaContainer?.Metadata?.[0] || null;
    } catch (error) {
      this.logger.debug(`[Watchlist] Error fetching metadata for ratingKey=${ratingKey}`);
      return null;
    }
  }
}

export default new PlexWatchlistService();
