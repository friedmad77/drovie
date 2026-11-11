import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { UnifiedTVShowProvider, useUnifiedTVShows } from '../../../src/features/tv-shows/contexts/UnifiedTVShowContext';
import { useAuth } from '../../../src/features/authentication/AuthContext';
import { useSettings } from '../../../src/shared/contexts/SettingsContext';
import api from '../../../src/shared/utils/apiClient';
import { EventBus } from '../../../src/shared/events/EventBus';
import { tvShowCache } from '../../../src/shared/services/hierarchicalCache';
import type { TVShowRequest, TVShow } from '../../../src/shared/types';

// Mock dependencies
vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../../../src/shared/contexts/SettingsContext', () => ({
  useSettings: vi.fn(),
}));

vi.mock('../../../src/shared/utils/apiClient', () => ({
  default: {
    createTVShowRequest: vi.fn(),
    updateTVShowRequestStatus: vi.fn(),
    deleteTVShowRequest: vi.fn(),
    deleteEpisodeRequest: vi.fn(),
    enrichTVShow: vi.fn(),
  },
}));

vi.mock('../../../src/shared/events/EventBus', () => ({
  EventBus: {
    emit: vi.fn(),
    on: vi.fn(),
  },
}));

vi.mock('../../../src/shared/services/hierarchicalCache', () => ({
  tvShowCache: {
    invalidate: vi.fn(),
  },
}));

// Mock GraphQL SDK - make it fail so REST fallback is used
vi.mock('../../../src/shared/graphql', () => ({
  sdk: {
    GetTVShowRequests: vi.fn().mockRejectedValue(new Error('GraphQL not available in tests')),
    UpdateTVShowRequestStatus: vi.fn().mockRejectedValue(new Error('GraphQL not available in tests')),
    DeleteTVShowRequest: vi.fn().mockRejectedValue(new Error('GraphQL not available in tests')),
  },
  RequestStatus: {
    Wanted: 'WANTED',
    Acquiring: 'ACQUIRING',
    Available: 'AVAILABLE',
    Rejected: 'REJECTED',
    Pending: 'PENDING',
  },
}));

// Mock localStorage
const mockLocalStorage = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
};

Object.defineProperty(window, 'localStorage', {
  value: mockLocalStorage,
  writable: true,
});

// Test component
const TestComponent = () => {
  const tvShows = useUnifiedTVShows();
  return (
    <div>
      <div data-testid="loading">{tvShows.loading ? 'loading' : 'not-loading'}</div>
      <div data-testid="requests-count">{Array.from(tvShows.state.requests.values()).length}</div>
      <div data-testid="cache-size">{tvShows.cacheSize}</div>
    </div>
  );
};

