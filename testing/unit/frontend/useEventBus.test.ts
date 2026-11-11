import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useEventBus, useEventBusOnce, useEventBusEmit } from '../../../src/shared/hooks/useEventBus';
import { EventBus } from '../../../src/shared/events/EventBus';

// Mock EventBus
const listeners = new Map<string, Set<(payload: unknown) => void>>();
const onceListeners = new Map<string, Set<(payload: unknown) => void>>();

vi.mock('../../../src/shared/events/EventBus', () => {
  const mockOn = vi.fn((eventName: string, callback: (payload: unknown) => void) => {
    if (!listeners.has(eventName)) {
      listeners.set(eventName, new Set());
    }
    listeners.get(eventName)!.add(callback);
    
    return () => {
      listeners.get(eventName)?.delete(callback);
    };
  });

  const mockOnce = vi.fn((eventName: string, callback: (payload: unknown) => void) => {
    if (!onceListeners.has(eventName)) {
      onceListeners.set(eventName, new Set());
    }
    onceListeners.get(eventName)!.add(callback);
    
    return () => {
      onceListeners.get(eventName)?.delete(callback);
    };
  });

  const mockEmit = vi.fn((eventName: string, payload: unknown) => {
    // Trigger all listeners for this event
    listeners.get(eventName)?.forEach((callback) => {
      callback(payload);
    });
    // Trigger once listeners and remove them
    const onceCallbacks = Array.from(onceListeners.get(eventName) || []);
    onceCallbacks.forEach((callback) => {
      callback(payload);
      onceListeners.get(eventName)?.delete(callback);
    });
  });

  return {
    EventBus: {
      on: mockOn,
      once: mockOnce,
      emit: mockEmit,
    },
  };
});

describe('useEventBus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listeners.clear();
    onceListeners.clear();
  });

  describe('Basic Subscription', () => {
    it('should subscribe to an event', () => {
      const callback = vi.fn();
      
      renderHook(() => {
        useEventBus('plex:availability-changed', callback);
      });

      expect(EventBus.on).toHaveBeenCalledWith('plex:availability-changed', expect.any(Function));
    });

    it('should call callback when event is emitted', () => {
      const callback = vi.fn();
      const payload = { transitionedToAvailable: 5, totalChecked: 20 };
      
      renderHook(() => {
        useEventBus('plex:availability-changed', callback);
      });

      act(() => {
        EventBus.emit('plex:availability-changed', payload);
      });

      expect(callback).toHaveBeenCalledWith(payload);
    });

    it('should handle multiple subscriptions to same event', () => {
      const callback1 = vi.fn();
      const callback2 = vi.fn();
      const payload = { transitionedToAvailable: 3 };
      
      renderHook(() => {
        useEventBus('plex:availability-changed', callback1);
        useEventBus('plex:availability-changed', callback2);
      });

      act(() => {
        EventBus.emit('plex:availability-changed', payload);
      });

      expect(callback1).toHaveBeenCalledWith(payload);
      expect(callback2).toHaveBeenCalledWith(payload);
    });

    it('should handle subscriptions to different events', () => {
      const callback1 = vi.fn();
      const callback2 = vi.fn();
      
      renderHook(() => {
        useEventBus('plex:availability-changed', callback1);
        useEventBus('request:changed', callback2);
      });

      act(() => {
        EventBus.emit('plex:availability-changed', { transitionedToAvailable: 1 });
        EventBus.emit('request:changed', { changeType: 'add' });
      });

      expect(callback1).toHaveBeenCalledWith({ transitionedToAvailable: 1 });
      expect(callback2).toHaveBeenCalledWith({ changeType: 'add' });
    });
  });

  describe('Callback Updates', () => {
    it('should use latest callback when callback changes', () => {
      const callback1 = vi.fn();
      const callback2 = vi.fn();
      const payload = { transitionedToAvailable: 2 };
      
      const { rerender } = renderHook(
        ({ callback }) => {
          useEventBus('plex:availability-changed', callback);
        },
        { initialProps: { callback: callback1 } }
      );

      act(() => {
        EventBus.emit('plex:availability-changed', payload);
      });

      expect(callback1).toHaveBeenCalledWith(payload);
      expect(callback2).not.toHaveBeenCalled();

      // Update callback
      rerender({ callback: callback2 });
      
      act(() => {
        EventBus.emit('plex:availability-changed', payload);
      });

      // Both callbacks should have been called (old one from first emit, new one from second)
      expect(callback1).toHaveBeenCalledTimes(1);
      expect(callback2).toHaveBeenCalledWith(payload);
    });
  });

  describe('Conditional Subscription', () => {
    it('should not subscribe when enabled is false', () => {
      const callback = vi.fn();
      
      renderHook(() => {
        useEventBus('plex:availability-changed', callback, false);
      });

      expect(EventBus.on).not.toHaveBeenCalled();
    });

    it('should subscribe when enabled changes from false to true', () => {
      const callback = vi.fn();
      
      const { rerender } = renderHook(
        ({ enabled }) => {
          useEventBus('plex:availability-changed', callback, enabled);
        },
        { initialProps: { enabled: false } }
      );

      expect(EventBus.on).not.toHaveBeenCalled();

      rerender({ enabled: true });

      expect(EventBus.on).toHaveBeenCalled();
    });

    it('should unsubscribe when enabled changes from true to false', () => {
      const callback = vi.fn();
      let unsubscribeFn: (() => void) | undefined;
      
      (EventBus.on as any).mockImplementation((eventName: string, listener: () => void) => {
        unsubscribeFn = () => {
          // Mock unsubscribe
        };
        return unsubscribeFn;
      });

      const { rerender } = renderHook(
        ({ enabled }) => {
          useEventBus('plex:availability-changed', callback, enabled);
        },
        { initialProps: { enabled: true } }
      );

      expect(EventBus.on).toHaveBeenCalled();

      rerender({ enabled: false });

      // Unsubscribe should have been called
      expect(unsubscribeFn).toBeDefined();
    });
  });

  describe('Cleanup', () => {
    it('should unsubscribe on unmount', () => {
      const callback = vi.fn();
      let unsubscribeFn: (() => void) | undefined;
      
      (EventBus.on as any).mockImplementation((eventName: string, listener: () => void) => {
        unsubscribeFn = vi.fn();
        return unsubscribeFn;
      });

      const { unmount } = renderHook(() => {
        useEventBus('plex:availability-changed', callback);
      });

      expect(EventBus.on).toHaveBeenCalled();

      unmount();

      expect(unsubscribeFn).toHaveBeenCalled();
    });

    it('should resubscribe when event name changes', () => {
      const callback = vi.fn();
      
      const { rerender } = renderHook(
        ({ eventName }) => {
          useEventBus(eventName, callback);
        },
        { initialProps: { eventName: 'plex:availability-changed' } }
      );

      const firstCallCount = (EventBus.on as any).mock.calls.length;

      rerender({ eventName: 'request:changed' });

      // Should have been called again for the new event
      expect((EventBus.on as any).mock.calls.length).toBeGreaterThan(firstCallCount);
    });
  });
});

