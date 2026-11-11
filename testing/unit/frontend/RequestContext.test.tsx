import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { RequestProvider, useRequests } from '../../../src/shared/contexts/RequestContext';
import { useAuth } from '../../../src/features/authentication/AuthContext';
import { EventBus } from '../../../src/shared/events/EventBus';
import api from '../../../src/shared/utils/apiClient';
import { handleRequestStatusChange } from '../../../src/shared/utils/cacheBusting';
import type { MovieRequest } from '../../../src/shared/utils/apiTypes';
import type { Movie } from '../../../src/shared/types';

// Mock dependencies
vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../../../src/shared/utils/apiClient', () => ({
  default: {
    getRequests: vi.fn(),
    createRequest: vi.fn(),
    updateRequestStatus: vi.fn(),
    deleteRequest: vi.fn(),
  },
}));

vi.mock('../../../src/shared/utils/cacheBusting', () => ({
  handleRequestStatusChange: vi.fn(),
}));

vi.mock('../../../src/shared/events/EventBus', () => ({
  EventBus: {
    emit: vi.fn(),
    on: vi.fn(),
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
  const requests = useRequests();
  return (
    <div>
      <div data-testid="loading">{requests.loading ? 'loading' : 'not-loading'}</div>
      <div data-testid="requests-count">{requests.requests.length}</div>
      <div data-testid="is-requested">{requests.isMovieRequested(123) ? 'true' : 'false'}</div>
      <div data-testid="is-requested-by-anyone">{requests.isMovieRequestedByAnyone(123) ? 'true' : 'false'}</div>
      <div data-testid="request-status">{requests.getMovieRequestStatus(123) || 'null'}</div>
    </div>
  );
};

describe('RequestContext', () => {
  const mockUser = {
    id: 1,
    username: 'testuser',
    title: 'Test User',
    isAdmin: false,
  };

  const mockMovie: Movie = {
    id: 123,
    title: 'Test Movie',
    overview: 'Test overview',
    poster_path: '/poster.jpg',
    release_date: '2024-01-01',
    vote_average: 7.5,
    genre_ids: [1, 2],
  };

  const mockRequest: MovieRequest = {
    id: 'req-1',
    movie: mockMovie,
    notes: 'Test notes',
    status: 'pending',
    requestedBy: 'testuser',
    requestedAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockLocalStorage.getItem.mockReturnValue('test-token');
    (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
      user: mockUser,
      loading: false,
    });
    (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (EventBus.on as ReturnType<typeof vi.fn>).mockReturnValue(() => {});
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('Initialization', () => {
    it('should provide request context', () => {
      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      expect(screen.getByTestId('loading')).toBeTruthy();
      expect(screen.getByTestId('requests-count')).toBeTruthy();
    });

    it('should fetch requests when user is authenticated', async () => {
      const mockRequests: MovieRequest[] = [mockRequest];
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue(mockRequests);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(api.getRequests).toHaveBeenCalled();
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
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(api.getRequests).not.toHaveBeenCalled();
      });

      expect(screen.getByTestId('requests-count').textContent).toBe('0');
    });

    it('should not fetch requests while auth is loading', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        loading: true,
      });

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      // Wait a bit to ensure fetchRequests isn't called
      await new Promise(resolve => setTimeout(resolve, 100));

      expect(api.getRequests).not.toHaveBeenCalled();
    });

    it('should clear requests when user logs out', async () => {
      const mockRequests: MovieRequest[] = [mockRequest];
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue(mockRequests);

      const { rerender } = render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('requests-count').textContent).toBe('1');
      });

      // Simulate user logout
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        user: null,
        loading: false,
      });

      rerender(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('requests-count').textContent).toBe('0');
      });
    });

    it('should handle fetch error gracefully', async () => {
      const error = new Error('Failed to fetch');
      (api.getRequests as ReturnType<typeof vi.fn>).mockRejectedValue(error);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('loading').textContent).toBe('not-loading');
      });
    });

    it('should clear requests on 401 error', async () => {
      const error = new Error('401 Unauthorized');
      (api.getRequests as ReturnType<typeof vi.fn>).mockRejectedValue(error);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('requests-count').textContent).toBe('0');
      });
    });

    it('should not fetch requests when no auth token', async () => {
      mockLocalStorage.getItem.mockReturnValue(null);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(api.getRequests).not.toHaveBeenCalled();
      });
    });
  });

  describe('addRequest', () => {
    it('should add a new request', async () => {
      const TestAddComponent = () => {
        const requests = useRequests();
        return (
          <div>
            <button
              onClick={() => requests.addRequest(mockMovie, 'Test notes')}
              data-testid="add-button"
            >
              Add Request
            </button>
            <div data-testid="requests-count">{requests.requests.length}</div>
          </div>
        );
      };

      (api.createRequest as ReturnType<typeof vi.fn>).mockResolvedValue(mockRequest);

      render(
        <RequestProvider>
          <TestAddComponent />
        </RequestProvider>
      );

      const addButton = screen.getByTestId('add-button');
      await act(async () => {
        addButton.click();
      });

      await waitFor(() => {
        expect(api.createRequest).toHaveBeenCalledWith(mockMovie, 'Test notes', false);
        expect(screen.getByTestId('requests-count').textContent).toBe('1');
        expect(EventBus.emit).toHaveBeenCalledWith('request:changed', {
          changeType: 'add',
          requestId: mockRequest.id,
          timestamp: expect.any(Number),
        });
      });
    });

    it('should handle add request error', async () => {
      const TestAddComponent = () => {
        const requests = useRequests();
        const [error, setError] = React.useState<Error | null>(null);
        return (
          <div>
            <button
              onClick={() => requests.addRequest(mockMovie).catch(err => setError(err))}
              data-testid="add-button"
            >
              Add Request
            </button>
            <div data-testid="error">{error ? error.message : 'null'}</div>
          </div>
        );
      };

      const error = new Error('Failed to create request');
      (api.createRequest as ReturnType<typeof vi.fn>).mockRejectedValue(error);

      render(
        <RequestProvider>
          <TestAddComponent />
        </RequestProvider>
      );

      const addButton = screen.getByTestId('add-button');
      await act(async () => {
        addButton.click();
      });

      await waitFor(() => {
        expect(screen.getByTestId('error').textContent).toBe('Failed to create request');
      });
    });
  });

  describe('addRequestWithAvailability', () => {
    it('should add request with availability check', async () => {
      const mockRequestWithAvailability = {
        ...mockRequest,
        torrentAvailability: {
          count: 5,
          bestQuality: '1080p',
          bestSeeders: 100,
          healthScore: 0.9,
          lastChecked: new Date(),
        },
      };

      const TestAddWithAvailabilityComponent = () => {
        const requests = useRequests();
        const [result, setResult] = React.useState<{ request: MovieRequest; torrentAvailability?: unknown } | null>(null);
        return (
          <div>
            <button
              onClick={async () => {
                const res = await requests.addRequestWithAvailability(mockMovie, 'Test notes');
                setResult(res);
              }}
              data-testid="add-button"
            >
              Add Request
            </button>
            <div data-testid="result">{result ? 'success' : 'null'}</div>
          </div>
        );
      };

      (api.createRequest as ReturnType<typeof vi.fn>).mockResolvedValue(mockRequestWithAvailability);

      render(
        <RequestProvider>
          <TestAddWithAvailabilityComponent />
        </RequestProvider>
      );

      const addButton = screen.getByTestId('add-button');
      await act(async () => {
        addButton.click();
      });

      await waitFor(() => {
        expect(api.createRequest).toHaveBeenCalledWith(mockMovie, 'Test notes', true);
        expect(screen.getByTestId('result').textContent).toBe('success');
        expect(EventBus.emit).toHaveBeenCalledWith('request:changed', {
          changeType: 'add',
          requestId: mockRequestWithAvailability.id,
          timestamp: expect.any(Number),
        });
      });
    });

    it('should call onProgress callback', async () => {
      const progressSteps: string[] = [];
      const onProgress = (step: string) => {
        progressSteps.push(step);
      };

      const TestAddWithProgressComponent = () => {
        const requests = useRequests();
        return (
          <div>
            <button
              onClick={() => requests.addRequestWithAvailability(mockMovie, undefined, onProgress)}
              data-testid="add-button"
            >
              Add Request
            </button>
          </div>
        );
      };

      (api.createRequest as ReturnType<typeof vi.fn>).mockResolvedValue(mockRequest);

      render(
        <RequestProvider>
          <TestAddWithProgressComponent />
        </RequestProvider>
      );

      const addButton = screen.getByTestId('add-button');
      await act(async () => {
        addButton.click();
      });

      await waitFor(() => {
        expect(progressSteps).toContain('creating');
        expect(progressSteps).toContain('checking-availability');
        expect(progressSteps).toContain('completed');
      });
    });
  });

  describe('updateRequestStatus', () => {
    it('should update request status', async () => {
      const existingRequest = { ...mockRequest, id: 'req-1', status: 'pending' as const };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);

      const TestUpdateComponent = () => {
        const requests = useRequests();
        return (
          <div>
            <button
              onClick={() => requests.updateRequestStatus('req-1', 'approved')}
              data-testid="update-button"
            >
              Update Status
            </button>
            <div data-testid="status">{requests.requests.find(r => r.id === 'req-1')?.status || 'null'}</div>
          </div>
        );
      };

      (api.updateRequestStatus as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

      render(
        <RequestProvider>
          <TestUpdateComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('status').textContent).toBe('pending');
      });

      const updateButton = screen.getByTestId('update-button');
      await act(async () => {
        updateButton.click();
      });

      await waitFor(() => {
        expect(api.updateRequestStatus).toHaveBeenCalledWith('req-1', 'approved', undefined);
        expect(screen.getByTestId('status').textContent).toBe('approved');
        expect(EventBus.emit).toHaveBeenCalledWith('request:changed', {
          changeType: 'update',
          requestId: 'req-1',
          timestamp: expect.any(Number),
        });
      });
    });

    it('should handle cache busting on status change', async () => {
      const existingRequest = { ...mockRequest, id: '1', status: 'pending' as const };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);
      (api.updateRequestStatus as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

      const TestUpdateComponent = () => {
        const requests = useRequests();
        return (
          <div>
            <button
              onClick={() => requests.updateRequestStatus('1', 'approved')}
              data-testid="update-button"
            >
              Update Status
            </button>
            <div data-testid="status">{requests.requests.find(r => r.id === '1')?.status || 'null'}</div>
          </div>
        );
      };

      render(
        <RequestProvider>
          <TestUpdateComponent />
        </RequestProvider>
      );

      // Wait for requests to be loaded before interacting with the button
      await waitFor(() => {
        expect(screen.getByTestId('status').textContent).toBe('pending');
      });

      const updateButton = screen.getByTestId('update-button');
      await act(async () => {
        updateButton.click();
      });

      await waitFor(
        () => {
          expect(handleRequestStatusChange).toHaveBeenCalledWith(1, 'pending', 'approved');
        },
        { timeout: 2000 }
      );
    });

    it('should include rejection reason when provided', async () => {
      const existingRequest = { ...mockRequest, id: 'req-1', status: 'pending' as const };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);
      (api.updateRequestStatus as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

      const TestUpdateComponent = () => {
        const requests = useRequests();
        return (
          <div>
            <button
              onClick={() => requests.updateRequestStatus('req-1', 'rejected', 'Not available')}
              data-testid="update-button"
            >
              Reject Request
            </button>
          </div>
        );
      };

      render(
        <RequestProvider>
          <TestUpdateComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('update-button')).toBeTruthy();
      });

      const updateButton = screen.getByTestId('update-button');
      await act(async () => {
        updateButton.click();
      });

      await waitFor(() => {
        expect(api.updateRequestStatus).toHaveBeenCalledWith('req-1', 'rejected', 'Not available');
      });
    });
  });

  describe('deleteRequest', () => {
    it('should delete a request', async () => {
      const existingRequest = { ...mockRequest, id: 'req-1' };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);
      (api.deleteRequest as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

      const TestDeleteComponent = () => {
        const requests = useRequests();
        return (
          <div>
            <button
              onClick={() => requests.deleteRequest('req-1')}
              data-testid="delete-button"
            >
              Delete Request
            </button>
            <div data-testid="requests-count">{requests.requests.length}</div>
          </div>
        );
      };

      render(
        <RequestProvider>
          <TestDeleteComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('requests-count').textContent).toBe('1');
      });

      const deleteButton = screen.getByTestId('delete-button');
      await act(async () => {
        deleteButton.click();
      });

      await waitFor(() => {
        expect(api.deleteRequest).toHaveBeenCalledWith('req-1');
        expect(screen.getByTestId('requests-count').textContent).toBe('0');
        expect(EventBus.emit).toHaveBeenCalledWith('request:changed', {
          changeType: 'delete',
          requestId: 'req-1',
          timestamp: expect.any(Number),
        });
      });
    });
  });

  describe('isMovieRequested', () => {
    it('should return true when movie is requested by current user', async () => {
      const existingRequest = {
        ...mockRequest,
        movie: { ...mockMovie, id: 123 },
        requestedBy: 'testuser',
        status: 'pending' as const,
      };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('is-requested').textContent).toBe('true');
      });
    });

    it('should return false when movie is not requested', async () => {
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('is-requested').textContent).toBe('false');
      });
    });

    it('should return false when movie is requested by different user', async () => {
      const existingRequest = {
        ...mockRequest,
        movie: { ...mockMovie, id: 123 },
        requestedBy: 'otheruser',
        status: 'pending' as const,
      };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('is-requested').textContent).toBe('false');
      });
    });

    it('should return false when movie request is rejected', async () => {
      const existingRequest = {
        ...mockRequest,
        movie: { ...mockMovie, id: 123 },
        requestedBy: 'testuser',
        status: 'rejected' as const,
      };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('is-requested').textContent).toBe('false');
      });
    });

    it('should return false when user is not authenticated', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        user: null,
        loading: false,
      });
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('is-requested').textContent).toBe('false');
      });
    });
  });

  describe('isMovieRequestedByAnyone', () => {
    it('should return true when movie is requested by anyone', async () => {
      const existingRequest = {
        ...mockRequest,
        movie: { ...mockMovie, id: 123 },
        requestedBy: 'anyuser',
        status: 'pending' as const,
      };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('is-requested-by-anyone').textContent).toBe('true');
      });
    });

    it('should return false when movie is rejected', async () => {
      const existingRequest = {
        ...mockRequest,
        movie: { ...mockMovie, id: 123 },
        requestedBy: 'anyuser',
        status: 'rejected' as const,
      };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('is-requested-by-anyone').textContent).toBe('false');
      });
    });
  });

  describe('getMovieRequestStatus', () => {
    it('should return request status when movie is requested', async () => {
      const existingRequest = {
        ...mockRequest,
        movie: { ...mockMovie, id: 123 },
        status: 'approved' as const,
      };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('request-status').textContent).toBe('approved');
      });
    });

    it('should return null when movie is not requested', async () => {
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('request-status').textContent).toBe('null');
      });
    });

    it('should return null when movie request is rejected', async () => {
      const existingRequest = {
        ...mockRequest,
        movie: { ...mockMovie, id: 123 },
        status: 'rejected' as const,
      };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('request-status').textContent).toBe('null');
      });
    });
  });

  describe('EventBus Integration', () => {
    it('should listen for movie availability updates', async () => {
      let availabilityHandler: ((event: { movieId: number; isAvailable: boolean }) => void) | null = null;

      (EventBus.on as ReturnType<typeof vi.fn>).mockImplementation((eventName: string, handler: () => void) => {
        if (eventName === 'request:movie-availability-update') {
          availabilityHandler = handler as (event: { movieId: number; isAvailable: boolean }) => void;
        }
        return () => {};
      });

      const existingRequest = {
        ...mockRequest,
        movie: { ...mockMovie, id: 123, isAvailableOnPlex: false },
      };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([existingRequest]);

      const TestAvailabilityComponent = () => {
        const requests = useRequests();
        return (
          <div>
            <div data-testid="availability">
              {requests.requests.find(r => r.movie.id === 123)?.movie.isAvailableOnPlex ? 'true' : 'false'}
            </div>
          </div>
        );
      };

      render(
        <RequestProvider>
          <TestAvailabilityComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(availabilityHandler).toBeTruthy();
      });

      // Simulate availability update
      act(() => {
        if (availabilityHandler) {
          availabilityHandler({ movieId: 123, isAvailable: true });
        }
      });

      await waitFor(() => {
        expect(screen.getByTestId('availability').textContent).toBe('true');
      });
    });
  });

  describe('Polling for Active Transfers', () => {
    it('should handle active transfers for admin users', async () => {
      const adminUser = { ...mockUser, isAdmin: true };
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        user: adminUser,
        loading: false,
      });

      const activeRequest: MovieRequest = {
        ...mockRequest,
        id: 'req-1',
        putioTransferId: 123,
        putioTransferStatus: 'DOWNLOADING',
        putioTransferProgress: 50,
        status: 'acquiring' as const,
      };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([activeRequest]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('requests-count').textContent).toBe('1');
      });

      // Verify the request is properly stored
      expect(api.getRequests).toHaveBeenCalled();
    });

    it('should not start polling for non-admin users', async () => {
      const activeRequest: MovieRequest = {
        ...mockRequest,
        id: 'req-1',
        putioTransferId: 123,
        putioTransferStatus: 'DOWNLOADING',
        putioTransferProgress: 50,
        status: 'acquiring' as const,
      };
      (api.getRequests as ReturnType<typeof vi.fn>).mockResolvedValue([activeRequest]);

      render(
        <RequestProvider>
          <TestComponent />
        </RequestProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('requests-count').textContent).toBe('1');
      });

      // Should only be called once (initial fetch)
      expect(api.getRequests).toHaveBeenCalledTimes(1);
    });
  });
});