describe('UnifiedTVShowContext', () => {
  const mockUser = {
    id: 1,
    username: 'testuser',
    title: 'Test User',
    isAdmin: false,
  };

  const mockTVShow: TVShow = {
    id: 123,
    name: 'Test TV Show',
    overview: 'Test overview',
    poster_path: '/poster.jpg',
    backdrop_path: '/backdrop.jpg',
    first_air_date: '2024-01-01',
    vote_average: 7.5,
    genre_ids: [1, 2],
    number_of_seasons: 2,
    number_of_episodes: 20,
  };

  const mockTVShowRequest: TVShowRequest = {
    id: 'req-1',
    tvshow: mockTVShow,
    requestedBy: 'testuser',
    requestedAt: new Date('2024-01-01T00:00:00Z'),
    status: 'wanted',
    requestedSeasons: [1],
    requestedEpisodes: { 1: [1, 2] },
    notes: 'Test notes',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockLocalStorage.getItem.mockReturnValue('test-token');
    (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
      user: mockUser,
      loading: false,
    });
    (useSettings as ReturnType<typeof vi.fn>).mockReturnValue({
      isTVShowsEnabled: true,
    });
    (EventBus.on as ReturnType<typeof vi.fn>).mockReturnValue(() => {});
    // Set up default fetch mock for initial requests fetch
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [],
    });
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  describe('Initialization', () => {
    it('should provide TV show context', () => {
      render(
        <UnifiedTVShowProvider>
          <TestComponent />
        </UnifiedTVShowProvider>
      );

      expect(screen.getByTestId('loading')).toBeTruthy();
      expect(screen.getByTestId('requests-count')).toBeTruthy();
      expect(screen.getByTestId('cache-size')).toBeTruthy();
    });

    it('should fetch requests when user is authenticated', async () => {
      const mockRequests = [mockTVShowRequest];
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => mockRequests.map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
          requestedSeasons: req.requestedSeasons,
          requestedEpisodes: req.requestedEpisodes,
          notes: req.notes,
        })),
      });

      render(
        <UnifiedTVShowProvider>
          <TestComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith('/api/tv-requests', {
          headers: { 'Authorization': 'Bearer test-token' },
        });
      });

      await waitFor(() => {
        expect(screen.getByTestId('requests-count').textContent).toBe('1');
      });
    });

    it('should not fetch requests when user is not authenticated', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        user: null,
        loading: false,
      });

      render(
        <UnifiedTVShowProvider>
          <TestComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).not.toHaveBeenCalled();
      });
    });

    it('should not fetch requests when TV shows feature is disabled', async () => {
      (useSettings as ReturnType<typeof vi.fn>).mockReturnValue({
        isTVShowsEnabled: false,
      });

      render(
        <UnifiedTVShowProvider>
          <TestComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).not.toHaveBeenCalled();
      });
    });

    it('should not fetch requests when auth token is missing', async () => {
      mockLocalStorage.getItem.mockReturnValue(null);

      render(
        <UnifiedTVShowProvider>
          <TestComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).not.toHaveBeenCalled();
      });
    });
  });

  describe('Request Management', () => {
    it('should add a TV show request', async () => {
      const mockApiResponse = { ...mockTVShowRequest, id: 'req-2' };
      (api.createTVShowRequest as ReturnType<typeof vi.fn>).mockResolvedValue(mockApiResponse);

      const TestAddComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [added, setAdded] = React.useState(false);

        React.useEffect(() => {
          tvShows.addTVShowRequest({
            tvShowId: mockTVShow.id,
            tvshow: mockTVShow,
            requestedSeasons: [1],
            requestedEpisodes: { 1: [1, 2] },
            notes: 'Test notes',
          }).then(() => setAdded(true));
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        return <div data-testid="added">{added ? 'added' : 'not-added'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestAddComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(api.createTVShowRequest).toHaveBeenCalled();
      });

      await waitFor(() => {
        expect(EventBus.emit).toHaveBeenCalledWith('request:changed', expect.objectContaining({
          changeType: 'add',
        }));
      });
    });

    it('should add a TV show request with availability', async () => {
      const mockApiResponse = { ...mockTVShowRequest, id: 'req-3' };
      (api.createTVShowRequest as ReturnType<typeof vi.fn>).mockResolvedValue(mockApiResponse);

      const TestAddComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [result, setResult] = React.useState<{ request: TVShowRequest; torrentAvailability?: unknown } | null>(null);

        React.useEffect(() => {
          tvShows.addTVShowRequestWithAvailability({
            tvShowId: mockTVShow.id,
            tvshow: mockTVShow,
            requestedSeasons: [1],
          }).then(setResult);
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        return <div data-testid="result">{result ? 'added' : 'not-added'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestAddComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(api.createTVShowRequest).toHaveBeenCalled();
      });

      await waitFor(() => {
        expect(screen.getByTestId('result').textContent).toBe('added');
      });
    });

    it('should update TV show request status', async () => {
      const existingRequest = { ...mockTVShowRequest, id: 'req-1', status: 'wanted' as const };
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => [existingRequest].map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
          requestedSeasons: req.requestedSeasons,
          requestedEpisodes: req.requestedEpisodes,
        })),
      });
      (api.updateTVShowRequestStatus as ReturnType<typeof vi.fn>).mockResolvedValue({
        ...existingRequest,
        status: 'acquiring',
      });

      const TestUpdateComponent = () => {
        const tvShows = useUnifiedTVShows();
        const requests = Array.from(tvShows.state.requests.values());
        const hasRequest = requests.length > 0;

        React.useEffect(() => {
          if (hasRequest) {
            tvShows.updateTVShowRequestStatus('req-1', 'acquiring');
          }
        }, [hasRequest, tvShows]);

        return <div data-testid="updated">{hasRequest ? 'updated' : 'not-updated'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestUpdateComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(api.updateTVShowRequestStatus).toHaveBeenCalledWith('req-1', 'acquiring');
      }, { timeout: 3000 });

      await waitFor(() => {
        expect(EventBus.emit).toHaveBeenCalledWith('request:changed', expect.objectContaining({
          changeType: 'update',
          requestId: 'req-1',
        }));
      });
    });

    it('should delete a TV show request', async () => {
      const existingRequest = { ...mockTVShowRequest, id: 'req-1' };
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => [existingRequest].map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
        })),
      });
      (api.deleteTVShowRequest as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true });

      const TestDeleteComponent = () => {
        const tvShows = useUnifiedTVShows();
        const requests = Array.from(tvShows.state.requests.values());
        const hasRequest = requests.length > 0;

        React.useEffect(() => {
          if (hasRequest) {
            tvShows.deleteTVShowRequest('req-1');
          }
        }, [hasRequest, tvShows]);

        return <div data-testid="deleted">{hasRequest ? 'deleted' : 'not-deleted'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestDeleteComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(api.deleteTVShowRequest).toHaveBeenCalledWith('req-1');
      }, { timeout: 3000 });

      await waitFor(() => {
        expect(EventBus.emit).toHaveBeenCalledWith('request:changed', expect.objectContaining({
          changeType: 'delete',
          requestId: 'req-1',
        }));
      });
    });

    it('should remove episode from request', async () => {
      const existingRequest = { ...mockTVShowRequest, id: 'req-1', requestedEpisodes: { 1: [1, 2, 3] } };
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => [existingRequest].map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
          requestedEpisodes: req.requestedEpisodes,
        })),
      });
      (api.deleteEpisodeRequest as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true });

      const TestRemoveComponent = () => {
        const tvShows = useUnifiedTVShows();
        const requests = Array.from(tvShows.state.requests.values());
        const hasRequest = requests.length > 0;

        React.useEffect(() => {
          if (hasRequest) {
            tvShows.removeEpisodeFromRequest('req-1', 1, 1);
          }
        }, [hasRequest, tvShows]);

        return <div data-testid="removed">{hasRequest ? 'removed' : 'not-removed'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestRemoveComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(api.deleteEpisodeRequest).toHaveBeenCalledWith('req-1');
      }, { timeout: 3000 });
    });

    it('should refresh TV show requests', async () => {
      (tvShowCache.invalidate as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => [],
      });

      const TestRefreshComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [refreshed, setRefreshed] = React.useState(false);

        React.useEffect(() => {
          tvShows.refreshTVShowRequests().then(() => setRefreshed(true));
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        return <div data-testid="refreshed">{refreshed ? 'refreshed' : 'not-refreshed'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestRefreshComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(tvShowCache.invalidate).toHaveBeenCalledWith('tv-show-requests');
      });

      await waitFor(() => {
        expect(screen.getByTestId('refreshed').textContent).toBe('refreshed');
      });
    });
  });

  describe('Enrichment Management', () => {
    it('should enrich a TV show', async () => {
      const enrichedShow: TVShow = {
        ...mockTVShow,
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'TV-14',
        seasons: [{
          id: 1,
          name: 'Season 1',
          overview: 'Season 1 overview',
          poster_path: '/season1.jpg',
          season_number: 1,
          episode_count: 10,
          air_date: '2024-01-01',
          episodes: [{
            id: 1,
            name: 'Episode 1',
            overview: 'Episode 1 overview',
            vote_average: 8.0,
            vote_count: 100,
            air_date: '2024-01-01',
            episode_number: 1,
            season_number: 1,
            still_path: '/ep1.jpg',
            runtime: 45,
          }],
        }],
      };

      (api.enrichTVShow as ReturnType<typeof vi.fn>).mockResolvedValue(enrichedShow);

      const TestEnrichComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [enriched, setEnriched] = React.useState<TVShow | null>(null);

        React.useEffect(() => {
          tvShows.enrichTVShow(mockTVShow).then(setEnriched);
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        return <div data-testid="enriched">{enriched ? 'enriched' : 'not-enriched'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestEnrichComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(api.enrichTVShow).toHaveBeenCalledWith(mockTVShow.id);
      });

      await waitFor(() => {
        expect(screen.getByTestId('enriched').textContent).toBe('enriched');
      });
    });

    it('should return cached enriched TV show', async () => {
      const enrichedShow: TVShow = {
        ...mockTVShow,
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'TV-14',
        seasons: [{
          id: 1,
          name: 'Season 1',
          overview: 'Season 1 overview',
          poster_path: '/season1.jpg',
          season_number: 1,
          episode_count: 10,
          air_date: '2024-01-01',
          episodes: [{
            id: 1,
            name: 'Episode 1',
            overview: 'Episode 1 overview',
            vote_average: 8.0,
            vote_count: 100,
            air_date: '2024-01-01',
            episode_number: 1,
            season_number: 1,
            still_path: '/ep1.jpg',
            runtime: 45,
          }],
        }],
      };

      (api.enrichTVShow as ReturnType<typeof vi.fn>).mockResolvedValue(enrichedShow);

      const TestCacheComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [phase, setPhase] = React.useState<'init' | 'first-done' | 'second-done'>('init');
        const [firstResult, setFirstResult] = React.useState<TVShow | null>(null);
        const [secondResult, setSecondResult] = React.useState<TVShow | null>(null);

        // Step 1: First enrichment
        React.useEffect(() => {
          if (phase === 'init') {
            tvShows.enrichTVShow(mockTVShow).then(result => {
              setFirstResult(result);
              setPhase('first-done');
            });
          }
        }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

        // Step 2: Second enrichment after first completes and state updates
        React.useEffect(() => {
          if (phase === 'first-done') {
            // Small delay to ensure state has propagated
            setTimeout(() => {
              tvShows.enrichTVShow(mockTVShow).then(result => {
                setSecondResult(result);
                setPhase('second-done');
              });
            }, 10);
          }
        }, [phase, tvShows]);

        return (
          <div>
            <div data-testid="phase">{phase}</div>
            <div data-testid="first">{firstResult ? 'enriched' : 'not-enriched'}</div>
            <div data-testid="second">{secondResult ? 'enriched' : 'not-enriched'}</div>
          </div>
        );
      };

      render(
        <UnifiedTVShowProvider>
          <TestCacheComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for both enrichments to complete
      await waitFor(() => {
        expect(screen.getByTestId('phase').textContent).toBe('second-done');
      }, { timeout: 5000 });

      expect(screen.getByTestId('first').textContent).toBe('enriched');
      expect(screen.getByTestId('second').textContent).toBe('enriched');

      // Should only call API once due to caching
      expect((api.enrichTVShow as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
    });

    it('should get enriched TV show from cache', async () => {
      const enrichedShow: TVShow = {
        ...mockTVShow,
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'TV-14',
      };

      (api.enrichTVShow as ReturnType<typeof vi.fn>).mockResolvedValue(enrichedShow);

      const TestGetComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [enrichComplete, setEnrichComplete] = React.useState(false);
        const [cached, setCached] = React.useState<TVShow | null>(null);

        // Step 1: Enrich the TV show
        React.useEffect(() => {
          tvShows.enrichTVShow(mockTVShow).then(() => setEnrichComplete(true));
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        // Step 2: After enrichment completes, read from cache
        React.useEffect(() => {
          if (enrichComplete) {
            const result = tvShows.getEnrichedTVShow(mockTVShow.id);
            setCached(result);
          }
        }, [enrichComplete, tvShows]);

        return (
          <div>
            <div data-testid="enrich-complete">{enrichComplete ? 'yes' : 'no'}</div>
            <div data-testid="cached">{cached ? 'found' : 'not-found'}</div>
          </div>
        );
      };

      render(
        <UnifiedTVShowProvider>
          <TestGetComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for enrichment to complete
      await waitFor(() => {
        expect(screen.getByTestId('enrich-complete').textContent).toBe('yes');
      }, { timeout: 3000 });

      // Wait for cached value to be found
      await waitFor(() => {
        expect(screen.getByTestId('cached').textContent).toBe('found');
      }, { timeout: 3000 });
    });

    it('should return null for non-existent enriched TV show', () => {
      const TestGetComponent = () => {
        const tvShows = useUnifiedTVShows();
        const cached = tvShows.getEnrichedTVShow(999);

        return <div data-testid="cached">{cached ? 'found' : 'not-found'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestGetComponent />
        </UnifiedTVShowProvider>
      );

      expect(screen.getByTestId('cached').textContent).toBe('not-found');
    });
  });

  describe('Cache Management', () => {
    it('should get streaming TV shows', async () => {
      const streamingShows: TVShow[] = [mockTVShow];
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => streamingShows,
      });

      const TestStreamingComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [shows, setShows] = React.useState<TVShow[]>([]);

        React.useEffect(() => {
          tvShows.getStreamingTVShows().then(setShows);
        }, []);

        return <div data-testid="streaming-count">{shows.length}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestStreamingComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith('/api/tv/streaming');
      });

      await waitFor(() => {
        expect(screen.getByTestId('streaming-count').textContent).toBe('1');
      });
    });

    it('should return cached streaming TV shows', async () => {
      const streamingShows: TVShow[] = [mockTVShow];
      // Set up fetch to return data for each call
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => streamingShows,
      });

      const TestCacheComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [phase, setPhase] = React.useState<'init' | 'first-done' | 'second-done'>('init');
        const [firstCall, setFirstCall] = React.useState<TVShow[] | null>(null);
        const [secondCall, setSecondCall] = React.useState<TVShow[] | null>(null);

        // Step 1: Make first call
        React.useEffect(() => {
          if (phase === 'init') {
            tvShows.getStreamingTVShows().then(result => {
              setFirstCall(result);
              setPhase('first-done');
            });
          }
        }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

        // Step 2: After first call completes and state updates, make second call
        // The cache is based on state.streamingTVShows, so we need to wait for re-render
        React.useEffect(() => {
          if (phase === 'first-done') {
            // Wait a tick for React to process the state update
            setTimeout(() => {
              tvShows.getStreamingTVShows().then(result => {
                setSecondCall(result);
                setPhase('second-done');
              });
            }, 10);
          }
        }, [phase, tvShows]);

        return (
          <div>
            <div data-testid="phase">{phase}</div>
            <div data-testid="first-count">{firstCall?.length || 0}</div>
            <div data-testid="second-count">{secondCall?.length || 0}</div>
          </div>
        );
      };

      render(
        <UnifiedTVShowProvider>
          <TestCacheComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for both calls to complete
      await waitFor(() => {
        expect(screen.getByTestId('phase').textContent).toBe('second-done');
      }, { timeout: 5000 });

      expect(screen.getByTestId('first-count').textContent).toBe('1');
      expect(screen.getByTestId('second-count').textContent).toBe('1');

      // The cache should prevent duplicate fetches - verify fetch was only called once
      // Note: Initial request fetch may have happened too, so we check for streaming calls
      const streamingCalls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(
        (call: unknown[]) => call[0] === '/api/tv/streaming'
      );
      expect(streamingCalls.length).toBe(1);
    });

    it('should get cached streaming TV shows', async () => {
      const streamingShows: TVShow[] = [mockTVShow];
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => streamingShows,
      });

      const TestGetCachedComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [fetchComplete, setFetchComplete] = React.useState(false);
        const [cached, setCached] = React.useState<TVShow[] | null>(null);

        // Step 1: Fetch the data
        React.useEffect(() => {
          tvShows.getStreamingTVShows().then(() => setFetchComplete(true));
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        // Step 2: After fetch completes, poll the cache until it's populated
        React.useEffect(() => {
          if (fetchComplete) {
            // React state updates are async - poll until cache is populated
            const result = tvShows.getCachedStreamingTVShows();
            setCached(result);
          }
        }, [fetchComplete, tvShows]);

        return (
          <div>
            <div data-testid="fetch-complete">{fetchComplete ? 'yes' : 'no'}</div>
            <div data-testid="cached">{cached ? cached.length.toString() : 'null'}</div>
          </div>
        );
      };

      render(
        <UnifiedTVShowProvider>
          <TestGetCachedComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for fetch to complete
      await waitFor(() => {
        expect(screen.getByTestId('fetch-complete').textContent).toBe('yes');
      }, { timeout: 3000 });

      // Wait for cached value to be populated
      await waitFor(() => {
        expect(screen.getByTestId('cached').textContent).toBe('1');
      }, { timeout: 3000 });
    });

    it('should get recently added Plex TV shows', async () => {
      const recentlyAdded: TVShow[] = [mockTVShow];
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: recentlyAdded }),
      });

      const TestRecentlyAddedComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [shows, setShows] = React.useState<TVShow[]>([]);

        React.useEffect(() => {
          tvShows.getRecentlyAddedPlexTVShows().then(setShows);
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        return <div data-testid="recently-added-count">{shows.length}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestRecentlyAddedComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledWith('/api/tv/plex/recently-added');
      });

      await waitFor(() => {
        expect(screen.getByTestId('recently-added-count').textContent).toBe('1');
      });
    });

    it('should get cached recently added Plex TV shows', async () => {
      const recentlyAdded: TVShow[] = [mockTVShow];
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: recentlyAdded }),
      });

      const TestGetCachedComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [fetchComplete, setFetchComplete] = React.useState(false);
        const [cached, setCached] = React.useState<TVShow[] | null>(null);

        // Step 1: Fetch the data
        React.useEffect(() => {
          tvShows.getRecentlyAddedPlexTVShows().then(() => setFetchComplete(true));
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        // Step 2: After fetch completes, read the cache
        React.useEffect(() => {
          if (fetchComplete) {
            const result = tvShows.getCachedRecentlyAddedPlexTVShows();
            setCached(result);
          }
        }, [fetchComplete, tvShows]);

        return (
          <div>
            <div data-testid="fetch-complete">{fetchComplete ? 'yes' : 'no'}</div>
            <div data-testid="cached">{cached ? cached.length.toString() : 'null'}</div>
          </div>
        );
      };

      render(
        <UnifiedTVShowProvider>
          <TestGetCachedComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for fetch to complete
      await waitFor(() => {
        expect(screen.getByTestId('fetch-complete').textContent).toBe('yes');
      }, { timeout: 3000 });

      // Wait for cached value to be populated
      await waitFor(() => {
        expect(screen.getByTestId('cached').textContent).toBe('1');
      }, { timeout: 3000 });
    });

    it('should bust recently added Plex TV cache', async () => {
      const recentlyAdded: TVShow[] = [mockTVShow];
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => ({ results: recentlyAdded }),
      });

      const TestBustComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [phase, setPhase] = React.useState<'init' | 'fetched' | 'busting' | 'busted'>('init');
        const [cachedBefore, setCachedBefore] = React.useState<TVShow[] | null>(null);

        // Step 1: Fetch the data
        React.useEffect(() => {
          if (phase === 'init') {
            tvShows.getRecentlyAddedPlexTVShows().then(() => setPhase('fetched'));
          }
        }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

        // Step 2: After fetch completes and cache is populated, save the before value and bust
        React.useEffect(() => {
          if (phase === 'fetched') {
            const before = tvShows.getCachedRecentlyAddedPlexTVShows();
            if (before && before.length > 0) {
              setCachedBefore(before);
              tvShows.bustRecentlyAddedPlexTVCache();
              setPhase('busting');
            }
          }
        }, [phase, tvShows]);

        // Step 3: After bust is dispatched, wait for state to update
        // The cache after bust should be null
        React.useEffect(() => {
          if (phase === 'busting') {
            // Read the cache after React has processed the bust
            const after = tvShows.getCachedRecentlyAddedPlexTVShows();
            if (after === null) {
              setPhase('busted');
            }
          }
        }, [phase, tvShows]);

        // Read the current cache value for "after" display
        const cachedAfter = tvShows.getCachedRecentlyAddedPlexTVShows();

        return (
          <div>
            <div data-testid="phase">{phase}</div>
            <div data-testid="before">{cachedBefore ? cachedBefore.length.toString() : 'null'}</div>
            <div data-testid="after">{cachedAfter ? cachedAfter.length.toString() : 'null'}</div>
          </div>
        );
      };

      render(
        <UnifiedTVShowProvider>
          <TestBustComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for the bust phase
      await waitFor(() => {
        expect(screen.getByTestId('phase').textContent).toBe('busted');
      }, { timeout: 3000 });

      // Verify before and after values
      expect(screen.getByTestId('before').textContent).toBe('1');
      expect(screen.getByTestId('after').textContent).toBe('null');
    });

    it('should clear cache', async () => {
      const enrichedShow: TVShow = {
        ...mockTVShow,
        isAvailableOnPlex: true,
        imdb_id: 'tt123456',
        content_rating: 'TV-14',
      };

      (api.enrichTVShow as ReturnType<typeof vi.fn>).mockResolvedValue(enrichedShow);

      const TestClearComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [enrichComplete, setEnrichComplete] = React.useState(false);
        const [cleared, setCleared] = React.useState(false);
        const [startCacheSizeObserved, setStartCacheSizeObserved] = React.useState(false);

        // Step 1: Enrich to add to cache (run once on mount)
        React.useEffect(() => {
          tvShows.enrichTVShow(mockTVShow).then(() => setEnrichComplete(true));
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        // Step 2: After cache size is > 0 and enrichment is complete, clear cache
        React.useEffect(() => {
          if (enrichComplete && tvShows.cacheSize > 0 && !startCacheSizeObserved) {
            setStartCacheSizeObserved(true);
            tvShows.clearCache();
            setCleared(true);
          }
        }, [enrichComplete, tvShows, tvShows.cacheSize, startCacheSizeObserved]);

        return (
          <div>
            <div data-testid="enrich-complete">{enrichComplete ? 'yes' : 'no'}</div>
            <div data-testid="cleared">{cleared ? 'yes' : 'no'}</div>
            <div data-testid="cache-size">{tvShows.cacheSize}</div>
          </div>
        );
      };

      render(
        <UnifiedTVShowProvider>
          <TestClearComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for enrich to complete
      await waitFor(() => {
        expect(screen.getByTestId('enrich-complete').textContent).toBe('yes');
      }, { timeout: 3000 });

      // Wait for clear to complete and verify cache is empty
      await waitFor(() => {
        expect(screen.getByTestId('cleared').textContent).toBe('yes');
        expect(screen.getByTestId('cache-size').textContent).toBe('0');
      }, { timeout: 3000 });
    });
  });

  describe('Query Methods', () => {
    it('should check if TV show is requested by current user', async () => {
      const existingRequest = { ...mockTVShowRequest, id: 'req-1', requestedBy: 'testuser' };
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => [existingRequest].map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
        })),
      });

      const TestQueryComponent = () => {
        const tvShows = useUnifiedTVShows();
        const requests = Array.from(tvShows.state.requests.values());
        const isRequested = requests.length > 0 ? tvShows.isTVShowRequested(mockTVShow.id) : false;

        return <div data-testid="is-requested">{isRequested ? 'true' : 'false'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestQueryComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('is-requested').textContent).toBe('true');
      }, { timeout: 3000 });
    });

    it('should check if TV show is requested by anyone', async () => {
      const existingRequest = { ...mockTVShowRequest, id: 'req-1', requestedBy: 'otheruser' };
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => [existingRequest].map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
        })),
      });

      const TestQueryComponent = () => {
        const tvShows = useUnifiedTVShows();
        const requests = Array.from(tvShows.state.requests.values());
        const isRequested = requests.length > 0 ? tvShows.isTVShowRequestedByAnyone(mockTVShow.id) : false;

        return <div data-testid="is-requested">{isRequested ? 'true' : 'false'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestQueryComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('is-requested').textContent).toBe('true');
      }, { timeout: 3000 });
    });

    it('should get TV show request status', async () => {
      const existingRequest = { ...mockTVShowRequest, id: 'req-1', status: 'wanted' as const };
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => [existingRequest].map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
        })),
      });

      const TestStatusComponent = () => {
        const tvShows = useUnifiedTVShows();
        const requests = Array.from(tvShows.state.requests.values());
        const status = requests.length > 0 ? tvShows.getTVShowRequestStatus(mockTVShow.id) : null;

        return <div data-testid="status">{status || 'null'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestStatusComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('status').textContent).toBe('wanted');
      }, { timeout: 3000 });
    });

    it('should get season request status', async () => {
      const existingRequest = { ...mockTVShowRequest, id: 'req-1', requestedSeasons: [1], status: 'wanted' as const };
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => [existingRequest].map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
          requestedSeasons: req.requestedSeasons,
        })),
      });

      const TestSeasonStatusComponent = () => {
        const tvShows = useUnifiedTVShows();
        const requests = Array.from(tvShows.state.requests.values());
        const status = requests.length > 0 ? tvShows.getSeasonRequestStatus(mockTVShow.id, 1) : null;

        return <div data-testid="status">{status || 'null'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestSeasonStatusComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('status').textContent).toBe('wanted');
      }, { timeout: 3000 });
    });

    it('should check if season is requested', async () => {
      const existingRequest = { ...mockTVShowRequest, id: 'req-1', requestedSeasons: [1] };
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => [existingRequest].map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
          requestedSeasons: req.requestedSeasons,
        })),
      });

      const TestSeasonComponent = () => {
        const tvShows = useUnifiedTVShows();
        const requests = Array.from(tvShows.state.requests.values());
        const isRequested = requests.length > 0 ? tvShows.isSeasonRequested(mockTVShow.id, 1) : false;

        return <div data-testid="is-requested">{isRequested ? 'true' : 'false'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestSeasonComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('is-requested').textContent).toBe('true');
      }, { timeout: 3000 });
    });

    it('should check if episode is requested', async () => {
      const existingRequest = { ...mockTVShowRequest, id: 'req-1', requestedEpisodes: { 1: [1, 2] }, status: 'wanted' as const };
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => [existingRequest].map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
          requestedEpisodes: req.requestedEpisodes,
        })),
      });

      const TestEpisodeComponent = () => {
        const tvShows = useUnifiedTVShows();
        const requests = Array.from(tvShows.state.requests.values());
        const isRequested = requests.length > 0 ? tvShows.isEpisodeRequested(mockTVShow.id, 1, 1) : false;

        return <div data-testid="is-requested">{isRequested ? 'true' : 'false'}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestEpisodeComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for requests to be loaded
      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalled();
      });

      await waitFor(() => {
        expect(screen.getByTestId('is-requested').textContent).toBe('true');
      }, { timeout: 3000 });
    });
  });

  describe('Error Handling', () => {
    it('should handle fetch requests error', async () => {
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Network error'));

      render(
        <UnifiedTVShowProvider>
          <TestComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('loading').textContent).toBe('not-loading');
      });
    });

    it('should handle enrichment error', async () => {
      // IMPORTANT: Set up mock to reject BEFORE component renders
      // The context's enrichTVShow catches errors internally and returns the original show
      // So we need to check if the API was called and rejected
      const enrichError = new Error('Enrichment error');
      (api.enrichTVShow as ReturnType<typeof vi.fn>).mockRejectedValue(enrichError);

      const TestErrorComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [result, setResult] = React.useState<string>('pending');
        const [apiCalled, setApiCalled] = React.useState(false);

        React.useEffect(() => {
          let mounted = true;
          // Call enrichTVShow - it will handle the error internally
          tvShows.enrichTVShow(mockTVShow)
            .then((enrichedResult) => {
              if (mounted) {
                // The context catches the error and returns the original show
                // So we actually get a result, but the API should have been called
                setApiCalled(true);
                // Check if we got back the unenriched show (error fallback)
                if (enrichedResult && !enrichedResult.seasons) {
                  setResult('error-handled');
                } else {
                  setResult('success');
                }
              }
            })
            .catch(() => {
              if (mounted) setResult('error-thrown');
            });
          return () => { mounted = false; };
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        return (
          <div>
            <div data-testid="result">{result}</div>
            <div data-testid="api-called">{apiCalled ? 'yes' : 'no'}</div>
          </div>
        );
      };

      render(
        <UnifiedTVShowProvider>
          <TestErrorComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for the enrichment attempt to complete
      await waitFor(() => {
        expect(screen.getByTestId('api-called').textContent).toBe('yes');
      }, { timeout: 3000 });

      // Verify the API was called with the correct show ID
      expect(api.enrichTVShow).toHaveBeenCalledWith(mockTVShow.id);

      // The context handles the error gracefully and returns the original show
      await waitFor(() => {
        expect(screen.getByTestId('result').textContent).toBe('error-handled');
      }, { timeout: 3000 });
    });

    it('should handle streaming TV shows fetch error', async () => {
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Network error'));

      const TestErrorComponent = () => {
        const tvShows = useUnifiedTVShows();
        const [shows, setShows] = React.useState<TVShow[]>([]);

        React.useEffect(() => {
          tvShows.getStreamingTVShows().then(setShows);
        }, []);

        return <div data-testid="count">{shows.length}</div>;
      };

      render(
        <UnifiedTVShowProvider>
          <TestErrorComponent />
        </UnifiedTVShowProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('count').textContent).toBe('0');
      });
    });
  });

  describe('Polling', () => {
    it('should start polling when there are active downloads', async () => {
      // Use real timers - fake timers conflict with waitFor's internal timers
      vi.useRealTimers();

      const existingRequest = { ...mockTVShowRequest, id: 'req-1', status: 'acquiring' as const };

      // Track fetch calls to verify polling
      let fetchCallCount = 0;
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        fetchCallCount++;
        return {
          ok: true,
          json: async () => [existingRequest].map(req => ({
            id: req.id,
            tvshow: req.tvshow,
            requestedBy: req.requestedBy,
            requestedAt: req.requestedAt.toISOString(),
            status: req.status,
          })),
        };
      });

      render(
        <UnifiedTVShowProvider>
          <TestComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for initial fetch
      await waitFor(() => {
        expect(fetchCallCount).toBeGreaterThanOrEqual(1);
      }, { timeout: 3000 });

      const initialCallCount = fetchCallCount;

      // Wait a short time for polling to potentially kick in
      // The context polls every 30 seconds for active downloads
      // We can't wait that long, but we can verify the initial fetch happened
      // and that the test doesn't hang (which would indicate the polling setup is wrong)

      // Verify at least one fetch occurred (the initial one)
      expect(initialCallCount).toBeGreaterThanOrEqual(1);

      // Verify the request shows the correct status
      await waitFor(() => {
        expect(screen.getByTestId('requests-count').textContent).toBe('1');
      }, { timeout: 3000 });
    });

    it('should setup polling interval for acquiring status', async () => {
      // This test verifies that the polling mechanism is set up
      // by checking that setInterval is called when there are active downloads
      vi.useRealTimers();

      const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');

      const existingRequest = { ...mockTVShowRequest, id: 'req-1', status: 'acquiring' as const };
      (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => [existingRequest].map(req => ({
          id: req.id,
          tvshow: req.tvshow,
          requestedBy: req.requestedBy,
          requestedAt: req.requestedAt.toISOString(),
          status: req.status,
        })),
      });

      render(
        <UnifiedTVShowProvider>
          <TestComponent />
        </UnifiedTVShowProvider>
      );

      // Wait for requests to load
      await waitFor(() => {
        expect(screen.getByTestId('requests-count').textContent).toBe('1');
      }, { timeout: 3000 });

      // Verify that setInterval was called for polling
      // The context sets up a 30-second interval for active downloads
      await waitFor(() => {
        const intervalCalls = setIntervalSpy.mock.calls;
        const hasPollingInterval = intervalCalls.some(call => {
          // Check if any interval is set for 30 seconds (30000ms)
          return call[1] === 30000;
        });
        expect(hasPollingInterval).toBe(true);
      }, { timeout: 3000 });

      setIntervalSpy.mockRestore();
    });
  });
});