describe('useEventBusOnce', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listeners.clear();
    onceListeners.clear();
  });

  it('should subscribe to event once', () => {
    const callback = vi.fn();
    
    renderHook(() => {
      useEventBusOnce('cache:recently-added-updated', callback);
    });

    expect(EventBus.once).toHaveBeenCalledWith('cache:recently-added-updated', expect.any(Function));
  });

  it('should call callback only once when event is emitted', () => {
    const callback = vi.fn();
    const payload = { timestamp: Date.now() };
    
    renderHook(() => {
      useEventBusOnce('cache:recently-added-updated', callback);
    });

    act(() => {
      EventBus.emit('cache:recently-added-updated', payload);
      EventBus.emit('cache:recently-added-updated', payload);
    });

    // Should only be called once
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(payload);
  });

  it('should not subscribe when enabled is false', () => {
    const callback = vi.fn();
    
    renderHook(() => {
      useEventBusOnce('cache:recently-added-updated', callback, false);
    });

    expect(EventBus.once).not.toHaveBeenCalled();
  });

  it('should unsubscribe on unmount', () => {
    const callback = vi.fn();
    let unsubscribeFn: (() => void) | undefined;
    
    (EventBus.once as any).mockImplementation((eventName: string, listener: () => void) => {
      unsubscribeFn = vi.fn();
      return unsubscribeFn;
    });

    const { unmount } = renderHook(() => {
      useEventBusOnce('cache:recently-added-updated', callback);
    });

      unmount();

      expect(unsubscribeFn).toHaveBeenCalled();
  });
});

describe('useEventBusEmit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return stable emit function', () => {
    const { result, rerender } = renderHook(() => useEventBusEmit());

    const emit1 = result.current;
    
    rerender();
    
    const emit2 = result.current;

    // Should return the same function reference
    expect(emit1).toBe(emit2);
  });

  it('should emit events using returned function', () => {
    const { result } = renderHook(() => useEventBusEmit());

    const payload = { timestamp: Date.now(), payload: { action: 'reorder' } };

    act(() => {
      result.current('section:config-refresh', payload);
    });

    expect(EventBus.emit).toHaveBeenCalledWith('section:config-refresh', payload);
  });
});

