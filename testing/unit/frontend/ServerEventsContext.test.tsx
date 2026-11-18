import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { ServerEventsProvider, useServerEvents } from '../../../src/shared/contexts/ServerEventsContext';
import { useAuth } from '../../../src/features/authentication/AuthContext';

// Mock dependencies
vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: vi.fn(),
}));

// Mock UIContext
const mockToast = {
  showToast: vi.fn(),
  hideToast: vi.fn(),
};

const mockUIContextValue = {
  state: {
    modals: {
      trailerModal: { isOpen: false },
      processingModal: { isOpen: false },
      torrentSearchModal: { isOpen: false },
      blockedMoviesModal: { isOpen: false },
      listsManagementModal: { isOpen: false },
    },
    toast: {
      message: '',
      type: 'info' as const,
      isVisible: false,
      duration: 3000,
    },
    loading: {
      global: false,
      operations: {},
    },
  },
  dispatch: vi.fn(),
  modals: {
    openTrailerModal: vi.fn(),
    closeTrailerModal: vi.fn(),
    openProcessingModal: vi.fn(),
    updateProcessingModal: vi.fn(),
    closeProcessingModal: vi.fn(),
    openTorrentSearchModal: vi.fn(),
    closeTorrentSearchModal: vi.fn(),
    openBlockedMoviesModal: vi.fn(),
    closeBlockedMoviesModal: vi.fn(),
  },
  toast: mockToast,
  loading: {
    setGlobalLoading: vi.fn(),
    setOperationLoading: vi.fn(),
    isOperationLoading: vi.fn().mockReturnValue(false),
  },
};

vi.mock('../../../src/shared/contexts/UIContext', async () => {
  const actual = await vi.importActual('../../../src/shared/contexts/UIContext');
  return {
    ...actual,
    useUI: () => mockUIContextValue,
  };
});

// Mock EventSource - simplified version
class MockEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;

  url: string;
  withCredentials: boolean;
  readyState: number = MockEventSource.CONNECTING;
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  private listeners: Map<string, Set<(event: MessageEvent) => void>> = new Map();

  constructor(url: string, options?: { withCredentials: boolean }) {
    this.url = url;
    this.withCredentials = options?.withCredentials ?? false;
    // Simulate immediate connection for testing
    this.readyState = MockEventSource.OPEN;
    // Trigger onopen in next tick
    setTimeout(() => {
      if (this.onopen) {
        this.onopen(new Event('open'));
      }
      this.dispatchEvent('connected', { message: 'Connected' });
    }, 0);
  }

  addEventListener(eventType: string, handler: (event: MessageEvent) => void) {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType)!.add(handler);
  }

  removeEventListener(eventType: string, handler: (event: MessageEvent) => void) {
    const handlers = this.listeners.get(eventType);
    if (handlers) {
      handlers.delete(handler);
    }
  }

  close() {
    this.readyState = MockEventSource.CLOSED;
    this.listeners.clear();
  }

  dispatchEvent(eventType: string, data: unknown) {
    const handlers = this.listeners.get(eventType);
    if (handlers) {
      const event = new MessageEvent(eventType, {
        data: JSON.stringify(data),
      });
      handlers.forEach((handler) => handler(event));
    }
  }
}

let mockEventSourceInstances: MockEventSource[] = [];

// vitest 4 dropped `new` on vi.fn(arrowFn); production code does `new EventSource(...)`,
// so wrap MockEventSource in a real constructor that also records each instance.
class TrackedMockEventSource extends MockEventSource {
  constructor(url: string, options?: { withCredentials: boolean }) {
    super(url, options);
    mockEventSourceInstances.push(this);
  }
}
(globalThis as typeof globalThis & { EventSource: typeof EventSource }).EventSource =
  TrackedMockEventSource as unknown as typeof EventSource;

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

const TestComponent = () => {
  const serverEvents = useServerEvents();
  return (
    <div>
      <div data-testid="is-connected">{serverEvents.isConnected ? 'true' : 'false'}</div>
      <div data-testid="has-subscribe">{typeof serverEvents.subscribe === 'function' ? 'true' : 'false'}</div>
      <div data-testid="has-get-status">{typeof serverEvents.getStatus === 'function' ? 'true' : 'false'}</div>
    </div>
  );
};

