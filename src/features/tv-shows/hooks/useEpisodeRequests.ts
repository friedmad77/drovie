import { useState, useEffect, useCallback } from 'react';
import { TVShow } from '../../../shared/types';

// Individual episode request interface matching the new backend API
export interface EpisodeRequest {
  id: string;
  tvshow: TVShow;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle: string;
  episodeAirDate?: string | null;  // Episode air date from TMDB
  requestedBy: string;
  requestedAt: Date;
  status: 'pending' | 'wanted' | 'acquiring' | 'available' | 'downloaded' | 'rejected';
  /** Who fetches it: 'sonarr' once an admin approved it to Sonarr. */
  acquisitionProvider?: 'putio' | 'sonarr' | null;
  notes?: string;
  archivedAt?: Date | null;
  putioTransferId?: number | null;
  putioTransferStatus?: string | null;
  putioTransferProgress?: number | null;
  putioTransferSpeed?: number | null;
  putioTransferEta?: number | null;
  putioTransferAddedAt?: Date | null;
  putioTransferCompletedAt?: Date | null;
  notificationSent?: boolean;
  notificationSentAt?: Date | null;
  // Episode-specific torrent availability
  torrent_count?: number | null;
  torrent_best_quality?: string | null;
  torrent_best_seeders?: number | null;
  torrent_health_score?: number | null;
  torrent_last_checked?: Date | null;
}

export const useEpisodeRequests = () => {
  const [episodeRequests, setEpisodeRequests] = useState<EpisodeRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // False until the first fetch settles (PLX-322).
  const [hasLoaded, setHasLoaded] = useState(false);

  const fetchEpisodeRequests = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      
      const token = localStorage.getItem('authToken');
      if (!token) {
        setEpisodeRequests([]);
        return;
      }
      
      const response = await fetch('/api/tv-requests/episodes', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      
      const apiRequests = await response.json();
      
      // Map API response to frontend format
      const mappedRequests = apiRequests.map((apiRequest: Record<string, unknown>) => ({
        id: apiRequest.id,
        tvshow: apiRequest.tvshow,
        seasonNumber: apiRequest.seasonNumber,
        episodeNumber: apiRequest.episodeNumber,
        episodeTitle: apiRequest.episodeTitle,
        episodeAirDate: apiRequest.episodeAirDate as string | null,
        requestedBy: apiRequest.requestedBy,
        requestedAt: new Date(apiRequest.requestedAt as string),
        status: apiRequest.status,
        notes: apiRequest.notes,
        archivedAt: apiRequest.archivedAt ? new Date(apiRequest.archivedAt as string) : null,
        putioTransferId: apiRequest.putioTransferId,
        putioTransferAddedAt: apiRequest.putioTransferAddedAt ? new Date(apiRequest.putioTransferAddedAt as string) : null,
        putioTransferCompletedAt: apiRequest.putioTransferCompletedAt ? new Date(apiRequest.putioTransferCompletedAt as string) : null,
        notificationSent: apiRequest.notificationSent,
        notificationSentAt: apiRequest.notificationSentAt ? new Date(apiRequest.notificationSentAt as string) : null,
        // Episode-specific torrent availability
        torrent_count: apiRequest.torrent_count,
        torrent_best_quality: apiRequest.torrent_best_quality,
        torrent_best_seeders: apiRequest.torrent_best_seeders,
        torrent_health_score: apiRequest.torrent_health_score,
        torrent_last_checked: apiRequest.torrent_last_checked ? new Date(apiRequest.torrent_last_checked as string) : null
      }));
      
      setEpisodeRequests(mappedRequests);
    } catch (error) {
      console.error('Failed to fetch episode requests:', error);
      setError(error instanceof Error ? error.message : 'Unknown error');
      // Don't clear existing requests on error to avoid flickering
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, []);

  useEffect(() => {
    fetchEpisodeRequests();
  }, [fetchEpisodeRequests]);

  // Listen for episode Plex availability updates
  useEffect(() => {
    const handleEpisodeAvailabilityUpdate = (event: CustomEvent<{tvShowId: number, seasonNumber: number, episodeNumber: number, isAvailable: boolean}>) => {
      const { tvShowId, seasonNumber, episodeNumber, isAvailable } = event.detail;

      // Update the episode's availability status in requests
      setEpisodeRequests(prev => prev.map(request => {
        if (request.tvshow.id === tvShowId &&
            request.seasonNumber === seasonNumber &&
            request.episodeNumber === episodeNumber) {
          return {
            ...request,
            tvshow: {
              ...request.tvshow,
              isAvailableOnPlex: isAvailable
            }
          };
        }
        return request;
      }));

      console.log(`📺 Updated episode availability: ${tvShowId} S${seasonNumber}E${episodeNumber} -> ${isAvailable ? 'Available' : 'Not Available'}`);
    };

    const handleTVShowAvailabilityUpdate = (event: CustomEvent<{tvShowId: number, availableSeasons?: number[], availableEpisodes?: {[seasonNumber: number]: number[]}}>) => {
      const { tvShowId, availableEpisodes } = event.detail;

      // Update episodes that match the TV show and available episodes
      if (availableEpisodes) {
        setEpisodeRequests(prev => prev.map(request => {
          if (request.tvshow.id === tvShowId) {
            const seasonEpisodes = availableEpisodes[request.seasonNumber];
            const isEpisodeAvailable = seasonEpisodes && seasonEpisodes.includes(request.episodeNumber);

            if (isEpisodeAvailable) {
              return {
                ...request,
                tvshow: {
                  ...request.tvshow,
                  isAvailableOnPlex: true
                }
              };
            }
          }
          return request;
        }));

        console.log(`📺 Updated TV show availability: ${tvShowId} -> Available Episodes:`, availableEpisodes);
      }
    };

    window.addEventListener('episodeAvailabilityUpdate', handleEpisodeAvailabilityUpdate as EventListener);
    window.addEventListener('tvShowAvailabilityUpdate', handleTVShowAvailabilityUpdate as EventListener);

    return () => {
      window.removeEventListener('episodeAvailabilityUpdate', handleEpisodeAvailabilityUpdate as EventListener);
      window.removeEventListener('tvShowAvailabilityUpdate', handleTVShowAvailabilityUpdate as EventListener);
    };
  }, []);

  return {
    episodeRequests,
    loading,
    hasLoaded,
    error,
    refetch: fetchEpisodeRequests
  };
};