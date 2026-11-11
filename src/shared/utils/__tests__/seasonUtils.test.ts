import { describe, it, expect } from 'vitest';
import { calculateAvailabilityState } from '../seasonUtils';
import type { Episode } from '../../types';

describe('calculateAvailabilityState', () => {
  describe('Loading State', () => {
    it('should return "loading" when loading option is true', () => {
      const episodes: Episode[] = [];
      const result = calculateAvailabilityState(episodes, { loading: true });
      expect(result).toBe('loading');
    });

    it('should return "loading" even with episodes when loading is true', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: true } as Episode,
        { isAvailableOnPlex: false } as Episode
      ];
      const result = calculateAvailabilityState(episodes, { loading: true });
      expect(result).toBe('loading');
    });
  });

  describe('Empty Items', () => {
    it('should return "unavailable" for empty array', () => {
      const result = calculateAvailabilityState([]);
      expect(result).toBe('unavailable');
    });

    it('should return "unavailable" for empty array even with allowUndefined', () => {
      const result = calculateAvailabilityState([], { allowUndefined: true });
      expect(result).toBe('unavailable');
    });
  });

  describe('Undefined Availability Handling', () => {
    it('should return "unavailable" when all items have undefined availability (default)', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: undefined } as Episode,
        { isAvailableOnPlex: undefined } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('unavailable');
    });

    it('should treat undefined as false when allowUndefined is true', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: undefined } as Episode,
        { isAvailableOnPlex: undefined } as Episode
      ];
      const result = calculateAvailabilityState(episodes, { allowUndefined: true });
      expect(result).toBe('unavailable');
    });

    it('should filter out undefined availability by default', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: true } as Episode,
        { isAvailableOnPlex: undefined } as Episode,
        { isAvailableOnPlex: false } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('partial'); // 1 available out of 2 with known availability
    });

    it('should include undefined when allowUndefined is true', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: true } as Episode,
        { isAvailableOnPlex: undefined } as Episode,
        { isAvailableOnPlex: false } as Episode
      ];
      const result = calculateAvailabilityState(episodes, { allowUndefined: true });
      expect(result).toBe('partial'); // 1 available out of 3 total
    });
  });

  describe('Availability States', () => {
    it('should return "unavailable" when no items are available', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: false } as Episode,
        { isAvailableOnPlex: false } as Episode,
        { isAvailableOnPlex: false } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('unavailable');
    });

    it('should return "full" when all items are available', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: true } as Episode,
        { isAvailableOnPlex: true } as Episode,
        { isAvailableOnPlex: true } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('full');
    });

    it('should return "partial" when some items are available', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: true } as Episode,
        { isAvailableOnPlex: false } as Episode,
        { isAvailableOnPlex: true } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('partial');
    });

    it('should return "partial" with single available item', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: true } as Episode,
        { isAvailableOnPlex: false } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('partial');
    });
  });

  describe('Edge Cases', () => {
    it('should handle single episode - available', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: true } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('full');
    });

    it('should handle single episode - unavailable', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: false } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('unavailable');
    });

    it('should handle single episode - undefined', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: undefined } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('unavailable');
    });

    it('should handle mixed with mostly undefined', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: undefined } as Episode,
        { isAvailableOnPlex: undefined } as Episode,
        { isAvailableOnPlex: true } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('full'); // Only 1 item with known availability, and it's available
    });
  });

  describe('Generic Type Support', () => {
    it('should work with any type that has isAvailableOnPlex property', () => {
      interface CustomItem {
        id: number;
        name: string;
        isAvailableOnPlex?: boolean;
      }

      const items: CustomItem[] = [
        { id: 1, name: 'Item 1', isAvailableOnPlex: true },
        { id: 2, name: 'Item 2', isAvailableOnPlex: false },
        { id: 3, name: 'Item 3', isAvailableOnPlex: true }
      ];

      const result = calculateAvailabilityState(items);
      expect(result).toBe('partial');
    });

    it('should work with minimal objects', () => {
      const items = [
        { isAvailableOnPlex: true },
        { isAvailableOnPlex: true }
      ];

      const result = calculateAvailabilityState(items);
      expect(result).toBe('full');
    });
  });

  describe('Combined Options', () => {
    it('should prioritize loading over other states', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: true } as Episode,
        { isAvailableOnPlex: true } as Episode
      ];
      const result = calculateAvailabilityState(episodes, {
        loading: true,
        allowUndefined: true
      });
      expect(result).toBe('loading');
    });

    it('should handle loading=false with allowUndefined=true', () => {
      const episodes: Episode[] = [
        { isAvailableOnPlex: true } as Episode,
        { isAvailableOnPlex: undefined } as Episode
      ];
      const result = calculateAvailabilityState(episodes, {
        loading: false,
        allowUndefined: true
      });
      expect(result).toBe('partial');
    });
  });

  describe('Real-world Scenarios', () => {
    it('should handle typical season with mixed availability', () => {
      const episodes: Episode[] = [
        { episode_number: 1, isAvailableOnPlex: true } as Episode,
        { episode_number: 2, isAvailableOnPlex: true } as Episode,
        { episode_number: 3, isAvailableOnPlex: false } as Episode,
        { episode_number: 4, isAvailableOnPlex: false } as Episode,
        { episode_number: 5, isAvailableOnPlex: undefined } as Episode
      ];
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('partial'); // 2 available, 2 not available (undefined filtered out)
    });

    it('should handle loading season', () => {
      const episodes: Episode[] = [];
      const result = calculateAvailabilityState(episodes, { loading: true });
      expect(result).toBe('loading');
    });

    it('should handle completed season on Plex', () => {
      const episodes: Episode[] = Array.from({ length: 10 }, (_, i) => ({
        episode_number: i + 1,
        isAvailableOnPlex: true
      } as Episode));
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('full');
    });

    it('should handle season not on Plex', () => {
      const episodes: Episode[] = Array.from({ length: 10 }, (_, i) => ({
        episode_number: i + 1,
        isAvailableOnPlex: false
      } as Episode));
      const result = calculateAvailabilityState(episodes);
      expect(result).toBe('unavailable');
    });
  });
});