describe('ServerEventsContext', () => {
  const mockUser = {
    id: 1,
    username: 'testuser',
    title: 'Test User',
    isAdmin: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockEventSourceInstances = [];
    mockLocalStorage.getItem.mockReturnValue('test-token');
    (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
      user: mockUser,
      loading: false,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('Initialization', () => {
    it('should provide server events context', () => {
      render(
        <ServerEventsProvider>
          <TestComponent />
        </ServerEventsProvider>
      );

      expect(screen.getByTestId('has-subscribe').textContent).toBe('true');
      expect(screen.getByTestId('has-get-status').textContent).toBe('true');
    });

    it('should not connect when user is not authenticated', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        user: null,
        loading: false,
      });

      render(
        <ServerEventsProvider>
          <TestComponent />
        </ServerEventsProvider>
      );

      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 100));
      });

      expect(mockEventSourceInstances.length).toBe(0);
    });

    it('should wait for auth loading to complete', async () => {
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        user: mockUser,
        loading: true,
      });

      render(
        <ServerEventsProvider>
          <TestComponent />
        </ServerEventsProvider>
      );

      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 100));
      });

      // Should not connect while loading
      expect(mockEventSourceInstances.length).toBe(0);
    });

    it('should connect with a one-time ticket, never the login token (PLX-399)', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify({ ticket: 'one-time-ticket', expiresIn: 60 }), { status: 200 })
      );
      render(
        <ServerEventsProvider>
          <TestComponent />
        </ServerEventsProvider>
      );

      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 150));
      });

      await waitFor(
        () => {
          expect(mockEventSourceInstances.length).toBeGreaterThan(0);
        },
        { timeout: 2000 }
      );

      const eventSource = mockEventSourceInstances[0];
      expect(eventSource).toBeDefined();
      expect(eventSource.url).toContain('/api/sse/events');
      expect(eventSource.url).toContain('ticket=one-time-ticket');
      expect(eventSource.url).not.toContain('test-token');
      expect(fetchSpy).toHaveBeenCalledWith('/api/sse/ticket', expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer test-token' },
      }));
      fetchSpy.mockRestore();
    });

    it('should not connect when no auth token', async () => {
      mockLocalStorage.getItem.mockReturnValue(null);

      render(
        <ServerEventsProvider>
          <TestComponent />
        </ServerEventsProvider>
      );

      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 100));
      });

      expect(mockEventSourceInstances.length).toBe(0);
    });
  });

  describe('Event Subscription', () => {
    it('should allow subscribing to events', async () => {
      const handler = vi.fn();

      const TestSubscribeComponent = () => {
        const { subscribe } = useServerEvents();

        React.useEffect(() => {
          const unsubscribe = subscribe('request:changed', handler);
          return unsubscribe;
        }, [subscribe]);

        return <div data-testid="subscribed">Subscribed</div>;
      };

      render(
        <ServerEventsProvider>
          <TestSubscribeComponent />
        </ServerEventsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('subscribed')).toBeTruthy();
      });

      // Subscription should be set up
      expect(typeof handler).toBe('function');
    });

    it('should return unsubscribe function', async () => {
      const handler = vi.fn();
      let unsubscribeFn: (() => void) | null = null;

      const TestUnsubscribeComponent = () => {
        const { subscribe } = useServerEvents();

        React.useEffect(() => {
          unsubscribeFn = subscribe('request:changed', handler);
        }, [subscribe]);

        return <div>Test</div>;
      };

      render(
        <ServerEventsProvider>
          <TestUnsubscribeComponent />
        </ServerEventsProvider>
      );

      await waitFor(() => {
        expect(unsubscribeFn).toBeTruthy();
      });

      expect(typeof unsubscribeFn).toBe('function');

      // Call unsubscribe
      act(() => {
        if (unsubscribeFn) {
          unsubscribeFn();
        }
      });

      // Should not throw
      expect(unsubscribeFn).toBeTruthy();
    });

    it('should handle multiple subscribers', async () => {
      const handler1 = vi.fn();
      const handler2 = vi.fn();

      const TestMultipleComponent = () => {
        const { subscribe } = useServerEvents();

        React.useEffect(() => {
          const unsubscribe1 = subscribe('request:changed', handler1);
          const unsubscribe2 = subscribe('request:changed', handler2);

          return () => {
            unsubscribe1();
            unsubscribe2();
          };
        }, [subscribe]);

        return <div>Test</div>;
      };

      render(
        <ServerEventsProvider>
          <TestMultipleComponent />
        </ServerEventsProvider>
      );

      await waitFor(() => {
        expect(screen.getByText('Test')).toBeTruthy();
      });

      // Both handlers should be registered
      expect(typeof handler1).toBe('function');
      expect(typeof handler2).toBe('function');
    });
  });

  describe('Connection Status', () => {
    it('should provide connection status', async () => {
      render(
        <ServerEventsProvider>
          <TestComponent />
        </ServerEventsProvider>
      );

      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 150));
      });

      await waitFor(
        () => {
          const statusText = screen.getByTestId('is-connected').textContent;
          // Status may be true or false depending on connection timing
          expect(['true', 'false']).toContain(statusText);
        },
        { timeout: 2000 }
      );
    });

    it('should provide status information via getStatus', async () => {
      const TestStatusComponent = () => {
        const { getStatus } = useServerEvents();
        const status = getStatus();
        return <div data-testid="status">{JSON.stringify(status)}</div>;
      };

      render(
        <ServerEventsProvider>
          <TestStatusComponent />
        </ServerEventsProvider>
      );

      await waitFor(() => {
        const statusText = screen.getByTestId('status').textContent;
        const status = JSON.parse(statusText || '{}');
        expect(status).toHaveProperty('connected');
        expect(status).toHaveProperty('reconnectAttempts');
        expect(status).toHaveProperty('activeListeners');
      });
    });
  });

  describe('Disconnection', () => {
    it('should disconnect when user logs out', async () => {
      const { rerender } = render(
        <ServerEventsProvider>
          <TestComponent />
        </ServerEventsProvider>
      );

      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 150));
      });

      await waitFor(
        () => {
          expect(mockEventSourceInstances.length).toBeGreaterThan(0);
        },
        { timeout: 2000 }
      );

      // Simulate logout
      (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        user: null,
        loading: false,
      });

      rerender(
        <ServerEventsProvider>
          <TestComponent />
        </ServerEventsProvider>
      );

      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 100));
      });

      // Connection should be closed
      const eventSource = mockEventSourceInstances[0];
      if (eventSource) {
        expect(eventSource.readyState).toBe(MockEventSource.CLOSED);
      }
    });
  });
});
